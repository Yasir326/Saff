import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { createVenue, listVenues } from '@/lib/services/sessions';

const bodySchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9-]+$/).min(2).max(64),
    label: z.string().min(2).max(120),
  })
  .strict();

export async function GET() {
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'organiser', 'operator'])) return genericError(403);
  return privateJson({ venues: await listVenues() });
}

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return genericError(400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);
  try {
    const venue = await createVenue(parsed.data.slug, parsed.data.label);
    await touchAudit('venue.create', staff, venue.id);
    return privateJson({ venue });
  } catch {
    return genericError(409);
  }
}
