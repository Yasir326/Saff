import QRCode from 'qrcode';
import { getAppBaseUrl } from '@/lib/config';
import { genericError, privateJson, validateOrigin } from '@/lib/http';
import { getStaffSession, requireStaff, touchAudit } from '@/lib/services/auth';
import { sessionQr } from '@/lib/services/sessions';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!validateOrigin(request)) return genericError(403);
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'organiser', 'operator'])) return genericError(403);
  const { id } = await context.params;
  try {
    const qr = await sessionQr(id);
    const url = `${getAppBaseUrl()}/check-in?t=${encodeURIComponent(qr.token)}`;
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 280 });
    await touchAudit('session.qr', staff, id);
    return privateJson({ ...qr, url, svg });
  } catch {
    return genericError(404);
  }
}
