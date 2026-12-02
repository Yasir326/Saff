import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { PoolClient, QueryResult } from 'pg';
import { addCalendarDays, londonLocalToUtc } from '../periods';
import { rosterSnapshotHash } from '../roster-plan';
import type { RosterRecord } from '../roster';
import type { PrayerSlot } from '../timetable';
import { getPool } from './postgres';
import {
  UNLISTED_VENUE,
  type Attendance,
  type EnrolmentToken,
  type Member,
  type MemberBadge,
  type MemberCohort,
  type MemberDevice,
  type Membership,
  type PrayerSlot as StoredSlot,
  type Release,
  type ReleaseRow,
  type CreateSaffProfileInput,
  type RosterSyncRun,
  type SaffProfile,
  type Venue,
} from './types';

export type { CreateSaffProfileInput };

type Queryable = {
  query: (text: string, params?: unknown[]) => Promise<QueryResult>;
};

const transaction = new AsyncLocalStorage<PoolClient>();

function db(): Queryable {
  return transaction.getStore() ?? getPool();
}

export async function sqlQuery(text: string, params: unknown[] = []) {
  return db().query(text, params);
}

export async function withTransaction<T>(work: () => Promise<T>): Promise<T> {
  const existing = transaction.getStore();
  if (existing) return work();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await transaction.run(client, work);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function withMemberTransaction<T>(memberId: string, work: () => Promise<T>): Promise<T> {
  return withTransaction(async () => {
    await db().query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [memberId]);
    return work();
  });
}

function dateText(value: unknown): string {
  if (value instanceof Date) {
    const month = String(value.getUTCMonth() + 1).padStart(2, '0');
    const day = String(value.getUTCDate()).padStart(2, '0');
    return `${value.getUTCFullYear()}-${month}-${day}`;
  }
  return String(value).slice(0, 10);
}

