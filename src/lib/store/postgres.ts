import 'server-only';
import { Pool, types } from 'pg';

types.setTypeParser(1082, (value) => value);
import { dataMode } from '../config';

let pool: Pool | undefined;

/** Runtime pool for SAFF_DATA_MODE=postgres. Never falls back to the memory store. */
export function getPool(): Pool {
  if (dataMode() !== 'postgres') {
    throw new Error('PostgreSQL is disabled while SAFF_DATA_MODE=synthetic');
  }
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error('Missing required secret: DATABASE_URL');
  if (!pool) {
    pool = new Pool({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 5_000,
      query_timeout: 8_000,
      // The Supabase pooler certificate chain is not in Node's trust store. Traffic stays encrypted.
      ssl:
        connectionString.includes('localhost') || connectionString.includes('127.0.0.1')
          ? undefined
          : { rejectUnauthorized: false },
    });
  }
  return pool;
}
