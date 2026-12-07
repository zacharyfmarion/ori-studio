// The pixel diff between two browser runs' captures (browser.mjs `pixels` and
// `diagram`): the 3D layer's bitmap at the 12 fixed cameras and the Diagram's
// stored Pose picture. A change that must not change the picture shows 0
// differing pixels on every one; the control run (`--control <group>`, one
// group's mask skipped) shows the diff can see a change.
//
//   node scripts/perf-3d/pixels.mjs <run dir A> <run dir B> [--threshold 0] [--expect same|different] [--out <dir>]
//
// A run dir is artifacts/perf/<label>/<engine>/<model>[-control<n>]/run-<n>.
// Exact by default (--threshold 0: any channel differing by more than that
// counts). --out writes a diff image per capture (A faded, differing pixels
// red). --expect same fails (exit 1) on any difference, --expect different
// fails when nothing differs.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { options } from './lib.mjs';
import { decodePng, diffImages, encodePng } from './png.mjs';

const opt = options();
const [a, b] = opt.rest.map((dir) => resolve(dir, 'pixels'));
if (!a || !b)
  throw new Error(
    'usage: node scripts/perf-3d/pixels.mjs <run dir A> <run dir B> [--threshold 0] [--expect same|different] [--out <dir>]'
  );
const threshold = Number(opt.get('threshold', 0));
const expect = opt.get('expect');
const out = opt.get('out') ? resolve(opt.get('out')) : null;
if (out) mkdirSync(out, { recursive: true });

const names = readdirSync(a)
  .filter((name) => name.endsWith('.png') && existsSync(join(b, name)))
  .sort();
const missing = readdirSync(a).filter(
  (name) => name.endsWith('.png') && !existsSync(join(b, name))
);
if (!names.length) throw new Error(`no capture in both ${a} and ${b}`);
let differingCaptures = 0;
console.log(`A ${a}\nB ${b}\nthreshold ${threshold}`);
console.log(
  'capture'.padEnd(28),
  'size'.padEnd(11),
  'differing pixels'.padStart(17),
  'max channel delta'.padStart(18)
);
for (const name of names) {
  const left = decodePng(readFileSync(join(a, name)));
  const right = decodePng(readFileSync(join(b, name)));
  const diff = diffImages(left, right, threshold);
  if (diff.sizeDiffers) {
    differingCaptures++;
    console.log(
      name.padEnd(28),
      `${left.width}x${left.height} vs ${right.width}x${right.height}: sizes differ`
    );
    continue;
  }
  if (diff.differing > 0) differingCaptures++;
  const share = ((100 * diff.differing) / (left.width * left.height)).toFixed(3);
  console.log(
    name.padEnd(28),
    `${left.width}x${left.height}`.padEnd(11),
    `${diff.differing} (${share}%)`.padStart(17),
    String(diff.maxDelta).padStart(18)
  );
  if (out) writeFileSync(join(out, name.replace(/\.png$/, '.diff.png')), encodePng(diff.image));
}
if (missing.length) console.log(`only in A: ${missing.join(', ')}`);
console.log(`${differingCaptures} of ${names.length} captures differ`);
if (expect === 'same' && differingCaptures > 0) process.exit(1);
if (expect === 'different' && differingCaptures === 0) process.exit(1);
