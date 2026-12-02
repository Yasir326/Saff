import { genericError } from '@/lib/http';

/** Local AIMS enrolment stand-in is retired. Use /api/me/register in synthetic mode. */
export async function POST() {
  return genericError(503, 'Enrolment via AIMS is no longer available. Create a Saff profile instead.');
}
