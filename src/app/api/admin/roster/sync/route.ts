import { z } from 'zod';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { getStaffSession, requireStaff } from '@/lib/services/auth';
import { lastSuccessfulRosterSync, proposeOrApplyRosterSync } from '@/lib/services/roster-sync';
import { latestRosterRun } from '@/lib/store/gateway';
import type { RosterSyncRun } from '@/lib/store/types';

const bodySchema = z
  .object({
    apply: z.boolean().default(false),
    approve: z.boolean().default(false),
    runId: z.string().uuid().optional(),
  })
  .strict();

function publicRun(run: RosterSyncRun | undefined) {
  if (!run) return null;
  return {
    id: run.id,
    status: run.status,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    rowCount: run.rowCount,
    added: run.added,
    transferred: run.transferred,
    deactivated: run.deactivated,
    errorCount: run.errorCount,
    errors: run.errors ?? [],
    snapshotHash: run.snapshotHash ?? null,
    requiresApproval: run.requiresApproval ?? false,
  };
}

export async function GET() {
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);
  return privateJson({
    last: publicRun(await lastSuccessfulRosterSync()),
    latest: publicRun(await latestRosterRun()),
  });
}

export async function POST(request: Request) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'operator'])) return genericError(403);
  const limited = await rateLimit(`roster-sync:${staff.id}`, 5, 60_000);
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

  let result;
  try {
    result = await proposeOrApplyRosterSync({
      apply: parsed.data.apply,
      approve: parsed.data.approve,
      runId: parsed.data.runId,
      actorId: null,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'roster_busy') return genericError(409);
    return genericError(400);
  }

  return privateJson({
    run: publicRun(result.run),
    proposed: result.run.status === 'review'
      ? {
          added: result.run.added ?? 0,
          transferred: result.run.transferred ?? 0,
          deactivated: result.run.deactivated ?? 0,
          rowCount: result.run.rowCount ?? 0,
          requiresApproval: result.run.requiresApproval ?? false,
          runId: result.run.id,
        }
      : null,
  });
}
