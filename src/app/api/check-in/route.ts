import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { featureFlags } from '@/lib/config';
import { getVerifiedMember } from '@/lib/services/auth';
import { performCheckin } from '@/lib/services/checkin';

const bodySchema = z
  .object({
    aimsId: z.string().min(1).max(32),
    venueId: z.string().uuid(),
    presenceToken: z.string().min(10).max(2048).optional(),
  })
  .strict();

export async function POST(request: Request) {
  if (!featureFlags().checkIn) return genericError(503, 'Check-in temporarily unavailable.');
  if (!validateOrigin(request)) return genericError(403);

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

  const deviceLimit = await rateLimit(`checkin:device:${ip}:${parsed.data.venueId}`, 10, 60_000);
  if (!deviceLimit.ok) {
    return privateJson(
      { error: 'Too many attempts. Please wait and try again.' },
      { status: 429, headers: { 'Retry-After': String(deviceLimit.retryAfterSec) } },
    );
  }

  const member = await getVerifiedMember();
  const result = await performCheckin({
    aimsId: parsed.data.aimsId,
    venueId: parsed.data.venueId,
    presenceToken: parsed.data.presenceToken,
    verifiedMemberId: member?.memberId ?? null,
  });

  if ('error' in result) {
    if (result.error === 'conflict') return genericError(409);
    return genericError(400);
  }
  if (result.status === 'unavailable' || result.status === 'outside_region') return privateJson(result);
  if (!('verified' in result) || !result.verified) {
    return privateJson({ status: result.status, verified: false });
  }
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
