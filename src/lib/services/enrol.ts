import 'server-only';
import { normalizeAimsId, digestAimsHex } from '../aims';
import { getAimsHmacKey, hashToken, newOpaqueToken } from '../config';
import {
  createEnrolmentToken,
  findMemberByDigest,
  redeemEnrolmentToken,
} from '../store/memory';
import { setMemberSession } from './auth';

export function issueEnrolmentForAims(aimsId: string, issuedBy: string): { ok: true; token: string } | { ok: false } {
  const aims = normalizeAimsId(aimsId);
  if (!aims) return { ok: false };
  const { secret, version } = getAimsHmacKey();
  const digestHex = digestAimsHex(aims, secret, version);
  const member = findMemberByDigest(digestHex, version);
  // Never reveal whether the ID exists — still issue a blind response shape at API layer.
  if (!member) return { ok: false };
  const token = newOpaqueToken(32);
  createEnrolmentToken(member.id, hashToken(token).toString('hex'), issuedBy);
  return { ok: true, token };
}

export async function claimEnrolment(token: string): Promise<boolean> {
  const redeemed = redeemEnrolmentToken(hashToken(token).toString('hex'));
  if (!redeemed) return false;
  await setMemberSession(redeemed.memberId);
  return true;
}
