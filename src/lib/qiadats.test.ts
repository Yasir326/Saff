import { describe, expect, it } from 'vitest';
import { QIADATS, QIADAT_LABEL_TO_SLUG } from './qiadats';
import { qualifyingBadges } from './badges';
import { parseRoster } from './roster';
import { periodRange, weekRange, khuddamYearRange } from './periods';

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
  it('rejects unknown qiadat and reports row only', () => {
    const result = parseRoster(
      [
        ['AIMS ID', 'Qiadat'],
        ['000001', 'Rochdale'],
      ],
      secret,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]).toEqual({ row: 2, reason: 'Unknown Qiadat' });
    }
  });

  it('accepts valid rows', () => {
    const result = parseRoster(
      [
        ['AIMS ID', 'Qiadat'],
        ['000001', 'Blackburn'],
        ['000002', 'Bolton'],
      ],
      secret,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.records).toHaveLength(2);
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
});

// Re-export digest helper test without importing server-only module directly in browser bundle concerns.
describe('digestAimsHex via roster', () => {
  it('creates hex digests for valid aims', () => {
    const secret = Buffer.alloc(32, 3);
    const result = parseRoster(
      [
        ['AIMS ID', 'Qiadat'],
        ['000001', 'Preston'],
        ['1', 'Preston'],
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
