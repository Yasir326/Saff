import Link from 'next/link';
import { AdminTimetableClient } from '@/components/AdminTimetableClient';
import { getStaffSession } from '@/lib/services/auth';
import { listSlots, listVenues } from '@/lib/store/gateway';

export default async function AdminTimetablePage() {
  const staff = await getStaffSession();
  if (!staff) {
    return (
      <main className="saff-card">
        <p>
          <Link href="/admin">Sign in</Link> to manage prayer times.
        </p>
      </main>
    );
  }
  const venues = await listVenues();
  return (
    <main>
      <h1 className="saff-brand" style={{ fontSize: '1.8rem' }}>
        Prayer timetable
      </h1>
      <AdminTimetableClient
        venues={venues.map((venue) => ({ id: venue.id, label: venue.label }))}
        slots={await listSlots()}
      />
    </main>
  );
}
