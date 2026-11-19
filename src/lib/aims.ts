import { createHmac, timingSafeEqual } from 'node:crypto';

const AIMS_PATTERN = /^[0-9]{1,32}$/;

export function normalizeAimsId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!AIMS_PATTERN.test(trimmed)) return null;
  return trimmed;
}

export function digestAims(aims: string, secret: Buffer, version = 1): Buffer {
  if (secret.length < 32) throw new Error('Invalid HMAC secret');
  if (!AIMS_PATTERN.test(aims)) throw new Error('Invalid AIMS format');
  return createHmac('sha256', secret).update(`saff:aims:v${version}:${aims}`).digest();
}

export function digestAimsHex(aims: string, secret: Buffer, version = 1): string {
  return digestAims(aims, secret, version).toString('hex');
}

export function digestsEqual(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
