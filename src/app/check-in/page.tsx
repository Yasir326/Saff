import { CheckInForm } from '@/components/CheckInForm';
import { VenueChooser } from '@/components/VenueChooser';
import { isSyntheticMode } from '@/lib/config';
import { verifyPresenceToken } from '@/lib/presence';
import { getVenueById } from '@/lib/store/gateway';

export default async function CheckInTokenPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  if (!t) {
    return (
      <main className="check-in-stage">
        <VenueChooser />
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
    <main className="check-in-stage">
      <CheckInForm
        venueSlug={venue.slug}
        presenceToken={t}
        allowLocalVerify={isSyntheticMode()}
      />
    </main>
  );
}
