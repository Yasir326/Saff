import Link from 'next/link';
import { redirect } from 'next/navigation';
import { regionalCheckInUrl, regionalQrSvg } from '@/lib/regional-qr';
import { getStaffGate } from '@/lib/services/auth';

export default async function RegionalQrPage() {
  const gate = await getStaffGate();
  if (gate.state !== 'ready') redirect('/admin');
  const svg = await regionalQrSvg();
  const url = regionalCheckInUrl();
  return (
    <main>
      <p><Link href="/admin">Admin</Link></p>
      <section className="poster">
        <p className="poster-brand">Saff</p>
        <h1>Check in for Salat</h1>
        <p>North West Regional Tarbiyyat</p>
        <div className="poster-qr" dangerouslySetInnerHTML={{ __html: svg }} />
        <ol>
          <li>Scan this code with your phone camera.</li>
          <li>Choose the mosque. You can reuse the last one.</li>
          <li>Choose your Qiadat if asked, then confirm the prayer shown.</li>
        </ol>
        <p className="poster-note">One code for every North West mosque. It does not expire. Attendance is self-reported.</p>
        <p className="poster-url">{url}</p>
      </section>
        <p className="poster-actions">
          <a className="saff-btn" href="/api/admin/qr?format=png">Download PNG</a>
          <a className="saff-btn saff-btn-secondary" href="/api/admin/qr?format=svg">Download SVG</a>
        </p>
        <p className="saff-muted poster-actions">Use the browser print command for an A4 poster.</p>
      <style>{`
        .poster { max-width: 420px; margin: 0 auto; text-align: center; background: white; border: 1px solid #d7e2dc; border-radius: 24px; padding: 2rem 1.25rem; }
        .poster-brand { font-family: var(--font-saff-display), Georgia, serif; color: #103d35; font-size: 2rem; font-weight: 700; margin: 0; }
        .poster h1 { margin: 0.25rem 0; }
        .poster-qr svg { width: min(100%, 280px); height: auto; }
        .poster ol { text-align: left; }
        .poster-note, .poster-url { color: #5a6e66; }
        .poster-url { word-break: break-all; }
        .poster-actions { display: flex; flex-wrap: wrap; gap: 0.75rem; justify-content: center; margin-top: 1rem; }
        @media print {
          @page { size: A4; margin: 16mm; }
          body { background: white; }
          header, .poster-actions, a { display: none !important; }
          .poster { border: 0; max-width: none; margin-top: 18mm; }
        }
      `}</style>
    </main>
  );
}
