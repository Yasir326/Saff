import Link from 'next/link';
import { AdminVenuesClient } from '@/components/AdminVenuesClient';
import { getStaffSession } from '@/lib/services/auth';
import { listVenues } from '@/lib/services/sessions';

export default async function AdminVenuesPage() {
  const staff = await getStaffSession();
  if (!staff) {
    return (
      <main className="saff-card">
        <p>
          <Link href="/admin">Sign in</Link> required.
        </p>
      </main>
    );
  }
  return (
    <main>
      <h1 className="saff-brand" style={{ fontSize: '1.8rem' }}>
        Venues
      </h1>
      <AdminVenuesClient
        venues={await listVenues()}
        canEdit={staff.role === 'regional' || staff.role === 'operator'}
      />
    </main>
  );
}
