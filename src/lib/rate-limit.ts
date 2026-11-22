import 'server-only';
import { dataMode } from './config';
import { getPool } from './store/postgres';

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

function memoryLimit(
  key: string,
  limit: number,
  windowMs: number,
): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true };
  }
  if (existing.count >= limit) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  existing.count += 1;
  return { ok: true };
}

/** Shared across serverless instances when PostgreSQL is the system of record. */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<{ ok: true } | { ok: false; retryAfterSec: number }> {
  if (dataMode() !== 'postgres') return memoryLimit(key, limit, windowMs);
  const saved = await getPool().query(
    `INSERT INTO saff_private.rate_limits (bucket, hits, reset_at)
     VALUES ($1, 1, now() + ($2::text || ' milliseconds')::interval)
     ON CONFLICT (bucket) DO UPDATE
     SET hits = CASE WHEN saff_private.rate_limits.reset_at <= now() THEN 1 ELSE saff_private.rate_limits.hits + 1 END,
         reset_at = CASE
           WHEN saff_private.rate_limits.reset_at <= now() THEN EXCLUDED.reset_at
           ELSE saff_private.rate_limits.reset_at
         END
     RETURNING hits, reset_at`,
    [key.slice(0, 240), String(windowMs)],
  );
  const hits = Number(saved.rows[0]?.hits ?? 1);
  const resetAt = new Date(saved.rows[0]?.reset_at ?? Date.now()).getTime();
  if (hits > limit) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)) };
  }
  return { ok: true };
}
