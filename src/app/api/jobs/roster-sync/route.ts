import { getCronSecret } from '@/lib/config';
import { genericError, privateJson } from '@/lib/http';
import { proposeOrApplyRosterSync } from '@/lib/services/roster-sync';

export async function GET(request: Request) {
  return POST(request);
}

export async function POST(request: Request) {
  const auth = request.headers.get('authorization');
  if (auth !== `Bearer ${getCronSecret()}`) return genericError(403);
  try {
    const preview = await proposeOrApplyRosterSync({ apply: false, actorId: null });
    const run =
      preview.run.status === 'review' && !preview.run.requiresApproval
        ? (await proposeOrApplyRosterSync({ apply: true, runId: preview.run.id, actorId: null })).run
        : preview.run;
    return privateJson({
      status: run.status,
      rowCount: run.rowCount,
      added: run.added,
      transferred: run.transferred,
      deactivated: run.deactivated,
      errorCount: run.errorCount,
      requiresApproval: run.requiresApproval ?? false,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'roster_busy') return genericError(409);
    return genericError(400);
  }
}
