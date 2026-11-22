import { writeFileSync } from 'node:fs';
import QRCode from 'qrcode';

const base = process.argv[2]?.replace(/\/$/, '');
if (!base || !/^https?:\/\/[^/]+$/.test(base)) {
  console.error('Usage: node scripts/regional-qr.mjs http://192.168.x.y:3000');
  process.exit(1);
}
const url = `${base}/check-in`;
const options = { errorCorrectionLevel: 'H', margin: 2, color: { dark: '#103d35', light: '#ffffff' } };
writeFileSync('saff-check-in.png', await QRCode.toBuffer(url, { ...options, width: 1024 }));
writeFileSync('saff-check-in.svg', await QRCode.toString(url, { ...options, type: 'svg' }));
console.log(url);
