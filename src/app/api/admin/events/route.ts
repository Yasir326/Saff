import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { createEventSession, listSessions } from '@/lib/services/sessions';

const bodySchema = z
  .object({
    venueId: z.string().uuid(),
    eventKind: z.enum(['prayer', 'sej', 'tarbiyyat']),
    title: z.string().min(1).max(200),
    sessionKind: z.enum(['salat', 'activity', 'qa']),
    prayer: z.enum(['fajr', 'zuhr', 'asr', 'maghrib', 'isha']).optional(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
  })
  .strict();

export async function GET() {
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'organiser', 'operator'])) return genericError(403);
  return privateJson({ sessions: await listSessions() });
}

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'organiser', 'operator'])) return genericError(403);

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);

  try {
    const created = await createEventSession({
      venueId: parsed.data.venueId,
      eventKind: parsed.data.eventKind,
      title: parsed.data.title,
      sessionKind: parsed.data.sessionKind,
      prayer: parsed.data.prayer,
      startsAt: new Date(parsed.data.startsAt),
      endsAt: new Date(parsed.data.endsAt),
    });
    await touchAudit('event.create', staff, created.session.id);
    return privateJson({ eventId: created.event.id, sessionId: created.session.id });
  } catch {
    return genericError(400);
  }
}
