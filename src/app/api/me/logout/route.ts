import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { clearMemberSession } from '@/lib/services/auth';

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  await clearMemberSession();
  return privateJson({ ok: true });
}
