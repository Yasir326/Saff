import { genericError, privateJson } from '@/lib/http';
import { getVerifiedMember } from '@/lib/services/auth';
import { memberBadgeList } from '@/lib/services/progress';
import { pendingNotifications } from '@/lib/store/gateway';

export async function GET() {
  const member = await getVerifiedMember();
  if (!member) return genericError(401);
  const badges = await memberBadgeList(member.memberId);
  const pending = await pendingNotifications(member.memberId);
  return privateJson({
    badges,
    pendingNotifications: pending,
  });
}
