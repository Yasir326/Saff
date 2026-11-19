import 'server-only';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getAimsHmacKey } from '../config';
import { parseRoster } from '../roster';
import { getStore, latestRosterSync, pushRosterSync } from '../store/memory';
import type { Member, Membership, RosterSyncRun } from '../store/types';

function csvToRows(csv: string): unknown[][] {
  return csv
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(',').map((c) => c.trim()));
}

export async function loadExampleRosterRows(): Promise<unknown[][]> {
  const file = path.join(process.cwd(), 'config', 'members.example.csv');
  const csv = await readFile(file, 'utf8');
  return csvToRows(csv);
}

export async function proposeOrApplyRosterSync(opts: {
  rows?: unknown[][];
  apply: boolean;
  actorId: string | null;
}): Promise<{
  run: RosterSyncRun;
  proposed?: { added: number; transferred: number; deactivated: number; rowCount: number };
}> {
  const store = getStore();
  const { secret, version } = getAimsHmacKey();
  const rows = opts.rows ?? (await loadExampleRosterRows());
  const parsed = parseRoster(rows, secret, version);

  const run: RosterSyncRun = {
    id: randomUUID(),
    startedAt: new Date().toISOString(),
    finishedAt: null,
    status: 'running',
    rowCount: null,
    added: null,
    transferred: null,
    deactivated: null,
    errorCount: null,
  };

  if (!parsed.ok) {
    run.status = 'failed';
    run.finishedAt = new Date().toISOString();
    run.errorCount = parsed.errors.length;
    run.errors = parsed.errors;
    pushRosterSync(run);
    return { run };
  }

  const last = latestRosterSync();
  if (last?.status === 'applied' && last.rowCount) {
    const drop = last.rowCount - parsed.records.length;
    const dropPct = drop / last.rowCount;
    if (drop > 20 || dropPct > 0.1) {
      run.status = 'review';
      run.finishedAt = new Date().toISOString();
      run.rowCount = parsed.records.length;
      run.errorCount = 0;
      pushRosterSync(run);
      return {
        run,
        proposed: {
          added: 0,
          transferred: 0,
          deactivated: drop,
          rowCount: parsed.records.length,
        },
      };
    }
  }

  const digestToMember = new Map(store.members.map((m) => [m.aimsDigestHex, m]));
  const activeMembership = (memberId: string) =>
    store.memberships.find((m) => m.memberId === memberId && m.effectiveTo === null);

  let added = 0;
  let transferred = 0;
  let deactivated = 0;
  const now = new Date().toISOString();
  const seenDigests = new Set<string>();

  if (!opts.apply) {
    for (const rec of parsed.records) {
      seenDigests.add(rec.digest);
      const existing = digestToMember.get(rec.digest);
      if (!existing) added += 1;
      else {
        const mem = activeMembership(existing.id);
        if (mem && mem.qiadat !== rec.qiadat) transferred += 1;
      }
    }
    for (const member of store.members) {
      if (!seenDigests.has(member.aimsDigestHex) && activeMembership(member.id)) deactivated += 1;
    }
    run.status = 'review';
    run.finishedAt = now;
    run.rowCount = parsed.records.length;
    run.added = added;
    run.transferred = transferred;
    run.deactivated = deactivated;
    run.errorCount = 0;
    pushRosterSync(run);
    return { run, proposed: { added, transferred, deactivated, rowCount: parsed.records.length } };
  }

  for (const rec of parsed.records) {
    seenDigests.add(rec.digest);
    let member = digestToMember.get(rec.digest);
    if (!member) {
      member = {
        id: randomUUID(),
        aimsDigestHex: rec.digest,
        keyVersion: version,
        createdAt: now,
      } satisfies Member;
      store.members.push(member);
      store.preferences.push({ memberId: member.id, celebrationsEnabled: true });
      digestToMember.set(rec.digest, member);
      added += 1;
      store.memberships.push({
        id: randomUUID(),
        memberId: member.id,
        qiadat: rec.qiadat,
        effectiveFrom: now,
        effectiveTo: null,
      } satisfies Membership);
      continue;
    }
    const mem = activeMembership(member.id);
    if (!mem) {
      store.memberships.push({
        id: randomUUID(),
        memberId: member.id,
        qiadat: rec.qiadat,
        effectiveFrom: now,
        effectiveTo: null,
      });
      added += 1;
    } else if (mem.qiadat !== rec.qiadat) {
      mem.effectiveTo = now;
      store.memberships.push({
        id: randomUUID(),
        memberId: member.id,
        qiadat: rec.qiadat,
        effectiveFrom: now,
        effectiveTo: null,
      });
      transferred += 1;
    }
  }

  for (const member of store.members) {
    if (!seenDigests.has(member.aimsDigestHex)) {
      const mem = activeMembership(member.id);
      if (mem) {
        mem.effectiveTo = now;
        deactivated += 1;
      }
    }
  }

  run.status = 'applied';
  run.finishedAt = new Date().toISOString();
  run.rowCount = parsed.records.length;
  run.added = added;
  run.transferred = transferred;
  run.deactivated = deactivated;
  run.errorCount = 0;
  pushRosterSync(run);
  store.auditEvents.push({
    id: randomUUID(),
    actorId: opts.actorId,
    action: 'roster.sync.applied',
    reasonCode: null,
    objectRef: run.id,
    createdAt: new Date().toISOString(),
  });
  return { run, proposed: { added, transferred, deactivated, rowCount: parsed.records.length } };
}
