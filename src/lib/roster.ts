import { digestAimsHex } from './aims';
import { QIADAT_LABEL_TO_SLUG } from './qiadats';

export type RosterRecord = { digest: string; qiadat: string; version: number };
export type RosterParseError = { row: number; reason: string };

function blank(value: unknown): boolean {
  return value === '' || value === null || value === undefined;
}

function headerCell(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Real membership sheet: AIMS ID, Qiadat, Region. Non-target regions are skipped. */
export function parseRoster(
  rows: unknown[][],
  secret: Buffer,
  version = 1,
  region = 'North West',
):
  | { ok: true; records: RosterRecord[] }
  | { ok: false; errors: RosterParseError[] } {
  const header = rows[0] ?? [];
  if (
    rows.length < 2 ||
    headerCell(header[0]) !== 'AIMS ID' ||
    headerCell(header[1]) !== 'Qiadat' ||
    headerCell(header[2]) !== 'Region'
  ) {
    return {
      ok: false,
      errors: [{ row: 1, reason: 'Invalid or empty roster: expected AIMS ID, Qiadat, Region' }],
    };
  }

  const target = region.trim().toLowerCase();
  const records: RosterRecord[] = [];
  const errors: RosterParseError[] = [];
  const seen = new Map<string, { qiadat: string; region: string }>();
  const seenDigests = new Set<string>();

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    if (row.every(blank)) continue;
    const rawId = row[0];
    const rawQ = row[1];
    const rawRegion = row[2];
    if (typeof rawId !== 'string' || !/^[0-9]{1,32}$/.test(rawId.trim())) {
      errors.push({ row: i + 1, reason: 'Invalid AIMS string or column count' });
      continue;
    }
    const aims = rawId.trim();
    const label = typeof rawQ === 'string' ? rawQ.trim() : '';
    const rowRegion = typeof rawRegion === 'string' ? rawRegion.trim() : '';
    if (!rowRegion) {
      errors.push({ row: i + 1, reason: 'Missing region' });
      continue;
    }
    const previous = seen.get(aims);
    if (previous && (previous.qiadat !== label || previous.region.toLowerCase() !== rowRegion.toLowerCase())) {
      errors.push({ row: i + 1, reason: 'Conflicting AIMS ID' });
      continue;
    }
    seen.set(aims, { qiadat: label, region: rowRegion });
    if (rowRegion.toLowerCase() !== target) continue;
    if (!Object.hasOwn(QIADAT_LABEL_TO_SLUG, label)) {
      errors.push({ row: i + 1, reason: 'Unknown Qiadat' });
      continue;
    }
    const digest = digestAimsHex(aims, secret, version);
    if (seenDigests.has(digest)) {
      errors.push({ row: i + 1, reason: 'Duplicate AIMS ID' });
      continue;
    }
    seenDigests.add(digest);
    records.push({
      digest,
      qiadat: QIADAT_LABEL_TO_SLUG[label as keyof typeof QIADAT_LABEL_TO_SLUG],
      version,
    });
  }

  return errors.length || !records.length ? { ok: false, errors } : { ok: true, records };
}
