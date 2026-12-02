import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { featureFlags } from '@/lib/config';
import { getVerifiedMember } from '@/lib/services/auth';
import { performCheckin } from '@/lib/services/checkin';

const bodySchema = z
  .object({
    venueId: z.string().uuid(),
    presenceToken: z.string().min(10).max(2048).optional(),
  })
  .strict();

export async function POST(request: Request) {
  if (!featureFlags().checkIn) return genericError(503, 'Check-in temporarily unavailable.');
  if (!validateOrigin(request)) return genericError(403);

  const member = await getVerifiedMember();
  if (!member) return genericError(401, 'Register or recover your profile.');

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  const ipLimit = await rateLimit(`checkin:ip:${ip}`, 30, 60_000);
  if (!ipLimit.ok) {
    return privateJson(
      { error: 'Too many attempts. Please wait and try again.' },
      { status: 429, headers: { 'Retry-After': String(ipLimit.retryAfterSec) } },
    );
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);

  const deviceLimit = await rateLimit(`checkin:member:${member.memberId}`, 10, 60_000);
  if (!deviceLimit.ok) {
    return privateJson(
      { error: 'Too many attempts. Please wait and try again.' },
      { status: 429, headers: { 'Retry-After': String(deviceLimit.retryAfterSec) } },
    );
  }

  const result = await performCheckin({
    memberId: member.memberId,
    venueId: parsed.data.venueId,
    presenceToken: parsed.data.presenceToken,
  });

  if ('error' in result) {
    if (result.error === 'conflict') return genericError(409);
    return genericError(400);
  }
  if (result.status === 'unavailable') return privateJson(result);
  return privateJson({
    status: result.status,
    verified: true,
    progress: result.progress,
    newBadges: result.newBadges,
    celebrationsEnabled: result.celebrationsEnabled,
    prayers: result.prayers,
    labels: result.labels,
    creditsAdded: result.creditsAdded,
  });
}
