import 'server-only';
import { cookies } from 'next/headers';
import {
  getPresenceSigningKey,
  getStaffDevToken,
  hashToken,
  isSyntheticMode,
  memberCookieName,
  newOpaqueToken,
  staffCookieName,
} from '../config';
import { readStaffSession, signStaffSession, type StaffSessionClaims } from '../staff-cookie';
import { createSupabaseServer } from '../supabase/server';
import {
  audit,
  createDevice,
  findDevice,
  getSaffProfile,
  revokeDevice,
  staffRole,
  touchDevice,
} from '../store/gateway';

const DEVICE_ABS_DAYS = 90;
const DEVICE_IDLE_DAYS = 30;

export async function getVerifiedMember(): Promise<{ memberId: string; deviceId: string } | null> {
  const jar = await cookies();
  const raw = jar.get(memberCookieName())?.value;
  if (!raw) return null;
  const device = await findDevice(hashToken(raw).toString('hex'));
  if (!device) return null;
  const idleCutoff = Date.now() - DEVICE_IDLE_DAYS * 86400_000;
  if (Date.parse(device.lastSeenAt) < idleCutoff) return null;
  const profile = await getSaffProfile(device.memberId);
  if (!profile) return null;
  await touchDevice(device.id, new Date().toISOString());
  return { memberId: device.memberId, deviceId: device.id };
}

/** Cookie-only helper when the device row was already created in the same registration/recovery transaction. */
export async function setMemberCookie(rawToken: string, expiresAt: Date): Promise<void> {
  const jar = await cookies();
  jar.set(memberCookieName(), rawToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export async function setMemberSession(memberId: string): Promise<string> {
  const token = newOpaqueToken(32);
  const expiresAt = new Date(Date.now() + DEVICE_ABS_DAYS * 86400_000);
  await createDevice(memberId, hashToken(token).toString('hex'), expiresAt);
  await setMemberCookie(token, expiresAt);
  return token;
}

export async function clearMemberSession(): Promise<void> {
  const jar = await cookies();
  const raw = jar.get(memberCookieName())?.value;
  if (raw) {
    await revokeDevice(hashToken(raw).toString('hex'));
  }
  jar.set(memberCookieName(), '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export type StaffSession = StaffSessionClaims;

export async function getStaffSession(): Promise<StaffSession | null> {
  if (!isSyntheticMode()) {
    const supabase = await createSupabaseServer();
    const { data } = await supabase.auth.getUser();
    if (!data.user) return null;
    const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assurance.data?.nextLevel === 'aal2' && assurance.data.currentLevel !== 'aal2') return null;
    const role = await staffRole(data.user.id);
    if (!role) return null;
    return { id: data.user.id, role: role.role, qiadatScope: role.qiadatScope };
  }
  const jar = await cookies();
  const raw = jar.get(staffCookieName())?.value;
  if (!raw) return null;
  return readStaffSession(raw, getPresenceSigningKey());
}

export async function loginStaffWithPassword(email: string, password: string): Promise<boolean> {
  if (isSyntheticMode()) return false;
  const supabase = await createSupabaseServer();
  const signed = await supabase.auth.signInWithPassword({ email, password });
  if (signed.error || !signed.data.user) return false;
  const role = await staffRole(signed.data.user.id);
  if (!role) {
    await supabase.auth.signOut();
    return false;
  }
  return true;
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
  jar.set(staffCookieName(), signStaffSession(session, getPresenceSigningKey()), {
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

export async function logoutStaff(): Promise<void> {
  if (isSyntheticMode()) {
    const jar = await cookies();
    jar.set(staffCookieName(), '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
    return;
  }
  const supabase = await createSupabaseServer();
  await supabase.auth.signOut();
}

export type StaffGate =
  | { state: 'anonymous' }
  | { state: 'mfa_enroll' }
  | { state: 'mfa_verify'; factorId: string }
  | { state: 'ready'; session: StaffSession };

export async function getStaffGate(): Promise<StaffGate> {
  if (isSyntheticMode()) {
    const session = await getStaffSession();
    return session ? { state: 'ready', session } : { state: 'anonymous' };
  }
  const supabase = await createSupabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { state: 'anonymous' };
  const role = await staffRole(data.user.id);
  if (!role) {
    await supabase.auth.signOut();
    return { state: 'anonymous' };
  }
  const factors = await supabase.auth.mfa.listFactors();
  const verified = factors.data?.totp?.find((factor) => factor.status === 'verified');
  if (!verified) return { state: 'mfa_enroll' };
  const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assurance.data?.currentLevel !== 'aal2') return { state: 'mfa_verify', factorId: verified.id };
  return { state: 'ready', session: { id: data.user.id, role: role.role, qiadatScope: role.qiadatScope } };
}

export async function sendStaffPasswordReset(email: string): Promise<void> {
  if (isSyntheticMode()) return;
  const supabase = await createSupabaseServer();
  const redirectTo = `${process.env.APP_BASE_URL?.replace(/\/$/, '')}/admin/reset`;
  await supabase.auth.resetPasswordForEmail(email, { redirectTo });
}

export async function touchAudit(
  action: string,
  staff: StaffSession | null,
  objectRef: string | null = null,
  reasonCode: string | null = null,
) {
  await audit(action, staff?.id ?? null, objectRef, reasonCode);
}
