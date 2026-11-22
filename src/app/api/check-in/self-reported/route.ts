import { z } from 'zod';
import { featureFlags } from '@/lib/config';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { getVerifiedMember } from '@/lib/services/auth';
import { performSelfReportedCheckin } from '@/lib/services/checkin';

const bodySchema = z.object({ aimsId: z.string().min(1).max(32), venueId: z.string().uuid() }).strict();

export async function POST(request: Request) {
  if (!featureFlags().checkIn) return genericError(503, 'Check-in temporarily unavailable.');
  if (!validateOrigin(request)) return genericError(403);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  const ipLimit = await rateLimit(`checkin:ip:${ip}`, 30, 60_000);
  if (!ipLimit.ok) return genericError(429);

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);
  const deviceLimit = await rateLimit(`checkin:self:${ip}:${parsed.data.venueId}`, 10, 60_000);
  if (!deviceLimit.ok) return genericError(429);

  const member = await getVerifiedMember();
  const result = await performSelfReportedCheckin({
    aimsId: parsed.data.aimsId,
    venueId: parsed.data.venueId,
    verifiedMemberId: member?.memberId ?? null,
  });
  if ('error' in result) return genericError(result.error === 'conflict' ? 409 : 400);
  if (result.status === 'unavailable' || result.status === 'outside_region') return privateJson(result);
  if (!('verified' in result) || !result.verified) return privateJson({ status: result.status, verified: false });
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
