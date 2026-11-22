import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { venueBodySchema, venueWrite } from '@/lib/venue-input';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { insertVenueRecord, listVenues } from '@/lib/store/gateway';

export async function GET() {
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'organiser', 'operator', 'local'])) return genericError(403);
  return privateJson({ venues: await listVenues() });
}

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = venueBodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);
  const write = venueWrite(parsed.data, staff?.id ?? null);
  if (!write.ok) return genericError(400);
  try {
    const venue = await insertVenueRecord(write.value);
    await touchAudit('venue.create', staff, venue.id);
    return privateJson({ venue });
  } catch {
    return genericError(409);
  }
}
