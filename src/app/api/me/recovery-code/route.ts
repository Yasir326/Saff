import { featureFlags, hashToken, newOpaqueToken } from '@/lib/config';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { getVerifiedMember } from '@/lib/services/auth';
import { rotateRecoveryCode } from '@/lib/store/gateway';

export async function POST(request: Request) {
  if (!featureFlags().selfRegistration) return genericError(503);
  if (!validateOrigin(request)) return genericError(403);
  const member = await getVerifiedMember();
  if (!member) return genericError(401);

  if (!(await rateLimit(`saff-recovery-rotate:${member.memberId}`, 3, 3600_000)).ok) {
    return genericError(429);
  }

  const recoveryToken = newOpaqueToken(32);
  const recoveryExpiresAt = new Date(Date.now() + 365 * 86400_000);
  const ok = await rotateRecoveryCode({
    memberId: member.memberId,
    newRecoveryHashHex: hashToken(recoveryToken).toString('hex'),
    newRecoveryExpiresAt: recoveryExpiresAt,
  });
  if (!ok) return genericError(400);
  return privateJson({ recoveryCode: recoveryToken });
}
