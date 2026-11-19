import { addCalendarDays, londonClock } from './periods';

export const PRAYERS = ['fajr', 'zuhr', 'asr', 'maghrib', 'isha'] as const;
export type Prayer = (typeof PRAYERS)[number];
export type DayKind = 'daily' | 'friday';

export type PrayerSlot = {
  id: string;
  venueId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  dayKind: DayKind;
  prayer: Prayer;
  /** Shown instead of the prayer name. Friday Zuhr uses "Jummah". */
  label: string | null;
  /** Europe/London congregational time, HH:mm. */
  time: string;
  windowBeforeMin: number;
  windowAfterMin: number;
  /** Slots that share a group and the same time are one check-in. */
  combineGroup: string | null;
  override: boolean;
};

export type ResolvedSlot = PrayerSlot & { displayLabel: string };

export type NextPrayer = {
  date: string;
  time: string;
  label: string;
  prayer: Prayer;
};

export type Detection =
  | { available: true; date: string; slots: ResolvedSlot[]; credits: number }
  | { available: false; date: string; next: NextPrayer | null };

const PRAYER_TITLES: Record<Prayer, string> = {
  fajr: 'Fajr',
  zuhr: 'Zuhr',
  asr: 'Asr',
  maghrib: 'Maghrib',
  isha: 'Isha',
};

export function prayerTitle(prayer: Prayer): string {
  return PRAYER_TITLES[prayer];
}

export function isPrayer(value: string): value is Prayer {
  return (PRAYERS as readonly string[]).includes(value);
}

export function timeToMinutes(time: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) throw new Error('Invalid time');
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) throw new Error('Invalid time');
  return hours * 60 + minutes;
}

export function slotDisplayLabel(slot: Pick<PrayerSlot, 'prayer' | 'label'>): string {
  return slot.label?.trim() || prayerTitle(slot.prayer);
}

function covers(slot: PrayerSlot, date: string): boolean {
  return slot.effectiveFrom <= date && (slot.effectiveTo === null || date < slot.effectiveTo);
}

function latest(slots: PrayerSlot[]): PrayerSlot | undefined {
  return [...slots].sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
}

/** Latest slot per prayer for one London date. Friday rows replace that prayer only. */
export function applicableSlots(all: PrayerSlot[], venueId: string, date: string, isFriday: boolean): PrayerSlot[] {
  const covering = all.filter((slot) => slot.venueId === venueId && covers(slot, date));
  const regular = covering.filter((slot) => !slot.override);
  const overrides = covering.filter((slot) => slot.override);
  const base: PrayerSlot[] = [];
  for (const prayer of PRAYERS) {
    const pool = regular.filter((slot) => slot.prayer === prayer);
    const friday = pool.filter((slot) => slot.dayKind === 'friday');
    const daily = pool.filter((slot) => slot.dayKind === 'daily');
    const chosen = latest(isFriday && friday.length > 0 ? friday : daily);
    if (chosen) base.push(chosen);
  }
  return base.map((slot) => {
    const preferred = overrides.filter(
      (item) => item.prayer === slot.prayer && (isFriday ? item.dayKind === 'friday' : item.dayKind === 'daily'),
    );
    const fallback =
      isFriday && preferred.length === 0
        ? overrides.filter((item) => item.prayer === slot.prayer && item.dayKind === 'daily')
        : preferred;
    return latest(fallback) ?? slot;
  });
}

function inWindow(slot: PrayerSlot, minutes: number): boolean {
  const start = timeToMinutes(slot.time) - slot.windowBeforeMin;
  const end = timeToMinutes(slot.time) + slot.windowAfterMin;
  return minutes >= start && minutes < end;
}

function withLabels(slots: PrayerSlot[]): ResolvedSlot[] {
  return slots
    .map((slot) => ({ ...slot, displayLabel: slotDisplayLabel(slot) }))
    .sort((a, b) => PRAYERS.indexOf(a.prayer) - PRAYERS.indexOf(b.prayer));
}

function expandGroup(daySlots: PrayerSlot[], active: PrayerSlot[]): PrayerSlot[] {
  const groups = new Set(active.map((slot) => slot.combineGroup).filter((group): group is string => Boolean(group)));
  const included = new Map<Prayer, PrayerSlot>();
  for (const slot of active) included.set(slot.prayer, slot);
  for (const slot of daySlots) {
    if (!slot.combineGroup || !groups.has(slot.combineGroup)) continue;
    const partner = active.find((item) => item.combineGroup === slot.combineGroup && item.time === slot.time);
    if (partner) included.set(slot.prayer, slot);
  }
  return [...included.values()];
}

