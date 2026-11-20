import { CheckInForm } from '@/components/CheckInForm';
import { isSyntheticMode } from '@/lib/config';
import { verifyPresenceToken } from '@/lib/presence';
import { defaultTimetable, resolveCheckIn, unavailableCopy } from '@/lib/timetable';
import { getVenueById } from '@/lib/store/gateway';

export default async function CheckInTokenPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  if (!t) {
    const now = new Date();
    const slots = defaultTimetable('regional').map((slot, index) => ({ ...slot, id: `regional-${index}` }));
    const detection = resolveCheckIn(slots, 'regional', now);
    return (
      <main>
        <CheckInForm
          venueSlug=""
          standby={{
            labels: detection.available ? detection.slots.map((slot) => slot.displayLabel) : [],
            message: detection.available ? null : unavailableCopy(detection.next, detection.date),
          }}
        />
        {process.env.NODE_ENV !== 'production' ? (
          <p className="saff-muted" style={{ maxWidth: 420, margin: '1rem auto 0' }}>
            <a href="/dev/check-in">Test the full check-in</a>
          </p>
        ) : null}
      </main>
    );
  }

  const verified = verifyPresenceToken(t);
  if (!verified.ok) {
    return (
      <main className="saff-card">
        <h1>Check-in unavailable</h1>
        <p>This QR code has expired or is invalid. Please ask the organiser for a fresh code.</p>
      </main>
    );
  }

  const venue = await getVenueById(verified.payload.venueId);
  if (!venue) {
    return (
      <main className="saff-card">
        <h1>Venue not found</h1>
        <p>Ask an organiser for the correct check-in QR.</p>
      </main>
    );
  }

  return (
    <main>
      <CheckInForm
        venueSlug={venue.slug}
        presenceToken={t}
        allowLocalVerify={isSyntheticMode()}
      />
    </main>
  );
}
