// Generates a crisp 64x64 Windows .ico matching public/icon.svg (#1F2A44 card, #B3261E pin, #F4EDE0 dot)
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const S = 64;
const px = Buffer.alloc(S * S * 4);
const set = (x, y, r, g, b, a = 255) => {
  const i = (y * S + x) * 4;
  px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a;
};
const inRoundedRect = (x, y, rad) => {
  const cx = Math.max(rad, Math.min(S - 1 - rad, x));
  const cy = Math.max(rad, Math.min(S - 1 - rad, y));
  return Math.hypot(x - cx, y - cy) <= rad;
};

for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    if (!inRoundedRect(x, y, 13)) continue;
    // Base #1F2A44
    let r = 0x1F, g = 0x2A, b = 0x44;
    const dx = x - 31.5, dy = y - 26.5;
    const distTop = Math.hypot(dx, dy);
    const inTail = y >= 27 && y <= 52 && Math.abs(dx) <= (52 - y) * 0.62;
    if (distTop <= 15 || inTail) {
      r = 0xB3; g = 0x26; b = 0x1E; // #B3261E
    }
    if (Math.hypot(x - 31.5, y - 26.5) <= 6) {
      r = 0xF4; g = 0xED; b = 0xE0; // #F4EDE0
    }
    set(x, y, r, g, b, 255);
  }
}

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

const raw = Buffer.alloc(S * (1 + S * 4));
for (let y = 0; y < S; y++) {
  raw[y * (1 + S * 4)] = 0;
  px.copy(raw, y * (1 + S * 4) + 1, y * S * 4, (y + 1) * S * 4);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
]);

const hdr = Buffer.alloc(6);
hdr.writeUInt16LE(0, 0); hdr.writeUInt16LE(1, 2); hdr.writeUInt16LE(1, 4);
const ent = Buffer.alloc(16);
ent[0] = S; ent[1] = S; ent.writeUInt16LE(1, 4); ent.writeUInt16LE(32, 6);
ent.writeUInt32LE(png.length, 8); ent.writeUInt32LE(22, 12);

writeFileSync(new URL('./icon.ico', import.meta.url), Buffer.concat([hdr, ent, png]));
console.log('Generated desktop/icon.ico');
