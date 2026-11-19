import { getCronSecret } from '@/lib/config';
import { genericError, privateJson } from '@/lib/http';
import { proposeOrApplyRosterSync } from '@/lib/services/roster-sync';

export async function POST(request: Request) {
  const auth = request.headers.get('authorization');
  if (auth !== `Bearer ${getCronSecret()}`) return genericError(403);
  const result = await proposeOrApplyRosterSync({ apply: true, actorId: 'cron' });
  return privateJson({
    status: result.run.status,
    rowCount: result.run.rowCount,
    added: result.run.added,
    transferred: result.run.transferred,
    deactivated: result.run.deactivated,
    errorCount: result.run.errorCount,
  });
}
