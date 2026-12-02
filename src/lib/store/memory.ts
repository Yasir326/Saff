import 'server-only';
import { randomUUID } from 'node:crypto';
import { digestAimsHex } from '../aims';
import { dataMode, getAimsHmacKey } from '../config';
import { addCalendarDays, londonDateString, londonLocalToUtc, weekRange } from '../periods';
import { QIADATS } from '../qiadats';
import { defaultTimetable, type Prayer } from '../timetable';
import {
  UNLISTED_VENUE,
  type Attendance,
  type BadgeNotification,
  type EnrolmentToken,
  type Member,
  type MemberBadge,
  type MemberDevice,
  type Membership,
  type Release,
  type ReleaseRow,
  type RosterSyncRun,
  type SaffProfile,
  type Session,
  type StoreState,
  type CreateSaffProfileInput,
  type Venue,
} from './types';

type GlobalStore = { __saffStore?: StoreState };

function emptyState(): StoreState {
  return {
    members: [],
    memberships: [],
    venues: [],
    events: [],
    salatOccurrences: [],
    sessions: [],
    attendance: [],
    devices: [],
    enrolmentTokens: [],
    recoveryCodes: [],
    badges: [],
    notifications: [],
    preferences: [],
    rosterSyncRuns: [],
    releases: [],
    releaseRows: [],
    auditEvents: [],
    prayerSlots: [],
    locks: new Set(),
  };
}

function seed(state: StoreState) {
  const { secret, version } = getAimsHmacKey();
  const now = new Date();
  const today = londonDateString(now);

  const demoMembers: { aims: string; qiadat: string }[] = [
    { aims: '000001', qiadat: 'manchester-west' },
    { aims: '000002', qiadat: 'blackburn' },
    { aims: '000003', qiadat: 'liverpool' },
    { aims: '000004', qiadat: 'stockport' },
    { aims: '000005', qiadat: 'bolton' },
    { aims: '000006', qiadat: 'preston' },
    { aims: '000007', qiadat: 'manchester-east' },
    { aims: '000008', qiadat: 'manchester-north' },
    { aims: '000009', qiadat: 'manchester-south' },
    { aims: '000010', qiadat: 'north-wales' },
    { aims: '000011', qiadat: 'northern-ireland' },
    // Extra synthetic members for suppression-safe pilot demos
    ...Array.from({ length: 20 }, (_, i) => ({
      aims: String(100000 + i),
      qiadat: 'manchester-west',
    })),
  ];

  for (const row of demoMembers) {
    const member: Member = {
      id: randomUUID(),
      cohort: 'khadim',
      registrationSource: 'self_registered',
      createdAt: now.toISOString(),
      registrationDisabledAt: null,
      guardianAttestedAt: null,
      // Digests retained only so transitional roster/digest tests still resolve in synthetic mode.
      aimsDigestHex: digestAimsHex(row.aims, secret, version),
      keyVersion: version,
    };
    state.members.push(member);
    state.memberships.push({
      id: randomUUID(),
      memberId: member.id,
      qiadat: row.qiadat,
      effectiveFrom: new Date(Date.UTC(2024, 10, 1)).toISOString(),
      effectiveTo: null,
    });
    state.preferences.push({ memberId: member.id, celebrationsEnabled: true });
  }

  const venue: Venue = {
    ...UNLISTED_VENUE,
    id: randomUUID(),
    slug: 'demo-mosque',
    label: 'Demo Mosque (not live)',
    active: true,
  };
  state.venues.push(venue);
  for (const slot of defaultTimetable(venue.id)) {
    state.prayerSlots.push({ ...slot, id: randomUUID() });
  }

  // Seed a published leaderboard release so /leaderboard works out of the box.
  const week = weekRange(today);
  const release: Release = {
    id: randomUUID(),
    period: 'week',
    startDate: week.start,
    endDate: week.end,
    prayerFilter: 'all',
    asOf: now.toISOString(),
    definitionVersion: 2,
    revision: 1,
    approvedAt: now.toISOString(),
  };
  state.releases.push(release);

  const seedRows: ReleaseRow[] = QIADATS.map((q, i) => {
    const eligible = 40 + ((i * 7) % 30);
    const participants = Math.max(5, Math.min(eligible - 5, 12 + ((i * 11) % 25)));
    const credits = participants * (2 + (i % 3));
    const rate = Math.round((1000 * participants) / eligible) / 10;
    return {
      releaseId: release.id,
      qiadat: q.slug,
      suppressed: eligible < 10 || participants < 5 || eligible - participants < 5,
      eligible: null,
      participants: null,
      credits: null,
      rate: null,
      rank: null,
      _eligible: eligible,
      _participants: participants,
      _credits: credits,
      _rate: rate,
    } as ReleaseRow & {
      _eligible: number;
      _participants: number;
      _credits: number;
      _rate: number;
    };
  });

  const publishable = seedRows
    .map((r) => r as ReleaseRow & { _eligible: number; _participants: number; _credits: number; _rate: number })
    .filter((r) => !r.suppressed)
    .sort((a, b) => b._rate - a._rate || a.qiadat.localeCompare(b.qiadat));

  let rank = 1;
  for (let i = 0; i < publishable.length; i++) {
    if (i > 0 && publishable[i]._rate < publishable[i - 1]._rate) rank = i + 1;
    publishable[i].eligible = publishable[i]._eligible;
    publishable[i].participants = publishable[i]._participants;
    publishable[i].credits = publishable[i]._credits;
    publishable[i].rate = publishable[i]._rate;
    publishable[i].rank = rank;
    publishable[i].suppressed = false;
  }

  for (const row of seedRows) {
    const enriched = row as ReleaseRow & {
      _eligible?: number;
      _participants?: number;
      _credits?: number;
      _rate?: number;
    };
    if (enriched.suppressed) {
      state.releaseRows.push({
        releaseId: release.id,
        qiadat: enriched.qiadat,
        suppressed: true,
        eligible: null,
        participants: null,
        credits: null,
        rate: null,
        rank: null,
      });
    } else {
      state.releaseRows.push({
        releaseId: release.id,
        qiadat: enriched.qiadat,
        suppressed: false,
        eligible: enriched.eligible,
        participants: enriched.participants,
        credits: enriched.credits,
        rate: enriched.rate,
        rank: enriched.rank,
      });
    }
  }
}

