import { genericError } from '@/lib/http';

/** Assisted AIMS enrolment is retired. Use /api/me/register and /api/me/recover. */
export async function POST() {
  return genericError(503, 'Enrolment via AIMS is no longer available. Create a Saff profile instead.');
}
