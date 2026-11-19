import 'server-only';
import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import {
  getStaffDevToken,
  hashToken,
  memberCookieName,
  newOpaqueToken,
  staffCookieName,
} from '../config';
import {
  createDevice,
  findDeviceByTokenHash,
  getStore,
} from '../store/memory';

const DEVICE_ABS_DAYS = 90;
const DEVICE_IDLE_DAYS = 30;

export async function getVerifiedMember(): Promise<{ memberId: string; deviceId: string } | null> {
  const jar = await cookies();
  const raw = jar.get(memberCookieName())?.value;
  if (!raw) return null;
  const device = findDeviceByTokenHash(hashToken(raw).toString('hex'));
  if (!device) return null;
  const idleCutoff = Date.now() - DEVICE_IDLE_DAYS * 86400_000;
  if (Date.parse(device.lastSeenAt) < idleCutoff) return null;
  device.lastSeenAt = new Date().toISOString();
  return { memberId: device.memberId, deviceId: device.id };
}

export async function setMemberSession(memberId: string): Promise<string> {
  const token = newOpaqueToken(32);
  const expiresAt = new Date(Date.now() + DEVICE_ABS_DAYS * 86400_000);
  createDevice(memberId, hashToken(token).toString('hex'), expiresAt);
  const jar = await cookies();
  jar.set(memberCookieName(), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
  return token;
}

export async function clearMemberSession(): Promise<void> {
  const jar = await cookies();
  const raw = jar.get(memberCookieName())?.value;
  if (raw) {
    const device = findDeviceByTokenHash(hashToken(raw).toString('hex'));
    if (device) device.revokedAt = new Date().toISOString();
  }
  jar.set(memberCookieName(), '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export type StaffSession = {
  id: string;
  role: 'regional' | 'local' | 'organiser' | 'operator';
  qiadatScope: string | null;
};

export async function getStaffSession(): Promise<StaffSession | null> {
  const jar = await cookies();
  const raw = jar.get(staffCookieName())?.value;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as StaffSession;
    if (!parsed?.id || !parsed?.role) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function loginStaffDev(token: string): Promise<boolean> {
  const expected = getStaffDevToken();
  if (!expected || token !== expected) return false;
  const session: StaffSession = {
    id: 'staff-dev',
    role: 'regional',
    qiadatScope: null,
  };
  const jar = await cookies();
  jar.set(staffCookieName(), Buffer.from(JSON.stringify(session), 'utf8').toString('base64url'), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 12,
  });
  return true;
}

export function requireStaff(
  session: StaffSession | null,
  roles: StaffSession['role'][],
): session is StaffSession {
  return Boolean(session && roles.includes(session.role));
}

export function touchAudit(
  action: string,
  staff: StaffSession | null,
  objectRef: string | null = null,
  reasonCode: string | null = null,
) {
  getStore().auditEvents.push({
    id: randomUUID(),
    actorId: staff?.id ?? null,
    action,
    reasonCode,
    objectRef,
    createdAt: new Date().toISOString(),
  });
}
