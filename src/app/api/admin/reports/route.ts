import { genericError, privateJson } from '@/lib/http';
import { londonDateString } from '@/lib/periods';
import { isQiadatSlug, type QiadatSlug } from '@/lib/qiadats';
import { getStaffSession, requireStaff } from '@/lib/services/auth';
import { buildAdminReport, type PrayerFilter } from '@/lib/services/admin-report';
import type { PeriodKind } from '@/lib/periods';
import type { Prayer } from '@/lib/timetable';

const periods = ['day', 'week', 'month', 'year'] as const;
const prayers = ['all', 'fajr', 'zuhr', 'asr', 'maghrib', 'isha'] as const;

export async function readReportQuery(request: Request) {
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'local', 'operator'])) return { error: genericError(403) };
  const url = new URL(request.url);
  const period = (url.searchParams.get('period') ?? 'week') as PeriodKind;
  const anchor = url.searchParams.get('anchor') ?? londonDateString();
  const prayer = (url.searchParams.get('prayer') ?? 'all') as PrayerFilter;
  const requested = url.searchParams.get('qiadat') ?? 'all';
  if (!periods.includes(period as (typeof periods)[number])) return { error: genericError(400) };
  if (!prayers.includes(prayer as (typeof prayers)[number])) return { error: genericError(400) };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor)) return { error: genericError(400) };
  let qiadat: QiadatSlug | 'all' = requested === 'all' || isQiadatSlug(requested) ? requested : 'all';
  if (staff.role === 'local') {
    if (!staff.qiadatScope || !isQiadatSlug(staff.qiadatScope)) return { error: genericError(403) };
    qiadat = staff.qiadatScope;
  }
  const report = await buildAdminReport({ period, anchor, prayer: prayer as 'all' | Prayer, qiadat });
  return { staff, report };
}

export async function GET(request: Request) {
  const result = await readReportQuery(request);
  if ('error' in result && result.error) return result.error;
  if (!('report' in result)) return genericError(400);
  return privateJson(result.report);
}
