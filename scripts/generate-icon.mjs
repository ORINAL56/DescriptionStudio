import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const BUILD_DIR = path.join(ROOT, 'build');
const PUBLIC_DIR = path.join(ROOT, 'client', 'public');

// CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function sdRoundedRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return out + inside - r;
}

function sdFourPointStar(px, py, cx, cy, r) {
  const dx = Math.abs(px - cx) / r;
  const dy = Math.abs(py - cy) / r;
  // Crisp astroid-style 4-point sparkle: x^0.65 + y^0.65 <= 1
  const val = Math.pow(dx, 0.65) + Math.pow(dy, 0.65);
  return (val - 1.0) * r * 0.55;
}

function blend(dst, r, g, b, a) {
  const sa = Math.max(0, Math.min(1, a));
  const da = dst[3];
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  dst[0] = (r * sa + dst[0] * da * (1 - sa)) / outA;
  dst[1] = (g * sa + dst[1] * da * (1 - sa)) / outA;
  dst[2] = (b * sa + dst[2] * da * (1 - sa)) / outA;
  dst[3] = outA;
}

/**
 * Sample our DescriptionStudio icon at normalized coordinates (u, v) in [0, 1].
 */
function sampleIcon(u, v) {
  const px = [0, 0, 0, 0];

  // 1. Vibrant blue rounded-square background (#3B82F6 -> #1D4ED8)
  const bgDist = sdRoundedRect(u, v, 0.5, 0.5, 0.455, 0.455, 0.19);
  if (bgDist < 0.008) {
    const t = Math.max(0, Math.min(1, (u * 0.45 + v * 0.75)));
    const r = 56 + (29 - 56) * t;
    const g = 134 + (78 - 134) * t;
    const b = 248 + (216 - 248) * t;
    const cov = Math.max(0, Math.min(1, 0.5 - bgDist / 0.01));
    blend(px, r, g, b, cov);

    // Subtle top-left gloss highlight
    const glow = Math.max(0, 1 - Math.hypot(u - 0.25, v - 0.2) * 1.45);
    blend(px, 147, 197, 253, glow * 0.28 * cov);

    // Crisp subtle inner rim
    const rim = Math.max(0, 1 - Math.abs(bgDist + 0.012) / 0.012);
    blend(px, 255, 255, 255, rim * 0.18 * cov);
  }

  // 2. Soft drop shadow under white post card
  const shadowDist = sdRoundedRect(u, v, 0.455, 0.56, 0.225, 0.255, 0.06);
  if (shadowDist < 0.06) {
    const sa = Math.max(0, 1 - Math.max(0, shadowDist) / 0.06) * 0.22;
    blend(px, 15, 23, 42, sa);
  }

  // 3. Clean white rounded post/document card
  const cardDist = sdRoundedRect(u, v, 0.445, 0.54, 0.225, 0.255, 0.055);
  if (cardDist < 0.008) {
    const cov = Math.max(0, Math.min(1, 0.5 - cardDist / 0.008));
    blend(px, 255, 255, 255, cov);

    // Text lines inside the post card (header bar + 3 body lines)
    const lines = [
      { cx: 0.405, cy: 0.415, hw: 0.115, hh: 0.025, color: [37, 99, 235] },
      { cx: 0.445, cy: 0.505, hw: 0.155, hh: 0.018, color: [148, 163, 184] },
      { cx: 0.445, cy: 0.58, hw: 0.155, hh: 0.018, color: [148, 163, 184] },
      { cx: 0.405, cy: 0.655, hw: 0.115, hh: 0.018, color: [191, 219, 254] },
    ];
    for (const line of lines) {
      const ld = sdRoundedRect(u, v, line.cx, line.cy, line.hw, line.hh, line.hh);
      if (ld < 0.006) {
        const lcov = Math.max(0, Math.min(1, 0.5 - ld / 0.006)) * cov;
        blend(px, line.color[0], line.color[1], line.color[2], lcov);
      }
    }
  }

  // 4. Golden-amber badge halo + crisp 4-point AI sparkle (top-right)
  const haloDist = Math.hypot(u - 0.725, v - 0.275) - 0.155;
  if (haloDist < 0.01) {
    const hcov = Math.max(0, Math.min(1, 0.5 - haloDist / 0.012));
    const gt = Math.max(0, Math.min(1, (v - 0.12) / 0.31));
    blend(px, 251 + (245 - 251) * gt, 191 + (158 - 191) * gt, 36 + (11 - 36) * gt, hcov);
  }

  const starDist = sdFourPointStar(u, v, 0.725, 0.275, 0.105);
  if (starDist < 0.008) {
    const scov = Math.max(0, Math.min(1, 0.5 - starDist / 0.008));
    blend(px, 255, 255, 255, scov);
  }

  // Tiny secondary sparkle accent
  const miniDist = sdFourPointStar(u, v, 0.255, 0.23, 0.042);
  if (miniDist < 0.008) {
    const mcov = Math.max(0, Math.min(1, 0.5 - miniDist / 0.008));
    blend(px, 224, 242, 254, mcov * 0.9);
  }

  return px;
}

