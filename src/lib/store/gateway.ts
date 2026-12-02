import 'server-only';
import { randomUUID } from 'node:crypto';
import { isSyntheticMode } from '../config';
import type { PrayerSlot } from '../timetable';
import type { RosterRecord } from '../roster';
import * as memory from './memory';
import * as sql from './sql';
import { UNLISTED_VENUE, type Release, type ReleaseRow, type RosterSyncRun, type Venue } from './types';
import type { VenueWrite } from './sql';

function syntheticOnly<T>(value: T): T {
  if (!isSyntheticMode()) throw new Error('Memory store is disabled when SAFF_DATA_MODE=postgres');
  return value;
}

export async function withTransaction<T>(work: () => Promise<T>): Promise<T> {
  if (!isSyntheticMode()) return sql.withTransaction(work);
  return work();
}

export async function withMemberTransaction<T>(memberId: string, work: () => Promise<T>): Promise<T> {
  if (!isSyntheticMode()) return sql.withMemberTransaction(memberId, work);
  const store = memory.getStore();
  if (store.locks.has(memberId)) throw new Error('lock_busy');
  store.locks.add(memberId);
  try {
    return await work();
  } finally {
    store.locks.delete(memberId);
  }
}

export const findMemberByDigest = (digest: string, version: number) =>
  isSyntheticMode()
    ? Promise.resolve(memory.findMemberByDigest(digest, version))
    : sql.findMemberByDigest(digest, version);

export const activeMembershipAt = (memberId: string, atIso: string) =>
  isSyntheticMode()
    ? Promise.resolve(memory.activeMembershipAt(memberId, atIso))
    : sql.activeMembershipAt(memberId, atIso);

export async function createSaffProfile(input: Parameters<typeof sql.createSaffProfile>[0]) {
  if (!isSyntheticMode()) return sql.createSaffProfile(input);
  return memory.createSaffProfile(input);
}

export async function getSaffProfile(memberId: string, atIso?: string) {
  if (!isSyntheticMode()) return sql.getSaffProfile(memberId, atIso);
  return memory.getSaffProfile(memberId, atIso);
}

export async function recoverSaffProfile(input: Parameters<typeof sql.recoverSaffProfile>[0]) {
  if (!isSyntheticMode()) return sql.recoverSaffProfile(input);
  return memory.recoverSaffProfile(input);
}

export async function rotateRecoveryCode(input: Parameters<typeof sql.rotateRecoveryCode>[0]) {
  if (!isSyntheticMode()) return sql.rotateRecoveryCode(input);
  return memory.rotateRecoveryCode(input);
}

export async function changeQiadatMembership(memberId: string, newQiadat: string) {
  if (!isSyntheticMode()) return sql.changeQiadatMembership(memberId, newQiadat);
  return memory.changeQiadatMembership(memberId, newQiadat);
}

export const getVenueBySlug = (slug: string) =>
  isSyntheticMode() ? Promise.resolve(memory.getVenueBySlug(slug)) : sql.getVenueBySlug(slug);

export async function getVenueAnySlug(slug: string) {
  if (isSyntheticMode()) return memory.getStore().venues.find((venue) => venue.slug === slug);
  return sql.getVenueAnySlug(slug);
}

export async function getVenueById(id: string) {
  if (isSyntheticMode()) return memory.getStore().venues.find((venue) => venue.id === id);
  return sql.getVenueById(id);
}

export async function listVenues() {
  if (isSyntheticMode()) return memory.getStore().venues.map((venue) => ({ ...venue }));
  return sql.listVenues();
}

export async function listOpenVenues() {
  const venues = await listVenues();
  return venues.filter((venue) => venue.active && venue.verificationStatus === 'verified');
}

