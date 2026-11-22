import { describe, expect, it } from 'vitest';
import { londonLocalToUtc } from './periods';
import { defaultTimetable, describeDayWindows, resolveCheckIn, resolveScheduledCheckIn, slotChangeError, unavailableCopy, type PrayerSlot } from './timetable';

function slots(): PrayerSlot[] {
  return defaultTimetable('venue').map((slot, index) => ({ ...slot, id: `s${index}` }));
}

function at(date: string, time: string): Date {
  return londonLocalToUtc(date, time);
}

describe('prayer timetable', () => {
  const rows = slots();

  it('records Zuhr and Asr together inside the shared window', () => {
    const detection = resolveCheckIn(rows, 'venue', at('2026-11-18', '13:30'));
    expect(detection.available).toBe(true);
    if (!detection.available) return;
    expect(detection.slots.map((slot) => slot.prayer)).toEqual(['zuhr', 'asr']);
    expect(detection.credits).toBe(2);
  });

  it('logs a check-in at any time as the closest prayer', () => {
    const before = resolveCheckIn(rows, 'venue', at('2026-11-18', '12:35'));
    const after = resolveCheckIn(rows, 'venue', at('2026-11-18', '15:30'));
    const night = resolveCheckIn(rows, 'venue', at('2026-11-18', '02:00'));
    expect(before.available && before.slots.map((slot) => slot.prayer)).toEqual(['zuhr', 'asr']);
    expect(after.available && after.slots.map((slot) => slot.prayer)).toEqual(['maghrib']);
    expect(night.available && night.slots.map((slot) => slot.prayer)).toEqual(['fajr']);
  });

  it('prefers the later prayer when two are equally close', () => {
    const detection = resolveCheckIn(rows, 'venue', at('2026-11-18', '10:00'));
    expect(detection.available).toBe(true);
    if (!detection.available) return;
    expect(detection.slots.map((slot) => slot.prayer)).toEqual(['zuhr', 'asr']);
  });

  it('credits the closer prayer when windows overlap', () => {
    const widened = rows.map((slot) => {
      if (slot.prayer === 'zuhr' || slot.prayer === 'asr') return { ...slot, windowAfterMin: 120 };
      if (slot.prayer === 'maghrib') return { ...slot, windowBeforeMin: 90 };
      return slot;
    });
    const detection = resolveCheckIn(widened, 'venue', at('2026-11-18', '15:10'));
    expect(detection.available).toBe(true);
    if (!detection.available) return;
    expect(detection.slots.map((slot) => slot.prayer)).toEqual(['maghrib']);
  });

  it('lists one window for each check-in, including the combined midday prayers', () => {
    expect(describeDayWindows(rows, 'venue', at('2026-11-18', '10:00'))).toEqual([
      { label: 'Fajr', time: '06:30', opensAt: '06:00', closesAt: '07:00' },
      { label: 'Zuhr and Asr', time: '13:30', opensAt: '13:00', closesAt: '14:00' },
      { label: 'Maghrib', time: '16:30', opensAt: '16:00', closesAt: '17:00' },
      { label: 'Isha', time: '20:00', opensAt: '19:30', closesAt: '20:30' },
    ]);
  });

  it('names the next prayer when the timetable has not started', () => {
    const detection = resolveCheckIn([], 'venue', at('2026-11-18', '15:30'));
    expect(detection.available).toBe(false);
    if (detection.available) return;
    expect(detection.next).toBeNull();
    expect(unavailableCopy(detection.next, detection.date)).toContain('No further prayer');
  });

  it('credits Friday Jummah as Zuhr together with Asr', () => {
    const detection = resolveCheckIn(rows, 'venue', at('2026-11-20', '13:30'));
    expect(detection.available).toBe(true);
    if (!detection.available) return;
    expect(detection.slots.map((slot) => slot.displayLabel)).toEqual(['Jummah', 'Asr']);
    expect(detection.slots.map((slot) => slot.prayer)).toEqual(['zuhr', 'asr']);
  });

  it('uses a future timetable only after its effective date', () => {
    const currentIsha = rows.find((slot) => slot.dayKind === 'daily' && slot.prayer === 'isha')!;
    const future = [
      ...rows.map((slot) =>
        slot.id === currentIsha.id ? { ...slot, effectiveTo: '2026-12-01' } : slot,
      ),
      { ...currentIsha, id: 'future-isha', effectiveFrom: '2026-12-01', time: '19:15' },
    ];
    const before = resolveCheckIn(future, 'venue', at('2026-11-18', '19:20'));
    expect(before.available).toBe(true);
    if (!before.available) return;
    expect(before.slots[0]).toMatchObject({ prayer: 'isha', time: '20:00' });
    const after = resolveCheckIn(future, 'venue', at('2026-12-02', '19:20'));
    expect(after.available).toBe(true);
    if (!after.available) return;
    expect(after.slots.map((slot) => slot.prayer)).toEqual(['isha']);
    expect(resolveCheckIn(future, 'venue', at('2026-12-02', '06:30')).available).toBe(true);
  });

  it('lets a temporary override replace one prayer time', () => {
    const override: PrayerSlot = {
      ...rows.find((slot) => slot.dayKind === 'daily' && slot.prayer === 'maghrib')!,
      id: 'override',
      time: '17:05',
      effectiveFrom: '2026-11-18',
      effectiveTo: '2026-11-19',
      override: true,
    };
    const detection = resolveCheckIn([...rows, override], 'venue', at('2026-11-18', '17:05'));
    expect(detection.available).toBe(true);
    if (!detection.available) return;
    expect(detection.slots[0]).toMatchObject({ prayer: 'maghrib', time: '17:05' });
  });
});

describe('scheduled venue check-in', () => {
  const rows = slots();

  it('accepts a prayer only inside its window and names the next one outside it', () => {
    const inside = resolveScheduledCheckIn(rows, 'venue', at('2026-11-18', '13:20'));
    const between = resolveScheduledCheckIn(rows, 'venue', at('2026-11-18', '15:00'));
    const empty = resolveScheduledCheckIn([], 'venue', at('2026-11-18', '13:30'));
    expect(inside.available && inside.slots.map((slot) => slot.prayer)).toEqual(['zuhr', 'asr']);
    expect(between.available).toBe(false);
    if (between.available) return;
    expect(between.next?.prayer).toBe('maghrib');
    expect(empty.available).toBe(false);
  });

  it('rejects a combined prayer that does not share the time', () => {
    const asr = rows.find((slot) => slot.dayKind === 'daily' && slot.prayer === 'asr')!;
    const error = slotChangeError(rows, { ...asr, time: '14:00' });
    expect(error).toMatch(/same congregational time/);
  });
});
