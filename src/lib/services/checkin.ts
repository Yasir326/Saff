import 'server-only';
import { normalizeAimsId, digestAimsHex } from '../aims';
import { getAimsHmacKey } from '../config';
import { verifyPresenceToken } from '../presence';
import { resolveCheckIn, resolveScheduledCheckIn, unavailableCopy, type NextPrayer } from '../timetable';
import { isOpenForCheckIn } from '../venues';
import {
  activeMembershipAt,
  awardBadges,
  findMemberByDigest,
  getPreferences,
  getVenueById,
  listSlots,
  recordSalatCredits,
  sessionBundle,
  upsertActivityAttendance,
  withMemberTransaction,
} from '../store/gateway';
import { computeProgress, evaluateNewBadges, type ProgressSummary } from './progress';

export type CheckinResult =
  | { status: 'unavailable'; message: string; next: NextPrayer | null }
  | { status: 'outside_region'; prayers: string[]; labels: string[] }
  | { verified: false; status: 'verification_required' | 'submitted' }
  | {
      verified: true;
      status: 'checked_in' | 'already_recorded' | 'voided_contact_organiser';
      progress: ProgressSummary;
      newBadges: string[];
      celebrationsEnabled: boolean;
      prayers: string[];
      labels: string[];
      creditsAdded: number;
    };

export async function performCheckin(input: {
  aimsId: string;
  venueId?: string;
  presenceToken?: string | null;
  verifiedMemberId: string | null;
  now?: Date;
}): Promise<CheckinResult | { error: 'bad_request' | 'conflict' | 'rate' }> {
  const aims = normalizeAimsId(input.aimsId);
  if (!aims || !input.presenceToken) return { error: 'bad_request' };

  const presence = verifyPresenceToken(input.presenceToken, input.venueId ? { venueId: input.venueId } : undefined);
  if (!presence.ok || !presence.payload.sessionId) return { error: 'bad_request' };

  const venue = input.venueId ? await getVenueById(input.venueId) : await getVenueById(presence.payload.venueId);
  if (!venue?.active) return { error: 'bad_request' };
  const bundle = await sessionBundle(presence.payload.sessionId);
  if (!bundle || bundle.event.venueId !== venue.id) return { error: 'bad_request' };
  const { session, event } = bundle;

  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  if (session.status !== 'open') {
    return { error: 'conflict' };
  }

  if (session.kind !== 'salat') {
    const member = await findRosterMember(aims);
    if (!member || !(await activeMembershipAt(member.id, session.startsAt))) {
      return { status: 'outside_region', prayers: [], labels: [event.title] };
    }
    try {
      return await withMemberTransaction(member.id, async () => {
        const saved = await upsertActivityAttendance(member.id, session.id);
        const qualified = saved.inserted ? await evaluateNewBadges(member.id) : [];
        const newBadges = saved.inserted ? await awardBadges(member.id, qualified) : [];
        const pref = await getPreferences(member.id);
        return {
          verified: true as const,
          status: saved.inserted ? ('checked_in' as const) : ('already_recorded' as const),
          progress: await computeProgress(member.id, now),
          newBadges,
          celebrationsEnabled: pref.celebrationsEnabled,
          prayers: [],
          labels: [event.title],
          creditsAdded: 0,
        };
      });
    } catch (err) {
      if (isClosedCheckIn(err)) return { error: 'conflict' };
      throw err;
    }
  }

  const detection = resolveCheckIn(await listSlots(venue.id), venue.id, now);
  if (!detection.available) {
    return {
      status: 'unavailable',
      message: unavailableCopy(detection.next, detection.date),
      next: detection.next,
    };
  }
  if (!bundle.occurrence || detection.slots.length === 0) {
    return { error: 'conflict' };
  }

  const labels = detection.slots.map((slot) => slot.displayLabel);
  const prayers = detection.slots.map((slot) => slot.prayer);
  const member = await findRosterMember(aims);
  if (input.verifiedMemberId && member && member.id !== input.verifiedMemberId) {
    return { verified: false, status: 'verification_required' };
  }
  if (!member || !(await activeMembershipAt(member.id, nowIso))) {
    return { status: 'outside_region', prayers, labels };
  }

  try {
    return await withMemberTransaction(member.id, async () => {
      const recorded = await recordSalatCredits({
        memberId: member.id,
        venueId: venue.id,
        date: detection.date,
        prayers: detection.slots.map((slot) => ({ prayer: slot.prayer, time: slot.time })),
        sessionId: session.id,
        verificationMethod: 'presence',
      });
      const pref = await getPreferences(member.id);

      if (recorded.inserted.length === 0) {
        const progress = await computeProgress(member.id, now);
        const voided = recorded.existing.length > 0 && recorded.existing.every((row) => row.status === 'void');
        return {
          verified: true as const,
          status: voided ? ('voided_contact_organiser' as const) : ('already_recorded' as const),
          progress,
          newBadges: [],
          celebrationsEnabled: pref.celebrationsEnabled,
          prayers,
          labels,
          creditsAdded: 0,
        };
      }

      const qualified = await evaluateNewBadges(member.id);
      const newBadges = await awardBadges(member.id, qualified);
      return {
        verified: true as const,
        status: 'checked_in' as const,
        progress: await computeProgress(member.id, now),
        newBadges,
        celebrationsEnabled: pref.celebrationsEnabled,
        prayers,
        labels,
        creditsAdded: recorded.inserted.length,
      };
    });
  } catch (err) {
    if (isClosedCheckIn(err)) return { error: 'conflict' };
    throw err;
  }
}

