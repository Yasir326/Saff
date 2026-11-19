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
    return got.host === allowed.host || (process.env.NODE_ENV !== 'production' && got.hostname === 'localhost');
  } catch {
    return false;
  }
}
