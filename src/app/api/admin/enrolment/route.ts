import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { issueEnrolmentForAims } from '@/lib/services/enrol';

const bodySchema = z.object({ aimsId: z.string().min(1).max(32) }).strict();

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'organiser', 'operator'])) return genericError(403);

  const limited = rateLimit(`admin-enrol:${staff.id}`, 30, 60_000);
  if (!limited.ok) {
    return privateJson(
      { error: 'Too many attempts.' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSec) } },
    );
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);

  const issued = issueEnrolmentForAims(parsed.data.aimsId, staff.id);
  // Generic acknowledgement — do not reveal whether the AIMS exists.
  if (!issued.ok) return privateJson({ issued: false });
  touchAudit('enrolment.issue', staff, null);
  return privateJson({ issued: true, token: issued.token });
}
