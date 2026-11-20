import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { setSessionStatus } from '@/lib/services/sessions';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'organiser', 'operator'])) return genericError(403);
  const { id } = await context.params;
  try {
    const session = await setSessionStatus(id, 'closed');
    await touchAudit('session.close', staff, id);
    return privateJson({ id: session.id, status: session.status });
  } catch {
    return genericError(404);
  }
}
