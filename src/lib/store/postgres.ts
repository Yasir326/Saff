import 'server-only';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool, types } from 'pg';

types.setTypeParser(1082, (value) => value);
import { dataMode } from '../config';

let pool: Pool | undefined;

const bundledCa = readFileSync(join(process.cwd(), 'supabase/certs/prod-ca-2021.crt'), 'utf8');

function postgresSsl(connectionString: string): { rejectUnauthorized: boolean; ca?: string } | undefined {
  if (connectionString.includes('localhost') || connectionString.includes('127.0.0.1')) return undefined;
  const encoded = process.env.DATABASE_SSL_CA_BASE64?.trim();
  const extra = encoded ? Buffer.from(encoded, 'base64').toString('utf8') : '';
  return { rejectUnauthorized: true, ca: [bundledCa, extra].filter(Boolean).join('\n') };
}

function connectionWithoutSslMode(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    url.searchParams.delete('sslmode');
    url.searchParams.delete('sslrootcert');
    return url.toString();
  } catch {
    return connectionString;
  }
}

/** Runtime pool for SAFF_DATA_MODE=postgres. Never falls back to the memory store. */
export function getPool(): Pool {
  if (dataMode() !== 'postgres') {
    throw new Error('PostgreSQL is disabled while SAFF_DATA_MODE=synthetic');
  }
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error('Missing required secret: DATABASE_URL');
  if (!pool) {
    pool = new Pool({
      connectionString: connectionWithoutSslMode(connectionString),
      max: 5,
      connectionTimeoutMillis: 5_000,
      query_timeout: 8_000,
      ssl: postgresSsl(connectionString),
    });
  }
  return pool;
}
