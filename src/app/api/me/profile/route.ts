import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { isQiadatSlug } from '@/lib/qiadats';
import { rateLimit } from '@/lib/rate-limit';
import { getVerifiedMember } from '@/lib/services/auth';
import { activeMembershipAt, changeQiadatMembership, getSaffProfile } from '@/lib/store/gateway';

const patchSchema = z.object({ qiadat: z.string().refine(isQiadatSlug) }).strict();

const QIADAT_COOLDOWN_MS = 7 * 86400_000;

export async function GET() {
  const member = await getVerifiedMember();
  if (!member) return genericError(401);
  const profile = await getSaffProfile(member.memberId);
  if (!profile) return genericError(401);
  return privateJson({
    qiadat: profile.qiadat,
    cohort: profile.cohort,
    registered: true,
  });
}

export async function PATCH(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const member = await getVerifiedMember();
  if (!member) return genericError(401);

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (!(await rateLimit(`saff-qiadat:${member.memberId}:${ip}`, 5, 3600_000)).ok) {
    return genericError(429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return genericError(400);

  const now = new Date();
  const current = await activeMembershipAt(member.memberId, now.toISOString());
  if (!current) return genericError(400);
  if (current.qiadat === parsed.data.qiadat) {
    return privateJson({ qiadat: current.qiadat, unchanged: true });
  }
  if (now.getTime() - Date.parse(current.effectiveFrom) < QIADAT_COOLDOWN_MS) {
    return genericError(429, 'Qiadat can only be changed once every 7 days.');
  }

  const changed = await changeQiadatMembership(member.memberId, parsed.data.qiadat);
  if (!changed) return genericError(400);
  const profile = await getSaffProfile(member.memberId);
  if (!profile) return genericError(401);
  return privateJson({ qiadat: profile.qiadat, cohort: profile.cohort, registered: true });
}
