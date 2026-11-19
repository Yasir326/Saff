import 'server-only';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { configuredRegion, getAimsHmacKey, isSyntheticMode } from '../config';
import { getMembers } from '../google-sheets';
import { diffRoster, requiresExplicitApproval, rosterSnapshotHash, withRosterLock } from '../roster-plan';
import { parseRoster, type RosterRecord } from '../roster';
import { getStore, pushRosterSync } from '../store/memory';
import type { Member, Membership, RosterSyncRun } from '../store/types';

const STAGING_TTL_MS = 24 * 60 * 60 * 1000;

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

function latestApplied(runs: RosterSyncRun[]): RosterSyncRun | undefined {
  return runs.find((run) => run.status === 'applied');
}

function activeMembers(store: ReturnType<typeof getStore>) {
  return store.members.flatMap((member) => {
    const membership = store.memberships.find((item) => item.memberId === member.id && item.effectiveTo === null);
    return membership ? [{ digest: member.aimsDigestHex, qiadat: membership.qiadat }] : [];
  });
}

function failed(reason: string): RosterSyncRun {
  const run: RosterSyncRun = {
    id: randomUUID(),
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    status: 'failed',
    rowCount: null,
    added: null,
    transferred: null,
    deactivated: null,
    errorCount: 1,
    errors: [{ row: 0, reason }],
  };
  pushRosterSync(run);
  return run;
}

function stageReview(records: RosterRecord[], hash: string, regionVersion: number): RosterSyncRun {
  const store = getStore();
  const diff = diffRoster(activeMembers(store), records);
  const applied = latestApplied(store.rosterSyncRuns);
  const approval = requiresExplicitApproval({
    hasAppliedSnapshot: Boolean(applied),
    previousRowCount: applied?.rowCount ?? 0,
    deactivated: diff.deactivated,
    loss: diff.loss,
    base: diff.base,
  });
  const run: RosterSyncRun = {
    id: randomUUID(),
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    status: 'review',
    rowCount: records.length,
    added: diff.added,
    transferred: diff.transferred,
    deactivated: diff.deactivated,
    errorCount: 0,
    snapshotHash: hash,
    requiresApproval: approval,
    records,
  };
  void regionVersion;
  pushRosterSync(run);
  return run;
}

function applyRecords(records: RosterRecord[], version: number, actorId: string | null, hash: string) {
  const store = getStore();
  const applied = latestApplied(store.rosterSyncRuns);
  const now = new Date().toISOString();
  if (applied?.snapshotHash === hash) {
    const run: RosterSyncRun = {
      id: randomUUID(),
      startedAt: now,
      finishedAt: now,
      status: 'applied',
      rowCount: records.length,
      added: 0,
      transferred: 0,
      deactivated: 0,
      errorCount: 0,
      snapshotHash: hash,
      requiresApproval: false,
    };
    pushRosterSync(run);
    return run;
  }

  const digestToMember = new Map(store.members.map((member) => [member.aimsDigestHex, member]));
  const activeMembership = (memberId: string) =>
    store.memberships.find((item) => item.memberId === memberId && item.effectiveTo === null);
  let added = 0;
  let transferred = 0;
  let deactivated = 0;
  const seen = new Set<string>();

  for (const record of records) {
    seen.add(record.digest);
    let member = digestToMember.get(record.digest);
    if (!member) {
      member = {
        id: randomUUID(),
        aimsDigestHex: record.digest,
        keyVersion: version,
        createdAt: now,
      } satisfies Member;
      store.members.push(member);
      store.preferences.push({ memberId: member.id, celebrationsEnabled: true });
      digestToMember.set(record.digest, member);
      added += 1;
      store.memberships.push({
        id: randomUUID(),
        memberId: member.id,
        qiadat: record.qiadat,
        effectiveFrom: now,
        effectiveTo: null,
      } satisfies Membership);
      continue;
    }
    const membership = activeMembership(member.id);
    if (!membership) {
      store.memberships.push({
        id: randomUUID(),
        memberId: member.id,
        qiadat: record.qiadat,
        effectiveFrom: now,
        effectiveTo: null,
      });
      added += 1;
    } else if (membership.qiadat !== record.qiadat) {
      membership.effectiveTo = now;
      store.memberships.push({
        id: randomUUID(),
        memberId: member.id,
        qiadat: record.qiadat,
        effectiveFrom: now,
        effectiveTo: null,
      });
      transferred += 1;
    }
  }

  for (const member of store.members) {
    if (seen.has(member.aimsDigestHex)) continue;
    const membership = activeMembership(member.id);
    if (!membership) continue;
    membership.effectiveTo = now;
    deactivated += 1;
  }

  const run: RosterSyncRun = {
    id: randomUUID(),
    startedAt: now,
    finishedAt: now,
    status: 'applied',
    rowCount: records.length,
    added,
    transferred,
    deactivated,
    errorCount: 0,
    snapshotHash: hash,
    requiresApproval: false,
  };
  pushRosterSync(run);
  store.auditEvents.push({
    id: randomUUID(),
    actorId,
    action: 'roster.sync.applied',
    reasonCode: null,
    objectRef: run.id,
    createdAt: now,
  });
  return run;
}

export async function proposeOrApplyRosterSync(opts: {
  rows?: unknown[][];
  apply?: boolean;
  approve?: boolean;
  runId?: string;
  actorId: string | null;
}): Promise<{ run: RosterSyncRun }> {
  return withRosterLock(async () => {
    const { secret, version } = getAimsHmacKey();
    const region = configuredRegion();

    if (opts.apply) {
      const store = getStore();
      const staged = store.rosterSyncRuns.find((run) => run.id === opts.runId && run.status === 'review');
      if (!staged?.records || !staged.snapshotHash || !staged.finishedAt) return { run: failed('Reviewed snapshot was not found') };
      if (Date.now() - Date.parse(staged.finishedAt) > STAGING_TTL_MS) return { run: failed('Reviewed snapshot expired') };
      const hash = rosterSnapshotHash(staged.records, region, version);
      if (hash !== staged.snapshotHash) return { run: failed('Reviewed snapshot no longer matches') };
      if (staged.requiresApproval && !opts.approve) return { run: failed('This snapshot needs explicit approval') };
      return { run: applyRecords(staged.records, version, opts.actorId, hash) };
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
      return { run: failed('Unable to read membership spreadsheet') };
    }

    const parsed = parseRoster(rows, secret, version, region);
    if (!parsed.ok) {
      const run = failed('Roster validation failed');
      run.errorCount = parsed.errors.length;
      run.errors = parsed.errors;
      return { run };
    }
    const hash = rosterSnapshotHash(parsed.records, region, version);
    return { run: stageReview(parsed.records, hash, version) };
  });
}

export function lastSuccessfulRosterSync(): RosterSyncRun | undefined {
  return latestApplied(getStore().rosterSyncRuns);
}
