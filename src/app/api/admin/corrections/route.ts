import { z } from 'zod';
import { qualifyingBadges } from '@/lib/badges';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { awardBadges, correctByReceipt, listFacts, revokeUnqualifiedBadges, withTransaction } from '@/lib/store/gateway';

const bodySchema = z
  .object({
    receipt: z.string().uuid(),
    reasonCode: z.enum(['duplicate', 'wrong_session', 'organiser_void', 'reinstate']),
  })
  .strict();

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'organiser', 'operator'])) return genericError(403);
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);
  const corrected = await withTransaction(async () => {
    const row = await correctByReceipt(parsed.data.receipt, parsed.data.reasonCode === 'reinstate');
    if (!row) return null;
    const qualified = qualifyingBadges(await listFacts(row.memberId));
    await revokeUnqualifiedBadges(row.memberId, qualified);
    await awardBadges(row.memberId, qualified);
    return row;
  });
  if (!corrected) return privateJson({ ok: true });
  await touchAudit('attendance.correct', staff, corrected.id, parsed.data.reasonCode);
  return privateJson({ ok: true });
}
