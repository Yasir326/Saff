import Link from 'next/link';
import { addCalendarDays, londonDateString, shiftPeriodAnchor } from '@/lib/periods';
import { getLeaderboard } from '@/lib/services/release';

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; anchor?: string; prayer?: string }>;
}) {
  const sp = await searchParams;
  const period = (['day', 'week', 'month', 'year'].includes(sp.period ?? '')
    ? sp.period
    : 'week') as 'day' | 'week' | 'month' | 'year';
  const anchor = sp.anchor && /^\d{4}-\d{2}-\d{2}$/.test(sp.anchor) ? sp.anchor : londonDateString();
  const prayerOptions = ['all', 'fajr', 'zuhr', 'asr', 'maghrib', 'isha'] as const;
  const prayer = (prayerOptions as readonly string[]).includes(sp.prayer ?? '')
    ? (sp.prayer as (typeof prayerOptions)[number])
    : 'all';

  const data = await getLeaderboard(period, anchor, prayer);
  const prev = shiftPeriodAnchor(anchor, period, -1);
  const next = shiftPeriodAnchor(anchor, period, 1);
  const shownEnd = addCalendarDays(data.end, -1);

  const href = (p: string, a: string, pr: string) =>
    `/leaderboard?period=${p}&anchor=${a}&prayer=${pr}`;

  return (
    <main>
      <h1 className="saff-brand" style={{ fontSize: '1.9rem', marginBottom: '0.35rem' }}>
        Qiadat leaderboard
      </h1>
      <p className="saff-muted" style={{ marginTop: 0 }}>
        Aggregate participation only. Individuals are never ranked.
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', margin: '1rem 0' }}>
        <div className="saff-segment" aria-label="Period">
          {(['day', 'week', 'month', 'year'] as const).map((p) => (
            <Link key={p} href={href(p, anchor, prayer)} className={period === p ? 'active' : ''}>
              {p[0].toUpperCase() + p.slice(1)}
            </Link>
          ))}
        </div>
        <div className="saff-segment" aria-label="Prayer filter">
          {prayerOptions.map((p) => (
            <Link key={p} href={href(period, anchor, p)} className={prayer === p ? 'active' : ''}>
              {p === 'all' ? 'All' : p[0].toUpperCase() + p.slice(1)}
            </Link>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', marginBottom: '1rem' }}>
        <Link className="saff-btn saff-btn-secondary" href={href(period, prev, prayer)} style={{ textDecoration: 'none' }}>
          Previous
        </Link>
        <p style={{ margin: 0, fontWeight: 600 }}>
          {data.start} to {shownEnd}
        </p>
        <Link className="saff-btn saff-btn-secondary" href={href(period, next, prayer)} style={{ textDecoration: 'none' }}>
          Next
        </Link>
      </div>

      {!data.published && <p className="saff-card">Not published yet.</p>}
      {data.published && data.stale && (
        <p className="saff-card" style={{ background: '#fff7e8', borderColor: '#e8c47f' }}>
          This release may be stale. Showing the approved snapshot for this period — not live counts.
        </p>
      )}
      <p className="saff-muted" style={{ fontSize: '0.9rem' }}>
        Updated {data.asOf ? new Date(data.asOf).toLocaleString('en-GB', { timeZone: 'Europe/London' }) : '—'}
        {data.releaseVersion ? ` · release ${data.releaseVersion}` : ''}
      </p>

      <div className="saff-card" style={{ overflowX: 'auto', marginTop: '1rem' }}>
        <table className="saff-table">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Qiadat</th>
              <th>Rate</th>
              <th>Participants</th>
              <th>Eligible</th>
              <th>Credits</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.qiadat}>
                <td>{row.suppressed ? '—' : row.rank}</td>
                <td>{row.label}</td>
                {row.suppressed ? (
                  <td colSpan={4}>Not published</td>
                ) : (
                  <>
                    <td>{row.rate?.toFixed(1)}%</td>
                    <td>{row.participants}</td>
                    <td>{row.eligible}</td>
                    <td>{row.credits}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="saff-muted" style={{ marginTop: '1rem', fontSize: '0.9rem', maxWidth: 640 }}>
        Methodology: participants are unique attendees. Credits are Salat attendances, so a combined
        Zuhr and Asr counts as two credits and one attendee. Friday Jummah is credited as Zuhr. Rate
        = 100 × participants ÷ eligible members. Small cohorts are suppressed.
      </p>
    </main>
  );
}
