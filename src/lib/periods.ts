/** Europe/London calendar helpers. Half-open [start, end). */

export type PeriodKind = 'day' | 'week' | 'month' | 'year';

const LONDON = 'Europe/London';

function londonParts(date: Date): { y: number; m: number; d: number; weekday: number } {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: LONDON,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };
  return {
    y: Number(parts.year),
    m: Number(parts.month),
    d: Number(parts.day),
    weekday: weekdayMap[parts.weekday!] ?? 1,
  };
}

export function londonDateString(date = new Date()): string {
  const { y, m, d } = londonParts(date);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Wall-clock in Europe/London, including BST/GMT changes. */
export function londonClock(date = new Date()): {
  date: string;
  minutes: number;
  weekday: number;
  isFriday: boolean;
} {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: LONDON,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour === '24' ? '0' : parts.hour);
  const minute = Number(parts.minute);
  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };
  const weekday = weekdayMap[parts.weekday!] ?? 1;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: hour * 60 + minute,
    weekday,
    isFriday: weekday === 5,
  };
}

/** Convert a Europe/London civil date and HH:mm to a UTC instant. */
export function londonLocalToUtc(date: string, time: string): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const utcGuess = new Date(Date.UTC(y, mo - 1, d, h, mi, 0));
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: LONDON,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(fmt.formatToParts(utcGuess).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour === '24' ? '0' : parts.hour);
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    hour,
    Number(parts.minute),
    0,
  );
  return new Date(utcGuess.getTime() - (asUtc - utcGuess.getTime()));
}

export function parseDateOnly(value: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

export function addCalendarDays(date: string, delta: number): string {
  const p = parseDateOnly(date);
  if (!p) throw new Error('Invalid date');
  return addDays(p.y, p.m, p.d, delta);
}

function addDays(y: number, m: number, d: number, delta: number): string {
  const utc = Date.UTC(y, m - 1, d + delta);
  const dt = new Date(utc);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/** Khuddam year: 1 Nov → 31 Oct. Returns [start, endExclusive). */
export function khuddamYearRange(anchor: string): { start: string; end: string } {
  const p = parseDateOnly(anchor);
  if (!p) throw new Error('Invalid anchor');
  const startYear = p.m >= 11 ? p.y : p.y - 1;
  return {
    start: `${startYear}-11-01`,
    end: `${startYear + 1}-11-01`,
  };
}

export function weekRange(anchor: string): { start: string; end: string } {
  const p = parseDateOnly(anchor);
  if (!p) throw new Error('Invalid anchor');
  // Use noon UTC to land on the intended London calendar day for weekday calc.
  const noon = new Date(Date.UTC(p.y, p.m - 1, p.d, 12));
  const { weekday } = londonParts(noon);
  const mondayOffset = weekday - 1;
  const start = addDays(p.y, p.m, p.d, -mondayOffset);
  const sp = parseDateOnly(start)!;
  return { start, end: addDays(sp.y, sp.m, sp.d, 7) };
}

export function monthRange(anchor: string): { start: string; end: string } {
  const p = parseDateOnly(anchor);
  if (!p) throw new Error('Invalid anchor');
  const start = `${p.y}-${String(p.m).padStart(2, '0')}-01`;
  const nextM = p.m === 12 ? 1 : p.m + 1;
  const nextY = p.m === 12 ? p.y + 1 : p.y;
  return { start, end: `${nextY}-${String(nextM).padStart(2, '0')}-01` };
}

export function dayRange(anchor: string): { start: string; end: string } {
  const p = parseDateOnly(anchor);
  if (!p) throw new Error('Invalid anchor');
  return { start: anchor, end: addDays(p.y, p.m, p.d, 1) };
}

export function yearRange(anchor: string): { start: string; end: string } {
  return khuddamYearRange(anchor);
}

export function periodRange(period: PeriodKind, anchor: string): { start: string; end: string } {
  switch (period) {
    case 'day':
      return dayRange(anchor);
    case 'week':
      return weekRange(anchor);
    case 'month':
      return monthRange(anchor);
    case 'year':
      return yearRange(anchor);
  }
}

export function shiftPeriodAnchor(anchor: string, period: PeriodKind, direction: -1 | 1): string {
  const range = periodRange(period, anchor);
  return direction < 0 ? addCalendarDays(range.start, -1) : range.end;
}

export function dateInRange(date: string, start: string, end: string): boolean {
  return date >= start && date < end;
}
