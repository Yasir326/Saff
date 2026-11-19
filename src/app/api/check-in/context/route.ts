import { genericError, privateJson } from '@/lib/http';
import { verifyPresenceToken } from '@/lib/presence';
import { venueCheckInView } from '@/lib/services/sessions';
import { getStore } from '@/lib/store/memory';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get('t');
  let venue = url.searchParams.get('venue') ?? undefined;
  let acceptedToken: string | null = null;
  if (token) {
    const verified = verifyPresenceToken(token);
    if (!verified.ok || !verified.payload.sessionId) return genericError(400);
    const store = getStore();
    const session = store.sessions.find((item) => item.id === verified.payload.sessionId);
    const event = session ? store.events.find((item) => item.id === session.eventId) : undefined;
    const now = new Date().toISOString();
    if (!session || !event || session.status !== 'open' || session.opensAt > now || now >= session.closesAt) {
      return genericError(409);
    }
    const match = store.venues.find((item) => item.id === event.venueId && item.id === verified.payload.venueId);
    if (!match) return genericError(404);
    venue = match.slug;
    acceptedToken = token;
  }
  if (!venue) return genericError(400);
  const view = venueCheckInView(venue);
  if (!view) return genericError(404);
  return privateJson({ ...view, presenceToken: acceptedToken });
}