function chooseActive(daySlots: PrayerSlot[], minutes: number): PrayerSlot[] {
  const active = daySlots.filter((slot) => inWindow(slot, minutes));
  if (active.length === 0) return [];
  const groups = new Map<string, PrayerSlot[]>();
  for (const slot of active) {
    const key = slot.combineGroup ?? `solo:${slot.prayer}`;
    groups.set(key, [...(groups.get(key) ?? []), slot]);
  }
  if (groups.size === 1) return expandGroup(daySlots, active);
  let best: PrayerSlot[] = active;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const group of groups.values()) {
    const distance = Math.min(...group.map((slot) => Math.abs(timeToMinutes(slot.time) - minutes)));
    if (distance < bestDistance) {
      best = group;
      bestDistance = distance;
    }
  }
  return expandGroup(daySlots, best);
}

function nextOnDay(daySlots: PrayerSlot[], date: string, afterMinutes: number): NextPrayer | null {
  const upcoming = [...daySlots]
    .filter((slot) => timeToMinutes(slot.time) > afterMinutes)
    .sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));
  const next = upcoming[0];
  if (!next) return null;
  return { date, time: next.time, label: slotDisplayLabel(next), prayer: next.prayer };
}

export function resolveCheckIn(all: PrayerSlot[], venueId: string, now = new Date()): Detection {
  const clock = londonClock(now);
  const today = applicableSlots(all, venueId, clock.date, clock.isFriday);
  const active = chooseActive(today, clock.minutes);
  if (active.length > 0) {
    const slots = withLabels(active);
    return { available: true, date: clock.date, slots, credits: slots.length };
  }
  const later = nextOnDay(today, clock.date, clock.minutes);
  if (later) return { available: false, date: clock.date, next: later };
  const tomorrow = addCalendarDays(clock.date, 1);
  const tomorrowFriday = londonClock(new Date(`${tomorrow}T12:00:00Z`)).isFriday;
  const tomorrowSlots = applicableSlots(all, venueId, tomorrow, tomorrowFriday);
  const first = nextOnDay(tomorrowSlots, tomorrow, -1);
  return { available: false, date: clock.date, next: first };
}

export function unavailableCopy(next: NextPrayer | null, today: string): string {
  if (!next) return 'Check-in is currently unavailable. No further prayer is scheduled.';
  const when = next.date === today ? `at ${next.time}` : `on ${next.date} at ${next.time}`;
  return `Check-in is currently unavailable. Next prayer: ${next.label} ${when}.`;
}

export function defaultTimetable(venueId: string, effectiveFrom = '2024-11-01'): Omit<PrayerSlot, 'id'>[] {
  const windowBeforeMin = 30;
  const windowAfterMin = 30;
  const daily: [Prayer, string, string | null, string | null][] = [
    ['fajr', '06:30', null, null],
    ['zuhr', '13:30', 'midday', null],
    ['asr', '13:30', 'midday', null],
    ['maghrib', '16:30', null, null],
    ['isha', '20:00', null, null],
  ];
  const friday: [Prayer, string, string | null, string | null][] = [
    ['fajr', '06:30', null, null],
    ['zuhr', '13:30', 'friday-midday', 'Jummah'],
    ['asr', '13:30', 'friday-midday', null],
    ['maghrib', '16:30', null, null],
    ['isha', '20:00', null, null],
  ];
  const rows: Omit<PrayerSlot, 'id'>[] = [];
  for (const [prayer, time, combineGroup, label] of daily) {
    rows.push({
      venueId,
      effectiveFrom,
      effectiveTo: null,
      dayKind: 'daily',
      prayer,
      label,
      time,
      windowBeforeMin,
      windowAfterMin,
      combineGroup,
      override: false,
    });
  }
  for (const [prayer, time, combineGroup, label] of friday) {
    rows.push({
      venueId,
      effectiveFrom,
      effectiveTo: null,
      dayKind: 'friday',
      prayer,
      label,
      time,
      windowBeforeMin,
      windowAfterMin,
      combineGroup,
      override: false,
    });
  }
  return rows;
}
