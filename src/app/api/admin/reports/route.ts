import { genericError, privateJson } from '@/lib/http';
import { londonDateString } from '@/lib/periods';
import { getStaffSession, requireStaff } from '@/lib/services/auth';
import { getLeaderboard } from '@/lib/services/release';

export async function GET(request: Request) {
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'local', 'organiser', 'operator'])) {
    return genericError(403);
  }
  const url = new URL(request.url);
  const period = (url.searchParams.get('period') ?? 'week') as 'day' | 'week' | 'month' | 'year';
  const anchor = url.searchParams.get('anchor') ?? londonDateString();
  const prayer = (url.searchParams.get('prayer') ?? 'all') as 'all' | 'fajr' | 'zuhr' | 'asr' | 'maghrib' | 'isha';
  if (!['day', 'week', 'month', 'year'].includes(period)) return genericError(400);

  const data = await getLeaderboard(period, anchor, prayer);
  if (staff.role === 'local' && staff.qiadatScope) {
    return privateJson({
      ...data,
      rows: data.rows.filter((r) => r.qiadat === staff.qiadatScope),
    });
  }
  return privateJson(data);
}
