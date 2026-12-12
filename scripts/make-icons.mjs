/**
 * Generates the extension icons (a shield with an eye-slit) as PNGs without any image library.
 *   node scripts/make-icons.mjs  → extension/icons/icon-{16,32,48,128}.png
 */
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      // 4×4 supersampling for smooth edges
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
        const p = pixel((x + (sx + 0.5) / 4) / size, (y + (sy + 0.5) / 4) / size);
        r += p[0] * p[3]; g += p[1] * p[3]; b += p[2] * p[3]; a += p[3];
      }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = a ? r / a : 0; raw[o + 1] = a ? g / a : 0; raw[o + 2] = a ? b / a : 0; raw[o + 3] = (a / 16) * 255;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// shield: flat top with rounded corners, sides curving to a point at the bottom
function inShield(x, y) {
  const top = 0.1, bottom = 0.93, half = 0.38;
  if (y < top || y > bottom) return false;
  const t = (y - top) / (bottom - top);
  const w = t < 0.45 ? half : half * Math.cos(((t - 0.45) / 0.55) * (Math.PI / 2));
  if (y < top + 0.06 && Math.abs(x - 0.5) > half - 0.06) { const dx = Math.abs(x - 0.5) - (half - 0.06), dy = top + 0.06 - y; return dx * dx + dy * dy < 0.0036; }
  return Math.abs(x - 0.5) <= w;
}
const INK = [11, 11, 15], LIGHT = [245, 245, 247], ACCENT = [110, 86, 207];
function pixel(x, y) {
  if (!inShield(x, y)) return [0, 0, 0, 0];
  // eye: a lens in the upper half with a violet pupil
  const ex = (x - 0.5) / 0.24, ey = (y - 0.44) / 0.11;
  const lens = ex * ex + ey * ey * (1 + 0.6 * ex * ex) < 1;
  const pupil = (x - 0.5) ** 2 + (y - 0.44) ** 2 < 0.0062;
  if (pupil) return [...ACCENT, 1];
  if (lens) return [...LIGHT, 1];
  return [...INK, 1];
}
for (const s of [16, 32, 48, 128]) writeFileSync(`extension/icons/icon-${s}.png`, png(s, pixel));
console.log("icons written");
