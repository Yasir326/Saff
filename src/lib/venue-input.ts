import { z } from 'zod';
import { isQiadatSlug } from './qiadats';
import { normalisePostcode } from './venues';
import type { VenueWrite } from './store/sql';

export const venueBodySchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9-]+$/).min(2).max(64),
    label: z.string().trim().min(2).max(120),
    addressLine1: z.string().trim().min(3).max(160),
    addressLine2: z.string().trim().max(160).nullable().optional(),
    city: z.string().trim().min(2).max(80),
    postcode: z.string().trim().min(5).max(12),
    countryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).default('GB'),
    venueType: z.enum(['mosque', 'salat_centre', 'community_centre']),
    qiadatScope: z.string().nullable().optional(),
    latitude: z.number().gte(-90).lte(90).nullable().optional(),
    longitude: z.number().gte(-180).lte(180).nullable().optional(),
    coordinatesConfirmed: z.boolean().optional(),
    verificationStatus: z.enum(['pending_verification', 'verified', 'rejected']).default('pending_verification'),
    active: z.boolean().default(false),
  })
  .strict();

export function venueWrite(
  input: z.infer<typeof venueBodySchema>,
  staffId: string | null,
): { ok: true; value: VenueWrite } | { ok: false } {
  const postcode = normalisePostcode(input.postcode);
  if (!postcode) return { ok: false };
  if (input.qiadatScope && !isQiadatSlug(input.qiadatScope)) return { ok: false };
  const latitude = input.latitude ?? null;
  const longitude = input.longitude ?? null;
  if ((latitude == null) !== (longitude == null)) return { ok: false };
  if (latitude != null && !input.coordinatesConfirmed) return { ok: false };
  if (input.active && input.verificationStatus !== 'verified') return { ok: false };
  return {
    ok: true,
    value: {
      slug: input.slug,
      label: input.label,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2?.trim() || null,
      city: input.city,
      postcode,
      countryCode: input.countryCode,
      venueType: input.venueType,
      qiadatScope: input.qiadatScope ?? null,
      latitude,
      longitude,
      coordinateSource: latitude == null ? null : 'admin',
      verificationStatus: input.verificationStatus,
      active: input.active,
      timezone: 'Europe/London',
      staffId,
    },
  };
}
