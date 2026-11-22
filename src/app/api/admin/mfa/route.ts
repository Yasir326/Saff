import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { isSyntheticMode } from '@/lib/config';
import { createSupabaseServer } from '@/lib/supabase/server';

const verifySchema = z.object({ factorId: z.string().min(8), code: z.string().regex(/^\d{6}$/) }).strict();

export async function POST(request: Request) {
  if (isSyntheticMode()) return genericError(404);
  if (!validateOrigin(request)) return genericError(403);
  const supabase = await createSupabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return genericError(403);

  let json: unknown = {};
  try {
    json = await request.json();
  } catch {
    json = {};
  }
  const verify = verifySchema.safeParse(json);
  if (!verify.success) {
    const listed = await supabase.auth.mfa.listFactors();
    const factors = listed.data?.all ?? [];
    const verified = factors.find((factor) => factor.factor_type === 'totp' && factor.status === 'verified');
    if (verified) return privateJson({ factorId: verified.id, alreadyEnrolled: true });
    for (const factor of factors) {
      if (factor.factor_type === 'totp' && factor.status !== 'verified') {
        await supabase.auth.mfa.unenroll({ factorId: factor.id });
      }
    }
    const enrolled = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Saff admin' });
    if (enrolled.error || !enrolled.data?.totp) {
      const message = enrolled.error?.message ?? 'Unable to start authenticator setup.';
      return genericError(400, message.slice(0, 180));
    }
    const qr = enrolled.data.totp.qr_code;
    return privateJson({
      factorId: enrolled.data.id,
      qr: qr.startsWith('data:') || qr.startsWith('<svg') ? (qr.startsWith('<svg') ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}` : qr) : qr,
      secret: enrolled.data.totp.secret,
    });
  }
  const challenge = await supabase.auth.mfa.challenge({ factorId: verify.data.factorId });
  if (challenge.error || !challenge.data) return genericError(400);
  const checked = await supabase.auth.mfa.verify({
    factorId: verify.data.factorId,
    challengeId: challenge.data.id,
    code: verify.data.code,
  });
  if (checked.error) return genericError(400);
  return privateJson({ ok: true });
}
