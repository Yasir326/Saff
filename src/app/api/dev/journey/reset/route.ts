import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { devJourneyEnabled, resetDevMember } from '@/lib/services/dev-journey';

export async function POST(request: Request) {
  if (!devJourneyEnabled()) return genericError(404);
  if (!validateOrigin(request)) return genericError(403);
  await resetDevMember();
  return privateJson({ ok: true });
}
