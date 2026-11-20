import 'server-only';
import { normalizeAimsId, digestAimsHex } from '../aims';
import { getAimsHmacKey, hashToken, newOpaqueToken } from '../config';
import { createEnrolment, findMemberByDigest, redeemEnrolment } from '../store/gateway';
import { setMemberSession } from './auth';

export async function issueEnrolmentForAims(
  aimsId: string,
  issuedBy: string,
): Promise<{ ok: true; token: string } | { ok: false }> {
  const aims = normalizeAimsId(aimsId);
  if (!aims) return { ok: false };
  const { secret, version } = getAimsHmacKey();
  const digestHex = digestAimsHex(aims, secret, version);
  const member = await findMemberByDigest(digestHex, version);
  if (!member) return { ok: false };
  const token = newOpaqueToken(32);
  await createEnrolment(member.id, hashToken(token).toString('hex'), issuedBy);
  return { ok: true, token };
}

export async function claimEnrolment(token: string): Promise<boolean> {
  const redeemed = await redeemEnrolment(hashToken(token).toString('hex'));
  if (!redeemed) return false;
  await setMemberSession(redeemed.memberId);
  return true;
}
