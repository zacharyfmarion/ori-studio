// The pixel diff's codec and counts, and the bench's statistics: the parts of
// the 3D bench whose answers are arithmetic (`npm run test:scripts`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { fmt, noise, percentile, stats } from './lib.mjs';
import { decodePng, diffImages, encodePng } from './png.mjs';

/** A small RGBA picture with every channel varying, so a filter that predicts wrong shows. */
function picture(width, height) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = (x * 37 + y * 11) & 0xff;
      data[i + 1] = (x * x + 3 * y) & 0xff;
      data[i + 2] = (255 - x * 5 - y * 7) & 0xff;
      data[i + 3] = (x + y) % 3 === 0 ? 255 : (x * 13 + y * 29) & 0xff;
    }
  return { width, height, data };
}

/** Swap the IDAT of `png` for rows written with `filter` (0-4), as another encoder might. */
function refiltered(image, filter) {
  const { width, height, data } = image;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = filter;
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x;
      const a = x >= 4 ? data[at - 4] : 0;
      const b = y > 0 ? data[at - stride] : 0;
      const c = x >= 4 && y > 0 ? data[at - stride - 4] : 0;
      const p = a + b - c;
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c;
      const predictor = [0, a, b, (a + b) >> 1, paeth][filter];
      raw[y * (stride + 1) + 1 + x] = (data[at] - predictor) & 0xff;
    }
  }
  const png = encodePng(image);
  // Signature (8) and IHDR (25) stay; the IDAT and IEND that follow are rewritten.
  const head = png.subarray(0, 33);
  const body = deflateSync(raw);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length, 0);
  const crcless = Buffer.concat([Buffer.from('IDAT', 'latin1'), body]);
  const crc = Buffer.alloc(4); // the decoder does not check CRCs
  return Buffer.concat([head, length, crcless, crc, png.subarray(png.length - 12)]);
}

test('a PNG round-trips through the encoder and the decoder', () => {
  const image = picture(17, 9);
  const back = decodePng(encodePng(image));
  assert.equal(back.width, 17);
  assert.equal(back.height, 9);
  assert.deepEqual(back.data, image.data);
});

test('the decoder undoes every row filter', () => {
  const image = picture(11, 7);
  for (const filter of [0, 1, 2, 3, 4])
    assert.deepEqual(decodePng(refiltered(image, filter)).data, image.data, `filter ${filter}`);
});

test('the decoder refuses what it does not read', () => {
  assert.throws(() => decodePng(Buffer.from('not a png')), /not a PNG/);
  const png = encodePng(picture(2, 2));
  png[24] = 16; // bit depth
  assert.throws(() => decodePng(png), /unsupported PNG/);
});

test('the diff counts differing pixels, exactly or past a threshold', () => {
  const a = picture(8, 8);
  const b = { ...a, data: Buffer.from(a.data) };
  assert.equal(diffImages(a, b).differing, 0);
  b.data[(3 * 8 + 5) * 4 + 1] ^= 4; // one channel of one pixel, by 4
  b.data[(6 * 8 + 1) * 4 + 3] ^= 1; // one channel of another, by 1
  const exact = diffImages(a, b);
  assert.equal(exact.differing, 2);
  assert.equal(exact.maxDelta, 4);
  assert.equal(diffImages(a, b, 1).differing, 1);
  assert.equal(diffImages(a, picture(8, 9)).sizeDiffers, true);
});

test('stats are the median, the nearest-rank p95 and the extremes', () => {
  assert.deepEqual(stats([3, 1, 2]), { n: 3, median: 2, p95: 3, min: 1, max: 3, runs: [3, 1, 2] });
  assert.equal(stats([4, 1, 3, 2]).median, 2.5);
  assert.equal(stats([null, undefined, Number.NaN]).median, null);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95), 10);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.5), 5);
});

test('two sides are within noise while their ranges over the runs overlap', () => {
  assert.equal(noise([10, 12, 11], [11.5, 13, 14]), 'within');
  // Touching ends overlap.
  assert.equal(noise([10, 12], [12, 15]), 'within');
  assert.equal(noise([10, 12, 11], [12.5, 13, 14]), 'beyond');
  assert.equal(noise([20, 21], [10, 12, 11]), 'beyond');
  // One run a side: the same value or not.
  assert.equal(noise([5], [5]), 'within');
  assert.equal(noise([], [1, 2]), null);
  assert.equal(noise([null], [1]), null);
});

test('a table value keeps its sign and its width', () => {
  assert.equal(fmt(-3.456), '-3.46');
  assert.equal(fmt(-42.25), '-42.3');
  assert.equal(fmt(-150.4), '-150');
  assert.equal(fmt(7), '7.00');
  assert.equal(fmt(null), '-');
});
