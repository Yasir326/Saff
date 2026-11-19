import { describe, expect, it } from 'vitest';
import { londonLocalToUtc } from './periods';
import { defaultTimetable, resolveCheckIn, type PrayerSlot } from './timetable';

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

  it('keeps the window half-open', () => {
    expect(resolveCheckIn(rows, 'venue', at('2026-11-18', '13:00')).available).toBe(true);
    expect(resolveCheckIn(rows, 'venue', at('2026-11-18', '14:00')).available).toBe(false);
  });

  it('names the next prayer outside a window', () => {
    const detection = resolveCheckIn(rows, 'venue', at('2026-11-18', '15:30'));
    expect(detection.available).toBe(false);
    if (detection.available) return;
    expect(detection.next).toMatchObject({ prayer: 'maghrib', time: '16:30', date: '2026-11-18' });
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
    expect(before.available).toBe(false);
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
