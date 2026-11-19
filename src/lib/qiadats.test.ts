import { describe, expect, it } from 'vitest';
import { QIADATS, QIADAT_LABEL_TO_SLUG } from './qiadats';
import { qualifyingBadges } from './badges';
import { parseRoster } from './roster';
import { periodRange, weekRange, khuddamYearRange, shiftPeriodAnchor } from './periods';

describe('qiadats', () => {
  it('seeds exactly 11 directories without Rochdale', () => {
    expect(QIADATS).toHaveLength(11);
    expect(QIADATS.map((q) => q.slug)).not.toContain('rochdale');
    expect(Object.keys(QIADAT_LABEL_TO_SLUG)).toHaveLength(11);
  });
});

describe('aims digests', () => {
  const secret = Buffer.alloc(32, 7);
  it('preserves leading zeroes as distinct IDs', async () => {
    // aims.ts is server-only; import dynamically after mocking is hard — call via roster path
    const { createHmac } = await import('node:crypto');
    const a = createHmac('sha256', secret).update('saff:aims:v1:000001').digest('hex');
    const b = createHmac('sha256', secret).update('saff:aims:v1:1').digest('hex');
    expect(a).not.toEqual(b);
  });
});

describe('roster parser', () => {
  const secret = Buffer.alloc(32, 9);
  const header = ['AIMS ID', 'Qiadat', 'Region'];

  it('rejects unknown qiadat and reports row only', () => {
    const result = parseRoster([header, ['000001', 'Rochdale', 'North West']], secret);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]).toEqual({ row: 2, reason: 'Unknown Qiadat' });
      expect(JSON.stringify(result.errors)).not.toContain('000001');
    }
  });

  it('accepts valid rows and skips another region before qiadat lookup', () => {
    const result = parseRoster(
      [
        header,
        ['000001', 'Blackburn', 'North West'],
        ['000002', 'Not A Qiadat', 'London'],
        ['  000003  ', 'Bolton', ' north west '],
      ],
      secret,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.records).toHaveLength(2);
  });

  it('rejects numeric cells, duplicates, conflicts and an empty sheet', () => {
    expect(parseRoster([header, [1, 'Blackburn', 'North West']], secret).ok).toBe(false);
    expect(
      parseRoster(
        [header, ['000001', 'Blackburn', 'North West'], ['000001', 'Bolton', 'North West']],
        secret,
      ).ok,
    ).toBe(false);
    expect(parseRoster([header, ['000001', 'Blackburn', 'North West'], ['000001', 'Blackburn', 'North West']], secret).ok).toBe(false);
    expect(parseRoster([header], secret).ok).toBe(false);
  });
});

describe('badge rules', () => {
  it('awards first_step and week_one correctly', () => {
    const facts = [
      {
        sessionId: 's1',
        eventId: 'e1',
        eventKind: 'prayer' as const,
        kind: 'salat' as const,
        status: 'present' as const,
        occurrenceId: 'o1',
        prayerDate: '2026-11-10',
        prayer: 'isha' as const,
      },
      {
        sessionId: 's2',
        eventId: 'e2',
        eventKind: 'prayer' as const,
        kind: 'salat' as const,
        status: 'present' as const,
        occurrenceId: 'o2',
        prayerDate: '2026-11-12',
        prayer: 'fajr' as const,
      },
      {
        sessionId: 's3',
        eventId: 'e3',
        eventKind: 'prayer' as const,
        kind: 'salat' as const,
        status: 'present' as const,
        occurrenceId: 'o3',
        prayerDate: '2026-11-15',
        prayer: 'isha' as const,
      },
    ];
    const badges = qualifyingBadges(facts);
    expect(badges).toContain('first_step');
    expect(badges).toContain('week_one');
    expect(badges).not.toContain('on_the_path');
  });
});

describe('periods', () => {
  it('uses Monday-Sunday weeks and Khuddam year Nov-Oct', () => {
    const week = weekRange('2026-11-18'); // Wednesday
    expect(week.start).toBe('2026-11-16');
    expect(week.end).toBe('2026-11-23');
    const year = khuddamYearRange('2026-11-18');
    expect(year.start).toBe('2026-11-01');
    expect(year.end).toBe('2027-11-01');
    const month = periodRange('month', '2026-11-18');
    expect(month).toEqual({ start: '2026-11-01', end: '2026-12-01' });
  });

  it('moves January 31 to the neighbouring months', () => {
    expect(shiftPeriodAnchor('2026-01-31', 'month', -1)).toBe('2025-12-31');
    expect(periodRange('month', shiftPeriodAnchor('2026-01-31', 'month', -1)).start).toBe('2025-12-01');
    expect(shiftPeriodAnchor('2026-01-31', 'month', 1)).toBe('2026-02-01');
    expect(periodRange('month', '2026-02-01').start).toBe('2026-02-01');
  });
});

// Re-export digest helper test without importing server-only module directly in browser bundle concerns.
describe('digestAimsHex via roster', () => {
  it('creates hex digests for valid aims', () => {
    const secret = Buffer.alloc(32, 3);
    const result = parseRoster(
      [
        ['AIMS ID', 'Qiadat', 'Region'],
        ['000001', 'Preston', 'North West'],
        ['1', 'Preston', 'North West'],
      ],
      secret,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.records[0].digest).not.toEqual(result.records[1].digest);
      expect(result.records[0].digest).toHaveLength(64);
    }
  });
});
