import { genericError } from '@/lib/http';
import { featureFlags } from '@/lib/config';
import { touchAudit } from '@/lib/services/auth';
import { reportToCsv, reportToXlsx } from '@/lib/services/report-export';
import { readReportQuery } from '../route';

export async function GET(request: Request) {
  if (!featureFlags().export) return genericError(503);
  const result = await readReportQuery(request);
  if ('error' in result && result.error) return result.error;
  if (!('report' in result) || !('staff' in result)) return genericError(400);
  const format = new URL(request.url).searchParams.get('format') === 'xlsx' ? 'xlsx' : 'csv';
  await touchAudit('report.export', result.staff, null, `${format}:${result.report.period}:${result.report.start}`);
  if (format === 'xlsx') {
    const body = await reportToXlsx(result.report);
    return new Response(new Uint8Array(body), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="saff-report-${result.report.period}-${result.report.start}.xlsx"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }
  return new Response(reportToCsv(result.report), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="saff-report-${result.report.period}-${result.report.start}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
