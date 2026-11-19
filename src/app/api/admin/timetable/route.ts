import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { getStore } from '@/lib/store/memory';
import { isPrayer, resolveCheckIn } from '@/lib/timetable';

const slotSchema = z
  .object({
    id: z.string().uuid().optional(),
    venueId: z.string().uuid(),
    dayKind: z.enum(['daily', 'friday']),
    prayer: z.enum(['fajr', 'zuhr', 'asr', 'maghrib', 'isha']),
    label: z.string().max(40).nullable().optional(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    windowBeforeMin: z.number().int().min(0).max(180),
    windowAfterMin: z.number().int().min(0).max(180),
    combineGroup: z.string().max(40).nullable().optional(),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    override: z.boolean().default(false),
  })
  .strict();

export async function GET(request: Request) {
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'organiser', 'operator'])) return genericError(403);
  const venueId = new URL(request.url).searchParams.get('venueId');
  const store = getStore();
  const slots = store.prayerSlots.filter((slot) => !venueId || slot.venueId === venueId);
  const detection = venueId ? resolveCheckIn(store.prayerSlots, venueId) : null;
  return privateJson({
    slots,
    detection: detection
      ? {
          available: detection.available,
          date: detection.date,
          labels: detection.available ? detection.slots.map((slot) => slot.displayLabel) : [],
          next: detection.available ? null : detection.next,
        }
      : null,
  });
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
  const parsed = slotSchema.safeParse(json);
  if (!parsed.success || !isPrayer(parsed.data.prayer)) return genericError(400);
  if (parsed.data.effectiveTo && parsed.data.effectiveTo <= parsed.data.effectiveFrom) return genericError(400);

  const store = getStore();
  if (!store.venues.some((venue) => venue.id === parsed.data.venueId)) return genericError(404);
  const label = parsed.data.label?.trim() || null;
  const combineGroup = parsed.data.combineGroup?.trim() || null;
  const existing = parsed.data.id ? store.prayerSlots.find((slot) => slot.id === parsed.data.id) : undefined;
  if (parsed.data.id && !existing) return genericError(404);
  const slot = {
    id: existing?.id ?? randomUUID(),
    venueId: parsed.data.venueId,
    effectiveFrom: parsed.data.effectiveFrom,
    effectiveTo: parsed.data.effectiveTo ?? null,
    dayKind: parsed.data.dayKind,
    prayer: parsed.data.prayer,
    label,
    time: parsed.data.time,
    windowBeforeMin: parsed.data.windowBeforeMin,
    windowAfterMin: parsed.data.windowAfterMin,
    combineGroup,
    override: parsed.data.override,
  };
  if (existing) {
    Object.assign(existing, slot);
  } else {
    store.prayerSlots.push(slot);
  }
  touchAudit('timetable.save', staff, slot.id);
  return privateJson({ slot });
}

export async function DELETE(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'organiser', 'operator'])) return genericError(403);
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return genericError(400);
  const store = getStore();
  const index = store.prayerSlots.findIndex((slot) => slot.id === id);
  if (index < 0) return genericError(404);
  store.prayerSlots.splice(index, 1);
  touchAudit('timetable.delete', staff, id);
  return privateJson({ ok: true });
}
