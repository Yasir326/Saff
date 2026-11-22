import { z } from 'zod';
import { devVenueEnabled } from '@/lib/config';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { defaultTimetable } from '@/lib/timetable';
import { venueBodySchema, venueWrite } from '@/lib/venue-input';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { archiveVenue, getVenueAnySlug, insertVenueRecord, saveSlot, updateVenueRecord } from '@/lib/store/gateway';
import { randomUUID } from 'node:crypto';

const bodySchema = venueBodySchema
  .omit({ slug: true, verificationStatus: true, active: true })
  .extend({ useTestTimetable: z.boolean().default(false) });

const DEV_SLUG = 'home-local-dev';

export async function POST(request: Request) {
  if (!devVenueEnabled()) return genericError(404);
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);
  const write = venueWrite(
    { ...parsed.data, slug: DEV_SLUG, verificationStatus: 'verified', active: true },
    staff?.id ?? null,
  );
  if (!write.ok) return genericError(400);
  write.value.label = 'Home — local dev only';
  const existing = await getVenueAnySlug(DEV_SLUG);
  const venue = existing
    ? await updateVenueRecord(existing.id, write.value)
    : await insertVenueRecord(write.value);
  if (!venue) return genericError(404);
  if (parsed.data.useTestTimetable) {
    for (const slot of defaultTimetable(venue.id)) await saveSlot({ ...slot, id: randomUUID() });
  }
  await touchAudit('venue.dev', staff, venue.id);
  return privateJson({ id: venue.id, slug: venue.slug });
}

export async function DELETE(request: Request) {
  if (!devVenueEnabled()) return genericError(404);
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);
  const existing = await getVenueAnySlug(DEV_SLUG);
  if (!existing) return privateJson({ ok: true });
  await archiveVenue(existing.id, staff?.id ?? null);
  await touchAudit('venue.dev.archive', staff, existing.id);
  return privateJson({ ok: true });
}
