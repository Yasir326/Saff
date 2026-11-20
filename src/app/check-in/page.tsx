import { CheckInForm } from '@/components/CheckInForm';
import { OpenCheckInForm } from '@/components/OpenCheckInForm';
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
      <main className="saff-card" style={{ maxWidth: 480 }}>
        <h1 style={{ marginTop: 0, fontSize: '1.45rem' }}>Check-in</h1>
        <p className="saff-muted" style={{ marginTop: 0 }}>
          Scan a mosque QR code or open a venue check-in link to continue.
        </p>
        <OpenCheckInForm />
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
