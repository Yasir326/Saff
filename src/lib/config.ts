import 'server-only';
import { createHash, randomBytes } from 'node:crypto';

export type DataMode = 'synthetic' | 'postgres';

export function dataMode(): DataMode {
  const raw = process.env.SAFF_DATA_MODE?.trim() || 'synthetic';
  if (raw !== 'synthetic' && raw !== 'postgres') {
    throw new Error('SAFF_DATA_MODE must be synthetic or postgres');
  }
  return raw;
}

export function isSyntheticMode(): boolean {
  return dataMode() === 'synthetic';
}

/** Private home-venue fixture. Never enabled for a production process. */
export function devVenueEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.SAFF_ENABLE_DEV_VENUE === 'true';
}

function requireSecret(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required secret: ${name}`);
  return value;
}

/** Real-data mode never invents keys. Synthetic mode may use local demo secrets. */
export function assertRuntimeConfig(): void {
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  if (process.env.NODE_ENV === 'production' && dataMode() !== 'postgres') {
    throw new Error('Production requires SAFF_DATA_MODE=postgres');
  }
  if (process.env.NODE_ENV === 'production' && process.env.SAFF_ENABLE_DEV_VENUE === 'true') {
    throw new Error('SAFF_ENABLE_DEV_VENUE is not allowed in production');
  }
  if (dataMode() !== 'postgres') return;
  requireSecret('DATABASE_URL');
  for (const name of ['AIMS_HMAC_KEY_BASE64', 'PRESENCE_TOKEN_SIGNING_KEY_BASE64'] as const) {
    const secret = Buffer.from(requireSecret(name), 'base64');
    if (secret.length < 32) throw new Error(`${name} too short`);
  }
  requireSecret('CRON_SECRET');
  const base = requireSecret('APP_BASE_URL');
  const localhost = base.startsWith('http://localhost') || base.startsWith('http://127.0.0.1');
  if (process.env.NODE_ENV === 'production' && !base.startsWith('https://')) {
    throw new Error('APP_BASE_URL must use https');
  }
  if (!base.startsWith('https://') && !localhost) throw new Error('APP_BASE_URL must use https');
}

function stableDevSecret(seed: string): Buffer {
  return createHash('sha256').update(`saff-dev:${seed}`).digest();
}

export function getAimsHmacKey(): { secret: Buffer; version: number } {
  const raw = process.env.AIMS_HMAC_KEY_BASE64;
  const version = Number(process.env.AIMS_HMAC_KEY_VERSION ?? '1') || 1;
  if (raw) {
    const secret = Buffer.from(raw, 'base64');
    if (secret.length < 32) throw new Error('AIMS_HMAC_KEY_BASE64 too short');
    return { secret, version };
  }
  if (!isSyntheticMode()) throw new Error('Missing required secret: AIMS_HMAC_KEY_BASE64');
  return { secret: stableDevSecret('aims-hmac'), version };
}

export function getPresenceSigningKey(): Buffer {
  const raw = process.env.PRESENCE_TOKEN_SIGNING_KEY_BASE64;
  if (raw) {
    const secret = Buffer.from(raw, 'base64');
    if (secret.length < 32) throw new Error('PRESENCE_TOKEN_SIGNING_KEY_BASE64 too short');
    return secret;
  }
  if (!isSyntheticMode()) throw new Error('Missing required secret: PRESENCE_TOKEN_SIGNING_KEY_BASE64');
  return stableDevSecret('presence-token');
}

export function getCronSecret(): string {
  const value = process.env.CRON_SECRET?.trim();
  if (value) return value;
  if (!isSyntheticMode()) throw new Error('Missing required secret: CRON_SECRET');
  return 'dev-cron-secret-not-for-production';
}

export function getAppBaseUrl(): string {
  return process.env.APP_BASE_URL ?? 'http://localhost:3000';
}

export function getStaffDevToken(): string | null {
  if (!isSyntheticMode() || process.env.NODE_ENV === 'production') return null;
  return process.env.STAFF_DEV_TOKEN ?? 'saff-dev-staff';
}

export function configuredRegion(): string {
  return process.env.SAFF_REGION?.trim() || 'North West';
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
    /** Off by default until National IT approval. Set FEATURE_SELF_REGISTRATION=1 to enable. */
    selfRegistration: process.env.FEATURE_SELF_REGISTRATION === '1',
    /** Off by default pending approved guardian/safeguarding flow. */
    atfalRegistration: process.env.FEATURE_ATFAL_REGISTRATION === '1',
  };
}

export function newOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}
