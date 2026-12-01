import Link from 'next/link';
import { getVerifiedMember } from '@/lib/services/auth';
import { computeProgress } from '@/lib/services/progress';
import { getPreferences, getSaffProfile } from '@/lib/store/gateway';
import { QIADATS } from '@/lib/qiadats';

export default async function MePage() {
  const member = await getVerifiedMember();
  if (!member) {
    return (
      <main className="saff-card">
        <h1>My progress</h1>
        <p>Create a Saff profile on this device, or recover an existing profile with your recovery code.</p>
        <p style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <Link href="/me/register">Create a Saff profile</Link>
          <Link href="/me/recover">Recover existing profile</Link>
        </p>
      </main>
    );
  }

  const progress = await computeProgress(member.memberId);
  const pref = await getPreferences(member.memberId);
  const profile = await getSaffProfile(member.memberId);
  const qiadatLabel = QIADATS.find((item) => item.slug === profile?.qiadat)?.label ?? profile?.qiadat;

  return (
    <main className="saff-card">
      <h1 style={{ marginTop: 0 }}>My progress</h1>
      <p className="saff-muted">Private to this verified device. No name is shown.</p>
      {profile ? (
        <p className="saff-muted" style={{ margin: '0.35rem 0 0' }}>
          Self-declared Qiadat: {qiadatLabel} · Cohort: {profile.cohort === 'tifl' ? 'Tifl' : 'Khadim'}
        </p>
      ) : null}
      <div style={{ display: 'grid', gap: '0.75rem', marginTop: '1rem' }}>
        <p style={{ fontSize: '1.35rem', margin: 0, fontWeight: 700 }}>
          {progress.year} Salat this Khuddam year
        </p>
        <p className="saff-muted" style={{ margin: 0 }}>
          {progress.days} distinct prayer days. Combined prayers count as separate Salat.
        </p>
        <p className="saff-muted" style={{ margin: 0 }}>
          Fajr {progress.fajr} · Zuhr {progress.zuhr} · Asr {progress.asr} · Maghrib {progress.maghrib} · Isha{' '}
          {progress.isha}
        </p>
        <p className="saff-muted" style={{ margin: 0 }}>
          This week {progress.week} · This month {progress.month}
        </p>
        <p className="saff-muted" style={{ margin: 0 }}>
          {progress.badgeCount} badges · Celebrations {pref.celebrationsEnabled ? 'on' : 'off'}
        </p>
      </div>
      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '1.25rem' }}>
        <Link className="saff-btn" href="/me/badges" style={{ textDecoration: 'none' }}>
          My badges
        </Link>
        <Link className="saff-btn saff-btn-secondary" href="/me/settings" style={{ textDecoration: 'none' }}>
          Settings
        </Link>
      </div>
    </main>
  );
}
