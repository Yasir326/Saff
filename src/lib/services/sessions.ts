import 'server-only';
import { londonDateString } from '../periods';
import { issuePresenceToken } from '../presence';
import { applicableSlots, defaultTimetable, resolveCheckIn, resolveScheduledCheckIn, unavailableCopy, windowBounds } from '../timetable';
import { isOpenForCheckIn } from '../venues';
import {
  getVenueBySlug,
  insertEventSession,
  insertVenue,
  listSessionRows,
  listSlots,
  listVenues as listVenueRows,
  sessionBundle,
  setSessionStatus as persistSessionStatus,
  venueExists,
} from '../store/gateway';
import type { EventKind, Prayer, SessionKind } from '../store/types';

export async function checkInContext(venueSlug?: string, presenceTokenSessionId?: string) {
  if (presenceTokenSessionId) {
    const bundle = await sessionBundle(presenceTokenSessionId);
    if (!bundle) return null;
    return {
      venueSlug: bundle.venue.slug,
      venueLabel: bundle.venue.label,
      sessionId: bundle.session.id,
      sessionKind: bundle.session.kind,
      prayer: bundle.occurrence?.prayer ?? null,
      prayerDate: bundle.occurrence?.prayerDate ?? null,
      title: bundle.event.title,
      status: bundle.session.status,
      opensAt: bundle.session.opensAt,
      closesAt: bundle.session.closesAt,
    };
  }
  if (!venueSlug) return null;
  const venue = await getVenueBySlug(venueSlug);
  if (!venue) return null;
  const now = new Date().toISOString();
  const open = (await listSessionRows()).find(
    (session) =>
      session.venueSlug === venue.slug &&
      session.status === 'open' &&
      session.opensAt <= now &&
      now < session.closesAt,
  );
  if (!open) {
    return {
      venueSlug: venue.slug,
      venueLabel: venue.label,
      sessionId: null,
      sessionKind: null,
      prayer: null,
      prayerDate: null,
      title: null,
      status: 'none' as const,
      opensAt: null,
      closesAt: null,
    };
  }
  return {
    venueSlug: venue.slug,
    venueLabel: venue.label,
    sessionId: open.id,
    sessionKind: open.kind,
    prayer: open.prayer,
    prayerDate: open.prayerDate,
    title: open.title,
    status: open.status,
    opensAt: open.opensAt,
    closesAt: open.closesAt,
  };
}

export async function listVenues() {
  return listVenueRows();
}

export async function createVenue(slug: string, label: string) {
  return insertVenue(slug, label, []);
}

export async function ensureRegionalVenue() {
  const existing = await getVenueBySlug('north-west');
  if (existing) return existing;
  return insertVenue('north-west', 'North West', defaultTimetable('north-west'));
}

export async function regionalCheckInView(now = new Date()) {
  const venue = await ensureRegionalVenue();
  const view = await venueCheckInView(venue.slug, now);
  if (!view) return null;
  return { ...view, selfReported: true as const };
}

export async function scheduledVenueView(venueSlug: string, now = new Date()) {
  const venue = await getVenueBySlug(venueSlug);
  if (!venue || !isOpenForCheckIn(venue)) return null;
  const detection = resolveScheduledCheckIn(await listSlots(venue.id), venue.id, now);
  return {
    venueId: venue.id,
    venueSlug: venue.slug,
    venueLabel: venue.label,
    presenceToken: null as string | null,
    selfReported: true as const,
    available: detection.available,
    date: detection.date,
    prayers: detection.available
      ? detection.slots.map((slot) => ({
          prayer: slot.prayer,
          label: slot.displayLabel,
          time: slot.time,
          ...windowBounds(slot),
        }))
      : [],
    credits: detection.available ? detection.credits : 0,
    next: detection.available ? null : detection.next,
    message: detection.available
      ? null
      : detection.next
        ? unavailableCopy(detection.next, detection.date)
        : 'This mosque has no prayer times yet, so check-in is unavailable.',
  };
}

export async function venueCheckInView(venueSlug: string, now = new Date()) {
  const venue = await getVenueBySlug(venueSlug);
  if (!venue) return null;
  const detection = resolveCheckIn(await listSlots(venue.id), venue.id, now);
  return {
    venueId: venue.id,
    venueSlug: venue.slug,
    venueLabel: venue.label,
    presenceToken: null as string | null,
    available: detection.available,
    date: detection.date,
    prayers: detection.available
      ? detection.slots.map((slot) => ({
          prayer: slot.prayer,
          label: slot.displayLabel,
          time: slot.time,
          ...windowBounds(slot),
        }))
      : [],
    credits: detection.available ? detection.credits : 0,
    next: detection.available ? null : detection.next,
    message: detection.available ? null : unavailableCopy(detection.next, detection.date),
  };
}

async function configuredWindow(input: { venueId: string; prayer?: Prayer; startsAt: Date }) {
  if (!input.prayer) return { before: 30, after: 30 };
  const date = londonDateString(input.startsAt);
  const friday = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short' }).format(input.startsAt) === 'Fri';
  const slot = applicableSlots(await listSlots(input.venueId), input.venueId, date, friday).find((item) => item.prayer === input.prayer);
  return { before: slot?.windowBeforeMin ?? 30, after: slot?.windowAfterMin ?? 30 };
}

export async function createEventSession(input: {
  venueId: string;
  eventKind: EventKind;
  title: string;
  sessionKind: SessionKind;
  prayer?: Prayer;
  startsAt: Date;
  endsAt: Date;
  opensAt?: Date;
  closesAt?: Date;
}) {
  if (!(await venueExists(input.venueId))) throw new Error('venue_missing');
  if (input.sessionKind === 'salat' && !input.prayer) throw new Error('prayer_required');
  const window = await configuredWindow(input);
  const opensAt = input.opensAt ?? new Date(input.startsAt.getTime() - window.before * 60_000);
  const closesAt = input.closesAt ?? new Date(input.startsAt.getTime() + window.after * 60_000);
  const created = await insertEventSession({
    venueId: input.venueId,
    eventKind: input.eventKind,
    title: input.title,
    sessionKind: input.sessionKind,
    prayer: input.prayer,
    prayerDate: input.prayer ? londonDateString(input.startsAt) : undefined,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    opensAt,
    closesAt,
  });
  return { event: { id: created.eventId }, session: { id: created.sessionId } };
}

export async function setSessionStatus(sessionId: string, status: 'open' | 'closed' | 'cancelled') {
  const ok = await persistSessionStatus(sessionId, status);
  if (!ok) throw new Error('missing');
  return { id: sessionId, status };
}

export async function sessionQr(sessionId: string) {
  const bundle = await sessionBundle(sessionId);
  if (!bundle) throw new Error('missing');
  const { token, expiresAt } = issuePresenceToken({
    venueId: bundle.event.venueId,
    sessionId: bundle.session.id,
  });
  return { token, expiresAt: expiresAt.toISOString(), sessionId: bundle.session.id };
}

export async function listSessions() {
  return listSessionRows();
}
