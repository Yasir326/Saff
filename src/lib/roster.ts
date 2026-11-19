import { digestAimsHex } from './aims';
import { QIADAT_LABEL_TO_SLUG } from './qiadats';

export type RosterRecord = { digest: string; qiadat: string; version: number };
export type RosterParseError = { row: number; reason: string };

export function parseRoster(
  rows: unknown[][],
  secret: Buffer,
  version = 1,
):
  | { ok: true; records: RosterRecord[] }
  | { ok: false; errors: RosterParseError[] } {
  if (
    rows.length < 2 ||
    rows[0].length !== 2 ||
    rows[0][0] !== 'AIMS ID' ||
    rows[0][1] !== 'Qiadat'
  ) {
    return {
      ok: false,
      errors: [{ row: 1, reason: 'Invalid or empty roster: expected AIMS ID,Qiadat' }],
    };
  }

  const records: RosterRecord[] = [];
  const errors: RosterParseError[] = [];
  const seen = new Set<string>();

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.every((v) => v === '' || v === null || v === undefined)) continue;
    const [rawId, rawQ] = row;
    if (row.length !== 2 || typeof rawId !== 'string' || !/^[0-9]{1,32}$/.test(rawId.trim())) {
      errors.push({ row: i + 1, reason: 'Invalid AIMS string or column count' });
      continue;
    }
    const label = typeof rawQ === 'string' ? rawQ.trim() : '';
    if (!Object.hasOwn(QIADAT_LABEL_TO_SLUG, label)) {
      errors.push({ row: i + 1, reason: 'Unknown Qiadat' });
      continue;
    }
    const digest = digestAimsHex(rawId.trim(), secret, version);
    if (seen.has(digest)) {
      errors.push({ row: i + 1, reason: 'Duplicate AIMS ID' });
      continue;
    }
    seen.add(digest);
    records.push({
      digest,
      qiadat: QIADAT_LABEL_TO_SLUG[label as keyof typeof QIADAT_LABEL_TO_SLUG],
      version,
    });
  }

  return errors.length || !records.length ? { ok: false, errors } : { ok: true, records };
}