export async function insertVenueRecord(input: VenueWrite) {
  if (!isSyntheticMode()) return sql.insertVenueRecord(input);
  const store = syntheticOnly(memory.getStore());
  if (store.venues.some((venue) => venue.slug === input.slug)) throw new Error('slug_taken');
  const venue: Venue = {
    ...UNLISTED_VENUE,
    id: randomUUID(),
    slug: input.slug,
    label: input.label,
    active: input.active,
    addressLine1: input.addressLine1,
    addressLine2: input.addressLine2,
    city: input.city,
    postcode: input.postcode,
    countryCode: input.countryCode,
    venueType: input.venueType,
    qiadatScope: input.qiadatScope,
    latitude: input.latitude,
    longitude: input.longitude,
    coordinateSource: input.latitude == null ? null : input.coordinateSource,
    verificationStatus: input.verificationStatus,
    timezone: input.timezone,
    updatedAt: new Date().toISOString(),
  };
  store.venues.push(venue);
  return venue;
}

export async function updateVenueRecord(id: string, input: VenueWrite) {
  if (!isSyntheticMode()) return sql.updateVenueRecord(id, input);
  const venue = memory.getStore().venues.find((item) => item.id === id);
  if (!venue) return undefined;
  if (memory.getStore().venues.some((item) => item.slug === input.slug && item.id !== id)) throw new Error('slug_taken');
  Object.assign(venue, {
    slug: input.slug,
    label: input.label,
    active: input.active,
    addressLine1: input.addressLine1,
    addressLine2: input.addressLine2,
    city: input.city,
    postcode: input.postcode,
    countryCode: input.countryCode,
    venueType: input.venueType,
    qiadatScope: input.qiadatScope,
    latitude: input.latitude,
    longitude: input.longitude,
    coordinateSource: input.latitude == null ? null : input.coordinateSource,
    verificationStatus: input.verificationStatus,
    timezone: input.timezone,
    updatedAt: new Date().toISOString(),
  });
  return venue;
}

export async function archiveVenue(id: string, staffId: string | null) {
  if (!isSyntheticMode()) return sql.archiveVenue(id, staffId);
  const venue = memory.getStore().venues.find((item) => item.id === id);
  if (!venue) return undefined;
  venue.active = false;
  venue.updatedAt = new Date().toISOString();
  return venue;
}

export async function insertVenue(slug: string, label: string, slots: Omit<PrayerSlot, 'id'>[]) {
  if (!isSyntheticMode()) return sql.insertVenue(slug, label, slots);
  const store = syntheticOnly(memory.getStore());
  if (store.venues.some((venue) => venue.slug === slug)) throw new Error('slug_taken');
  const venue: Venue = { ...UNLISTED_VENUE, id: randomUUID(), slug, label, active: true };
  store.venues.push(venue);
  for (const slot of slots) store.prayerSlots.push({ ...slot, id: randomUUID() });
  return venue;
}

export async function listSlots(venueId?: string) {
  if (!isSyntheticMode()) return sql.listSlots(venueId);
  return memory.getStore().prayerSlots.filter((slot) => !venueId || slot.venueId === venueId);
}

export async function saveSlot(slot: PrayerSlot) {
  if (!isSyntheticMode()) return sql.saveSlot(slot);
  const store = memory.getStore();
  const existing = store.prayerSlots.find((item) => item.id === slot.id);
  if (existing) Object.assign(existing, slot);
  else store.prayerSlots.push(slot);
}

export async function deleteSlot(id: string) {
  if (!isSyntheticMode()) return sql.deleteSlot(id);
  const store = memory.getStore();
  const index = store.prayerSlots.findIndex((slot) => slot.id === id);
  if (index < 0) return false;
  store.prayerSlots.splice(index, 1);
  return true;
}

export async function venueExists(id: string) {
  if (isSyntheticMode()) return memory.getStore().venues.some((venue) => venue.id === id);
  return Boolean(await sql.getVenueById(id));
}

export const findDevice = (hashHex: string) =>
  isSyntheticMode() ? Promise.resolve(memory.findDeviceByTokenHash(hashHex)) : sql.findDevice(hashHex);

export async function touchDevice(id: string, seenAt: string) {
  if (!isSyntheticMode()) return sql.touchDevice(id);
  const device = memory.getStore().devices.find((item) => item.id === id);
  if (device) device.lastSeenAt = seenAt;
}

