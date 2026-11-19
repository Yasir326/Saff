import { genericError, privateJson } from '@/lib/http';
import { getVerifiedMember } from '@/lib/services/auth';
import { computeProgress } from '@/lib/services/progress';
import { getPreferences } from '@/lib/store/memory';

export async function GET() {
  const member = await getVerifiedMember();
  if (!member) return genericError(401);
  const progress = computeProgress(member.memberId);
  const pref = getPreferences(member.memberId);
  return privateJson({
    progress,
    celebrationsEnabled: pref.celebrationsEnabled,
  });
}
