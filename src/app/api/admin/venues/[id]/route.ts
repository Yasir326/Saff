import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { venueBodySchema, venueWrite } from '@/lib/venue-input';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { getVenueById, updateVenueRecord } from '@/lib/store/gateway';

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);
  const { id } = await context.params;
  const current = await getVenueById(id);
  if (!current) return genericError(404);
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = venueBodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);
  if (current.verificationStatus === 'verified' && parsed.data.slug !== current.slug) return genericError(400);
  const write = venueWrite(parsed.data, staff?.id ?? null);
  if (!write.ok) return genericError(400);
  try {
    const venue = await updateVenueRecord(id, write.value);
    if (!venue) return genericError(404);
    await touchAudit('venue.update', staff, venue.id);
    return privateJson({ venue });
  } catch {
    return genericError(409);
  }
}
