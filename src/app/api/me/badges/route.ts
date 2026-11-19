import { genericError, privateJson } from '@/lib/http';
import { getVerifiedMember } from '@/lib/services/auth';
import { memberBadgeList } from '@/lib/services/progress';
import { getStore } from '@/lib/store/memory';

export async function GET() {
  const member = await getVerifiedMember();
  if (!member) return genericError(401);
  const badges = memberBadgeList(member.memberId);
  const pending = getStore().notifications.filter(
    (n) => n.memberId === member.memberId && !n.acknowledgedAt && !n.cancelledAt,
  );
  return privateJson({
    badges,
    pendingNotifications: pending.map((n) => ({
      id: n.id,
      badgeCode: n.badgeCode,
      iteration: n.iteration,
      createdAt: n.createdAt,
    })),
  });
}