export async function createDevice(memberId: string, tokenHashHex: string, expiresAt: Date) {
  if (!isSyntheticMode()) return sql.createDevice(memberId, tokenHashHex, expiresAt);
  memory.createDevice(memberId, tokenHashHex, expiresAt);
}

export async function revokeDevice(hashHex: string) {
  if (!isSyntheticMode()) return sql.revokeDevice(hashHex);
  const device = memory.findDeviceByTokenHash(hashHex);
  if (device) device.revokedAt = new Date().toISOString();
}

export async function createEnrolment(memberId: string, tokenHashHex: string, issuedBy: string) {
  if (!isSyntheticMode()) return sql.createEnrolment(memberId, tokenHashHex, issuedBy);
  memory.createEnrolmentToken(memberId, tokenHashHex, issuedBy);
}

export const redeemEnrolment = (tokenHashHex: string) =>
  isSyntheticMode()
    ? Promise.resolve(memory.redeemEnrolmentToken(tokenHashHex))
    : sql.redeemEnrolment(tokenHashHex);

export async function getPreferences(memberId: string) {
  if (!isSyntheticMode()) return sql.getPreferences(memberId);
  return memory.getPreferences(memberId);
}

export async function setCelebrations(memberId: string, enabled: boolean) {
  if (!isSyntheticMode()) return sql.setCelebrations(memberId, enabled);
  memory.getPreferences(memberId).celebrationsEnabled = enabled;
}

export async function listFacts(memberId: string) {
  if (!isSyntheticMode()) return sql.listFacts(memberId);
  return memory.listAttendanceFacts(memberId);
}

export async function listBadges(memberId: string) {
  if (!isSyntheticMode()) return sql.listBadges(memberId);
  return memory.getStore().badges.filter((badge) => badge.memberId === memberId);
}

export async function awardBadges(memberId: string, codes: string[]) {
  if (!isSyntheticMode()) return sql.awardBadges(memberId, codes);
  return memory.awardBadges(memberId, codes);
}

export async function pendingNotifications(memberId: string) {
  if (!isSyntheticMode()) return sql.pendingNotifications(memberId);
  return memory
    .getStore()
    .notifications.filter((note) => note.memberId === memberId && !note.acknowledgedAt && !note.cancelledAt)
    .map((note) => ({
      id: note.id,
      badgeCode: note.badgeCode,
      iteration: note.iteration,
      createdAt: note.createdAt,
    }));
}

export async function ackNotification(id: string, memberId: string) {
  if (!isSyntheticMode()) return sql.ackNotification(id, memberId);
  const note = memory.getStore().notifications.find((item) => item.id === id && item.memberId === memberId);
  if (!note) return false;
  if (!note.acknowledgedAt) note.acknowledgedAt = new Date().toISOString();
  return true;
}

export async function recordSalatCredits(input: {
  memberId: string;
  venueId: string;
  date: string;
  prayers: { prayer: 'fajr' | 'zuhr' | 'asr' | 'maghrib' | 'isha'; time: string }[];
  sessionId?: string;
  verificationMethod?: 'self_reported' | 'presence';
}) {
  if (!isSyntheticMode()) return sql.recordSalatCredits(input);
  return memory.recordSalatCredits(input);
}

export async function upsertActivityAttendance(memberId: string, sessionId: string) {
  if (!isSyntheticMode()) return sql.upsertActivityAttendance(memberId, sessionId);
  const saved = memory.upsertAttendance({
    memberId,
    sessionId,
    qiadat: '',
    cohort: null,
    salatOccurrenceId: null,
    checkInGroup: sessionId,
  });
  return { inserted: saved.inserted };
}

export const sessionBundle = (sessionId: string) => {
  if (!isSyntheticMode()) return sql.sessionBundle(sessionId);
  const store = memory.getStore();
  const session = store.sessions.find((item) => item.id === sessionId);
  if (!session) return Promise.resolve(null);
  const event = store.events.find((item) => item.id === session.eventId);
  const venue = event ? store.venues.find((item) => item.id === event.venueId) : undefined;
  const occurrence = session.salatOccurrenceId
    ? store.salatOccurrences.find((item) => item.id === session.salatOccurrenceId)
    : undefined;
  if (!event || !venue) return Promise.resolve(null);
  return Promise.resolve({ session, event, venue, occurrence: occurrence ?? null });
};

