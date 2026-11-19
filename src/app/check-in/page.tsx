import { CheckInForm } from '@/components/CheckInForm';
import { isSyntheticMode } from '@/lib/config';
import { verifyPresenceToken } from '@/lib/presence';
import { getStore } from '@/lib/store/memory';

export default async function CheckInTokenPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  if (!t) {
    return (
      <main className="saff-card">
        <h1>Check-in</h1>
        <p>Scan a mosque QR code or open a venue check-in link to continue.</p>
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

  const venue = getStore().venues.find((item) => item.id === verified.payload.venueId);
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
