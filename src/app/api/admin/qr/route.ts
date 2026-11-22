import { genericError } from '@/lib/http';
import { getStaffSession, requireStaff } from '@/lib/services/auth';
import { regionalQrPng, regionalQrSvg } from '@/lib/regional-qr';

export async function GET(request: Request) {
  const staff = await getStaffSession();
  if (!requireStaff(staff, ['regional', 'local', 'organiser', 'operator'])) return genericError(403);
  const format = new URL(request.url).searchParams.get('format');
  if (format === 'svg') {
    const svg = await regionalQrSvg();
    return new Response(svg, {
      headers: {
        'Content-Type': 'image/svg+xml',
        'Content-Disposition': 'attachment; filename="saff-north-west-check-in.svg"',
        'Cache-Control': 'private, no-store',
      },
    });
  }
  const png = await regionalQrPng();
  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Content-Disposition': 'attachment; filename="saff-north-west-check-in.png"',
      'Cache-Control': 'private, no-store',
    },
  });
}
