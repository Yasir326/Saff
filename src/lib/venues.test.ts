import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nearestVenue, normalisePostcode } from './venues';

describe('venue selection', () => {
  it('normalises UK postcodes, including Wales and Northern Ireland', () => {
    expect(normalisePostcode('ll181dp')).toBe('LL18 1DP');
    expect(normalisePostcode('BT1 1AA')).toBe('BT1 1AA');
    expect(normalisePostcode('not a postcode')).toBeNull();
  });

  it('suggests the nearest published mosque and ignores a missing pin', () => {
    const venues = [
      { slug: 'far', latitude: 53.4, longitude: -2.2 },
      { slug: 'near', latitude: 53.48, longitude: -2.24 },
      { slug: 'unpinned', latitude: null, longitude: null },
    ];
    expect(nearestVenue(venues, 53.48, -2.25)?.slug).toBe('near');
    expect(nearestVenue([{ slug: 'unpinned', latitude: null, longitude: null }], 53.48, -2.25)).toBeNull();
  });

  it('does not put a private home address in the venue migration', () => {
    const sql = readFileSync('supabase/migrations/20261121000100_venue_places.sql', 'utf8');
    expect(sql).toContain("pending_verification");
    expect(sql).toContain('darul-amaan-manchester');
    expect(sql).not.toMatch(/home-local-dev/i);
    expect(sql).not.toMatch(/venue_prayer_slots/);
  });
});