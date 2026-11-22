import Link from 'next/link';
import { redirect } from 'next/navigation';
import { QIADATS, isQiadatSlug, type QiadatSlug } from '@/lib/qiadats';
import { londonDateString } from '@/lib/periods';
import { getStaffGate } from '@/lib/services/auth';
import { buildAdminReport, type PrayerFilter } from '@/lib/services/admin-report';
import type { PeriodKind } from '@/lib/periods';

const prayers = ['all', 'fajr', 'zuhr', 'asr', 'maghrib', 'isha'] as const;

export default async function AdminReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; anchor?: string; prayer?: string; qiadat?: string }>;
}) {
  const gate = await getStaffGate();
  if (gate.state !== 'ready') redirect('/admin');
  const staff = gate.session;
  if (staff.role === 'organiser') redirect('/admin');
  const query = await searchParams;
  const period = (['day', 'week', 'month', 'year'].includes(query.period ?? '') ? query.period : 'week') as PeriodKind;
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(query.anchor ?? '') ? query.anchor! : londonDateString();
  const prayer = (prayers.includes((query.prayer ?? 'all') as (typeof prayers)[number]) ? query.prayer : 'all') as PrayerFilter;
  let qiadat: QiadatSlug | 'all' = query.qiadat && isQiadatSlug(query.qiadat) ? query.qiadat : 'all';
  if (staff.role === 'local' && staff.qiadatScope && isQiadatSlug(staff.qiadatScope)) qiadat = staff.qiadatScope;
  const report = await buildAdminReport({ period, anchor, prayer, qiadat });
  const exportQuery = new URLSearchParams({ period, anchor, prayer, qiadat });
  const maxTrend = Math.max(1, ...report.trend.map((row) => row.credits ?? 0));

  return (
    <main>
      <p><Link href="/admin">Admin</Link></p>
      <h1 className="saff-brand" style={{ fontSize: '1.8rem' }}>Reports</h1>
      <p className="saff-muted">Self-reported congregational Salat. Figures are Qiadat aggregates. Small groups are withheld.</p>
      <form className="saff-card" style={{ display: 'grid', gap: '0.75rem', marginBottom: '1rem' }}>
        <label>Period
          <select className="saff-input" name="period" defaultValue={period}>
            <option value="day">Day</option>
            <option value="week">Week</option>
            <option value="month">Month</option>
            <option value="year">Khuddam year (1 Nov–31 Oct)</option>
          </select>
        </label>
        <label>Date
          <input className="saff-input" type="date" name="anchor" defaultValue={anchor} />
        </label>
        <label>Prayer
          <select className="saff-input" name="prayer" defaultValue={prayer}>
            {prayers.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        {staff.role === 'local' ? null : (
          <label>Qiadat
            <select className="saff-input" name="qiadat" defaultValue={qiadat}>
              <option value="all">All Qiadats</option>
              {QIADATS.map((item) => <option key={item.slug} value={item.slug}>{item.label}</option>)}
            </select>
          </label>
        )}
        <button className="saff-btn" type="submit">Show report</button>
      </form>
      <p style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <a className="saff-btn" href={`/api/admin/reports/export?${exportQuery}&format=xlsx`}>Download Excel</a>
        <a className="saff-btn saff-btn-secondary" href={`/api/admin/reports/export?${exportQuery}&format=csv`}>Download CSV</a>
      </p>
      <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>Summary · {report.start} to {report.end}</h2>
        {report.summary.suppressed ? <p>Not published. The selected group is too small to show.</p> : (
          <p>{report.summary.credits} Salat recorded · {report.summary.participants} unique participants · {report.summary.eligible} eligible Khuddam · {report.summary.rate}% participation</p>
        )}
      </section>
      <section className="saff-card" style={{ marginTop: '1rem', overflowX: 'auto' }}>
        <h2 style={{ marginTop: 0 }}>Qiadat rankings</h2>
        <table className="saff-table">
          <thead><tr><th>Qiadat</th><th>Eligible</th><th>Participants</th><th>Salat</th><th>Rate</th><th>Rank</th></tr></thead>
          <tbody>
            {report.qiadats.map((row) => (
              <tr key={row.qiadat}>
                <td>{row.label}</td>
                <td>{row.suppressed ? '—' : row.eligible}</td>
                <td>{row.suppressed ? '—' : row.participants}</td>
                <td>{row.suppressed ? '—' : row.credits}</td>
                <td>{row.suppressed ? 'Not published' : `${row.rate}%`}</td>
                <td>{row.suppressed ? '—' : row.rank}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="saff-card" style={{ marginTop: '1rem' }}>
        <h2 style={{ marginTop: 0 }}>By prayer</h2>
        <ul>
          {report.prayers.map((row) => (
            <li key={row.prayer}>{row.prayer}: {row.suppressed ? 'Not published' : `${row.credits} Salat, ${row.participants} participants`}</li>
          ))}
        </ul>
      </section>
      <section className="saff-card" style={{ marginTop: '1rem' }}>
        <h2 style={{ marginTop: 0 }}>Attendance over time</h2>
        {report.trend.map((row) => (
          <div key={row.date} style={{ display: 'grid', gridTemplateColumns: '7rem 1fr 4rem', gap: '0.5rem', alignItems: 'center', marginBottom: '0.35rem' }}>
            <span>{row.date}</span>
            <span style={{ background: '#e7f3ef', borderRadius: 999, overflow: 'hidden', height: 10 }}>
              <span style={{ display: 'block', height: '100%', width: row.suppressed ? '0%' : `${((row.credits ?? 0) / maxTrend) * 100}%`, background: '#1d6f62' }} />
            </span>
            <span>{row.suppressed ? '—' : row.credits}</span>
          </div>
        ))}
      </section>
    </main>
  );
}
