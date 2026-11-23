import { afterEach, describe, expect, it } from 'vitest';
import { validateOrigin } from './http';

const previousNodeEnv = process.env.NODE_ENV;
const previousBase = process.env.APP_BASE_URL;

function setNodeEnv(value: string | undefined) {
  const env = process.env as Record<string, string | undefined>;
  if (value === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = value;
}

afterEach(() => {
  setNodeEnv(previousNodeEnv);
  if (previousBase === undefined) delete process.env.APP_BASE_URL;
  else process.env.APP_BASE_URL = previousBase;
});

function postFrom(origin: string) {
  return new Request('http://localhost:3000/api/admin/login', {
    method: 'POST',
    headers: { origin },
  });
}

describe('validateOrigin', () => {
  it('allows localhost and a phone on the local network during development', () => {
    setNodeEnv('development');
    process.env.APP_BASE_URL = 'http://localhost:3000';
    expect(validateOrigin(postFrom('http://localhost:3000'))).toBe(true);
    expect(validateOrigin(postFrom('http://127.0.0.1:3000'))).toBe(true);
    expect(validateOrigin(postFrom('http://192.168.1.30:3000'))).toBe(true);
  });

  it('allows only the configured host in production', () => {
    setNodeEnv('production');
    process.env.APP_BASE_URL = 'https://saff.example';
    expect(validateOrigin(postFrom('https://saff.example'))).toBe(true);
    expect(validateOrigin(postFrom('http://192.168.1.30:3000'))).toBe(false);
    expect(validateOrigin(postFrom('http://localhost:3000'))).toBe(false);
  });
});