export function getStore(): StoreState {
  if (dataMode() === 'postgres') {
    throw new Error('Memory store is disabled when SAFF_DATA_MODE=postgres');
  }
  const g = globalThis as unknown as GlobalStore;
  if (!g.__saffStore) {
    const state = emptyState();
    seed(state);
    g.__saffStore = state;
  }
  if (!g.__saffStore.prayerSlots) {
    g.__saffStore.prayerSlots = [];
    for (const venue of g.__saffStore.venues) {
      for (const slot of defaultTimetable(venue.id)) {
        g.__saffStore.prayerSlots.push({ ...slot, id: randomUUID() });
      }
    }
  }
  return g.__saffStore;
}

export function resetStoreForTests() {
  const g = globalThis as unknown as GlobalStore;
  const state = emptyState();
  seed(state);
  g.__saffStore = state;
  return state;
}

export function withMemberLock<T>(memberId: string, fn: () => T): T {
  const store = getStore();
  const key = `member:${memberId}`;
  if (store.locks.has(key)) throw new Error('lock_busy');
  store.locks.add(key);
  try {
    return fn();
  } finally {
    store.locks.delete(key);
  }
}

export function findMemberByDigest(digestHex: string, keyVersion: number): Member | undefined {
  return getStore().members.find((m) => m.aimsDigestHex === digestHex && m.keyVersion === keyVersion);
}

export function createSaffProfile(input: CreateSaffProfileInput): string {
  const store = getStore();
  const now = new Date().toISOString();
  const member: Member = {
    id: randomUUID(),
    cohort: input.cohort,
    registrationSource: 'self_registered',
    createdAt: now,
    registrationDisabledAt: null,
    guardianAttestedAt: input.guardianAttested ? now : null,
    aimsDigestHex: null,
    keyVersion: null,
  };
  store.members.push(member);
  store.memberships.push({
    id: randomUUID(),
    memberId: member.id,
    qiadat: input.qiadat,
    effectiveFrom: now,
    effectiveTo: null,
  });
  store.preferences.push({ memberId: member.id, celebrationsEnabled: true });
  createDevice(member.id, input.sessionTokenHashHex, input.sessionExpiresAt);
  store.recoveryCodes.push({
    memberId: member.id,
    tokenHashHex: input.recoveryTokenHashHex,
    createdAt: now,
    rotatedAt: null,
    lastRecoveredAt: null,
    expiresAt: input.recoveryExpiresAt.toISOString(),
  });
  return member.id;
}