function renderPngSize(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = size <= 48 ? 4 : 2; // 4x4 supersampling for small icons, 2x2 for large
  const invTotal = 1 / (ss * ss);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy += 1) {
        for (let sx = 0; sx < ss; sx += 1) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const c = sampleIcon(u, v);
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }
      const outA = a * invTotal;
      const idx = (y * size + x) * 4;
      if (outA > 0) {
        rgba[idx] = Math.round(Math.min(255, r / a));
        rgba[idx + 1] = Math.round(Math.min(255, g / a));
        rgba[idx + 2] = Math.round(Math.min(255, b / a));
        rgba[idx + 3] = Math.round(Math.min(255, outA * 255));
      }
    }
  }
  return encodePng(size, size, rgba);
}

function buildIco(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: ICO
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0; // color count
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bit count
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

const SVG_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#3B82F6"/>
      <stop offset="100%" stop-color="#1D4ED8"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FBBF24"/>
      <stop offset="100%" stop-color="#F59E0B"/>
    </linearGradient>
  </defs>
  <rect x="12" y="12" width="232" height="232" rx="52" fill="url(#bg)"/>
  <rect x="56" y="72" width="116" height="132" rx="16" fill="#FFFFFF"/>
  <rect x="74" y="98" width="58" height="13" rx="6.5" fill="#2563EB"/>
  <rect x="74" y="124" width="80" height="9" rx="4.5" fill="#94A3B8"/>
  <rect x="74" y="144" width="80" height="9" rx="4.5" fill="#94A3B8"/>
  <rect x="74" y="164" width="56" height="9" rx="4.5" fill="#BFDBFE"/>
  <circle cx="186" cy="70" r="40" fill="url(#gold)"/>
  <path d="M186 43 L192 64 L213 70 L192 76 L186 97 L180 76 L159 70 L180 64 Z" fill="#FFFFFF"/>
</svg>
`;

export function generateIcons() {
  fs.mkdirSync(BUILD_DIR, { recursive: true });
  fs.mkdirSync(PUBLIC_DIR, { recursive: true });

  const sizes = [256, 64, 48, 32, 16];
  const entries = sizes.map((size) => ({ size, png: renderPngSize(size) }));

  const icoBuffer = buildIco(entries);
  const icoPath = path.join(BUILD_DIR, 'app-icon.ico');
  const pngPath = path.join(PUBLIC_DIR, 'favicon.png');
  const svgPath = path.join(PUBLIC_DIR, 'favicon.svg');

  fs.writeFileSync(icoPath, icoBuffer);
  fs.writeFileSync(pngPath, entries[0].png);
  fs.writeFileSync(svgPath, SVG_ICON, 'utf8');

  return { icoPath, pngPath, svgPath };
}

if (process.argv[1] && path.resolve(process.argv[1]).endsWith('generate-icon.mjs')) {
  const out = generateIcons();
  console.log('Generated icons:', out);
}
