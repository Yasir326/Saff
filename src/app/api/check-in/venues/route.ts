import { privateJson } from '@/lib/http';
import { listOpenVenues } from '@/lib/store/gateway';
import { toPublicVenue } from '@/lib/venues';

export async function GET() {
  const venues = await listOpenVenues();
  return privateJson({ venues: venues.map(toPublicVenue) });
}