export function getSaffProfile(memberId: string, atIso = new Date().toISOString()): SaffProfile | null {
  const member = getStore().members.find(
    (row) =>
      row.id === memberId &&
      row.registrationSource === 'self_registered' &&
      !row.registrationDisabledAt &&
      row.cohort,
  );
  if (!member || !member.cohort) return null;
  const membership = activeMembershipAt(memberId, atIso);
  if (!membership) return null;
  return { memberId, qiadat: membership.qiadat, cohort: member.cohort };
}

export function recoverSaffProfile(input: {
  submittedHashHex: string;
  newRecoveryHashHex: string;
  newRecoveryExpiresAt: Date;
  newSessionHashHex: string;
  newSessionExpiresAt: Date;
}): string | null {
  const store = getStore();
  const now = new Date().toISOString();
  const code = store.recoveryCodes.find(
    (row) => row.tokenHashHex === input.submittedHashHex && row.expiresAt > now,
  );
  if (!code) return null;
  if (!getSaffProfile(code.memberId)) return null;
  code.tokenHashHex = input.newRecoveryHashHex;
  code.rotatedAt = now;
  code.lastRecoveredAt = now;
  code.expiresAt = input.newRecoveryExpiresAt.toISOString();
  for (const device of store.devices) {
    if (device.memberId === code.memberId && !device.revokedAt) device.revokedAt = now;
  }
  createDevice(code.memberId, input.newSessionHashHex, input.newSessionExpiresAt);
  return code.memberId;
}

export function rotateRecoveryCode(input: {
  memberId: string;
  newRecoveryHashHex: string;
  newRecoveryExpiresAt: Date;
}): boolean {
  const code = getStore().recoveryCodes.find((row) => row.memberId === input.memberId);
  if (!code) return false;
  code.tokenHashHex = input.newRecoveryHashHex;
  code.rotatedAt = new Date().toISOString();
  code.expiresAt = input.newRecoveryExpiresAt.toISOString();
  return true;
}

export function changeQiadatMembership(memberId: string, newQiadat: string): boolean {
  const nowIso = new Date().toISOString();
  const current = activeMembershipAt(memberId, nowIso);
  if (!current || current.qiadat === newQiadat) return false;
  current.effectiveTo = nowIso;
  getStore().memberships.push({
    id: randomUUID(),
    memberId,
    qiadat: newQiadat,
    effectiveFrom: nowIso,
    effectiveTo: null,
  });
  return true;
}

export function activeMembershipAt(memberId: string, atIso: string): Membership | undefined {
  return getStore().memberships.find(
    (m) =>
      m.memberId === memberId &&
      m.effectiveFrom <= atIso &&
      (m.effectiveTo === null || m.effectiveTo > atIso),
  );
}

export function getVenueBySlug(slug: string): Venue | undefined {
  return getStore().venues.find((v) => v.slug === slug && v.active);
}

export function getOpenSessionForVenue(venueId: string, now = new Date()): Session | undefined {
  const store = getStore();
  const nowIso = now.toISOString();
  const venueEvents = new Set(store.events.filter((e) => e.venueId === venueId).map((e) => e.id));
  return store.sessions.find(
    (s) =>
      venueEvents.has(s.eventId) &&
      s.status === 'open' &&
      s.opensAt <= nowIso &&
      nowIso < s.closesAt,
  );
}

export function getSession(sessionId: string): Session | undefined {
  return getStore().sessions.find((s) => s.id === sessionId);
}

export function findDeviceByTokenHash(hashHex: string): MemberDevice | undefined {
  const now = new Date().toISOString();
  return getStore().devices.find(
    (d) => d.tokenHashHex === hashHex && !d.revokedAt && d.expiresAt > now,
  );
}

