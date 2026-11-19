import { createHash } from 'node:crypto';
import type { RosterRecord } from './roster';

export type ActiveMember = { digest: string; qiadat: string };

export function rosterSnapshotHash(records: RosterRecord[], region: string, version: number): string {
  const body = [...records]
    .map((record) => `${record.digest}|${record.qiadat}|${record.version}`)
    .sort()
    .join('\n');
  return createHash('sha256').update(`${region}\n${version}\n${body}`).digest('hex');
}

export function diffRoster(active: ActiveMember[], incoming: RosterRecord[]) {
  const current = new Map(active.map((member) => [member.digest, member.qiadat]));
  const next = new Map(incoming.map((record) => [record.digest, record.qiadat]));
  let added = 0;
  let transferred = 0;
  let deactivated = 0;
  let unchanged = 0;
  const loss = new Map<string, number>();
  const base = new Map<string, number>();
  for (const qiadat of current.values()) base.set(qiadat, (base.get(qiadat) ?? 0) + 1);
  for (const [digest, qiadat] of current) {
    const incomingQiadat = next.get(digest);
    if (!incomingQiadat) {
      deactivated += 1;
      loss.set(qiadat, (loss.get(qiadat) ?? 0) + 1);
    } else if (incomingQiadat !== qiadat) transferred += 1;
    else unchanged += 1;
  }
  for (const digest of next.keys()) {
    if (!current.has(digest)) added += 1;
  }
  return { added, transferred, deactivated, unchanged, loss, base };
}

/** First import and large or concentrated removals stay in review until explicit approval. */
export function requiresExplicitApproval(input: {
  hasAppliedSnapshot: boolean;
  previousRowCount: number;
  deactivated: number;
  loss: Map<string, number>;
  base: Map<string, number>;
}): boolean {
  if (!input.hasAppliedSnapshot) return true;
  if (input.deactivated > 20) return true;
  if (input.previousRowCount > 0 && input.deactivated / input.previousRowCount > 0.1) return true;
  for (const [qiadat, dropped] of input.loss) {
    const before = input.base.get(qiadat) ?? 0;
    if (before >= 5 && dropped / before > 0.5) return true;
  }
  return false;
}

let rosterLockHeld = false;

export async function withRosterLock<T>(work: () => Promise<T>): Promise<T> {
  if (rosterLockHeld) throw new Error('roster_busy');
  rosterLockHeld = true;
  try {
    return await work();
  } finally {
    rosterLockHeld = false;
  }
}
