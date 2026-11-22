import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { archiveVenue } from '@/lib/store/gateway';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);
  const { id } = await context.params;
  const venue = await archiveVenue(id, staff?.id ?? null);
  if (!venue) return genericError(404);
  await touchAudit('venue.archive', staff, venue.id);
  return privateJson({ venue });
}
