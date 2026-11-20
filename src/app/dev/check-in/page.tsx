import { notFound } from 'next/navigation';
import { DevCheckIn } from '@/components/DevCheckIn';
import { devJourneyEnabled, prepareDevJourney } from '@/lib/services/dev-journey';

export default async function DevCheckInPage() {
  if (!devJourneyEnabled()) notFound();
  const journey = await prepareDevJourney();
  return (
    <main>
      <DevCheckIn
        token={journey.token}
        venueSlug={journey.venueSlug}
        aimsId={journey.aimsId}
        prayers={journey.prayers}
        alreadyRecorded={journey.alreadyRecorded}
      />
    </main>
  );
}
