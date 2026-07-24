// gen-icons.js — run once: node gen-icons.js
// Generates icons/icon-192.png and icons/icon-512.png with no dependencies.

const zlib = require('zlib');
const fs   = require('fs');
const path = require('path');

function makePNG(size) {
  // Draw a simple barbell icon on black background
  const img = new Uint8Array(size * size * 4);

  function setPixel(x, y, r, g, b, a = 255) {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const i = (y * size + x) * 4;
    img[i]   = r; img[i+1] = g; img[i+2] = b; img[i+3] = a;
  }

  function fillRect(x, y, w, h, r, g, b, a = 255) {
    for (let dy = 0; dy < h; dy++)
      for (let dx = 0; dx < w; dx++)
        setPixel(x + dx, y + dy, r, g, b, a);
  }

  // Black background
  fillRect(0, 0, size, size, 0, 0, 0);

  const s = size / 192;
  // Shaft
  fillRect(Math.round(40*s), Math.round(90*s), Math.round(112*s), Math.round(12*s), 255, 255, 255);
  // Left plate
  fillRect(Math.round(40*s), Math.round(72*s), Math.round(14*s), Math.round(48*s), 255, 255, 255);
  // Right plate
  fillRect(Math.round(138*s), Math.round(72*s), Math.round(14*s), Math.round(48*s), 255, 255, 255);
  // Left collar
  fillRect(Math.round(56*s), Math.round(82*s), Math.round(8*s), Math.round(28*s), 180, 180, 180);
  // Right collar
  fillRect(Math.round(128*s), Math.round(82*s), Math.round(8*s), Math.round(28*s), 180, 180, 180);

  // Build PNG scanlines (filter byte 0 = None per row)
  const rowLen = size * 4;
  const raw = Buffer.alloc((1 + rowLen) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (1 + rowLen)] = 0; // filter None
    img.copy
      ? img.buffer
        ? Buffer.from(img.buffer).copy(raw, y * (1 + rowLen) + 1, y * rowLen, (y + 1) * rowLen)
        : (() => { for (let x = 0; x < rowLen; x++) raw[y*(1+rowLen)+1+x] = img[y*rowLen+x]; })()
      : (() => { for (let x = 0; x < rowLen; x++) raw[y*(1+rowLen)+1+x] = img[y*rowLen+x]; })();
  }

  const compressed = zlib.deflateSync(raw);

  function chunk(type, data) {
    const buf = Buffer.alloc(12 + data.length);
    buf.writeUInt32BE(data.length, 0);
    buf.write(type, 4, 'ascii');
    data.copy(buf, 8);
    let crc = crc32(buf.slice(4, 8 + data.length));
    buf.writeUInt32BE(crc >>> 0, 8 + data.length);
    return buf;
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // color type RGB — wait, need RGBA so 6
  ihdr[9] = 6;  // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', compressed), chunk('IEND', Buffer.alloc(0))]);
}

// CRC32 table
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const dir = path.join(__dirname, 'icons');
fs.mkdirSync(dir, { recursive: true });

for (const size of [192, 512]) {
  const png = makePNG(size);
  fs.writeFileSync(path.join(dir, `icon-${size}.png`), png);
  console.log(`✓ icons/icon-${size}.png`);
}
console.log('Done.');
