import { z } from 'zod';
import { featureFlags, hashToken, newOpaqueToken } from '@/lib/config';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { setMemberCookie } from '@/lib/services/auth';
import { recoverSaffProfile } from '@/lib/store/gateway';

const schema = z.object({ recoveryCode: z.string().min(32).max(128) }).strict();

export async function POST(request: Request) {
  if (!featureFlags().selfRegistration) return genericError(503);
  if (!validateOrigin(request)) return genericError(403);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (!(await rateLimit(`saff-recover:${ip}`, 5, 3600_000)).ok) return genericError(429);

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) return genericError(400);

  const sessionToken = newOpaqueToken(32);
  const recoveryToken = newOpaqueToken(32);
  const sessionExpiresAt = new Date(Date.now() + 90 * 86400_000);
  const recoveryExpiresAt = new Date(Date.now() + 365 * 86400_000);
  const memberId = await recoverSaffProfile({
    submittedHashHex: hashToken(parsed.data.recoveryCode).toString('hex'),
    newRecoveryHashHex: hashToken(recoveryToken).toString('hex'),
    newRecoveryExpiresAt: recoveryExpiresAt,
    newSessionHashHex: hashToken(sessionToken).toString('hex'),
    newSessionExpiresAt: sessionExpiresAt,
  });
  if (!memberId) return genericError(400, 'Invalid or expired recovery code.');
  await setMemberCookie(sessionToken, sessionExpiresAt);
  return privateJson({ recovered: true, recoveryCode: recoveryToken });
}
