import Link from 'next/link';
import { isSyntheticMode } from '@/lib/config';
import { AdminLoginForm } from '@/components/AdminLoginForm';
import { AdminMfaForm } from '@/components/AdminMfaForm';
import { londonDateString } from '@/lib/periods';
import { getStaffGate } from '@/lib/services/auth';
import { getLeaderboard } from '@/lib/services/release';

export default async function AdminPage() {
  const gate = await getStaffGate();
  if (gate.state === 'anonymous') {
    return (
      <main className="saff-card">
        <h1 style={{ marginTop: 0 }}>Admin</h1>
        <AdminLoginForm mode={isSyntheticMode() ? 'synthetic' : 'postgres'} />
      </main>
    );
  }
  if (gate.state === 'mfa_enroll' || gate.state === 'mfa_verify') {
    return (
      <main>
        <AdminMfaForm mode={gate.state} factorId={gate.state === 'mfa_verify' ? gate.factorId : undefined} />
      </main>
    );
  }
  const staff = gate.session;

  const data = await getLeaderboard('week', londonDateString(), 'all');

  return (
    <main>
      <h1 className="saff-brand" style={{ fontSize: '1.8rem' }}>
        Admin
      </h1>
      <p className="saff-muted">Signed in as {staff.role}. Aggregate reports only — no member lookup.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', margin: '1rem 0' }}>
        <Link className="saff-btn" href="/admin/events" style={{ textDecoration: 'none' }}>
          Events & sessions
        </Link>
        <Link className="saff-btn saff-btn-secondary" href="/admin/venues" style={{ textDecoration: 'none' }}>
          Venues
        </Link>
        <Link className="saff-btn saff-btn-secondary" href="/admin/timetable" style={{ textDecoration: 'none' }}>
          Prayer timetable
        </Link>
        <Link className="saff-btn saff-btn-secondary" href="/admin/roster" style={{ textDecoration: 'none' }}>
          Roster sync
        </Link>
        <Link className="saff-btn saff-btn-secondary" href="/admin/reports" style={{ textDecoration: 'none' }}>
          Reports
        </Link>
        <Link className="saff-btn saff-btn-secondary" href="/admin/qr" style={{ textDecoration: 'none' }}>
          Regional QR code
        </Link>
        <form action="/api/admin/logout" method="post">
          <button className="saff-btn saff-btn-secondary" type="submit">Sign out</button>
        </form>
      </div>

      <section className="saff-card">
        <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>Latest week snapshot</h2>
        <table className="saff-table">
          <thead>
            <tr>
              <th>Qiadat</th>
              <th>Rate</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.qiadat}>
                <td>{row.label}</td>
                <td>{row.suppressed ? '—' : `${row.rate?.toFixed(1)}%`}</td>
                <td>{row.suppressed ? 'Not published' : `Rank ${row.rank}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
