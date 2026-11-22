import type { Venue } from './store/types';

export type PublicVenue = {
  id: string;
  slug: string;
  label: string;
  addressLine1: string;
  city: string;
  postcode: string;
  latitude: number | null;
  longitude: number | null;
};

const POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

export function normalisePostcode(value: string): string | null {
  const compact = value.trim().toUpperCase().replace(/\s+/g, '');
  if (!POSTCODE.test(compact)) return null;
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
}

export function toPublicVenue(venue: Venue): PublicVenue {
  return {
    id: venue.id,
    slug: venue.slug,
    label: venue.label,
    addressLine1: venue.addressLine1,
    city: venue.city,
    postcode: venue.postcode,
    latitude: venue.latitude,
    longitude: venue.longitude,
  };
}

export function isOpenForCheckIn(venue: Pick<Venue, 'active' | 'verificationStatus'>): boolean {
  return venue.active && venue.verificationStatus === 'verified';
}

function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Suggests the nearest mosque with published coordinates. Never picks from a Qiadat. */
export function nearestVenue<T extends { latitude: number | null; longitude: number | null }>(
  venues: T[],
  latitude: number,
  longitude: number,
): T | null {
  let best: T | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const venue of venues) {
    if (venue.latitude == null || venue.longitude == null) continue;
    const away = distanceKm(latitude, longitude, venue.latitude, venue.longitude);
    if (away < bestDistance) {
      best = venue;
      bestDistance = away;
    }
  }
  return best;
}
