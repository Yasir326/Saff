import Link from 'next/link';
import { AdminEventsClient } from '@/components/AdminEventsClient';
import { getStaffSession } from '@/lib/services/auth';
import { listSessions, listVenues } from '@/lib/services/sessions';

export default async function AdminEventsPage() {
  const staff = await getStaffSession();
  if (!staff) {
    return (
      <main className="saff-card">
        <p>
          <Link href="/admin">Sign in</Link> to manage events.
        </p>
      </main>
    );
  }

  return (
    <main>
      <h1 className="saff-brand" style={{ fontSize: '1.8rem' }}>
        Events & sessions
      </h1>
      <AdminEventsClient sessions={await listSessions()} venues={await listVenues()} />
    </main>
  );
}
