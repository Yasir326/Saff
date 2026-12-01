import { z } from 'zod';
import { featureFlags, hashToken, newOpaqueToken } from '@/lib/config';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { isQiadatSlug } from '@/lib/qiadats';
import { rateLimit } from '@/lib/rate-limit';
import { getVerifiedMember, setMemberCookie } from '@/lib/services/auth';
import { createSaffProfile } from '@/lib/store/gateway';

const schema = z
  .object({
    qiadat: z.string().refine(isQiadatSlug),
    cohort: z.enum(['khadim', 'tifl']),
    guardianAttested: z.boolean().optional(),
  })
  .strict();

export async function POST(request: Request) {
  if (!featureFlags().selfRegistration) return genericError(503);
  if (!validateOrigin(request)) return genericError(403);
  if (await getVerifiedMember()) return privateJson({ registered: true });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (!(await rateLimit(`saff-register:${ip}`, 5, 3600_000)).ok) {
    return genericError(429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return genericError(400);
  const { qiadat, cohort, guardianAttested } = parsed.data;

  if (cohort === 'tifl') {
    if (!featureFlags().atfalRegistration) return genericError(403);
    if (!guardianAttested) return genericError(400);
  }

  const session = newOpaqueToken(32);
  const backup = newOpaqueToken(32);
  const sessionExpiresAt = new Date(Date.now() + 90 * 86400_000);
  const recoveryExpiresAt = new Date(Date.now() + 365 * 86400_000);

  await createSaffProfile({
    qiadat,
    cohort,
    guardianAttested: Boolean(guardianAttested),
    sessionTokenHashHex: hashToken(session).toString('hex'),
    sessionExpiresAt,
    recoveryTokenHashHex: hashToken(backup).toString('hex'),
    recoveryExpiresAt,
  });
  await setMemberCookie(session, sessionExpiresAt);

  return privateJson({ registered: true, recoveryCode: backup }, { status: 201 });
}