export async function listSessionRows() {
  if (!isSyntheticMode()) return sql.listSessionRows();
  return memory.getStore().sessions.map((session) => {
    const event = memory.getStore().events.find((item) => item.id === session.eventId);
    const venue = event ? memory.getStore().venues.find((item) => item.id === event.venueId) : undefined;
    const occurrence = session.salatOccurrenceId
      ? memory.getStore().salatOccurrences.find((item) => item.id === session.salatOccurrenceId)
      : undefined;
    return {
      id: session.id,
      title: event?.title ?? '',
      venueLabel: venue?.label ?? '',
      venueSlug: venue?.slug ?? '',
      kind: session.kind,
      prayer: occurrence?.prayer ?? null,
      prayerDate: occurrence?.prayerDate ?? null,
      status: session.status,
      opensAt: session.opensAt,
      closesAt: session.closesAt,
    };
  });
}

export async function insertEventSession(input: Parameters<typeof sql.insertEventSession>[0]) {
  if (!isSyntheticMode()) return sql.insertEventSession(input);
  const store = memory.getStore();
  const event = { id: randomUUID(), venueId: input.venueId, kind: input.eventKind as 'prayer' | 'sej' | 'tarbiyyat', title: input.title };
  store.events.push(event);
  let salatOccurrenceId: string | null = null;
  if (input.sessionKind === 'salat' && input.prayer && input.prayerDate) {
    let occurrence = store.salatOccurrences.find((item) => item.prayerDate === input.prayerDate && item.prayer === input.prayer);
    if (!occurrence) {
      occurrence = { id: randomUUID(), prayerDate: input.prayerDate, prayer: input.prayer as 'fajr' | 'zuhr' | 'asr' | 'maghrib' | 'isha' };
      store.salatOccurrences.push(occurrence);
    }
    salatOccurrenceId = occurrence.id;
  }
  const session = {
    id: randomUUID(),
    eventId: event.id,
    kind: input.sessionKind as 'salat' | 'activity' | 'qa',
    salatOccurrenceId,
    startsAt: input.startsAt.toISOString(),
    endsAt: input.endsAt.toISOString(),
    opensAt: input.opensAt.toISOString(),
    closesAt: input.closesAt.toISOString(),
    status: 'draft' as const,
  };
  store.sessions.push(session);
  return { eventId: event.id, sessionId: session.id };
}

export async function setSessionStatus(sessionId: string, status: 'open' | 'closed' | 'cancelled') {
  if (!isSyntheticMode()) return sql.setSessionStatus(sessionId, status);
  const session = memory.getStore().sessions.find((item) => item.id === sessionId);
  if (!session) return false;
  session.status = status;
  return true;
}

export async function correctByReceipt(receipt: string, reinstate: boolean) {
  if (!isSyntheticMode()) return sql.correctByReceipt(receipt, reinstate);
  const row = memory.getStore().attendance.find((item) => item.receipt === receipt);
  if (!row) return null;
  row.status = reinstate ? 'present' : 'void';
  return { memberId: row.memberId, id: row.id };
}

export async function revokeUnqualifiedBadges(memberId: string, qualified: string[]) {
  if (!isSyntheticMode()) return sql.revokeUnqualifiedBadges(memberId, qualified);
  const allowed = new Set(qualified);
  const now = new Date().toISOString();
  for (const badge of memory.getStore().badges.filter((item) => item.memberId === memberId)) {
    if (!allowed.has(badge.badgeCode) && !badge.revokedAt) {
      badge.revokedAt = now;
      for (const note of memory.getStore().notifications.filter((item) => item.memberId === memberId && item.badgeCode === badge.badgeCode && !item.cancelledAt)) {
        note.cancelledAt = now;
      }
    }
  }
}

export async function audit(action: string, actorId: string | null, objectRef: string | null, reasonCode: string | null = null) {
  if (!isSyntheticMode()) return sql.audit(action, actorId, objectRef, reasonCode);
  memory.audit(action, actorId, objectRef, reasonCode);
}