export function upsertAttendance(row: Omit<Attendance, 'id' | 'receipt' | 'checkedInAt' | 'status'> & {
  status?: Attendance['status'];
}): { inserted: boolean; row: Attendance } {
  const store = getStore();
  const session = store.sessions.find((s) => s.id === row.sessionId);
  if (!session) throw new Error('session_missing');
  const nowIso = new Date().toISOString();
  if (session.status !== 'open' || session.opensAt > nowIso || nowIso >= session.closesAt) {
    throw new Error('session_unavailable');
  }
  const membership = activeMembershipAt(row.memberId, nowIso);
  if (!membership) throw new Error('no_membership');
  const member = getStore().members.find((item) => item.id === row.memberId);

  const occurrenceId = session.salatOccurrenceId;
  const existingBySession = store.attendance.find(
    (a) => a.memberId === row.memberId && a.sessionId === row.sessionId,
  );
  if (existingBySession) return { inserted: false, row: existingBySession };

  if (occurrenceId) {
    const existingByOcc = store.attendance.find(
      (a) => a.memberId === row.memberId && a.salatOccurrenceId === occurrenceId,
    );
    if (existingByOcc) return { inserted: false, row: existingByOcc };
  }

  const created: Attendance = {
    id: randomUUID(),
    receipt: randomUUID(),
    memberId: row.memberId,
    sessionId: row.sessionId,
    qiadat: membership.qiadat,
    cohort: row.cohort ?? member?.cohort ?? null,
    salatOccurrenceId: occurrenceId,
    status: 'present',
    checkedInAt: nowIso,
    checkInGroup: randomUUID(),
  };
  store.attendance.push(created);
  return { inserted: true, row: created };
}

function ensureSalatSession(venueId: string, occurrenceId: string, prayer: Prayer, date: string, time: string): Session {
  const store = getStore();
  const existing = store.sessions.find((session) => {
    if (session.salatOccurrenceId !== occurrenceId) return false;
    const event = store.events.find((item) => item.id === session.eventId);
    return event?.venueId === venueId;
  });
  if (existing?.status === 'open') {
    const now = Date.now();
    if (Date.parse(existing.opensAt) > now) existing.opensAt = new Date(now - 60_000).toISOString();
    if (Date.parse(existing.closesAt) <= now) existing.closesAt = new Date(now + 60_000).toISOString();
    return existing;
  }

  const starts = londonLocalToUtc(date, time);
  const opens = londonLocalToUtc(date, '00:00');
  const closes = londonLocalToUtc(addCalendarDays(date, 1), '00:00');
  const event = {
    id: randomUUID(),
    venueId,
    kind: 'prayer' as const,
    title: `${prayer} · ${date}`,
  };
  store.events.push(event);
  const session: Session = {
    id: randomUUID(),
    eventId: event.id,
    kind: 'salat',
    salatOccurrenceId: occurrenceId,
    startsAt: starts.toISOString(),
    endsAt: closes.toISOString(),
    opensAt: opens.toISOString(),
    closesAt: closes.toISOString(),
    status: 'open',
  };
  store.sessions.push(session);
  return session;
}

/** Insert one credit per prayer. The same member, date and prayer is never inserted twice. */
export function recordSalatCredits(input: {
  memberId: string;
  venueId: string;
  date: string;
  prayers: { prayer: Prayer; time: string }[];
}): { inserted: Attendance[]; existing: Attendance[] } {
  const store = getStore();
  const group = randomUUID();
  const inserted: Attendance[] = [];
  const existing: Attendance[] = [];
  const nowIso = new Date().toISOString();

  try {
    for (const prayer of input.prayers) {
      let occurrence = store.salatOccurrences.find(
        (item) => item.prayerDate === input.date && item.prayer === prayer.prayer,
      );
      if (!occurrence) {
        occurrence = { id: randomUUID(), prayerDate: input.date, prayer: prayer.prayer };
        store.salatOccurrences.push(occurrence);
      }
      const prior = store.attendance.find(
        (item) => item.memberId === input.memberId && item.salatOccurrenceId === occurrence.id,
      );
      if (prior) {
        existing.push(prior);
        continue;
      }
      const membership = activeMembershipAt(input.memberId, nowIso);
      if (!membership) throw new Error('no_membership');
      const member = store.members.find((item) => item.id === input.memberId);
      const session = ensureSalatSession(input.venueId, occurrence.id, prayer.prayer, input.date, prayer.time);
      if (session.status !== 'open' || session.opensAt > nowIso || nowIso >= session.closesAt) {
        throw new Error('session_unavailable');
      }
      const row: Attendance = {
        id: randomUUID(),
        receipt: randomUUID(),
        memberId: input.memberId,
        sessionId: session.id,
        qiadat: membership.qiadat,
        cohort: member?.cohort ?? null,
        salatOccurrenceId: occurrence.id,
        status: 'present',
        checkedInAt: nowIso,
        checkInGroup: group,
      };
      store.attendance.push(row);
      inserted.push(row);
    }
  } catch (error) {
    for (const row of inserted) {
      const index = store.attendance.indexOf(row);
      if (index >= 0) store.attendance.splice(index, 1);
    }
    throw error;
  }
  return { inserted, existing };
}

