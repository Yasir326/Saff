import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { configuredRegion, getAimsHmacKey, isSyntheticMode } from '../config';
import { getMembers } from '../google-sheets';
import { diffRoster, requiresExplicitApproval, rosterSnapshotHash, withRosterLock } from '../roster-plan';
import { parseRoster } from '../roster';
import {
  activeRoster,
  applyStagedRoster,
  insertFailedRun,
  latestAppliedRosterRun,
  stageRosterReview,
} from '../store/gateway';
import type { RosterSyncRun } from '../store/types';

function csvToRows(csv: string): unknown[][] {
  return csv
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(',').map((cell) => cell.trim()));
}

export async function loadExampleRosterRows(): Promise<unknown[][]> {
  const file = path.join(process.cwd(), 'config', 'members.example.csv');
  const csv = await readFile(file, 'utf8');
  return csvToRows(csv);
}

export async function proposeOrApplyRosterSync(opts: {
  rows?: unknown[][];
  apply?: boolean;
  approve?: boolean;
  runId?: string;
  actorId: string | null;
}): Promise<{ run: RosterSyncRun }> {
  return withRosterLock(async () => {
    const { version } = getAimsHmacKey();
    const region = configuredRegion();
    if (opts.apply) {
      if (!opts.runId) return { run: await insertFailedRun('Reviewed snapshot was not found') };
      return {
        run: await applyStagedRoster({
          runId: opts.runId,
          approve: Boolean(opts.approve),
          actorId: opts.actorId,
          region,
          version,
        }),
      };
    }

    let rows: unknown[][];
    try {
      if (opts.rows) {
        if (!isSyntheticMode()) throw new Error('synthetic_only');
        rows = opts.rows;
      } else if (isSyntheticMode()) {
        rows = await loadExampleRosterRows();
      } else {
        rows = await getMembers();
      }
    } catch {
      return { run: await insertFailedRun('Unable to read membership spreadsheet') };
    }

    const { secret } = getAimsHmacKey();
    const parsed = parseRoster(rows, secret, version, region);
    if (!parsed.ok) return { run: await insertFailedRun('Roster validation failed', parsed.errors) };
    const hash = rosterSnapshotHash(parsed.records, region, version);
    const diff = diffRoster(await activeRoster(), parsed.records);
    const applied = await latestAppliedRosterRun();
    const approval = requiresExplicitApproval({
      hasAppliedSnapshot: Boolean(applied),
      previousRowCount: applied?.rowCount ?? 0,
      deactivated: diff.deactivated,
      loss: diff.loss,
      base: diff.base,
    });
    return {
      run: await stageRosterReview({
        records: parsed.records,
        hash,
        added: diff.added,
        transferred: diff.transferred,
        deactivated: diff.deactivated,
        requiresApproval: approval,
      }),
    };
  });
}

export async function lastSuccessfulRosterSync(): Promise<RosterSyncRun | undefined> {
  return latestAppliedRosterRun();
}