export async function staffRole(userId: string) {
  if (isSyntheticMode()) return null;
  return sql.staffRole(userId);
}

export async function activeRoster() {
  if (!isSyntheticMode()) return sql.activeRoster();
  return memory.getStore().members.flatMap((member) => {
    if (!member.aimsDigestHex) return [];
    const membership = memory.getStore().memberships.find((item) => item.memberId === member.id && item.effectiveTo === null);
    return membership ? [{ digest: member.aimsDigestHex, qiadat: membership.qiadat }] : [];
  });
}

export async function latestRosterRun() {
  if (!isSyntheticMode()) return sql.latestRosterRun();
  return memory.latestRosterSync();
}

export async function latestAppliedRosterRun() {
  if (!isSyntheticMode()) return sql.latestAppliedRosterRun();
  return memory.getStore().rosterSyncRuns.find((run) => run.status === 'applied');
}

export async function insertFailedRun(reason: string, errors?: { row: number; reason: string }[]) {
  if (!isSyntheticMode()) return sql.insertFailedRun(reason, errors);
  const run: RosterSyncRun = {
    id: randomUUID(),
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    status: 'failed',
    rowCount: null,
    added: null,
    transferred: null,
    deactivated: null,
    errorCount: errors?.length ?? 1,
    errors: errors ?? [{ row: 0, reason }],
  };
  memory.pushRosterSync(run);
  return run;
}

export async function stageRosterReview(input: {
  records: RosterRecord[];
  hash: string;
  added: number;
  transferred: number;
  deactivated: number;
  requiresApproval: boolean;
}) {
  if (!isSyntheticMode()) return sql.stageRosterReview(input);
  const run: RosterSyncRun = {
    id: randomUUID(),
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    status: 'review',
    rowCount: input.records.length,
    added: input.added,
    transferred: input.transferred,
    deactivated: input.deactivated,
    errorCount: 0,
    snapshotHash: input.hash,
    requiresApproval: input.requiresApproval,
    records: input.records,
  };
  memory.pushRosterSync(run);
  return run;
}

export async function applyStagedRoster(input: {
  runId: string;
  approve: boolean;
  actorId: string | null;
  region: string;
  version: number;
}) {
  if (!isSyntheticMode()) return sql.applyStagedRoster(input);
  const staged = memory.getStore().rosterSyncRuns.find((run) => run.id === input.runId && run.status === 'review');
  if (!staged?.records || !staged.snapshotHash || !staged.finishedAt) return insertFailedRun('Reviewed snapshot was not found');
  if (Date.now() - Date.parse(staged.finishedAt) > 24 * 60 * 60 * 1000) return insertFailedRun('Reviewed snapshot expired');
  if (staged.requiresApproval && !input.approve) return insertFailedRun('This snapshot needs explicit approval');
  const { rosterSnapshotHash } = await import('../roster-plan');
  const hash = rosterSnapshotHash(staged.records, input.region, input.version);
  if (hash !== staged.snapshotHash) return insertFailedRun('Reviewed snapshot no longer matches');
  const applied = memory.getStore().rosterSyncRuns.find((run) => run.status === 'applied');
  if (applied?.snapshotHash === hash) {
    const run: RosterSyncRun = {
      id: randomUUID(),
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      status: 'applied',
      rowCount: staged.records.length,
      added: 0,
      transferred: 0,
      deactivated: 0,
      errorCount: 0,
      snapshotHash: hash,
      requiresApproval: false,
    };
    memory.pushRosterSync(run);
    return run;
  }
  const store = memory.getStore();
  const now = new Date().toISOString();
  const digestToMember = new Map(
    store.members.filter((member) => member.aimsDigestHex).map((member) => [member.aimsDigestHex as string, member]),
  );
  let added = 0;
  let transferred = 0;
  let deactivated = 0;
  const seen = new Set<string>();
  for (const record of staged.records) {
    seen.add(record.digest);
    let member = digestToMember.get(record.digest);
    if (!member) {
      member = {
        id: randomUUID(),
        cohort: null,
        registrationSource: 'legacy_aims',
        createdAt: now,
        registrationDisabledAt: null,
        guardianAttestedAt: null,
        aimsDigestHex: record.digest,
        keyVersion: record.version,
      };
      store.members.push(member);
      store.preferences.push({ memberId: member.id, celebrationsEnabled: true });
      digestToMember.set(record.digest, member);
      store.memberships.push({ id: randomUUID(), memberId: member.id, qiadat: record.qiadat, effectiveFrom: now, effectiveTo: null });
      added += 1;
      continue;
    }
    const membership = store.memberships.find((item) => item.memberId === member!.id && item.effectiveTo === null);
    if (!membership) {
      store.memberships.push({ id: randomUUID(), memberId: member.id, qiadat: record.qiadat, effectiveFrom: now, effectiveTo: null });
      added += 1;
    } else if (membership.qiadat !== record.qiadat) {
      membership.effectiveTo = now;
      store.memberships.push({ id: randomUUID(), memberId: member.id, qiadat: record.qiadat, effectiveFrom: now, effectiveTo: null });
      transferred += 1;
    }
  }
  for (const member of store.members) {
    if (!member.aimsDigestHex || seen.has(member.aimsDigestHex)) continue;
    const membership = store.memberships.find((item) => item.memberId === member.id && item.effectiveTo === null);
    if (!membership) continue;
    membership.effectiveTo = now;
    deactivated += 1;
  }
  const run: RosterSyncRun = {
    id: randomUUID(),
    startedAt: now,
    finishedAt: now,
    status: 'applied',
    rowCount: staged.records.length,
    added,
    transferred,
    deactivated,
    errorCount: 0,
    snapshotHash: hash,
    requiresApproval: false,
  };
  memory.pushRosterSync(run);
  memory.audit('roster.sync.applied', input.actorId, run.id, null);
  return run;
}

