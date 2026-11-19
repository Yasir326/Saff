import { EnrolForm } from '@/components/EnrolForm';

export default async function EnrolPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <main className="saff-card">
      <h1 style={{ marginTop: 0 }}>Verify this device</h1>
      <p className="saff-muted">
        An organiser issues a one-time code after confirming your identity in person. AIMS alone is
        not proof of identity.
      </p>
      <EnrolForm initialToken={token ?? ''} />
    </main>
  );
}
