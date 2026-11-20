import 'server-only';
import { normalizeAimsId, digestAimsHex } from '../aims';
import { getAimsHmacKey } from '../config';
import { verifyPresenceToken } from '../presence';
import { resolveCheckIn, unavailableCopy, type NextPrayer } from '../timetable';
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
  venueId: string;
  presenceToken: string;
  verifiedMemberId: string | null;
  now?: Date;
}): Promise<CheckinResult | { error: 'bad_request' | 'conflict' | 'rate' }> {
  const aims = normalizeAimsId(input.aimsId);
  if (!aims) return { error: 'bad_request' };

  const presence = verifyPresenceToken(input.presenceToken, { venueId: input.venueId });
  if (!presence.ok || !presence.payload.sessionId) return { error: 'bad_request' };

  const venue = await getVenueById(input.venueId);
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
    if (!input.verifiedMemberId) return { verified: false, status: 'verification_required' };
    const { secret, version } = getAimsHmacKey();
    const digestHex = digestAimsHex(aims, secret, version);
    const member = await findMemberByDigest(digestHex, version);
    if (!member || member.id !== input.verifiedMemberId) return { verified: false, status: 'verification_required' };
    if (!(await activeMembershipAt(member.id, session.startsAt))) return { verified: false, status: 'verification_required' };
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

  if (!input.verifiedMemberId) {
    return { verified: false, status: 'verification_required' };
  }

  const { secret, version } = getAimsHmacKey();
  const digestHex = digestAimsHex(aims, secret, version);
  const member = await findMemberByDigest(digestHex, version);
  if (!member || member.id !== input.verifiedMemberId) {
    return { verified: false, status: 'verification_required' };
  }

  if (!(await activeMembershipAt(member.id, nowIso))) {
    return { verified: false, status: 'verification_required' };
  }

  try {
    return await withMemberTransaction(member.id, async () => {
      const recorded = await recordSalatCredits({
        memberId: member.id,
        venueId: venue.id,
        date: detection.date,
        prayers: detection.slots.map((slot) => ({ prayer: slot.prayer, time: slot.time })),
        sessionId: session.id,
      });
      const pref = await getPreferences(member.id);
      const labels = detection.slots.map((slot) => slot.displayLabel);
      const prayers = detection.slots.map((slot) => slot.prayer);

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

function isClosedCheckIn(err: unknown): boolean {
  const message = err instanceof Error ? err.message : '';
  return (
    message === 'lock_busy' ||
    message === 'no_membership' ||
    message === 'session_unavailable' ||
    message.includes('Session unavailable')
  );
}
