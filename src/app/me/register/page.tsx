import { RegisterForm } from '@/components/RegisterForm';
import { featureFlags } from '@/lib/config';
import { getVerifiedMember } from '@/lib/services/auth';
import { redirect } from 'next/navigation';

export default async function RegisterPage() {
  const member = await getVerifiedMember();
  if (member) redirect('/me');

  const enabled = featureFlags().selfRegistration;
  const atfalEnabled = featureFlags().atfalRegistration;

  return (
    <main className="saff-card">
      <h1 style={{ marginTop: 0 }}>Create a Saff profile</h1>
      {!enabled ? (
        <p className="saff-muted">
          Self-registration is paused pending approval. Contact your regional organiser if you need access for testing.
        </p>
      ) : (
        <>
          <p className="saff-muted">
            Choose your Qiadat and cohort. No name, email, phone number or AIMS ID is collected.
          </p>
          <RegisterForm atfalEnabled={atfalEnabled} />
        </>
      )}
    </main>
  );
}
