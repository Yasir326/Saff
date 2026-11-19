import { createHmac } from 'node:crypto';

export const qiadats = {
  Blackburn: 'blackburn', Bolton: 'bolton', Liverpool: 'liverpool',
  'Manchester East': 'manchester-east', 'Manchester North': 'manchester-north',
  'Manchester South': 'manchester-south', 'Manchester West': 'manchester-west',
  'North Wales': 'north-wales', 'Northern Ireland': 'northern-ireland',
  Preston: 'preston', Stockport: 'stockport',
} as const;

export function digestAims(aims: string, secret: Buffer, version = 1): string {
  if (secret.length < 32) throw new Error('Invalid HMAC secret');
  if (!/^[0-9]{1,32}$/.test(aims)) throw new Error('Invalid AIMS format');
  return createHmac('sha256', secret).update(`saff:aims:v${version}:${aims}`).digest('hex');
}

// Input from Sheets values API using UNFORMATTED_VALUE. Never log input rows.
// Fetch A1:ZZ or validate full headers separately to detect unexpected columns.
export function parseRoster(rows: unknown[][], secret: Buffer, version = 1) {
  if (rows.length < 2 || rows[0].length !== 2 || rows[0][0] !== 'AIMS ID' || rows[0][1] !== 'Qiadat') {
    return { ok: false as const, errors: [{ row: 1, reason: 'Invalid or empty roster: expected AIMS ID,Qiadat' }] };
  }
  const records: { digest: string; qiadat: string; version: number }[] = [];
  const errors: { row: number; reason: string }[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.every(v => v === '' || v === null || v === undefined)) continue;
    const [rawId, rawQ] = row;
    if (row.length !== 2 || typeof rawId !== 'string' || !/^[0-9]{1,32}$/.test(rawId.trim())) {
      errors.push({ row: i + 1, reason: 'Invalid AIMS string or column count' }); continue;
    }
    const label = typeof rawQ === 'string' ? rawQ.trim() : '';
    if (!Object.hasOwn(qiadats, label)) { errors.push({ row: i + 1, reason: 'Unknown Qiadat' }); continue; }
    const digest = digestAims(rawId.trim(), secret, version);
    if (seen.has(digest)) { errors.push({ row: i + 1, reason: 'Duplicate AIMS ID' }); continue; }
    seen.add(digest);
    records.push({ digest, qiadat: qiadats[label as keyof typeof qiadats], version });
  }
  // Never apply partial records on error. Empty snapshots are rejected.
  return errors.length || !records.length ? { ok: false as const, errors } : { ok: true as const, records };
}
