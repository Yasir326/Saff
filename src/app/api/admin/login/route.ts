import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { loginStaffDev } from '@/lib/services/auth';

const bodySchema = z.object({ token: z.string().min(1).max(256) }).strict();

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);
  const ok = await loginStaffDev(parsed.data.token);
  if (!ok) return genericError(403);
  return privateJson({ ok: true });
}