export async function performSelfReportedCheckin(input: {
  aimsId: string;
  venueId: string;
  verifiedMemberId: string | null;
  now?: Date;
}): Promise<CheckinResult | { error: 'bad_request' | 'conflict' | 'rate' }> {
  const aims = normalizeAimsId(input.aimsId);
  if (!aims) return { error: 'bad_request' };
  const venue = await getVenueById(input.venueId);
  if (!venue || !isOpenForCheckIn(venue)) {
    return { status: 'unavailable', message: 'This mosque is not open for check-in.', next: null };
  }
  const now = input.now ?? new Date();
  const verifiedMemberId = input.verifiedMemberId;
  const slots = await listSlots(venue.id);
  if (slots.length === 0) {
    return { status: 'unavailable', message: 'This mosque has no prayer times yet, so check-in is unavailable.', next: null };
  }
  const detection = resolveScheduledCheckIn(slots, venue.id, now);
  if (!detection.available) {
    return { status: 'unavailable', message: unavailableCopy(detection.next, detection.date), next: detection.next };
  }
  const labels = detection.slots.map((slot) => slot.displayLabel);
  const prayers = detection.slots.map((slot) => slot.prayer);
  const member = await findRosterMember(aims);
  if (verifiedMemberId && member && member.id !== verifiedMemberId) {
    return { verified: false, status: 'verification_required' };
  }
  if (!member || !(await activeMembershipAt(member.id, now.toISOString()))) {
    return { status: 'outside_region', prayers, labels };
  }
  try {
    return await withMemberTransaction(member.id, async () => {
      const recorded = await recordSalatCredits({
        memberId: member.id,
        venueId: venue.id,
        date: detection.date,
        prayers: detection.slots.map((slot) => ({ prayer: slot.prayer, time: slot.time })),
        verificationMethod: 'self_reported',
      });
      const pref = await getPreferences(member.id);
      if (recorded.inserted.length === 0) {
        const progress = await computeProgress(member.id, now);
        const voided = recorded.existing.length > 0 && recorded.existing.every((row) => row.status === 'void');
        return {
          verified: true as const,
          status: voided ? ('voided_contact_organiser' as const) : ('already_recorded' as const),
          progress,
          newBadges: [],
          celebrationsEnabled: pref.celebrationsEnabled,
          prayers,
          labels,
          creditsAdded: 0,
        };
      }
      const qualified = await evaluateNewBadges(member.id);
      const newBadges = await awardBadges(member.id, qualified);
      return {
        verified: true as const,
        status: 'checked_in' as const,
        progress: await computeProgress(member.id, now),
        newBadges,
        celebrationsEnabled: pref.celebrationsEnabled,
        prayers,
        labels,
        creditsAdded: recorded.inserted.length,
      };
    });
  } catch (err) {
    if (isClosedCheckIn(err)) return { error: 'conflict' };
    throw err;
  }
}

async function findRosterMember(aims: string) {
  const { secret, version } = getAimsHmacKey();
  return findMemberByDigest(digestAimsHex(aims, secret, version), version);
}

function isClosedCheckIn(err: unknown): boolean {
  const message = err instanceof Error ? err.message : '';
  return (
    message === 'lock_busy' ||
    message === 'no_membership' ||
    message === 'session_unavailable' ||
    message.includes('Session unavailable')
  );
}
