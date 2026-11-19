import 'server-only';
import { createHash, randomBytes } from 'node:crypto';

function requireOrDev(name: string, fallback: () => string): string {
  const value = process.env[name];
  if (value && value.length > 0) return value;
  if (process.env.NODE_ENV === 'production' && process.env.SAFF_ALLOW_DEV_SECRETS !== '1') {
    throw new Error(`Missing required secret: ${name}`);
  }
  return fallback();
}

function stableDevSecret(seed: string, bytes = 32): Buffer {
  return createHash('sha256').update(`saff-dev:${seed}`).digest().subarray(0, bytes);
}

export function getAimsHmacKey(): { secret: Buffer; version: number } {
  const raw = process.env.AIMS_HMAC_KEY_BASE64;
  const version = Number(process.env.AIMS_HMAC_KEY_VERSION ?? '1') || 1;
  if (raw) {
    const secret = Buffer.from(raw, 'base64');
    if (secret.length < 32) throw new Error('AIMS_HMAC_KEY_BASE64 too short');
    return { secret, version };
  }
  return { secret: stableDevSecret('aims-hmac'), version };
}

export function getPresenceSigningKey(): Buffer {
  const raw = process.env.PRESENCE_TOKEN_SIGNING_KEY_BASE64;
  if (raw) {
    const secret = Buffer.from(raw, 'base64');
    if (secret.length < 32) throw new Error('PRESENCE_TOKEN_SIGNING_KEY_BASE64 too short');
    return secret;
  }
  return stableDevSecret('presence-token');
}

export function getCronSecret(): string {
  return requireOrDev('CRON_SECRET', () => 'dev-cron-secret-not-for-production');
}

export function getAppBaseUrl(): string {
  return process.env.APP_BASE_URL ?? 'http://localhost:3000';
}

export function getStaffDevToken(): string | null {
  return process.env.STAFF_DEV_TOKEN ?? (process.env.NODE_ENV === 'production' ? null : 'saff-dev-staff');
}

export function memberCookieName(): string {
  return process.env.NODE_ENV === 'production' ? '__Host-saff-member' : 'saff-member';
}

export function staffCookieName(): string {
  return process.env.NODE_ENV === 'production' ? '__Host-saff-staff' : 'saff-staff';
}

export function featureFlags() {
  return {
    checkIn: process.env.FEATURE_CHECKIN !== '0',
    badges: process.env.FEATURE_BADGES !== '0',
    release: process.env.FEATURE_RELEASE !== '0',
    export: process.env.FEATURE_EXPORT !== '0',
  };
}

export function newOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}
