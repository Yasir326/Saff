import { describe, expect, it } from 'vitest';
import { readStaffSession, signStaffSession } from './staff-cookie';

describe('staff cookie', () => {
  const key = Buffer.alloc(32, 4);
  const session = { id: '11111111-1111-1111-1111-111111111111', role: 'regional' as const, qiadatScope: null };

  it('rejects an unsigned cookie and a tampered role', () => {
    const signed = signStaffSession(session, key);
    expect(readStaffSession(Buffer.from(JSON.stringify(session)).toString('base64url'), key)).toBeNull();
    const [body] = signed.split('.');
    const forged = { ...session, role: 'organiser' };
    const forgedBody = Buffer.from(JSON.stringify(forged)).toString('base64url');
    expect(readStaffSession(`${forgedBody}.${signed.split('.')[1]}`, key)).toBeNull();
    expect(readStaffSession(signed, key)?.role).toBe('regional');
    expect(body).not.toContain('organiser');
  });
});