export function listAttendanceFacts(memberId: string) {
  const store = getStore();
  return store.attendance
    .filter((a) => a.memberId === memberId)
    .map((a) => {
      const session = store.sessions.find((s) => s.id === a.sessionId)!;
      const event = store.events.find((e) => e.id === session.eventId)!;
      const occ = a.salatOccurrenceId
        ? store.salatOccurrences.find((o) => o.id === a.salatOccurrenceId)
        : undefined;
      return {
        sessionId: a.sessionId,
        eventId: event.id,
        eventKind: event.kind,
        kind: session.kind,
        status: a.status,
        occurrenceId: a.salatOccurrenceId ?? undefined,
        prayerDate: occ?.prayerDate,
        prayer: occ?.prayer,
      };
    });
}

export function awardBadges(memberId: string, codes: string[]): string[] {
  const store = getStore();
  const newlyAwarded: string[] = [];
  const now = new Date().toISOString();
  for (const code of codes) {
    const existing = store.badges.find((b) => b.memberId === memberId && b.badgeCode === code);
    if (!existing) {
      const badge: MemberBadge = {
        memberId,
        badgeCode: code,
        earnedAt: now,
        revokedAt: null,
        iteration: 1,
        ruleVersion: 1,
      };
      store.badges.push(badge);
      const note: BadgeNotification = {
        id: randomUUID(),
        memberId,
        badgeCode: code,
        iteration: 1,
        createdAt: now,
        acknowledgedAt: null,
        cancelledAt: null,
      };
      store.notifications.push(note);
      newlyAwarded.push(code);
    } else if (existing.revokedAt) {
      existing.revokedAt = null;
      existing.iteration += 1;
      existing.earnedAt = now;
      store.notifications.push({
        id: randomUUID(),
        memberId,
        badgeCode: code,
        iteration: existing.iteration,
        createdAt: now,
        acknowledgedAt: null,
        cancelledAt: null,
      });
      newlyAwarded.push(code);
    }
  }
  return newlyAwarded;
}

export function getPreferences(memberId: string) {
  const store = getStore();
  let pref = store.preferences.find((p) => p.memberId === memberId);
  if (!pref) {
    pref = { memberId, celebrationsEnabled: true };
    store.preferences.push(pref);
  }
  return pref;
}

export function createDevice(memberId: string, tokenHashHex: string, expiresAt: Date): MemberDevice {
  const store = getStore();
  const now = new Date().toISOString();
  const device: MemberDevice = {
    id: randomUUID(),
    memberId,
    tokenHashHex,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: expiresAt.toISOString(),
    revokedAt: null,
  };
  store.devices.push(device);
  return device;
}

export function createEnrolmentToken(memberId: string, tokenHashHex: string, issuedBy: string, ttlMin = 15) {
  const store = getStore();
  const row: EnrolmentToken = {
    tokenHashHex,
    memberId,
    expiresAt: new Date(Date.now() + ttlMin * 60_000).toISOString(),
    redeemedAt: null,
    issuedBy,
  };
  store.enrolmentTokens.push(row);
  return row;
}

export function redeemEnrolmentToken(tokenHashHex: string): EnrolmentToken | null {
  const store = getStore();
  const row = store.enrolmentTokens.find((t) => t.tokenHashHex === tokenHashHex);
  if (!row || row.redeemedAt || row.expiresAt <= new Date().toISOString()) return null;
  row.redeemedAt = new Date().toISOString();
  return row;
}

export function audit(action: string, actorId: string | null, objectRef: string | null, reasonCode: string | null = null) {
  getStore().auditEvents.push({
    id: randomUUID(),
    actorId,
    action,
    reasonCode,
    objectRef,
    createdAt: new Date().toISOString(),
  });
}

export function pushRosterSync(run: RosterSyncRun) {
  getStore().rosterSyncRuns.unshift(run);
}

export function latestRosterSync(): RosterSyncRun | undefined {
  return getStore().rosterSyncRuns[0];
}

export function latestRelease(period?: string, prayerFilter?: string): Release | undefined {
  const store = getStore();
  return [...store.releases]
    .filter((r) => (!period || r.period === period) && (!prayerFilter || r.prayerFilter === prayerFilter))
    .sort((a, b) => b.approvedAt.localeCompare(a.approvedAt))[0];
}

export function releaseRowsFor(releaseId: string): ReleaseRow[] {
  return getStore().releaseRows.filter((r) => r.releaseId === releaseId);
}
