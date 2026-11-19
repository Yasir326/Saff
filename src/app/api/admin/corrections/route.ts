import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { getStore, awardBadges, listAttendanceFacts } from '@/lib/store/memory';
import { qualifyingBadges } from '@/lib/badges';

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

  const store = getStore();
  const row = store.attendance.find((a) => a.receipt === parsed.data.receipt);
  if (!row) return privateJson({ ok: true }); // generic acknowledgement

  if (parsed.data.reasonCode === 'reinstate') {
    row.status = 'present';
  } else {
    row.status = 'void';
  }

  // Recompute badges from valid rows
  const facts = listAttendanceFacts(row.memberId);
  const qualified = new Set(qualifyingBadges(facts));
  for (const badge of store.badges.filter((b) => b.memberId === row.memberId)) {
    if (!qualified.has(badge.badgeCode) && !badge.revokedAt) {
      badge.revokedAt = new Date().toISOString();
      for (const n of store.notifications.filter(
        (x) => x.memberId === row.memberId && x.badgeCode === badge.badgeCode && !x.cancelledAt,
      )) {
        n.cancelledAt = new Date().toISOString();
      }
    }
  }
  awardBadges(row.memberId, [...qualified]);
  touchAudit('attendance.correct', staff, row.id, parsed.data.reasonCode);
  return privateJson({ ok: true });
}
