import { genericError, privateJson } from '@/lib/http';
import { verifyPresenceToken } from '@/lib/presence';
import { venueCheckInView } from '@/lib/services/sessions';
import { getStore } from '@/lib/store/memory';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get('t');
  let venue = url.searchParams.get('venue') ?? undefined;
  if (token) {
    const verified = verifyPresenceToken(token);
    if (!verified.ok) return genericError(400);
    const match = getStore().venues.find((item) => item.id === verified.payload.venueId);
    if (!match) return genericError(404);
    venue = match.slug;
  }
  if (!venue) return genericError(400);
  const view = venueCheckInView(venue);
  if (!view) return genericError(404);
  return privateJson(view);
}
