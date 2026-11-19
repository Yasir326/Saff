import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getPresenceSigningKey } from './config';

export type PresencePayload = {
  v: 1;
  nonce: string;
  venueId: string;
  sessionId?: string;
  exp: number;
  aud: 'saff-presence';
};

function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}

function sign(body: string): string {
  return b64url(createHmac('sha256', getPresenceSigningKey()).update(body).digest());
}

export function issuePresenceToken(input: {
  venueId: string;
  sessionId?: string;
  ttlSeconds?: number;
}): { token: string; expiresAt: Date } {
  const ttl = input.ttlSeconds ?? 120;
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const payload: PresencePayload = {
    v: 1,
    nonce: b64url(randomBytes(16)),
    venueId: input.venueId,
    sessionId: input.sessionId,
    exp,
    aud: 'saff-presence',
  };
  const body = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
  const token = `${body}.${sign(body)}`;
  return { token, expiresAt: new Date(exp * 1000) };
}

export function verifyPresenceToken(
  token: string,
  expected?: { sessionId?: string; venueId?: string },
): { ok: true; payload: PresencePayload } | { ok: false; reason: string } {
  const parts = token.split('.');
  if (parts.length !== 2) return { ok: false, reason: 'malformed' };
  const [body, sig] = parts;
  const expectedSig = sign(body);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'bad_sig' };
  } catch {
    return { ok: false, reason: 'bad_sig' };
  }
  let payload: PresencePayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as PresencePayload;
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (payload.v !== 1 || payload.aud !== 'saff-presence') return { ok: false, reason: 'audience' };
  // Allow small clock skew (±30s)
  if (payload.exp + 30 < Math.floor(Date.now() / 1000)) return { ok: false, reason: 'expired' };
  if (expected?.sessionId && payload.sessionId !== expected.sessionId) {
    return { ok: false, reason: 'session' };
  }
  if (expected?.venueId && payload.venueId !== expected.venueId) {
    return { ok: false, reason: 'venue' };
  }
  return { ok: true, payload };
}
