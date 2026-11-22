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
  opensAt: string;
  closesAt: string;
};

export type DayWindow = {
  label: string;
  time: string;
  opensAt: string;
  closesAt: string;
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

export function minutesToTime(total: number): string {
  const wrapped = ((total % 1440) + 1440) % 1440;
  const hours = Math.floor(wrapped / 60);
  const minutes = wrapped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** Inclusive start and exclusive end around the congregational time. */
export function windowBounds(slot: Pick<PrayerSlot, 'time' | 'windowBeforeMin' | 'windowAfterMin'>): {
  opensAt: string;
  closesAt: string;
} {
  const at = timeToMinutes(slot.time);
  return {
    opensAt: minutesToTime(at - slot.windowBeforeMin),
    closesAt: minutesToTime(at + slot.windowAfterMin),
  };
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

/** The combine-group whose congregational time is nearest to now. An equal distance uses the later prayer. */
function closestGroup(daySlots: PrayerSlot[], minutes: number): PrayerSlot[] {
  let best: PrayerSlot[] = [];
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestTime = -1;
  const seen = new Set<string>();
  for (const slot of daySlots) {
    const key = slot.combineGroup ?? `solo:${slot.prayer}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const time = timeToMinutes(slot.time);
    const away = Math.abs(time - minutes);
    if (away < bestDistance || (away === bestDistance && time > bestTime)) {
      best = expandGroup(daySlots, [slot]);
      bestDistance = away;
      bestTime = time;
    }
  }
  return best;
}

function nextOnDay(daySlots: PrayerSlot[], date: string, afterMinutes: number): NextPrayer | null {
  const upcoming = [...daySlots]
    .filter((slot) => timeToMinutes(slot.time) - slot.windowBeforeMin > afterMinutes)
    .sort(
      (a, b) =>
        timeToMinutes(a.time) - timeToMinutes(b.time) || PRAYERS.indexOf(a.prayer) - PRAYERS.indexOf(b.prayer),
    );
  const next = upcoming[0];
  if (!next) return null;
  const labels = withLabels(expandGroup(daySlots, [next])).map((slot) => slot.displayLabel);
  const bounds = windowBounds(next);
  return {
    date,
    time: next.time,
    label: labels.join(' and '),
    prayer: next.prayer,
    opensAt: bounds.opensAt,
    closesAt: bounds.closesAt,
  };
}

/** One row per check-in. Combined prayers that share a time share one window. */
export function describeDayWindows(all: PrayerSlot[], venueId: string, now = new Date()): DayWindow[] {
  const clock = londonClock(now);
  const today = applicableSlots(all, venueId, clock.date, clock.isFriday);
  const seen = new Set<string>();
  const rows: DayWindow[] = [];
  for (const slot of today) {
    const key = slot.combineGroup ?? `solo:${slot.prayer}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const bounds = windowBounds(slot);
    rows.push({
      label: withLabels(expandGroup(today, [slot])).map((item) => item.displayLabel).join(' and '),
      time: slot.time,
      opensAt: bounds.opensAt,
      closesAt: bounds.closesAt,
    });
  }
  return rows.sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));
}

export function checkInWindowCopy(slots: ResolvedSlot[]): string {
  const labels = slots.map((slot) => slot.displayLabel).join(' and ');
  const counted = slots.length > 1 ? `${labels} (${slots.length} Salat)` : labels;
  return `This check-in counts as ${counted}, the closest prayer at ${slots[0].time}.`;
}

function windowContains(slot: PrayerSlot, minutes: number): boolean {
  const at = timeToMinutes(slot.time);
  const start = at - slot.windowBeforeMin;
  const end = at + slot.windowAfterMin;
  if (start >= 0 && end <= 1440) return minutes >= start && minutes < end;
  const opens = ((start % 1440) + 1440) % 1440;
  const closes = ((end % 1440) + 1440) % 1440;
  if (opens === closes) return true;
  if (opens < closes) return minutes >= opens && minutes < closes;
  return minutes >= opens || minutes < closes;
}

function openGroups(daySlots: PrayerSlot[], minutes: number): PrayerSlot[][] {
  const seen = new Set<string>();
  const groups: PrayerSlot[][] = [];
  for (const slot of daySlots) {
    const key = slot.combineGroup ?? `solo:${slot.prayer}`;
    if (seen.has(key) || !windowContains(slot, minutes)) continue;
    seen.add(key);
    groups.push(expandGroup(daySlots, [slot]));
  }
  return groups;
}

/** Salat check-in is available only inside the selected venue's configured window. */
export function resolveScheduledCheckIn(all: PrayerSlot[], venueId: string, now = new Date()): Detection {
  const clock = londonClock(now);
  const today = applicableSlots(all, venueId, clock.date, clock.isFriday);
  const groups = openGroups(today, clock.minutes);
  if (groups.length > 0) {
    const best = groups
      .map((group) => ({ group, time: timeToMinutes(group[0].time) }))
      .sort((a, b) => Math.abs(a.time - clock.minutes) - Math.abs(b.time - clock.minutes) || b.time - a.time)[0];
    const slots = withLabels(best.group);
    return { available: true, date: clock.date, slots, credits: slots.length };
  }
  const later = nextOnDay(today, clock.date, clock.minutes);
  if (later) return { available: false, date: clock.date, next: later };
  const tomorrow = addCalendarDays(clock.date, 1);
  const tomorrowFriday = londonClock(new Date(`${tomorrow}T12:00:00Z`)).isFriday;
  const tomorrowSlots = applicableSlots(all, venueId, tomorrow, tomorrowFriday);
  return { available: false, date: clock.date, next: nextOnDay(tomorrowSlots, tomorrow, -1) };
}

function rangesOverlap(a: PrayerSlot, b: PrayerSlot): boolean {
  const aTo = a.effectiveTo ?? '9999-12-31';
  const bTo = b.effectiveTo ?? '9999-12-31';
  return a.effectiveFrom < bTo && b.effectiveFrom < aTo;
}

/** Rejects overlapping versions and combined prayers that do not share a time. */
export function slotChangeError(existing: PrayerSlot[], candidate: PrayerSlot): string | null {
  const clash = existing.find(
    (slot) =>
      slot.id !== candidate.id &&
      slot.venueId === candidate.venueId &&
      slot.prayer === candidate.prayer &&
      slot.dayKind === candidate.dayKind &&
      slot.override === candidate.override &&
      rangesOverlap(slot, candidate),
  );
  if (clash) return 'That prayer already has a timetable covering these dates.';
  if (!candidate.combineGroup) return null;
  const partner = existing.find(
    (slot) =>
      slot.id !== candidate.id &&
      slot.venueId === candidate.venueId &&
      slot.dayKind === candidate.dayKind &&
      slot.combineGroup === candidate.combineGroup &&
      slot.time !== candidate.time &&
      rangesOverlap(slot, candidate),
  );
  return partner ? 'Combined prayers must use the same congregational time.' : null;
}

export function resolveCheckIn(all: PrayerSlot[], venueId: string, now = new Date()): Detection {
  const clock = londonClock(now);
  const today = applicableSlots(all, venueId, clock.date, clock.isFriday);
  const active = closestGroup(today, clock.minutes);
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
  const when =
    next.date === today
      ? `from ${next.opensAt} until ${next.closesAt}`
      : `on ${next.date} from ${next.opensAt} until ${next.closesAt}`;
  return `Check-in is currently unavailable. Next window: ${next.label} ${when} (prayer at ${next.time}).`;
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
