import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { getVerifiedMember } from '@/lib/services/auth';
import { ackNotification } from '@/lib/store/gateway';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!validateOrigin(request)) return genericError(403);
  const member = await getVerifiedMember();
  if (!member) return genericError(401);
  const { id } = await context.params;
  const ok = await ackNotification(id, member.memberId);
  if (!ok) return genericError(404);
  return privateJson({ ok: true });
}
