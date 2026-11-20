import { genericError } from '@/lib/http';
import { featureFlags } from '@/lib/config';
import { londonDateString } from '@/lib/periods';
import { getStaffSession, requireStaff } from '@/lib/services/auth';
import { exportReleaseCsv } from '@/lib/services/release';

export async function GET(request: Request) {
  if (!featureFlags().export) return genericError(503);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);

  const url = new URL(request.url);
  const period = (url.searchParams.get('period') ?? 'week') as 'day' | 'week' | 'month' | 'year';
  const anchor = url.searchParams.get('anchor') ?? londonDateString();
  const prayer = (url.searchParams.get('prayer') ?? 'all') as 'all' | 'fajr' | 'zuhr' | 'asr' | 'maghrib' | 'isha';
  if (!['day', 'week', 'month', 'year'].includes(period)) return genericError(400);

  const csv = await exportReleaseCsv(period, anchor, prayer);
  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="saff-release-${period}-${anchor}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
