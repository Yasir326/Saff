import Link from 'next/link';
import { isSyntheticMode } from '@/lib/config';

export default function HomePage() {
  const checkInHref = isSyntheticMode() ? '/check-in/v/demo-mosque' : '/check-in';
  return (
    <main>
      <section
        style={{
          minHeight: '70vh',
          display: 'grid',
          alignContent: 'center',
          gap: '1.25rem',
          padding: '1rem 0 2rem',
        }}
      >
        <p className="saff-muted" style={{ margin: 0, letterSpacing: '0.08em', textTransform: 'uppercase', fontSize: '0.8rem', fontWeight: 700 }}>
          North West Regional Tarbiyyat
        </p>
        <h1 className="saff-brand" style={{ fontSize: 'clamp(2.6rem, 8vw, 4.4rem)', margin: 0, lineHeight: 1.05 }}>
          Saff
        </h1>
        <p style={{ margin: 0, fontSize: 'clamp(1.15rem, 3vw, 1.45rem)', maxWidth: '28rem' }}>
          Stronger together in Salat.
        </p>
        <p className="saff-muted" style={{ margin: 0, maxWidth: '32rem', lineHeight: 1.55 }}>
          Scan the regional QR, choose your mosque, and keep a private record of congregational prayer.
          Shared reports show Qiadat participation only — never individual names.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginTop: '0.5rem' }}>
          <Link className="saff-btn" href={checkInHref} style={{ textDecoration: 'none' }}>
            Open check-in
          </Link>
          <Link className="saff-btn saff-btn-secondary" href="/leaderboard" style={{ textDecoration: 'none' }}>
            View leaderboard
          </Link>
        </div>
      </section>
    </main>
  );
}
