import { CheckInForm } from '@/components/CheckInForm';
import { isSyntheticMode } from '@/lib/config';
import { getVenueBySlug } from '@/lib/store/gateway';

export default async function VenueCheckInPage({
  params,
}: {
  params: Promise<{ venue: string }>;
}) {
  const { venue } = await params;
  const match = await getVenueBySlug(venue);
  if (!match) {
    return (
      <main className="saff-card">
        <h1>Venue not found</h1>
        <p>Ask an organiser for the correct check-in QR.</p>
      </main>
    );
  }

  return (
    <main className="check-in-stage">
      {match.label.includes('Demo') && (
        <p className="saff-muted" style={{ marginBottom: '0.75rem' }}>
          Demo venue — not a live production check-in.
        </p>
      )}
      <CheckInForm venueSlug={match.slug} allowLocalVerify={isSyntheticMode()} />
    </main>
  );
}