function instant(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function timeText(value: unknown): string {
  return String(value).slice(0, 5);
}

function mapSlot(row: Record<string, unknown>): StoredSlot {
  return {
    id: String(row.id),
    venueId: String(row.venue_id),
    effectiveFrom: dateText(row.effective_from),
    effectiveTo: row.effective_to ? dateText(row.effective_to) : null,
    dayKind: row.day_kind as StoredSlot['dayKind'],
    prayer: row.prayer as StoredSlot['prayer'],
    label: row.label ? String(row.label) : null,
    time: timeText(row.congregational_time),
    windowBeforeMin: Number(row.window_before_min),
    windowAfterMin: Number(row.window_after_min),
    combineGroup: row.combine_group ? String(row.combine_group) : null,
    override: Boolean(row.override),
  };
}

function mapAttendance(row: Record<string, unknown>): Attendance {
  return {
    id: String(row.id),
    receipt: String(row.receipt),
    memberId: String(row.member_id),
    sessionId: String(row.session_id),
    qiadat: String(row.qiadat),
    cohort: row.cohort == null ? null : (String(row.cohort) as MemberCohort),
    salatOccurrenceId: row.salat_occurrence_id ? String(row.salat_occurrence_id) : null,
    status: row.status as Attendance['status'],
    checkedInAt: instant(row.checked_in_at),
    checkInGroup: row.check_in_group ? String(row.check_in_group) : '',
  };
}

function mapMember(row: Record<string, unknown>): Member {
  return {
    id: String(row.id),
    cohort: row.cohort == null ? null : (String(row.cohort) as MemberCohort),
    registrationSource: (row.registration_source as Member['registrationSource']) ?? 'legacy_aims',
    createdAt: instant(row.created_at),
    registrationDisabledAt: row.registration_disabled_at ? instant(row.registration_disabled_at) : null,
    guardianAttestedAt: row.guardian_attested_at ? instant(row.guardian_attested_at) : null,
    aimsDigestHex: row.digest == null ? null : String(row.digest),
    keyVersion: row.key_version == null ? null : Number(row.key_version),
  };
}

export async function findMemberByDigest(digestHex: string, keyVersion: number): Promise<Member | undefined> {
  const result = await db().query(
    `SELECT id, encode(aims_digest, 'hex') AS digest, key_version, created_at,
            cohort, registration_source, registration_disabled_at, guardian_attested_at
     FROM saff_private.members WHERE aims_digest = decode($1, 'hex') AND key_version = $2`,
    [digestHex, keyVersion],
  );
  const row = result.rows[0];
  if (!row) return undefined;
  return mapMember(row);
}

export async function createSaffProfile(input: CreateSaffProfileInput): Promise<string> {
  return withTransaction(async () => {
    const created = await db().query(
      `INSERT INTO saff_private.members
         (registration_source, cohort, guardian_attested_at)
       VALUES ('self_registered', $1, CASE WHEN $2 THEN now() END)
       RETURNING id`,
      [input.cohort, input.guardianAttested],
    );
    const memberId = String(created.rows[0].id);

    await db().query(
      `INSERT INTO saff_private.memberships
         (member_id, qiadat, effective_from)
       VALUES ($1, $2, now())`,
      [memberId, input.qiadat],
    );
    await db().query(`INSERT INTO saff_private.member_preferences(member_id) VALUES ($1)`, [memberId]);
    await createDevice(memberId, input.sessionTokenHashHex, input.sessionExpiresAt);
    await db().query(
      `INSERT INTO saff_private.profile_recovery_codes
         (member_id, token_hash, expires_at)
       VALUES ($1, decode($2, 'hex'), $3)`,
      [memberId, input.recoveryTokenHashHex, input.recoveryExpiresAt.toISOString()],
    );
    return memberId;
  });
}

export async function getSaffProfile(memberId: string, atIso = new Date().toISOString()): Promise<SaffProfile | null> {
  const result = await db().query(
    `SELECT m.id, m.cohort, m.registration_source, m.registration_disabled_at, ms.qiadat
     FROM saff_private.members m
     JOIN saff_private.memberships ms
       ON ms.member_id = m.id
      AND ms.effective_from <= $2
      AND (ms.effective_to IS NULL OR ms.effective_to > $2)
     WHERE m.id = $1
       AND m.registration_source = 'self_registered'
       AND m.registration_disabled_at IS NULL
       AND m.cohort IS NOT NULL
     LIMIT 1`,
    [memberId, atIso],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    memberId: String(row.id),
    qiadat: String(row.qiadat),
    cohort: String(row.cohort) as MemberCohort,
  };
}

export async function recoverSaffProfile(input: {
  submittedHashHex: string;
  newRecoveryHashHex: string;
  newRecoveryExpiresAt: Date;
  newSessionHashHex: string;
  newSessionExpiresAt: Date;
}): Promise<string | null> {
  return withTransaction(async () => {
    const recovered = await db().query(
      `UPDATE saff_private.profile_recovery_codes
       SET token_hash = decode($2, 'hex'), rotated_at = now(),
           last_recovered_at = now(), expires_at = $3
       WHERE token_hash = decode($1, 'hex') AND expires_at > now()
       RETURNING member_id`,
      [input.submittedHashHex, input.newRecoveryHashHex, input.newRecoveryExpiresAt.toISOString()],
    );
    if (!recovered.rows[0]) return null;
    const memberId = String(recovered.rows[0].member_id);
    const profile = await getSaffProfile(memberId);
    if (!profile) return null;
    await db().query(
      `UPDATE saff_private.member_devices SET revoked_at = now()
       WHERE member_id = $1 AND revoked_at IS NULL`,
      [memberId],
    );
    await createDevice(memberId, input.newSessionHashHex, input.newSessionExpiresAt);
    return memberId;
  });
}

export async function rotateRecoveryCode(input: {
  memberId: string;
  newRecoveryHashHex: string;
  newRecoveryExpiresAt: Date;
}): Promise<boolean> {
  const result = await db().query(
    `UPDATE saff_private.profile_recovery_codes
     SET token_hash = decode($2, 'hex'), rotated_at = now(), expires_at = $3
     WHERE member_id = $1
     RETURNING member_id`,
    [input.memberId, input.newRecoveryHashHex, input.newRecoveryExpiresAt.toISOString()],
  );
  return Boolean(result.rows[0]);
}

/** Close current membership and open a new Qiadat at the same instant (preserves exclusion constraint). */
export async function changeQiadatMembership(memberId: string, newQiadat: string): Promise<boolean> {
  return withTransaction(async () => {
    const nowIso = new Date().toISOString();
    const current = await activeMembershipAt(memberId, nowIso);
    if (!current || current.qiadat === newQiadat) return false;
    await db().query(
      `UPDATE saff_private.memberships SET effective_to = $2 WHERE id = $1 AND effective_to IS NULL`,
      [current.id, nowIso],
    );
    await db().query(
      `INSERT INTO saff_private.memberships (member_id, qiadat, effective_from)
       VALUES ($1, $2, $3)`,
      [memberId, newQiadat, nowIso],
    );
    return true;
  });
}

export async function activeMembershipAt(memberId: string, atIso: string): Promise<Membership | undefined> {
  const result = await db().query(
    `SELECT id, member_id, qiadat, effective_from, effective_to
     FROM saff_private.memberships
     WHERE member_id = $1 AND effective_from <= $2 AND (effective_to IS NULL OR effective_to > $2)
     ORDER BY effective_from DESC LIMIT 1`,
    [memberId, atIso],
  );
  const row = result.rows[0];
  if (!row) return undefined;
  return {
    id: String(row.id),
    memberId: String(row.member_id),
    qiadat: String(row.qiadat),
    effectiveFrom: instant(row.effective_from),
    effectiveTo: row.effective_to ? instant(row.effective_to) : null,
  };
}

const venueColumns = `id, slug, label, active, address_line_1, address_line_2, city, postcode, country_code,
  venue_type, qiadat_scope, latitude, longitude, coordinate_source, coordinate_checked_at,
  verification_status, timezone, updated_at`;

function mapVenue(row: Record<string, unknown>): Venue {
  return {
    id: String(row.id),
    slug: String(row.slug),
    label: String(row.label),
    active: Boolean(row.active),
    addressLine1: String(row.address_line_1),
    addressLine2: row.address_line_2 ? String(row.address_line_2) : null,
    city: String(row.city),
    postcode: String(row.postcode),
    countryCode: String(row.country_code),
    venueType: String(row.venue_type) as Venue['venueType'],
    qiadatScope: row.qiadat_scope ? String(row.qiadat_scope) : null,
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    coordinateSource: row.coordinate_source ? String(row.coordinate_source) : null,
    coordinateCheckedAt: row.coordinate_checked_at ? instant(row.coordinate_checked_at) : null,
    verificationStatus: String(row.verification_status) as Venue['verificationStatus'],
    timezone: String(row.timezone),
    updatedAt: row.updated_at ? instant(row.updated_at) : null,
  };
}

export async function listVenues(): Promise<Venue[]> {
  const result = await db().query(
    `SELECT ${venueColumns} FROM saff_private.venues ORDER BY label`,
  );
  return result.rows.map((row) => mapVenue(row));
}

export async function listOpenVenues(): Promise<Venue[]> {
  const result = await db().query(
    `SELECT ${venueColumns} FROM saff_private.venues
     WHERE active AND verification_status = 'verified'
     ORDER BY label`,
  );
  return result.rows.map((row) => mapVenue(row));
}

export async function getVenueAnySlug(slug: string): Promise<Venue | undefined> {
  const result = await db().query(
    `SELECT ${venueColumns} FROM saff_private.venues WHERE slug = $1`,
    [slug],
  );
  const row = result.rows[0];
  return row ? mapVenue(row) : undefined;
}

export async function getVenueBySlug(slug: string): Promise<Venue | undefined> {
  const result = await db().query(
    `SELECT ${venueColumns} FROM saff_private.venues WHERE slug = $1 AND active`,
    [slug],
  );
  const row = result.rows[0];
  return row ? mapVenue(row) : undefined;
}

export async function getVenueById(id: string): Promise<Venue | undefined> {
  const result = await db().query(
    `SELECT ${venueColumns} FROM saff_private.venues WHERE id = $1`,
    [id],
  );
  const row = result.rows[0];
  return row ? mapVenue(row) : undefined;
}

export async function insertVenue(slug: string, label: string, slots: Omit<PrayerSlot, 'id'>[]): Promise<Venue> {
  return withTransaction(async () => {
    const created = await db().query(
      `INSERT INTO saff_private.venues (slug, label, address_line_1, city, postcode, verification_status, active)
       VALUES ($1, $2, 'Address not recorded', 'Unlisted', 'M1 1AE', 'pending_verification', true)
       RETURNING ${venueColumns}`,
      [slug, label],
    );
    const venue = created.rows[0];
    for (const slot of slots) {
      await db().query(
        `INSERT INTO saff_private.venue_prayer_slots
         (venue_id, effective_from, effective_to, day_kind, prayer, label, congregational_time,
          window_before_min, window_after_min, combine_group, override)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          venue.id,
          slot.effectiveFrom,
          slot.effectiveTo,
          slot.dayKind,
          slot.prayer,
          slot.label,
          slot.time,
          slot.windowBeforeMin,
          slot.windowAfterMin,
          slot.combineGroup,
          slot.override,
        ],
      );
    }
    return mapVenue(venue);
  });
}

export type VenueWrite = {
  slug: string;
  label: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  postcode: string;
  countryCode: string;
  venueType: Venue['venueType'];
  qiadatScope: string | null;
  latitude: number | null;
  longitude: number | null;
  coordinateSource: string | null;
  verificationStatus: Venue['verificationStatus'];
  active: boolean;
  timezone: string;
  staffId: string | null;
};

export async function insertVenueRecord(input: VenueWrite): Promise<Venue> {
  const result = await db().query(
    `INSERT INTO saff_private.venues (
       slug, label, address_line_1, address_line_2, city, postcode, country_code, venue_type,
       qiadat_scope, latitude, longitude, coordinate_source, coordinate_checked_at,
       verification_status, active, timezone, created_by, updated_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CASE WHEN $10::numeric IS NULL THEN NULL ELSE now() END, $13,$14,$15,$16,$16)
     RETURNING ${venueColumns}`,
    [
      input.slug,
      input.label,
      input.addressLine1,
      input.addressLine2,
      input.city,
      input.postcode,
      input.countryCode,
      input.venueType,
      input.qiadatScope,
      input.latitude,
      input.longitude,
      input.latitude == null ? null : input.coordinateSource,
      input.verificationStatus,
      input.active,
      input.timezone,
      input.staffId,
    ],
  );
  return mapVenue(result.rows[0]);
}

export async function updateVenueRecord(id: string, input: VenueWrite): Promise<Venue | undefined> {
  const result = await db().query(
    `UPDATE saff_private.venues SET
       slug = $2,
       label = $3,
       address_line_1 = $4,
       address_line_2 = $5,
       city = $6,
       postcode = $7,
       country_code = $8,
       venue_type = $9,
       qiadat_scope = $10,
       latitude = $11,
       longitude = $12,
       coordinate_source = CASE WHEN $11::numeric IS NULL THEN NULL ELSE $13 END,
       coordinate_checked_at = CASE WHEN $11::numeric IS NULL THEN NULL ELSE now() END,
       verification_status = $14,
       active = $15,
       timezone = $16,
       updated_by = $17,
       updated_at = now()
     WHERE id = $1
     RETURNING ${venueColumns}`,
    [
      id,
      input.slug,
      input.label,
      input.addressLine1,
      input.addressLine2,
      input.city,
      input.postcode,
      input.countryCode,
      input.venueType,
      input.qiadatScope,
      input.latitude,
      input.longitude,
      input.coordinateSource,
      input.verificationStatus,
      input.active,
      input.timezone,
      input.staffId,
    ],
  );
  return result.rows[0] ? mapVenue(result.rows[0]) : undefined;
}

export async function archiveVenue(id: string, staffId: string | null): Promise<Venue | undefined> {
  const result = await db().query(
    `UPDATE saff_private.venues
     SET active = false, updated_at = now(), updated_by = $2
     WHERE id = $1
     RETURNING ${venueColumns}`,
    [id, staffId],
  );
  return result.rows[0] ? mapVenue(result.rows[0]) : undefined;
}

export async function listSlots(venueId?: string): Promise<StoredSlot[]> {
  const result = await db().query(
    `SELECT id, venue_id, effective_from, effective_to, day_kind, prayer, label, congregational_time,
            window_before_min, window_after_min, combine_group, override
     FROM saff_private.venue_prayer_slots
     WHERE ($1::uuid IS NULL OR venue_id = $1)
     ORDER BY effective_from, prayer`,
    [venueId ?? null],
  );
  return result.rows.map((row) => mapSlot(row));
}

export async function saveSlot(slot: StoredSlot): Promise<void> {
  await db().query(
    `INSERT INTO saff_private.venue_prayer_slots
      (id, venue_id, effective_from, effective_to, day_kind, prayer, label, congregational_time,
       window_before_min, window_after_min, combine_group, override)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (id) DO UPDATE SET
       effective_from = EXCLUDED.effective_from,
       effective_to = EXCLUDED.effective_to,
       day_kind = EXCLUDED.day_kind,
       prayer = EXCLUDED.prayer,
       label = EXCLUDED.label,
       congregational_time = EXCLUDED.congregational_time,
       window_before_min = EXCLUDED.window_before_min,
       window_after_min = EXCLUDED.window_after_min,
       combine_group = EXCLUDED.combine_group,
       override = EXCLUDED.override`,
    [
      slot.id,
      slot.venueId,
      slot.effectiveFrom,
      slot.effectiveTo,
      slot.dayKind,
      slot.prayer,
      slot.label,
      slot.time,
      slot.windowBeforeMin,
      slot.windowAfterMin,
      slot.combineGroup,
      slot.override,
    ],
  );
}

export async function deleteSlot(id: string): Promise<boolean> {
  const result = await db().query(`DELETE FROM saff_private.venue_prayer_slots WHERE id = $1`, [id]);
  return (result.rowCount ?? 0) > 0;
}

export async function findDevice(hashHex: string): Promise<MemberDevice | undefined> {
  const result = await db().query(
    `SELECT id, member_id, encode(token_hash, 'hex') AS token_hash, created_at, last_seen_at, expires_at, revoked_at
     FROM saff_private.member_devices
     WHERE token_hash = decode($1, 'hex') AND revoked_at IS NULL AND expires_at > now()`,
    [hashHex],
  );
  const row = result.rows[0];
  if (!row) return undefined;
  return {
    id: String(row.id),
    memberId: String(row.member_id),
    tokenHashHex: String(row.token_hash),
    createdAt: instant(row.created_at),
    lastSeenAt: instant(row.last_seen_at),
    expiresAt: instant(row.expires_at),
    revokedAt: null,
  };
}

export async function touchDevice(id: string): Promise<void> {
  await db().query(`UPDATE saff_private.member_devices SET last_seen_at = now() WHERE id = $1`, [id]);
}

export async function createDevice(memberId: string, tokenHashHex: string, expiresAt: Date): Promise<void> {
  await db().query(
    `INSERT INTO saff_private.member_devices (member_id, token_hash, expires_at) VALUES ($1, decode($2, 'hex'), $3)`,
    [memberId, tokenHashHex, expiresAt.toISOString()],
  );
}

export async function revokeDevice(hashHex: string): Promise<void> {
  await db().query(
    `UPDATE saff_private.member_devices SET revoked_at = now() WHERE token_hash = decode($1, 'hex') AND revoked_at IS NULL`,
    [hashHex],
  );
}

export async function createEnrolment(memberId: string, tokenHashHex: string, issuedBy: string | null): Promise<void> {
  const issuer = issuedBy && /^[0-9a-f-]{36}$/i.test(issuedBy) ? issuedBy : null;
  await db().query(
    `INSERT INTO saff_private.enrolment_tokens (token_hash, member_id, expires_at, issued_by)
     VALUES (decode($1, 'hex'), $2, now() + interval '15 minutes', $3)`,
    [tokenHashHex, memberId, issuer],
  );
}

export async function redeemEnrolment(tokenHashHex: string): Promise<EnrolmentToken | null> {
  return withTransaction(async () => {
    const result = await db().query(
      `UPDATE saff_private.enrolment_tokens
       SET redeemed_at = now()
       WHERE token_hash = decode($1, 'hex') AND redeemed_at IS NULL AND expires_at > now()
       RETURNING encode(token_hash, 'hex') AS token_hash, member_id, expires_at, redeemed_at, issued_by`,
      [tokenHashHex],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      tokenHashHex: String(row.token_hash),
      memberId: String(row.member_id),
      expiresAt: instant(row.expires_at),
      redeemedAt: instant(row.redeemed_at),
      issuedBy: row.issued_by ? String(row.issued_by) : '',
    };
  });
}

export async function getPreferences(memberId: string): Promise<{ celebrationsEnabled: boolean }> {
  const result = await db().query(
    `INSERT INTO saff_private.member_preferences (member_id) VALUES ($1)
     ON CONFLICT (member_id) DO UPDATE SET celebrations_enabled = saff_private.member_preferences.celebrations_enabled
     RETURNING celebrations_enabled`,
    [memberId],
  );
  return { celebrationsEnabled: Boolean(result.rows[0]?.celebrations_enabled) };
}

export async function setCelebrations(memberId: string, enabled: boolean): Promise<void> {
  await db().query(
    `INSERT INTO saff_private.member_preferences (member_id, celebrations_enabled) VALUES ($1, $2)
     ON CONFLICT (member_id) DO UPDATE SET celebrations_enabled = EXCLUDED.celebrations_enabled`,
    [memberId, enabled],
  );
}

export async function listFacts(memberId: string) {
  const result = await db().query(
    `SELECT a.session_id, a.status, a.salat_occurrence_id, e.id AS event_id, e.kind AS event_kind,
            s.kind AS session_kind, o.prayer_date, o.prayer
     FROM saff_private.attendance a
     JOIN saff_private.sessions s ON s.id = a.session_id
     JOIN saff_private.events e ON e.id = s.event_id
     LEFT JOIN saff_private.salat_occurrences o ON o.id = a.salat_occurrence_id
     WHERE a.member_id = $1`,
    [memberId],
  );
  return result.rows.map((row) => ({
    sessionId: String(row.session_id),
    eventId: String(row.event_id),
    eventKind: row.event_kind as 'prayer' | 'sej' | 'tarbiyyat',
    kind: row.session_kind as 'salat' | 'activity' | 'qa',
    status: row.status as 'present' | 'void',
    occurrenceId: row.salat_occurrence_id ? String(row.salat_occurrence_id) : undefined,
    prayerDate: row.prayer_date ? dateText(row.prayer_date) : undefined,
    prayer: row.prayer as 'fajr' | 'zuhr' | 'asr' | 'maghrib' | 'isha' | undefined,
  }));
}

export async function listBadges(memberId: string): Promise<MemberBadge[]> {
  const result = await db().query(
    `SELECT member_id, badge_code, earned_at, revoked_at, iteration, rule_version
     FROM saff_private.member_badges WHERE member_id = $1`,
    [memberId],
  );
  return result.rows.map((row) => ({
    memberId: String(row.member_id),
    badgeCode: String(row.badge_code),
    earnedAt: instant(row.earned_at),
    revokedAt: row.revoked_at ? instant(row.revoked_at) : null,
    iteration: Number(row.iteration),
    ruleVersion: Number(row.rule_version),
  }));
}

export async function awardBadges(memberId: string, codes: string[]): Promise<string[]> {
  const awarded: string[] = [];
  for (const code of codes) {
    const existing = await db().query(
      `SELECT revoked_at, iteration FROM saff_private.member_badges WHERE member_id = $1 AND badge_code = $2`,
      [memberId, code],
    );
    if (!existing.rows[0]) {
      await db().query(
        `INSERT INTO saff_private.member_badges (member_id, badge_code, rule_version) VALUES ($1, $2, 1)`,
        [memberId, code],
      );
      await db().query(
        `INSERT INTO saff_private.badge_notifications (member_id, badge_code, iteration) VALUES ($1, $2, 1)`,
        [memberId, code],
      );
      awarded.push(code);
    } else if (existing.rows[0].revoked_at) {
      const iteration = Number(existing.rows[0].iteration) + 1;
      await db().query(
        `UPDATE saff_private.member_badges
         SET revoked_at = NULL, iteration = $3, earned_at = now()
         WHERE member_id = $1 AND badge_code = $2`,
        [memberId, code, iteration],
      );
      await db().query(
        `INSERT INTO saff_private.badge_notifications (member_id, badge_code, iteration) VALUES ($1, $2, $3)`,
        [memberId, code, iteration],
      );
      awarded.push(code);
    }
  }
  return awarded;
}

export async function pendingNotifications(memberId: string) {
  const result = await db().query(
    `SELECT id, badge_code, iteration, created_at FROM saff_private.badge_notifications
     WHERE member_id = $1 AND acknowledged_at IS NULL AND cancelled_at IS NULL
     ORDER BY created_at`,
    [memberId],
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    badgeCode: String(row.badge_code),
    iteration: Number(row.iteration),
    createdAt: instant(row.created_at),
  }));
}

export async function ackNotification(id: string, memberId: string): Promise<boolean> {
  const result = await db().query(
    `UPDATE saff_private.badge_notifications
     SET acknowledged_at = COALESCE(acknowledged_at, now())
     WHERE id = $1 AND member_id = $2`,
    [id, memberId],
  );
  return (result.rowCount ?? 0) > 0;
}

async function ensureOccurrence(date: string, prayer: string): Promise<string> {
  await db().query(
    `INSERT INTO saff_private.salat_occurrences (prayer_date, prayer) VALUES ($1, $2)
     ON CONFLICT (prayer_date, prayer) DO NOTHING`,
    [date, prayer],
  );
  const result = await db().query(
    `SELECT id FROM saff_private.salat_occurrences WHERE prayer_date = $1 AND prayer = $2`,
    [date, prayer],
  );
  return String(result.rows[0].id);
}

function londonDayBounds(date: string): { opens: string; closes: string } {
  return {
    opens: londonLocalToUtc(date, '00:00').toISOString(),
    closes: londonLocalToUtc(addCalendarDays(date, 1), '00:00').toISOString(),
  };
}

async function widenOpenSession(row: Record<string, unknown>) {
  const now = new Date();
  const nowIso = now.toISOString();
  if (String(row.status) === 'open' && instant(row.opens_at) <= nowIso && nowIso < instant(row.closes_at)) return row;
  if (String(row.status) !== 'open') return row;
  const updated = await db().query(
    `UPDATE saff_private.sessions
     SET opens_at = LEAST(opens_at, $2::timestamptz),
         closes_at = GREATEST(closes_at, $3::timestamptz)
     WHERE id = $1
     RETURNING id, status, opens_at, closes_at, salat_occurrence_id`,
    [row.id, new Date(now.getTime() - 60_000).toISOString(), new Date(now.getTime() + 60_000).toISOString()],
  );
  return updated.rows[0] ?? row;
}

async function ensureSession(venueId: string, occurrenceId: string, prayer: string, date: string, time: string) {
  const found = await db().query(
    `SELECT s.id, s.status, s.opens_at, s.closes_at, s.salat_occurrence_id
     FROM saff_private.sessions s
     JOIN saff_private.events e ON e.id = s.event_id
     WHERE s.salat_occurrence_id = $1 AND e.venue_id = $2 AND s.status = 'open'
     ORDER BY s.starts_at DESC
     LIMIT 1`,
    [occurrenceId, venueId],
  );
  if (found.rows[0]) return widenOpenSession(found.rows[0]);
  const bounds = londonDayBounds(date);
  const starts = londonLocalToUtc(date, time);
  const event = await db().query(
    `INSERT INTO saff_private.events (venue_id, kind, title) VALUES ($1, 'prayer', $2) RETURNING id`,
    [venueId, `${prayer} · ${date}`],
  );
  const session = await db().query(
    `INSERT INTO saff_private.sessions
      (event_id, kind, salat_occurrence_id, starts_at, ends_at, opens_at, closes_at, status)
     VALUES ($1, 'salat', $2, $3, $4, $5, $6, 'open')
     RETURNING id, status, opens_at, closes_at`,
    [event.rows[0].id, occurrenceId, starts.toISOString(), bounds.closes, bounds.opens, bounds.closes],
  );
  return session.rows[0];
}

export async function recordSalatCredits(input: {
  memberId: string;
  venueId: string;
  date: string;
  prayers: { prayer: string; time: string }[];
  checkInGroup?: string;
  sessionId?: string;
  verificationMethod?: 'self_reported' | 'presence';
}): Promise<{ inserted: Attendance[]; existing: Attendance[] }> {
  const group = input.checkInGroup ?? randomUUID();
  const inserted: Attendance[] = [];
  const existing: Attendance[] = [];
  const anchor = input.sessionId
    ? (
        await db().query(
          `SELECT id, status, opens_at, closes_at, salat_occurrence_id
           FROM saff_private.sessions WHERE id = $1`,
          [input.sessionId],
        )
      ).rows[0]
    : undefined;
  for (const prayer of input.prayers) {
    const occurrenceId = await ensureOccurrence(input.date, prayer.prayer);
    const prior = await db().query(
      `SELECT id, receipt, member_id, session_id, qiadat, cohort, salat_occurrence_id, status, checked_in_at, check_in_group
       FROM saff_private.attendance WHERE member_id = $1 AND salat_occurrence_id = $2`,
      [input.memberId, occurrenceId],
    );
    if (prior.rows[0]) {
      existing.push(mapAttendance(prior.rows[0]));
      continue;
    }
    // Membership is evaluated at the actual check-in instant (same rule as derive_attendance_identity).
    // Prayer local time is still used only for session/occurrence scheduling.
    const checkInInstant = new Date().toISOString();
    const membership = await activeMembershipAt(input.memberId, checkInInstant);
    if (!membership) throw new Error('no_membership');
    const session =
      anchor && String(anchor.salat_occurrence_id) === occurrenceId && anchor.status === 'open'
        ? await widenOpenSession(anchor)
        : await ensureSession(input.venueId, occurrenceId, prayer.prayer, input.date, prayer.time);
    if (session.status !== 'open') throw new Error('session_unavailable');
    try {
      const created = await db().query(
        `INSERT INTO saff_private.attendance
          (member_id, session_id, qiadat, salat_occurrence_id, check_in_group, verification_method)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, receipt, member_id, session_id, qiadat, cohort, salat_occurrence_id, status, checked_in_at, check_in_group`,
        [input.memberId, session.id, membership.qiadat, occurrenceId, group, input.verificationMethod ?? 'self_reported'],
      );
      inserted.push(mapAttendance(created.rows[0]));
    } catch (error) {
      const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : '';
      if (code !== '23505') throw error;
      const again = await db().query(
        `SELECT id, receipt, member_id, session_id, qiadat, cohort, salat_occurrence_id, status, checked_in_at, check_in_group
         FROM saff_private.attendance WHERE member_id = $1 AND salat_occurrence_id = $2`,
        [input.memberId, occurrenceId],
      );
      if (again.rows[0]) existing.push(mapAttendance(again.rows[0]));
    }
  }
  return { inserted, existing };
}

export async function upsertActivityAttendance(memberId: string, sessionId: string): Promise<{ inserted: boolean }> {
  const session = await db().query(
    `SELECT id, status, opens_at, closes_at, starts_at FROM saff_private.sessions WHERE id = $1`,
    [sessionId],
  );
  const row = session.rows[0];
  const nowIso = new Date().toISOString();
  if (!row || row.status !== 'open' || instant(row.opens_at) > nowIso || nowIso >= instant(row.closes_at)) {
    throw new Error('session_unavailable');
  }
  const membership = await activeMembershipAt(memberId, nowIso);
  if (!membership) throw new Error('no_membership');
  const created = await db().query(
    `INSERT INTO saff_private.attendance (member_id, session_id, qiadat, check_in_group)
     VALUES ($1, $2, $3, $2)
     ON CONFLICT (member_id, session_id) DO NOTHING
     RETURNING id`,
    [memberId, sessionId, membership.qiadat],
  );
  return { inserted: (created.rowCount ?? 0) > 0 };
}

export async function sessionBundle(sessionId: string) {
  const result = await db().query(
    `SELECT s.id, s.event_id, s.kind, s.salat_occurrence_id, s.starts_at, s.ends_at, s.opens_at, s.closes_at, s.status,
            e.venue_id, e.kind AS event_kind, e.title, v.slug, v.label, v.active,
            o.prayer_date, o.prayer
     FROM saff_private.sessions s
     JOIN saff_private.events e ON e.id = s.event_id
     JOIN saff_private.venues v ON v.id = e.venue_id
     LEFT JOIN saff_private.salat_occurrences o ON o.id = s.salat_occurrence_id
     WHERE s.id = $1`,
    [sessionId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    session: {
      id: String(row.id),
      eventId: String(row.event_id),
      kind: row.kind as 'salat' | 'activity' | 'qa',
      salatOccurrenceId: row.salat_occurrence_id ? String(row.salat_occurrence_id) : null,
      startsAt: instant(row.starts_at),
      endsAt: instant(row.ends_at),
      opensAt: instant(row.opens_at),
      closesAt: instant(row.closes_at),
      status: row.status as 'draft' | 'open' | 'closed' | 'cancelled',
    },
    event: {
      id: String(row.event_id),
      venueId: String(row.venue_id),
      kind: row.event_kind as 'prayer' | 'sej' | 'tarbiyyat',
      title: String(row.title),
    },
    venue: {
      ...UNLISTED_VENUE,
      id: String(row.venue_id),
      slug: String(row.slug),
      label: String(row.label),
      active: Boolean(row.active),
    },
    occurrence: row.prayer
      ? { id: String(row.salat_occurrence_id), prayerDate: dateText(row.prayer_date), prayer: String(row.prayer) }
      : null,
  };
}

export async function listSessionRows() {
  const result = await db().query(
    `SELECT s.id, s.kind, s.status, s.opens_at, s.closes_at, e.title, v.label AS venue_label, v.slug AS venue_slug,
            o.prayer, o.prayer_date
     FROM saff_private.sessions s
     JOIN saff_private.events e ON e.id = s.event_id
     JOIN saff_private.venues v ON v.id = e.venue_id
     LEFT JOIN saff_private.salat_occurrences o ON o.id = s.salat_occurrence_id
     ORDER BY s.starts_at DESC`,
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    title: String(row.title),
    venueLabel: String(row.venue_label),
    venueSlug: String(row.venue_slug),
    kind: String(row.kind),
    prayer: row.prayer ? String(row.prayer) : null,
    prayerDate: row.prayer_date ? dateText(row.prayer_date) : null,
    status: String(row.status),
    opensAt: instant(row.opens_at),
    closesAt: instant(row.closes_at),
  }));
}

export async function insertEventSession(input: {
  venueId: string;
  eventKind: string;
  title: string;
  sessionKind: string;
  prayer?: string;
  startsAt: Date;
  endsAt: Date;
  opensAt: Date;
  closesAt: Date;
  prayerDate?: string;
}) {
  return withTransaction(async () => {
    const event = await db().query(
      `INSERT INTO saff_private.events (venue_id, kind, title) VALUES ($1, $2, $3) RETURNING id`,
      [input.venueId, input.eventKind, input.title],
    );
    let occurrenceId: string | null = null;
    if (input.sessionKind === 'salat') {
      if (!input.prayer || !input.prayerDate) throw new Error('prayer_required');
      occurrenceId = await ensureOccurrence(input.prayerDate, input.prayer);
    }
    const session = await db().query(
      `INSERT INTO saff_private.sessions
        (event_id, kind, salat_occurrence_id, starts_at, ends_at, opens_at, closes_at, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
       RETURNING id`,
      [
        event.rows[0].id,
        input.sessionKind,
        occurrenceId,
        input.startsAt.toISOString(),
        input.endsAt.toISOString(),
        input.opensAt.toISOString(),
        input.closesAt.toISOString(),
      ],
    );
    return { eventId: String(event.rows[0].id), sessionId: String(session.rows[0].id) };
  });
}

export async function setSessionStatus(sessionId: string, status: 'open' | 'closed' | 'cancelled'): Promise<boolean> {
  const result = await db().query(`UPDATE saff_private.sessions SET status = $2 WHERE id = $1`, [sessionId, status]);
  return (result.rowCount ?? 0) > 0;
}

export async function correctByReceipt(receipt: string, reinstate: boolean): Promise<{ memberId: string; id: string } | null> {
  return withTransaction(async () => {
    const result = await db().query(
      `UPDATE saff_private.attendance SET status = $2 WHERE receipt = $1
       RETURNING id, member_id`,
      [receipt, reinstate ? 'present' : 'void'],
    );
    const row = result.rows[0];
    if (!row) return null;
    return { id: String(row.id), memberId: String(row.member_id) };
  });
}

export async function revokeUnqualifiedBadges(memberId: string, qualified: string[]): Promise<void> {
  await db().query(
    `UPDATE saff_private.member_badges
     SET revoked_at = now()
     WHERE member_id = $1 AND revoked_at IS NULL AND NOT (badge_code = ANY($2::text[]))`,
    [memberId, qualified],
  );
  await db().query(
    `UPDATE saff_private.badge_notifications n
     SET cancelled_at = now()
     FROM saff_private.member_badges b
     WHERE n.member_id = b.member_id AND n.badge_code = b.badge_code AND n.iteration = b.iteration
       AND b.member_id = $1 AND b.revoked_at IS NOT NULL AND n.cancelled_at IS NULL`,
    [memberId],
  );
}

export async function audit(action: string, actorId: string | null, objectRef: string | null, reasonCode: string | null) {
  const actor = actorId && /^[0-9a-f-]{36}$/i.test(actorId) ? actorId : null;
  const object = objectRef && /^[0-9a-f-]{36}$/i.test(objectRef) ? objectRef : null;
  await db().query(
    `INSERT INTO saff_private.audit_events (actor_id, action, reason_code, object_ref) VALUES ($1, $2, $3, $4)`,
    [actor, action, reasonCode, object],
  );
}

export async function staffRole(userId: string): Promise<{ role: 'regional' | 'operator' | 'local' | 'organiser'; qiadatScope: string | null } | null> {
  const result = await db().query(
    `SELECT role, qiadat_scope FROM saff_private.staff_roles WHERE user_id = $1`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { role: row.role, qiadatScope: row.qiadat_scope ? String(row.qiadat_scope) : null };
}

function mapRun(row: Record<string, unknown>): RosterSyncRun {
  const notes = Array.isArray(row.error_notes) ? (row.error_notes as { row: number; reason: string }[]) : undefined;
  return {
    id: String(row.id),
    startedAt: instant(row.started_at),
    finishedAt: row.finished_at ? instant(row.finished_at) : null,
    status: row.status as RosterSyncRun['status'],
    rowCount: row.row_count == null ? null : Number(row.row_count),
    added: row.added == null ? null : Number(row.added),
    transferred: row.transferred == null ? null : Number(row.transferred),
    deactivated: row.deactivated == null ? null : Number(row.deactivated),
    errorCount: row.error_count == null ? null : Number(row.error_count),
    errors: notes,
    snapshotHash: row.snapshot_hash ? String(row.snapshot_hash) : undefined,
    requiresApproval: Boolean(row.requires_approval),
  };
}

const RUN_COLUMNS = `id, started_at, finished_at, status, row_count, added, transferred, deactivated, error_count, error_notes, snapshot_hash, requires_approval`;

export async function latestRosterRun(): Promise<RosterSyncRun | undefined> {
  const result = await db().query(
    `SELECT ${RUN_COLUMNS} FROM saff_private.roster_sync_runs ORDER BY started_at DESC LIMIT 1`,
  );
  return result.rows[0] ? mapRun(result.rows[0]) : undefined;
}

export async function latestAppliedRosterRun(): Promise<RosterSyncRun | undefined> {
  const result = await db().query(
    `SELECT ${RUN_COLUMNS} FROM saff_private.roster_sync_runs WHERE status = 'applied' ORDER BY started_at DESC LIMIT 1`,
  );
  return result.rows[0] ? mapRun(result.rows[0]) : undefined;
}

export async function insertFailedRun(reason: string, errors?: { row: number; reason: string }[]): Promise<RosterSyncRun> {
  const result = await db().query(
    `INSERT INTO saff_private.roster_sync_runs
      (finished_at, status, error_count, error_notes)
     VALUES (now(), 'failed', $1, $2::jsonb)
     RETURNING ${RUN_COLUMNS}`,
    [errors?.length ?? 1, JSON.stringify(errors ?? [{ row: 0, reason }])],
  );
  return mapRun(result.rows[0]);
}

export async function activeRoster(): Promise<{ digest: string; qiadat: string }[]> {
  const result = await db().query(
    `SELECT encode(m.aims_digest, 'hex') AS digest, ms.qiadat
     FROM saff_private.members m
     JOIN saff_private.memberships ms ON ms.member_id = m.id AND ms.effective_to IS NULL`,
  );
  return result.rows.map((row) => ({ digest: String(row.digest), qiadat: String(row.qiadat) }));
}

export async function stageRosterReview(input: {
  records: RosterRecord[];
  hash: string;
  added: number;
  transferred: number;
  deactivated: number;
  requiresApproval: boolean;
}): Promise<RosterSyncRun> {
  return withTransaction(async () => {
    const run = await db().query(
      `INSERT INTO saff_private.roster_sync_runs
        (finished_at, status, row_count, added, transferred, deactivated, error_count, snapshot_hash, requires_approval)
       VALUES (now(), 'review', $1, $2, $3, $4, 0, $5, $6)
       RETURNING ${RUN_COLUMNS}`,
      [input.records.length, input.added, input.transferred, input.deactivated, input.hash, input.requiresApproval],
    );
    for (const record of input.records) {
      await db().query(
        `INSERT INTO saff_private.roster_sync_stage (run_id, aims_digest, key_version, qiadat)
         VALUES ($1, decode($2, 'hex'), $3, $4)`,
        [run.rows[0].id, record.digest, record.version, record.qiadat],
      );
    }
    return mapRun(run.rows[0]);
  });
}

export async function applyStagedRoster(input: {
  runId: string;
  approve: boolean;
  actorId: string | null;
  region: string;
  version: number;
}): Promise<RosterSyncRun> {
  return withTransaction(async () => {
    await db().query(`SELECT pg_advisory_xact_lock(hashtext('saff-roster'))`);
    const staged = await db().query(
      `SELECT ${RUN_COLUMNS}, finished_at FROM saff_private.roster_sync_runs WHERE id = $1 AND status = 'review'`,
      [input.runId],
    );
    const run = staged.rows[0];
    if (!run) return insertFailedRun('Reviewed snapshot was not found');
    if (Date.now() - Date.parse(instant(run.finished_at)) > 24 * 60 * 60 * 1000) {
      return insertFailedRun('Reviewed snapshot expired');
    }
    if (run.requires_approval && !input.approve) return insertFailedRun('This snapshot needs explicit approval');
    const rows = await db().query(
      `SELECT encode(aims_digest, 'hex') AS digest, key_version, qiadat
       FROM saff_private.roster_sync_stage WHERE run_id = $1`,
      [input.runId],
    );
    const records: RosterRecord[] = rows.rows.map((row) => ({
      digest: String(row.digest),
      qiadat: String(row.qiadat),
      version: Number(row.key_version),
    }));
    const hash = rosterSnapshotHash(records, input.region, input.version);
    if (hash !== run.snapshot_hash) return insertFailedRun('Reviewed snapshot no longer matches');
    const applied = await latestAppliedRosterRun();
    if (applied?.snapshotHash === hash) {
      const same = await db().query(
        `INSERT INTO saff_private.roster_sync_runs
          (finished_at, status, row_count, added, transferred, deactivated, error_count, snapshot_hash, requires_approval, base_run_id)
         VALUES (now(), 'applied', $1, 0, 0, 0, 0, $2, false, $3)
         RETURNING ${RUN_COLUMNS}`,
        [records.length, hash, input.runId],
      );
      return mapRun(same.rows[0]);
    }
    let added = 0;
    let transferred = 0;
    let deactivated = 0;
    const seen: string[] = [];
    for (const record of records) {
      seen.push(record.digest);
      const member = await db().query(
        `INSERT INTO saff_private.members (aims_digest, key_version) VALUES (decode($1, 'hex'), $2)
         ON CONFLICT (key_version, aims_digest) DO NOTHING
         RETURNING id`,
        [record.digest, record.version],
      );
      let memberId = member.rows[0] ? String(member.rows[0].id) : '';
      if (!memberId) {
        const existing = await db().query(
          `SELECT id FROM saff_private.members WHERE aims_digest = decode($1, 'hex') AND key_version = $2`,
          [record.digest, record.version],
        );
        memberId = String(existing.rows[0].id);
      } else {
        await db().query(
          `INSERT INTO saff_private.member_preferences (member_id) VALUES ($1) ON CONFLICT DO NOTHING`,
          [memberId],
        );
      }
      const current = await db().query(
        `SELECT id, qiadat FROM saff_private.memberships WHERE member_id = $1 AND effective_to IS NULL`,
        [memberId],
      );
      if (!current.rows[0]) {
        await db().query(
          `INSERT INTO saff_private.memberships (member_id, qiadat, effective_from) VALUES ($1, $2, now())`,
          [memberId, record.qiadat],
        );
        added += 1;
      } else if (current.rows[0].qiadat !== record.qiadat) {
        await db().query(`UPDATE saff_private.memberships SET effective_to = now() WHERE id = $1`, [current.rows[0].id]);
        await db().query(
          `INSERT INTO saff_private.memberships (member_id, qiadat, effective_from) VALUES ($1, $2, now())`,
          [memberId, record.qiadat],
        );
        transferred += 1;
      }
    }
    const closed = await db().query(
      `UPDATE saff_private.memberships ms
       SET effective_to = now()
       FROM saff_private.members m
       WHERE ms.member_id = m.id AND ms.effective_to IS NULL
         AND encode(m.aims_digest, 'hex') <> ALL($1::text[])
       RETURNING ms.id`,
      [seen],
    );
    deactivated = closed.rowCount ?? 0;
    const saved = await db().query(
      `INSERT INTO saff_private.roster_sync_runs
        (finished_at, status, row_count, added, transferred, deactivated, error_count, snapshot_hash, requires_approval, base_run_id)
       VALUES (now(), 'applied', $1, $2, $3, $4, 0, $5, false, $6)
       RETURNING ${RUN_COLUMNS}`,
      [records.length, added, transferred, deactivated, hash, input.runId],
    );
    await audit('roster.sync.applied', input.actorId, String(saved.rows[0].id), null);
    return mapRun(saved.rows[0]);
  });
}

export async function findExactRelease(period: string, start: string, end: string, prayer: string): Promise<Release | undefined> {
  const result = await db().query(
    `SELECT id, period, start_date, end_date, prayer_filter, as_of, definition_version, revision, approved_at
     FROM saff_release.releases
     WHERE period = $1 AND start_date = $2 AND end_date = $3 AND prayer_filter = $4
       AND definition_version = 2
     ORDER BY revision DESC, approved_at DESC LIMIT 1`,
    [period, start, end, prayer],
  );
  const row = result.rows[0];
  if (!row) return undefined;
  return {
    id: String(row.id),
    period: row.period,
    startDate: dateText(row.start_date),
    endDate: dateText(row.end_date),
    prayerFilter: row.prayer_filter,
    asOf: instant(row.as_of),
    definitionVersion: Number(row.definition_version),
    revision: Number(row.revision),
    approvedAt: instant(row.approved_at),
  };
}

export async function releaseRows(releaseId: string): Promise<ReleaseRow[]> {
  const result = await db().query(
    `SELECT release_id, qiadat, suppressed, eligible, participants, credits, rate, rank
     FROM saff_release.rows WHERE release_id = $1`,
    [releaseId],
  );
  return result.rows.map((row) => ({
    releaseId: String(row.release_id),
    qiadat: String(row.qiadat),
    suppressed: Boolean(row.suppressed),
    eligible: row.eligible == null ? null : Number(row.eligible),
    participants: row.participants == null ? null : Number(row.participants),
    credits: row.credits == null ? null : Number(row.credits),
    rate: row.rate == null ? null : Number(row.rate),
    rank: row.rank == null ? null : Number(row.rank),
  }));
}

export async function reportSource() {
  // Definition v2: registered opt-in Saff profiles only (not AIMS roster denominators).
  const memberships = await db().query(
    `SELECT ms.member_id, ms.qiadat, ms.effective_from, ms.effective_to, m.cohort
     FROM saff_private.memberships ms
     JOIN saff_private.members m ON m.id = ms.member_id
     WHERE m.registration_source = 'self_registered'
       AND m.registration_disabled_at IS NULL`,
  );
  const credits = await db().query(
    `SELECT a.member_id, a.qiadat, a.cohort, a.status, o.prayer_date, o.prayer, a.salat_occurrence_id
     FROM saff_private.attendance a
     JOIN saff_private.salat_occurrences o ON o.id = a.salat_occurrence_id
     JOIN saff_private.members m ON m.id = a.member_id
     WHERE a.status = 'present'
       AND m.registration_source = 'self_registered'
       AND m.registration_disabled_at IS NULL`,
  );
  return {
    memberships: memberships.rows.map((row) => ({
      memberId: String(row.member_id),
      qiadat: String(row.qiadat),
      effectiveFrom: instant(row.effective_from),
      effectiveTo: row.effective_to ? instant(row.effective_to) : null,
      cohort: row.cohort == null ? null : String(row.cohort),
    })),
    attendance: credits.rows.map((row) => ({
      memberId: String(row.member_id),
      qiadat: String(row.qiadat),
      cohort: row.cohort == null ? null : String(row.cohort),
      status: 'present' as const,
      salatOccurrenceId: String(row.salat_occurrence_id),
      prayerDate: dateText(row.prayer_date),
      prayer: String(row.prayer),
    })),
  };
}

export async function saveRelease(release: Release, rows: ReleaseRow[]): Promise<void> {
  await withTransaction(async () => {
    await db().query(
      `INSERT INTO saff_release.releases
        (id, period, start_date, end_date, prayer_filter, as_of, definition_version, revision, approved_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        release.id,
        release.period,
        release.startDate,
        release.endDate,
        release.prayerFilter,
        release.asOf,
        release.definitionVersion,
        release.revision,
        release.approvedAt,
      ],
    );
    for (const row of rows) {
      await db().query(
        `INSERT INTO saff_release.rows
          (release_id, qiadat, suppressed, eligible, participants, credits, rate, rank)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [row.releaseId, row.qiadat, row.suppressed, row.eligible, row.participants, row.credits, row.rate, row.rank],
      );
    }
  });
}
