import Link from 'next/link';
import { AdminTimetableClient } from '@/components/AdminTimetableClient';
import { londonDateString } from '@/lib/periods';
import { getStaffSession } from '@/lib/services/auth';
import { listSlots, listVenues } from '@/lib/store/gateway';

export default async function AdminTimetablePage({
  searchParams,
}: {
  searchParams: Promise<{ venueId?: string }>;
}) {
  const staff = await getStaffSession();
  const query = await searchParams;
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
        today={londonDateString()}
        initialVenueId={query.venueId ?? ''}
        canEdit={staff.role === 'regional' || staff.role === 'operator'}
      />
    </main>
  );
}
