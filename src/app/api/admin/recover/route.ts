import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { sendStaffPasswordReset } from '@/lib/services/auth';

const bodySchema = z.object({ email: z.string().email().max(200) }).strict();

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
  const limited = await rateLimit(`admin-recover:${ip}`, 5, 60_000);
  if (!limited.ok) return genericError(429);
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);
  await sendStaffPasswordReset(parsed.data.email);
  return privateJson({ ok: true });
}
