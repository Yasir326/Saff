import type { Metadata } from 'next';
import { Fraunces, Source_Sans_3 } from 'next/font/google';
import Link from 'next/link';
import { assertRuntimeConfig } from '@/lib/config';
import './globals.css';

const display = Fraunces({
  variable: '--font-saff-display',
  subsets: ['latin'],
  weight: ['600', '700'],
});

const sans = Source_Sans_3({
  variable: '--font-saff-sans',
  subsets: ['latin'],
  weight: ['400', '600', '700'],
});

export const metadata: Metadata = {
  title: 'Saff — Stronger together in Salat',
  description: 'Congregational Salat check-in for North West Regional Tarbiyyat.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  assertRuntimeConfig();
  return (
    <html lang="en-GB" className={`${display.variable} ${sans.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <div className="saff-shell">
          <header className="saff-nav">
            <Link href="/" className="saff-brand" style={{ fontSize: '1.55rem', textDecoration: 'none' }}>
              Saff
            </Link>
            <nav className="saff-nav-links" aria-label="Primary">
              <Link href="/check-in/v/demo-mosque">Check in</Link>
              <Link href="/me">My progress</Link>
              <Link href="/leaderboard">Leaderboard</Link>
              <Link href="/admin">Admin</Link>
            </nav>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
