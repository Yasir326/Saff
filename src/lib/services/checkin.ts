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
  getStore,
  recordSalatCredits,
  upsertAttendance,
  withMemberLock,
} from '../store/memory';
import { computeProgress, evaluateNewBadges } from './progress';

export type CheckinResult =
  | { status: 'unavailable'; message: string; next: NextPrayer | null }
  | { verified: false; status: 'verification_required' | 'submitted' }
  | {
      verified: true;
      status: 'checked_in' | 'already_recorded' | 'voided_contact_organiser';
      progress: ReturnType<typeof computeProgress>;
      newBadges: string[];
      celebrationsEnabled: boolean;
      prayers: string[];
      labels: string[];
      creditsAdded: number;
    };

export function performCheckin(input: {
  aimsId: string;
  venueId: string;
  presenceToken: string;
  verifiedMemberId: string | null;
  now?: Date;
}): CheckinResult | { error: 'bad_request' | 'conflict' | 'rate' } {
  const aims = normalizeAimsId(input.aimsId);
  if (!aims) return { error: 'bad_request' };

  const presence = verifyPresenceToken(input.presenceToken, { venueId: input.venueId });
  if (!presence.ok || !presence.payload.sessionId) return { error: 'bad_request' };

  const store = getStore();
  const venue = store.venues.find((item) => item.id === input.venueId && item.active);
  if (!venue) return { error: 'bad_request' };
  const session = store.sessions.find((item) => item.id === presence.payload.sessionId);
  const event = session ? store.events.find((item) => item.id === session.eventId) : undefined;
  if (!session || !event || event.venueId !== venue.id) return { error: 'bad_request' };

  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  if (session.status !== 'open' || session.opensAt > nowIso || nowIso >= session.closesAt) {
    return { error: 'conflict' };
  }

  if (session.kind !== 'salat') {
    if (!input.verifiedMemberId) return { verified: false, status: 'verification_required' };
    const { secret, version } = getAimsHmacKey();
    const digestHex = digestAimsHex(aims, secret, version);
    const member = findMemberByDigest(digestHex, version);
    if (!member || member.id !== input.verifiedMemberId) return { verified: false, status: 'verification_required' };
    if (!activeMembershipAt(member.id, session.startsAt)) return { verified: false, status: 'verification_required' };
    try {
      return withMemberLock(member.id, () => {
        const saved = upsertAttendance({
          memberId: member.id,
          sessionId: session.id,
          qiadat: '',
          salatOccurrenceId: null,
          checkInGroup: session.id,
        });
        const qualified = saved.inserted ? evaluateNewBadges(member.id) : [];
        const newBadges = saved.inserted ? awardBadges(member.id, qualified) : [];
        const pref = getPreferences(member.id);
        return {
          verified: true as const,
          status: saved.inserted ? ('checked_in' as const) : ('already_recorded' as const),
          progress: computeProgress(member.id, now),
          newBadges,
          celebrationsEnabled: pref.celebrationsEnabled,
          prayers: [],
          labels: [event.title],
          creditsAdded: 0,
        };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message === 'lock_busy' || message === 'no_membership' || message === 'session_unavailable') {
        return { error: 'conflict' };
      }
      return { error: 'conflict' };
    }
  }

  const detection = resolveCheckIn(store.prayerSlots, venue.id, now);
  if (!detection.available) {
    return {
      status: 'unavailable',
      message: unavailableCopy(detection.next, detection.date),
      next: detection.next,
    };
  }
  const occurrence = session.salatOccurrenceId
    ? store.salatOccurrences.find((item) => item.id === session.salatOccurrenceId)
    : undefined;
  if (!occurrence || !detection.slots.some((slot) => slot.prayer === occurrence.prayer)) {
    return { error: 'conflict' };
  }

  if (!input.verifiedMemberId) {
    return { verified: false, status: 'verification_required' };
  }

  const { secret, version } = getAimsHmacKey();
  const digestHex = digestAimsHex(aims, secret, version);
  const member = findMemberByDigest(digestHex, version);
  if (!member || member.id !== input.verifiedMemberId) {
    return { verified: false, status: 'verification_required' };
  }

  if (!activeMembershipAt(member.id, nowIso)) {
    return { verified: false, status: 'verification_required' };
  }

  try {
    return withMemberLock(member.id, () => {
      const recorded = recordSalatCredits({
        memberId: member.id,
        venueId: venue.id,
        date: detection.date,
        prayers: detection.slots.map((slot) => ({ prayer: slot.prayer, time: slot.time })),
      });
      const pref = getPreferences(member.id);
      const labels = detection.slots.map((slot) => slot.displayLabel);
      const prayers = detection.slots.map((slot) => slot.prayer);

      if (recorded.inserted.length === 0) {
        const progress = computeProgress(member.id, now);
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

      const qualified = evaluateNewBadges(member.id);
      const newBadges = awardBadges(member.id, qualified);
      return {
        verified: true as const,
        status: 'checked_in' as const,
        progress: computeProgress(member.id, now),
        newBadges,
        celebrationsEnabled: pref.celebrationsEnabled,
        prayers,
        labels,
        creditsAdded: recorded.inserted.length,
      };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message === 'lock_busy' || message === 'no_membership') return { error: 'conflict' };
    return { error: 'conflict' };
  }
}
