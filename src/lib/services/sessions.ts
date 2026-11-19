import 'server-only';
import { randomUUID } from 'node:crypto';
import { londonDateString } from '../periods';
import { issuePresenceToken } from '../presence';
import { applicableSlots, defaultTimetable, resolveCheckIn, unavailableCopy } from '../timetable';
import { getStore, getVenueBySlug, getOpenSessionForVenue } from '../store/memory';
import type { EventKind, Prayer, SessionKind } from '../store/types';

export function checkInContext(venueSlug?: string, presenceTokenSessionId?: string) {
  const store = getStore();
  if (presenceTokenSessionId) {
    const session = store.sessions.find((s) => s.id === presenceTokenSessionId);
    if (!session) return null;
    const event = store.events.find((e) => e.id === session.eventId);
    const venue = event ? store.venues.find((v) => v.id === event.venueId) : undefined;
    const occ = session.salatOccurrenceId
      ? store.salatOccurrences.find((o) => o.id === session.salatOccurrenceId)
      : undefined;
    return {
      venueSlug: venue?.slug ?? null,
      venueLabel: venue?.label ?? null,
      sessionId: session.id,
      sessionKind: session.kind,
      prayer: occ?.prayer ?? null,
      prayerDate: occ?.prayerDate ?? null,
      title: event?.title ?? null,
      status: session.status,
      opensAt: session.opensAt,
      closesAt: session.closesAt,
    };
  }

  if (!venueSlug) return null;
  const venue = getVenueBySlug(venueSlug);
  if (!venue) return null;
  const session = getOpenSessionForVenue(venue.id);
  if (!session) {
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
  const event = store.events.find((e) => e.id === session.eventId);
  const occ = session.salatOccurrenceId
    ? store.salatOccurrences.find((o) => o.id === session.salatOccurrenceId)
    : undefined;
  return {
    venueSlug: venue.slug,
    venueLabel: venue.label,
    sessionId: session.id,
    sessionKind: session.kind,
    prayer: occ?.prayer ?? null,
    prayerDate: occ?.prayerDate ?? null,
    title: event?.title ?? null,
    status: session.status,
    opensAt: session.opensAt,
    closesAt: session.closesAt,
  };
}

export function listVenues() {
  return getStore().venues.map((v) => ({ id: v.id, slug: v.slug, label: v.label, active: v.active }));
}

export function createVenue(slug: string, label: string) {
  const store = getStore();
  if (store.venues.some((v) => v.slug === slug)) throw new Error('slug_taken');
  const venue = { id: randomUUID(), slug, label, active: true };
  store.venues.push(venue);
  for (const slot of defaultTimetable(venue.id)) {
    store.prayerSlots.push({ ...slot, id: randomUUID() });
  }
  return venue;
}

export function venueCheckInView(venueSlug: string, now = new Date()) {
  const venue = getVenueBySlug(venueSlug);
  if (!venue) return null;
  const detection = resolveCheckIn(getStore().prayerSlots, venue.id, now);
  return {
    venueId: venue.id,
    venueSlug: venue.slug,
    venueLabel: venue.label,
    presenceToken: null as string | null,
    available: detection.available,
    date: detection.date,
    prayers: detection.available
      ? detection.slots.map((slot) => ({ prayer: slot.prayer, label: slot.displayLabel, time: slot.time }))
      : [],
    credits: detection.available ? detection.credits : 0,
    next: detection.available ? null : detection.next,
    message: detection.available
      ? null
      : unavailableCopy(detection.next, detection.date),
  };
}

function configuredWindow(input: { venueId: string; prayer?: Prayer; startsAt: Date }): { before: number; after: number } {
  if (!input.prayer) return { before: 30, after: 30 };
  const date = londonDateString(input.startsAt);
  const friday = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short' }).format(input.startsAt) === 'Fri';
  const slot = applicableSlots(getStore().prayerSlots, input.venueId, date, friday).find((item) => item.prayer === input.prayer);
  return { before: slot?.windowBeforeMin ?? 30, after: slot?.windowAfterMin ?? 30 };
}

export function createEventSession(input: {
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
  const store = getStore();
  const venue = store.venues.find((v) => v.id === input.venueId);
  if (!venue) throw new Error('venue_missing');

  const event = {
    id: randomUUID(),
    venueId: venue.id,
    kind: input.eventKind,
    title: input.title,
  };
  store.events.push(event);

  let salatOccurrenceId: string | null = null;
  if (input.sessionKind === 'salat') {
    if (!input.prayer) throw new Error('prayer_required');
    const prayerDate = londonDateString(input.startsAt);
    let occ = store.salatOccurrences.find(
      (o) => o.prayerDate === prayerDate && o.prayer === input.prayer,
    );
    if (!occ) {
      occ = { id: randomUUID(), prayerDate, prayer: input.prayer };
      store.salatOccurrences.push(occ);
    }
    salatOccurrenceId = occ.id;
  }

  const window = configuredWindow(input);
  const opensAt = input.opensAt ?? new Date(input.startsAt.getTime() - window.before * 60_000);
  const closesAt = input.closesAt ?? new Date(input.startsAt.getTime() + window.after * 60_000);

  const session = {
    id: randomUUID(),
    eventId: event.id,
    kind: input.sessionKind,
    salatOccurrenceId,
    startsAt: input.startsAt.toISOString(),
    endsAt: input.endsAt.toISOString(),
    opensAt: opensAt.toISOString(),
    closesAt: closesAt.toISOString(),
    status: 'draft' as const,
  };
  store.sessions.push(session);
  return { event, session };
}

export function setSessionStatus(sessionId: string, status: 'open' | 'closed' | 'cancelled') {
  const store = getStore();
  const session = store.sessions.find((s) => s.id === sessionId);
  if (!session) throw new Error('missing');
  session.status = status;
  return session;
}

export function sessionQr(sessionId: string) {
  const store = getStore();
  const session = store.sessions.find((s) => s.id === sessionId);
  if (!session) throw new Error('missing');
  const event = store.events.find((e) => e.id === session.eventId);
  if (!event) throw new Error('missing');
  const { token, expiresAt } = issuePresenceToken({
    venueId: event.venueId,
    sessionId: session.id,
  });
  return { token, expiresAt: expiresAt.toISOString(), sessionId: session.id };
}

export function listSessions() {
  const store = getStore();
  return store.sessions.map((s) => {
    const event = store.events.find((e) => e.id === s.eventId);
    const venue = event ? store.venues.find((v) => v.id === event.venueId) : undefined;
    const occ = s.salatOccurrenceId
      ? store.salatOccurrences.find((o) => o.id === s.salatOccurrenceId)
      : undefined;
    const status = s.status;
    return {
      id: s.id,
      title: event?.title ?? '',
      venueLabel: venue?.label ?? '',
      venueSlug: venue?.slug ?? '',
      kind: s.kind,
      prayer: occ?.prayer ?? null,
      prayerDate: occ?.prayerDate ?? null,
      status,
      opensAt: s.opensAt,
      closesAt: s.closesAt,
    };
  });
}
