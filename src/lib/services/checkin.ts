import 'server-only';
import { verifyPresenceToken } from '../presence';
import { resolveCheckIn, resolveScheduledCheckIn, unavailableCopy, type NextPrayer } from '../timetable';
import { isOpenForCheckIn } from '../venues';
import {
  activeMembershipAt,
  awardBadges,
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
  memberId: string;
  venueId?: string;
  presenceToken?: string | null;
  now?: Date;
}): Promise<CheckinResult | { error: 'bad_request' | 'conflict' | 'rate' }> {
  if (!input.presenceToken) return { error: 'bad_request' };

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

  if (!(await activeMembershipAt(input.memberId, nowIso))) {
    return { error: 'bad_request' };
  }

  if (session.kind !== 'salat') {
    try {
      return await withMemberTransaction(input.memberId, async () => {
        const saved = await upsertActivityAttendance(input.memberId, session.id);
        const qualified = saved.inserted ? await evaluateNewBadges(input.memberId) : [];
        const newBadges = saved.inserted ? await awardBadges(input.memberId, qualified) : [];
        const pref = await getPreferences(input.memberId);
        return {
          verified: true as const,
          status: saved.inserted ? ('checked_in' as const) : ('already_recorded' as const),
          progress: await computeProgress(input.memberId, now),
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

  try {
    return await withMemberTransaction(input.memberId, async () => {
      const recorded = await recordSalatCredits({
        memberId: input.memberId,
        venueId: venue.id,
        date: detection.date,
        prayers: detection.slots.map((slot) => ({ prayer: slot.prayer, time: slot.time })),
        sessionId: session.id,
        verificationMethod: 'presence',
      });
      const pref = await getPreferences(input.memberId);

      if (recorded.inserted.length === 0) {
        const progress = await computeProgress(input.memberId, now);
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

      const qualified = await evaluateNewBadges(input.memberId);
      const newBadges = await awardBadges(input.memberId, qualified);
      return {
        verified: true as const,
        status: 'checked_in' as const,
        progress: await computeProgress(input.memberId, now),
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
  memberId: string;
  venueId: string;
  now?: Date;
}): Promise<CheckinResult | { error: 'bad_request' | 'conflict' | 'rate' }> {
  const venue = await getVenueById(input.venueId);
  if (!venue || !isOpenForCheckIn(venue)) {
    return { status: 'unavailable', message: 'This mosque is not open for check-in.', next: null };
  }
  const now = input.now ?? new Date();
  if (!(await activeMembershipAt(input.memberId, now.toISOString()))) {
    return { error: 'bad_request' };
  }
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
  try {
    return await withMemberTransaction(input.memberId, async () => {
      const recorded = await recordSalatCredits({
        memberId: input.memberId,
        venueId: venue.id,
        date: detection.date,
        prayers: detection.slots.map((slot) => ({ prayer: slot.prayer, time: slot.time })),
        verificationMethod: 'self_reported',
      });
      const pref = await getPreferences(input.memberId);
      if (recorded.inserted.length === 0) {
        const progress = await computeProgress(input.memberId, now);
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
      const qualified = await evaluateNewBadges(input.memberId);
      const newBadges = await awardBadges(input.memberId, qualified);
      return {
        verified: true as const,
        status: 'checked_in' as const,
        progress: await computeProgress(input.memberId, now),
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
