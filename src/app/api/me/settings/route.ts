import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { getVerifiedMember } from '@/lib/services/auth';
import { getPreferences, setCelebrations } from '@/lib/store/gateway';

const bodySchema = z.object({ celebrationsEnabled: z.boolean() }).strict();

export async function PATCH(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const member = await getVerifiedMember();
  if (!member) return genericError(401);
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);
  await setCelebrations(member.memberId, parsed.data.celebrationsEnabled);
  const pref = await getPreferences(member.memberId);
  return privateJson({ celebrationsEnabled: pref.celebrationsEnabled });
}
