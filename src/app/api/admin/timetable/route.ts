import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { deleteSlot, listSlots, saveSlot, venueExists } from '@/lib/store/gateway';
import { londonLocalToUtc } from '@/lib/periods';
import { isPrayer, resolveCheckIn, resolveScheduledCheckIn, slotChangeError } from '@/lib/timetable';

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
  const url = new URL(request.url);
  const venueId = url.searchParams.get('venueId') ?? undefined;
  const atParam = url.searchParams.get('at');
  const at =
    atParam && /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(atParam)
      ? londonLocalToUtc(atParam.slice(0, 10), atParam.slice(11, 16))
      : new Date();
  const slots = await listSlots(venueId);
  const detection = venueId ? resolveCheckIn(slots, venueId, at) : null;
  const scheduled = venueId ? resolveScheduledCheckIn(slots, venueId, at) : null;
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
    scheduled: scheduled
      ? {
          available: scheduled.available,
          date: scheduled.date,
          labels: scheduled.available ? scheduled.slots.map((slot) => slot.displayLabel) : [],
          next: scheduled.available ? null : scheduled.next,
        }
      : null,
  });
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
  const parsed = slotSchema.safeParse(json);
  if (!parsed.success || !isPrayer(parsed.data.prayer)) return genericError(400);
  if (parsed.data.effectiveTo && parsed.data.effectiveTo <= parsed.data.effectiveFrom) return genericError(400);
  if (!(await venueExists(parsed.data.venueId))) return genericError(404);
  const slot = {
    id: parsed.data.id ?? randomUUID(),
    venueId: parsed.data.venueId,
    effectiveFrom: parsed.data.effectiveFrom,
    effectiveTo: parsed.data.effectiveTo ?? null,
    dayKind: parsed.data.dayKind,
    prayer: parsed.data.prayer,
    label: parsed.data.label?.trim() || null,
    time: parsed.data.time,
    windowBeforeMin: parsed.data.windowBeforeMin,
    windowAfterMin: parsed.data.windowAfterMin,
    combineGroup: parsed.data.combineGroup?.trim() || null,
    override: parsed.data.override,
  };
  const clash = slotChangeError(await listSlots(slot.venueId), slot);
  if (clash) return genericError(400, clash);
  await saveSlot(slot);
  await touchAudit('timetable.save', staff, slot.id);
  return privateJson({ slot });
}

export async function DELETE(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return genericError(400);
  if (!(await deleteSlot(id))) return genericError(404);
  await touchAudit('timetable.delete', staff, id);
  return privateJson({ ok: true });
}
