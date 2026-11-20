import { z } from 'zod';
import { isSyntheticMode } from '@/lib/config';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { loginStaffDev, loginStaffWithPassword } from '@/lib/services/auth';

const tokenSchema = z.object({ token: z.string().min(1).max(256) }).strict();
const passwordSchema = z.object({ email: z.string().email().max(200), password: z.string().min(8).max(200) }).strict();

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  if (isSyntheticMode()) {
    const parsed = tokenSchema.safeParse(json);
    if (!parsed.success) return genericError(400);
    if (!(await loginStaffDev(parsed.data.token))) return genericError(403);
    return privateJson({ ok: true });
  }
  const parsed = passwordSchema.safeParse(json);
  if (!parsed.success) return genericError(400);
  if (!(await loginStaffWithPassword(parsed.data.email, parsed.data.password))) return genericError(403);
  return privateJson({ ok: true });
}
