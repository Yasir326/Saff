import { z } from 'zod';
import { isSyntheticMode } from '@/lib/config';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { claimEnrolment, issueEnrolmentForAims } from '@/lib/services/enrol';

const bodySchema = z.object({ aimsId: z.string().min(1).max(32) }).strict();

/** Local stand-in for organiser enrolment. Synthetic mode only. */
export async function POST(request: Request) {
  if (!isSyntheticMode()) return genericError(404);
  if (!validateOrigin(request)) return genericError(403);

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);

  const issued = await issueEnrolmentForAims(parsed.data.aimsId, 'local-demo');
  if (!issued.ok) {
    return genericError(400, 'Unable to verify this device on the local demo roster.');
  }
  const ok = await claimEnrolment(issued.token);
  if (!ok) return genericError(400, 'Unable to verify this device.');
  return privateJson({ ok: true });
}
