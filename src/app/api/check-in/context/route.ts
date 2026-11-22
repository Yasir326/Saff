import { genericError, privateJson } from '@/lib/http';
import { verifyPresenceToken } from '@/lib/presence';
import { scheduledVenueView, venueCheckInView } from '@/lib/services/sessions';
import { sessionBundle } from '@/lib/store/gateway';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get('t');
  let venue = url.searchParams.get('venue') ?? undefined;
  let acceptedToken: string | null = null;
  if (token) {
    const verified = verifyPresenceToken(token);
    if (!verified.ok || !verified.payload.sessionId) return genericError(400);
    const bundle = await sessionBundle(verified.payload.sessionId);
    if (!bundle || bundle.session.status !== 'open' || bundle.venue.id !== verified.payload.venueId) {
      return genericError(409);
    }
    venue = bundle.venue.slug;
    acceptedToken = token;
  }
  if (!venue) return privateJson({ chooseVenue: true, selfReported: true });
  if (!token) {
    const scheduled = await scheduledVenueView(venue);
    if (!scheduled) return genericError(404);
    return privateJson(scheduled);
  }
  const view = await venueCheckInView(venue);
  if (!view) return genericError(404);
  return privateJson({ ...view, presenceToken: acceptedToken, selfReported: false });
}
