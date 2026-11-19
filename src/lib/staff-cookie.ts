import { createHmac, timingSafeEqual } from 'node:crypto';

export type StaffSessionClaims = {
  id: string;
  role: 'regional' | 'operator' | 'local' | 'organiser';
  qiadatScope: string | null;
};

export function signStaffSession(session: StaffSessionClaims, key: Buffer): string {
  const body = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = createHmac('sha256', key).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function readStaffSession(raw: string, key: Buffer): StaffSessionClaims | null {
  const parts = raw.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = createHmac('sha256', key).update(body).digest('base64url');
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as StaffSessionClaims;
    if (!parsed?.id || !parsed?.role) return null;
    if (!['regional', 'operator', 'local', 'organiser'].includes(parsed.role)) return null;
    return parsed;
  } catch {
    return null;
  }
}
