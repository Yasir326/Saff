import { genericError, privateJson } from '@/lib/http';
import { validateOrigin } from '@/lib/http';
import { getVerifiedMember } from '@/lib/services/auth';
import { getStore } from '@/lib/store/memory';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!validateOrigin(request)) return genericError(403);
  const member = await getVerifiedMember();
  if (!member) return genericError(401);
  const { id } = await context.params;
  const note = getStore().notifications.find((n) => n.id === id && n.memberId === member.memberId);
  if (!note) return genericError(404);
  if (!note.acknowledgedAt) note.acknowledgedAt = new Date().toISOString();
  return privateJson({ ok: true });
}
