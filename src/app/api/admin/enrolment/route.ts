import { genericError } from '@/lib/http';

/** Assisted AIMS enrolment is retired. Use self-registration instead. */
export async function POST() {
  return genericError(503, 'Enrolment via AIMS is no longer available. Create a Saff profile instead.');
}
