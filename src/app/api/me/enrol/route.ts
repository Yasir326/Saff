import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { claimEnrolment } from '@/lib/services/enrol';

const bodySchema = z.object({ token: z.string().min(10).max(512) }).strict();

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  const limited = await rateLimit(`enrol:${ip}`, 10, 60_000);
  if (!limited.ok) {
    return privateJson(
      { error: 'Too many attempts.' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSec) } },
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

  const ok = await claimEnrolment(parsed.data.token);
  if (!ok) return genericError(400, 'Unable to verify this device.');
  return privateJson({ ok: true });
}
