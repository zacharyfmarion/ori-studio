// A minimal PNG codec for the bench's pixel diff, with no dependency: decodes
// the 8-bit, non-interlaced PNGs a browser's `canvas.toDataURL('image/png')`
// writes (greyscale, RGB, palette, grey + alpha, RGBA) to RGBA, and encodes
// RGBA. Anything else is refused rather than guessed at.
import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** `{ width, height, data }` with `data` RGBA, 4 bytes a pixel, rows top to bottom. */
export function decodePng(buffer) {
  if (!buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG');
  let at = 8;
  let header = null;
  let palette = null;
  let alphas = null;
  const idat = [];
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString('latin1', at + 4, at + 8);
    const body = buffer.subarray(at + 8, at + 8 + length);
    at += 12 + length;
    if (type === 'IHDR') {
      header = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        depth: body[8],
        colour: body[9],
        interlace: body[12],
      };
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') alphas = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
  }
  if (!header) throw new Error('PNG without IHDR');
  const { width, height, depth, colour, interlace } = header;
  if (depth !== 8 || interlace !== 0 || !(colour in CHANNELS)) {
    throw new Error(
      `unsupported PNG: depth ${depth}, colour type ${colour}, interlace ${interlace}`
    );
  }
  const channels = CHANNELS[colour];
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat));
  const rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = rows.subarray(y * stride, (y + 1) * stride);
    const prior = y > 0 ? rows.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[x - channels] : 0;
      const b = prior ? prior[x] : 0;
      const c = prior && x >= channels ? prior[x - channels] : 0;
      let predictor;
      if (filter === 0) predictor = 0;
      else if (filter === 1) predictor = a;
      else if (filter === 2) predictor = b;
      else if (filter === 3) predictor = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else throw new Error(`bad PNG filter ${filter}`);
      out[x] = (line[x] + predictor) & 0xff;
    }
  }
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    const d = i * 4;
    if (colour === 6) rows.copy(data, d, s, s + 4);
    else if (colour === 2)
      ((data[d] = rows[s]),
        (data[d + 1] = rows[s + 1]),
        (data[d + 2] = rows[s + 2]),
        (data[d + 3] = 255));
    else if (colour === 0) ((data[d] = data[d + 1] = data[d + 2] = rows[s]), (data[d + 3] = 255));
    else if (colour === 4)
      ((data[d] = data[d + 1] = data[d + 2] = rows[s]), (data[d + 3] = rows[s + 1]));
    else {
      const k = rows[s];
      if (!palette || 3 * k + 2 >= palette.length)
        throw new Error('PNG palette index out of range');
      data[d] = palette[3 * k];
      data[d + 1] = palette[3 * k + 1];
      data[d + 2] = palette[3 * k + 2];
      data[d + 3] = alphas && k < alphas.length ? alphas[k] : 255;
    }
  }
  return { width, height, data };
}

function chunk(type, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}

/** An RGBA PNG of `data` (4 bytes a pixel). */
export function encodePng({ width, height, data }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++)
    Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(
      raw,
      y * (width * 4 + 1) + 1
    );
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Pixels of `a` and `b` (same size) whose RGBA differs by more than
 * `threshold` in any channel, the largest channel difference, and a picture
 * of where: `a` faded, each differing pixel red.
 */
export function diffImages(a, b, threshold = 0) {
  if (a.width !== b.width || a.height !== b.height)
    return { sizeDiffers: true, differing: null, maxDelta: null, image: null };
  const image = { width: a.width, height: a.height, data: Buffer.alloc(a.data.length) };
  let differing = 0;
  let maxDelta = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let delta = 0;
    for (let k = 0; k < 4; k++) delta = Math.max(delta, Math.abs(a.data[i + k] - b.data[i + k]));
    maxDelta = Math.max(maxDelta, delta);
    if (delta > threshold) {
      differing++;
      image.data[i] = 255;
      image.data[i + 1] = 0;
      image.data[i + 2] = 0;
      image.data[i + 3] = 255;
    } else {
      const grey =
        255 -
        Math.round(
          (255 - Math.round((a.data[i] + a.data[i + 1] + a.data[i + 2]) / 3)) *
            (a.data[i + 3] / 255) *
            0.25
        );
      image.data[i] = image.data[i + 1] = image.data[i + 2] = grey;
      image.data[i + 3] = 255;
    }
  }
  return { sizeDiffers: false, differing, maxDelta, image };
}
