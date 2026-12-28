// Lane 7's check before any browser run (README.md, "Lane 7"): the two sides
// of a browser comparison must replay the model to the same states. A branch
// that merged a later main can replay a model differently, through main's own
// engine changes, and then the timing phases would time different work on a
// different picture and lay main's change at the branch's door.
//
// Each side's Node bench build (setup.mjs) replays the model once
// (`engine.mjs --reps 1`); this compares what they saved under
// artifacts/perf/<label>/node/<model>/: each step's status, each 3D state's
// counts (faces, planes, cells, crease marks, aux pieces and marks), and every
// saved 3D scene (`seq<S>-step<I>.scene.json`), byte for byte.
//
//   node scripts/perf-3d/same-state.mjs --base <label> --after <label> [--model bodo_slow]
//
// Prints "same states" and exits 0, or lists each difference and exits 1.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { options, perfDir } from './lib.mjs';

/** The counts of a 3D state (engine.mjs, `characterise`) that must agree. */
export const STATE_COUNTS = Object.freeze([
  'faces',
  'planes',
  'cells',
  'creaseMarks',
  'auxPieces',
  'auxMarks',
]);

/** The first byte at which two scenes differ, or -1 when they are the same. */
function firstDifference(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) if (a[i] !== b[i]) return i;
  return a.length === b.length ? -1 : n;
}

/**
 * The differences between two sides' replays of one model, as sentences, in
 * a fixed order: none when both replay it to the same states. Each side is
 * `{ engine, scenes }`: its engine.json (engine.mjs) and its saved 3D scenes
 * by file name, each a string or a Buffer of the file's bytes.
 */
export function stateDifferences(base, after) {
  const out = [];
  const sequences = (side) => new Map(side.engine.sequences.map((s) => [s.index, s]));
  const a = sequences(base);
  const b = sequences(after);
  for (const index of [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x - y)) {
    const x = a.get(index);
    const y = b.get(index);
    if (!x || !y) {
      out.push(`sequence ${index}: replayed on the ${x ? 'base' : 'after'} side only`);
      continue;
    }
    if ((x.status ?? 'replayed') !== (y.status ?? 'replayed'))
      out.push(
        `sequence ${index}: ${x.status ?? 'replayed'} on the base, ${y.status ?? 'replayed'} after`
      );
    const rows = (s) => new Map((s.rows ?? []).map((row) => [row.index, row]));
    const xs = rows(x);
    const ys = rows(y);
    for (const step of [...new Set([...xs.keys(), ...ys.keys()])].sort((p, q) => p - q)) {
      const at = `sequence ${index} step ${step}`;
      const p = xs.get(step);
      const q = ys.get(step);
      if (!p || !q) {
        out.push(`${at}: on the ${p ? 'base' : 'after'} side only`);
        continue;
      }
      if (p.status !== q.status) out.push(`${at}: ${p.status} on the base, ${q.status} after`);
      if (Boolean(p.placed) !== Boolean(q.placed))
        out.push(
          `${at}: ${p.placed ? '3D' : 'flat'} on the base, ${q.placed ? '3D' : 'flat'} after`
        );
      for (const count of STATE_COUNTS) {
        const u = p.counts?.[count];
        const v = q.counts?.[count];
        if (u !== v) out.push(`${at}: ${count} ${u ?? 'none'} on the base, ${v ?? 'none'} after`);
      }
    }
  }
  for (const name of [
    ...new Set([...Object.keys(base.scenes), ...Object.keys(after.scenes)]),
  ].sort()) {
    const x = base.scenes[name];
    const y = after.scenes[name];
    if (x === undefined || y === undefined) {
      out.push(`${name}: saved on the ${x === undefined ? 'after' : 'base'} side only`);
      continue;
    }
    const at = firstDifference(Buffer.from(x), Buffer.from(y));
    if (at >= 0)
      out.push(
        `${name}: the scenes differ from byte ${at} (${Buffer.byteLength(x)} bytes on the base, ${Buffer.byteLength(y)} after)`
      );
  }
  return out;
}

/** A label's replay of the model as engine.mjs saved it. */
function sideOf(label, model) {
  const dir = perfDir(label, 'node', model);
  const file = join(dir, 'engine.json');
  if (!existsSync(file))
    throw new Error(
      `no ${file}: run setup.mjs, then engine.mjs --reps 1 on the model, for ${label} first`
    );
  const scenes = {};
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.scene.json')))
    scenes[name] = readFileSync(join(dir, name));
  return { engine: JSON.parse(readFileSync(file, 'utf8')), scenes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = options();
  if (!opt.get('base') || !opt.get('after'))
    throw new Error(
      'usage: node scripts/perf-3d/same-state.mjs --base <label> --after <label> [--model bodo_slow]'
    );
  const model = opt.get('model', 'bodo_slow');
  const base = sideOf(opt.get('base'), model);
  const after = sideOf(opt.get('after'), model);
  const differences = stateDifferences(base, after);
  const scenes = Object.keys(base.scenes).length;
  if (!differences.length) {
    console.log(
      `same states: ${opt.get('base')} and ${opt.get('after')} replay ${model} alike (${scenes} 3D scene${scenes === 1 ? '' : 's'} byte for byte)`
    );
  } else {
    console.log(
      `${opt.get('base')} and ${opt.get('after')} replay ${model} to different states; their browser runs would not compare:`
    );
    for (const line of differences) console.log(`  ${line}`);
    process.exitCode = 1;
  }
}
