import { genericError, privateJson } from '@/lib/http';
import { getVerifiedMember } from '@/lib/services/auth';
import { computeProgress } from '@/lib/services/progress';
import { getPreferences } from '@/lib/store/gateway';

export async function GET() {
  const member = await getVerifiedMember();
  if (!member) return genericError(401);
  const progress = await computeProgress(member.memberId);
  const pref = await getPreferences(member.memberId);
  return privateJson({
    progress,
    celebrationsEnabled: pref.celebrationsEnabled,
  });
}
