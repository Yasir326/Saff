import { privateJson, genericError } from '@/lib/http';
import { londonDateString } from '@/lib/periods';
import { getLeaderboard } from '@/lib/services/release';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const period = url.searchParams.get('period') ?? 'week';
  const anchor = url.searchParams.get('anchor') ?? londonDateString();
  const prayer = url.searchParams.get('prayer') ?? 'all';

  if (!['day', 'week', 'month', 'year'].includes(period)) return genericError(400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor)) return genericError(400);
  if (!['all', 'fajr', 'zuhr', 'asr', 'maghrib', 'isha'].includes(prayer)) return genericError(400);

  const data = await getLeaderboard(
    period as 'day' | 'week' | 'month' | 'year',
    anchor,
    prayer as 'all' | 'fajr' | 'zuhr' | 'asr' | 'maghrib' | 'isha',
  );

  return privateJson(data, {
    headers: data.releaseVersion
      ? { 'Cache-Control': 'public, max-age=60' }
      : { 'Cache-Control': 'private, no-store' },
  });
}
