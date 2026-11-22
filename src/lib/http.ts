import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';

export function privateJson(body: unknown, init?: { status?: number; headers?: HeadersInit }) {
  const correlationId = randomUUID();
  return NextResponse.json(body, {
    status: init?.status ?? 200,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Correlation-Id': correlationId,
      ...(init?.headers ?? {}),
    },
  });
}

export function genericError(status: number, message = 'Unable to complete request.') {
  return privateJson({ error: message }, { status });
}

function isLocalDevHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
  const parts = host.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  if (parts[0] === 10 || (parts[0] === 192 && parts[1] === 168)) return true;
  return parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
}

export function validateOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) {
    // Same-origin navigations / some clients may omit Origin; require for mutating POSTs with JSON.
    const secFetchSite = request.headers.get('sec-fetch-site');
    if (secFetchSite === 'same-origin' || secFetchSite === 'none') return true;
    return process.env.NODE_ENV !== 'production';
  }
  try {
    const allowed = new URL(process.env.APP_BASE_URL ?? 'http://localhost:3000');
    const got = new URL(origin);
    return got.host === allowed.host || (process.env.NODE_ENV !== 'production' && isLocalDevHost(got.hostname));
  } catch {
    return false;
  }
}
