import 'server-only';
import QRCode from 'qrcode';

/** Permanent regional check-in address. It contains no session and does not expire. */
export function regionalCheckInUrl(): string {
  const base = (process.env.APP_BASE_URL ?? '').trim().replace(/\/$/, '');
  if (!base) throw new Error('Missing required secret: APP_BASE_URL');
  return `${base}/check-in`;
}

export async function regionalQrPng(): Promise<Buffer> {
  return QRCode.toBuffer(regionalCheckInUrl(), {
    type: 'png',
    width: 1024,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: { dark: '#103d35', light: '#ffffff' },
  });
}

export async function regionalQrSvg(): Promise<string> {
  return QRCode.toString(regionalCheckInUrl(), {
    type: 'svg',
    margin: 2,
    errorCorrectionLevel: 'H',
    color: { dark: '#103d35', light: '#ffffff' },
  });
}
