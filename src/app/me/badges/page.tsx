import Image from 'next/image';
import Link from 'next/link';
import { badgeCatalog, type BadgeKey } from '@/components/badgeCatalog';
import { getVerifiedMember } from '@/lib/services/auth';
import { memberBadgeList } from '@/lib/services/progress';

export default async function MyBadgesPage() {
  const member = await getVerifiedMember();
  if (!member) {
    return (
      <main className="saff-card">
        <h1>My badges</h1>
        <p>
          Verify your device first. <Link href="/me/enrol">Enrol</Link>
        </p>
      </main>
    );
  }

  const earned = new Map((await memberBadgeList(member.memberId)).map((b) => [b.key, b]));
  const keys = Object.keys(badgeCatalog) as BadgeKey[];

  return (
    <main>
      <h1 className="saff-brand" style={{ fontSize: '1.8rem' }}>
        My badges
      </h1>
      <p className="saff-muted">Private encouragement — not a public ranking.</p>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
          gap: '1rem',
          marginTop: '1.25rem',
        }}
      >
        {keys.map((key) => {
          const def = badgeCatalog[key];
          const row = earned.get(key);
          const active = row && !row.revoked;
          return (
            <article
              key={key}
              className="saff-card"
              style={{ opacity: active ? 1 : 0.45, textAlign: 'center', padding: '1rem' }}
            >
              <Image src={def.image} alt="" width={96} height={96} style={{ margin: '0 auto' }} />
              <h2 style={{ fontSize: '1rem', margin: '0.6rem 0 0.25rem' }}>{def.name}</h2>
              <p className="saff-muted" style={{ fontSize: '0.85rem', margin: 0 }}>
                {active
                  ? `Earned ${new Date(row!.earnedAt).toLocaleDateString('en-GB')}`
                  : 'Not earned yet'}
              </p>
            </article>
          );
        })}
      </div>
    </main>
  );
}