export async function findExactRelease(period: string, start: string, end: string, prayer: string) {
  if (!isSyntheticMode()) return sql.findExactRelease(period, start, end, prayer);
  return memory
    .getStore()
    .releases.filter(
      (release) =>
        release.period === period &&
        release.startDate === start &&
        release.endDate === end &&
        release.prayerFilter === prayer &&
        release.definitionVersion === 2,
    )
    .sort((a, b) => b.revision - a.revision || b.approvedAt.localeCompare(a.approvedAt))[0];
}

export async function releaseRows(releaseId: string) {
  if (!isSyntheticMode()) return sql.releaseRows(releaseId);
  return memory.releaseRowsFor(releaseId);
}

export async function reportSource() {
  if (!isSyntheticMode()) return sql.reportSource();
  const store = memory.getStore();
  const registered = new Set(
    store.members
      .filter((member) => member.registrationSource === 'self_registered' && !member.registrationDisabledAt)
      .map((member) => member.id),
  );
  return {
    memberships: store.memberships
      .filter((item) => registered.has(item.memberId))
      .map((item) => ({
        memberId: item.memberId,
        qiadat: item.qiadat,
        effectiveFrom: item.effectiveFrom,
        effectiveTo: item.effectiveTo,
        cohort: store.members.find((member) => member.id === item.memberId)?.cohort ?? null,
      })),
    attendance: store.attendance
      .filter((item) => item.status === 'present' && item.salatOccurrenceId && registered.has(item.memberId))
      .flatMap((item) => {
        const occurrence = store.salatOccurrences.find((row) => row.id === item.salatOccurrenceId);
        if (!occurrence) return [];
        return [{
          memberId: item.memberId,
          qiadat: item.qiadat,
          cohort: item.cohort,
          status: 'present' as const,
          salatOccurrenceId: item.salatOccurrenceId as string,
          prayerDate: occurrence.prayerDate,
          prayer: occurrence.prayer,
        }];
      }),
  };
}

export async function saveRelease(release: Release, rows: ReleaseRow[]) {
  if (!isSyntheticMode()) return sql.saveRelease(release, rows);
  const store = memory.getStore();
  store.releases.push(release);
  store.releaseRows.push(...rows);
}
