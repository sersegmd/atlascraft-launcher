// Generates launcher icons programmatically (no binary assets in the repo).
// Produces build/icon.png (256x256 RGBA PNG) and build/icon.ico (ICO
// container embedding the same PNG, valid on Windows Vista+).
// Runs automatically before `dist` via the package.json `predist` hook.
import { existsSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const buildDir = join(dirname(fileURLToPath(import.meta.url)), "..", "build");

// --- CRC32 (PNG chunk checksums) ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/**
 * Renders a 256x256 icon: dark rounded-plate background with a diagonal
 * accent gradient and an "A" mark drawn as simple geometric shapes.
 */
function renderIcon(size = 256) {
  const rows = [];
  // "A" geometry in relative coordinates (0..1)
  const apex = { x: 0.5, y: 0.16 };
  const leftFoot = { x: 0.2, y: 0.86 };
  const rightFoot = { x: 0.8, y: 0.86 };
  const barHalfWidth = 0.055;
  const crossbarY0 = 0.56;
  const crossbarY1 = 0.66;

  const strokeDist = (px, py, a, b) => {
    // distance from point to segment ab
    const abx = b.x - a.x, aby = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((px - a.x) * abx + (py - a.y) * aby) / (abx * abx + aby * aby)));
    const dx = px - (a.x + t * abx), dy = py - (a.y + t * aby);
    return Math.hypot(dx, dy);
  };

  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4); // filter byte + RGBA
    row[0] = 0; // no filter
    for (let x = 0; x < size; x++) {
      const nx = x / size, ny = y / size;

      // Rounded-plate mask
      const r = 0.12 * size;
      const cx = Math.min(Math.max(x, r), size - r);
      const cy = Math.min(Math.max(y, r), size - r);
      const inside = Math.hypot(x - cx, y - cy) <= r;

      // Background: dark diagonal gradient
      const t = (nx + ny) / 2;
      let R = Math.round(0x0b + (0x1a - 0x0b) * t);
      let G = Math.round(0x0e + (0x21 - 0x0e) * t);
      let B = Math.round(0x14 + (0x30 - 0x14) * t);

      if (inside) {
        // Accent diagonal band behind the mark
        const bandDist = Math.abs((nx - ny) - 0.08);
        if (bandDist < 0.05) {
          R = 0xf0; G = 0xa3; B = 0x3c;
        }
        // "A" mark
        const d1 = strokeDist(nx, ny, apex, leftFoot);
        const d2 = strokeDist(nx, ny, apex, rightFoot);
        const crossbar =
          ny >= crossbarY0 && ny <= crossbarY1 &&
          nx >= apex.x - 0.18 && nx <= apex.x + 0.18;
        if (d1 < barHalfWidth || d2 < barHalfWidth || crossbar) {
          R = 0xf5; G = 0xb9; B = 0x6a;
        }
        // Subtle top highlight
        if (ny < 0.04) { R = Math.min(255, R + 18); G = Math.min(255, G + 18); B = Math.min(255, B + 22); }
      } else {
        // fully transparent outside the plate
        R = 0; G = 0; B = 0;
      }

      const alpha = inside ? 255 : 0;
      const off = 1 + x * 4;
      row[off] = R; row[off + 1] = G; row[off + 2] = B; row[off + 3] = alpha;
    }
    rows.push(row);
  }
  return Buffer.concat(rows);
}

function buildPng(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const raw = renderIcon(size);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function buildIco(pngBuffer) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // count

  const entry = Buffer.alloc(16);
  entry[0] = 0; // width 256
  entry[1] = 0; // height 256
  entry[2] = 0; // palette
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4);  // planes
  entry.writeUInt16LE(32, 6); // bit count
  entry.writeUInt32LE(pngBuffer.length, 8);
  entry.writeUInt32LE(22, 12); // offset

  return Buffer.concat([header, entry, pngBuffer]);
}

for (const name of ["icon.png", "icon.ico"]) {
  const target = join(buildDir, name);
  if (existsSync(target)) {
    console.log(`generate-icons: ${name} already present, skipping`);
    continue;
  }
  if (name === "icon.png") {
    writeFileSync(target, buildPng(256));
  } else {
    writeFileSync(target, buildIco(buildPng(256)));
  }
  console.log(`generate-icons: generated ${name}`);
}
