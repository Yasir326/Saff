import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { getStaffSession, requireStaff } from '@/lib/services/auth';
import { proposeOrApplyRosterSync } from '@/lib/services/roster-sync';
import { latestRosterSync } from '@/lib/store/memory';

const bodySchema = z.object({ apply: z.boolean().default(false) }).strict();

export async function GET() {
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);
  const last = latestRosterSync();
  return privateJson({
    last: last
      ? {
          id: last.id,
          status: last.status,
          startedAt: last.startedAt,
          finishedAt: last.finishedAt,
          rowCount: last.rowCount,
          added: last.added,
          transferred: last.transferred,
          deactivated: last.deactivated,
          errorCount: last.errorCount,
          errors: last.errors,
        }
      : null,
  });
}

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);
  const limited = rateLimit(`roster-sync:${staff.id}`, 5, 60_000);
  if (!limited.ok) {
    return privateJson(
      { error: 'Too many sync attempts.' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSec) } },
    );
  }

  let json: unknown = { apply: false };
  try {
    json = await request.json();
  } catch {
    // allow empty
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);

  const result = await proposeOrApplyRosterSync({
    apply: parsed.data.apply,
    actorId: staff.id,
  });

  return privateJson({
    run: {
      id: result.run.id,
      status: result.run.status,
      rowCount: result.run.rowCount,
      added: result.run.added,
      transferred: result.run.transferred,
      deactivated: result.run.deactivated,
      errorCount: result.run.errorCount,
      errors: result.run.errors,
    },
    proposed: result.proposed ?? null,
  });
}
