import { RecoverForm } from '@/components/RecoverForm';
import { featureFlags } from '@/lib/config';
import { getVerifiedMember } from '@/lib/services/auth';
import { redirect } from 'next/navigation';

export default async function RecoverPage() {
  const member = await getVerifiedMember();
  if (member) redirect('/me');

  return (
    <main className="saff-card">
      <h1 style={{ marginTop: 0 }}>Recover your profile</h1>
      {!featureFlags().selfRegistration ? (
        <p className="saff-muted">Profile recovery is paused pending approval.</p>
      ) : (
        <>
          <p className="saff-muted">
            Enter the recovery code shown when you registered. It restores the same profile and badges on this browser.
          </p>
          <RecoverForm />
        </>
      )}
    </main>
  );
}