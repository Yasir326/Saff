import { z } from 'zod';
import { featureFlags } from '@/lib/config';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { getVerifiedMember } from '@/lib/services/auth';
import { performSelfReportedCheckin } from '@/lib/services/checkin';

const bodySchema = z.object({ venueId: z.string().uuid() }).strict();

export async function POST(request: Request) {
  if (!featureFlags().checkIn) return genericError(503, 'Check-in temporarily unavailable.');
  if (!validateOrigin(request)) return genericError(403);

  const member = await getVerifiedMember();
  if (!member) return genericError(401, 'Register or recover your profile.');

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  if (!(await rateLimit(`checkin:ip:${ip}`, 30, 60_000)).ok) {
    return genericError(429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return genericError(400);

  if (!(await rateLimit(`checkin:member:${member.memberId}`, 10, 60_000)).ok) {
    return genericError(429);
  }

  const result = await performSelfReportedCheckin({
    memberId: member.memberId,
    venueId: parsed.data.venueId,
  });
  if ('error' in result) return genericError(result.error === 'conflict' ? 409 : 400);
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
