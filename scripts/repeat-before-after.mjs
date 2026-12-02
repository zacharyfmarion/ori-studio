#!/usr/bin/env node
/**
 * Repeat, before and after (`implementation-plans/fold-3d-repeat.md`,
 * Validation 1): every range and axis of every Fold sequence prepared on two
 * checkouts, and the answers compared row for row
 * (`scripts/repeat-before-after-compare.mjs`). By hand, locally, never in CI,
 * and it keeps no goldens: the "before" is whichever checkout you name.
 *
 * Each checkout runs in a worker thread of its own, with its own TypeScript
 * (bundled here from that checkout with esbuild) and its own Fold wasm (that
 * checkout's `apps/web/src/generated/oristudio-fold-wasm`, copied aside first,
 * so a rebuild during the run changes nothing). Per Fold sequence it replays
 * the document with the app's replayer and walks every root-to-leaf path of
 * its steps, the tree of steps that landed, so a step on a branch is asked
 * about as one on the longest path is, and each range only once. It writes
 * one JSON line per question, naming steps by their ids:
 *
 * - `repeat`: a Repeat prepared as the worker prepares one — every range
 *   start whose state offers an axis (the worker's `repeatAxes`), every axis
 *   it offers, every range end on a path down from it, the Repeat added right
 *   after the range's last step — with no time budget, so no row depends on
 *   the machine. Its file, sequence, range (`first` and `last`) and axis; the
 *   status; a blocked one's code, step, refusal, the kind of step refused and
 *   the steps prepared before it; a ready one's whole recipe — every entry's
 *   op, choices and expect — and which way of each mirror passed (`matched`);
 *   a choice's candidates. Also `placed`, whether the range touches a 3D
 *   state, and the time taken;
 * - `relation`: the Diagram's merge question (`stepRelation`) of each step
 *   (`second`) and the step it folds from (`first`), where their states are
 *   flat;
 * - `sequence`: a sequence the reader skipped, and `error`: a file that threw.
 *
 * Inputs are `.osf` files or folders searched for them; `file` is written
 * from the folder named, so two machines' rows compare. The checkout's own
 * `tests/fixtures` is read when no input is named.
 *
 *   PATH=$HOME/.nvm/versions/node/v22.14.0/bin:$PATH
 *   npm --workspace @treemaker/web run build:oristudio-fold-wasm   # in each checkout, if stale
 *   node scripts/repeat-before-after.mjs --base <checkout> --after <checkout> \
 *     tests/fixtures <external corpus>/models/completed <…>/in-progress <…>/regressions
 *
 * `--out <dir>` moves the output from `artifacts/repeat-before-after/`
 * (gitignored): `base.jsonl`, `after.jsonl`, and each side's bundle and wasm.
 * `--serial` runs one checkout after the other. Compare two runs again with
 *
 *   node scripts/repeat-before-after-compare.mjs <out>/base.jsonl <out>/after.jsonl
 *
 * The exit code is the comparison's: 0 when every row is identical. Corpus
 * files are read in place, never copied, and no case is named in a committed
 * file (`tests/corpus/README.md`).
 */

import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { build } from 'esbuild';
import { compareRunFiles, printComparison } from './repeat-before-after-compare.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const WASM = 'apps/web/src/generated/oristudio-fold-wasm';

/** The app modules a run calls, from one checkout. */
const ENTRY = `
export { readFoldSequence } from './apps/web/src/fold/document/foldSequenceFile';
export { createFoldReplayer } from './apps/web/src/fold/document/foldReplay';
export { createFoldEnginePort } from './apps/web/src/fold/engine/foldEnginePort';
export { createFoldEngineCalls } from './apps/web/src/fold/engine/foldEngineCalls';
export { createFoldEngineCompoundCalls } from './apps/web/src/fold/engine/foldEngineCompoundCalls';
export { flatSceneOf } from './apps/web/src/fold/engine/foldEngineWire';
export { runFoldSearch } from './apps/web/src/fold/engine/foldSearch';
export * as geometry from './apps/web/src/fold/repeat/repeatGeometry';
export * as preparation from './apps/web/src/fold/repeat/repeatPreparation';
export * as verification from './apps/web/src/fold/repeat/repeatVerification';
`;

/** Every `.osf` under `input`, sorted, each with the name a row gives it: from the folder named. */
function inventory(input) {
  const root = path.resolve(input);
  if (!statSync(root).isDirectory()) return root.endsWith('.osf') ? [{ path: root, name: path.basename(root) }] : [];
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const child = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith('.osf')) found.push({ path: child, name: path.join(path.basename(root), path.relative(root, child)) });
    }
  };
  walk(root);
  return found;
}

/**
 * A sequence's steps that landed, as the tree they make: every root-to-leaf
 * path at once, each step once. Each holds its source step (the states it
 * folds from and lands at, its op and choices), the landed step it folds from
 * (null for the sheet) and `size`, the steps of its subtree. They come depth
 * first in document order, so a step's subtree is the run of `size` steps it
 * starts. A step that did not land, or has no op, ends its branch.
 */
function landedTree(nodes, result) {
  const children = new Map();
  for (const node of nodes) {
    const parent = node.parent ?? null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(node);
  }
  const landed = [];
  // A node is visited once, even in a file whose ids repeat.
  const visited = new Set();
  const stack = [...(children.get(null) ?? [])].reverse().map((node) => ({ node, parent: null }));
  while (stack.length) {
    const { node, parent } = stack.pop();
    if (visited.has(node)) continue;
    visited.add(node);
    const replayed = result.steps.get(node.id);
    if (!replayed?.state || !node.op || (replayed.status !== 'ok' && replayed.status !== 'changed')) continue;
    // The port's handles are `{ generation, id }`; the calls take the id.
    const before = parent ? parent.step.after : result.sheet.state.id;
    const step = { id: node.id, before, after: replayed.state.id, op: node.op, ...(node.choices ? { choices: node.choices } : {}) };
    const here = { step, parent, size: 1 };
    landed.push(here);
    for (const child of [...(children.get(node.id) ?? [])].reverse()) stack.push({ node: child, parent: here });
  }
  for (let i = landed.length - 1; i >= 0; i--) if (landed[i].parent) landed[i].parent.size += landed[i].size;
  return landed;
}

/** One checkout's run, in a worker thread: bundle, wasm aside, every question, one JSON line each. */
async function runCheckout({ side, checkout, out, inputs }) {
  const dir = path.join(out, side);
  mkdirSync(dir, { recursive: true });
  const bundle = path.join(dir, 'repeat-app.mjs');
  await build({
    stdin: { contents: ENTRY, resolveDir: checkout, loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'error',
  });
  const wasmDir = path.join(dir, 'oristudio-fold-wasm');
  cpSync(path.join(checkout, WASM), wasmDir, { recursive: true });
  const app = await import(pathToFileURL(bundle).href);
  const wasm = await import(pathToFileURL(path.join(wasmDir, 'oristudio_fold_wasm.js')).href);
  wasm.initSync({ module: await readFile(path.join(wasmDir, 'oristudio_fold_wasm_bg.wasm')) });

  const rows = path.join(out, `${side}.jsonl`);
  await writeFile(rows, '');
  const write = (row) => appendFile(rows, JSON.stringify(row) + '\n');
  const say = (text) => parentPort.postMessage(`${side}: ${text}`);
  const files = inputs.flatMap(inventory);
  const started = performance.now();
  let written = 0;
  for (const [n, file] of files.entries()) {
    const fileStarted = performance.now();
    let count = 0;
    try {
      const value = JSON.parse(await readFile(file.path, 'utf8'));
      const sequences = value.workspace?.foldSequences ?? [];
      for (let sequence = 0; sequence < sequences.length; sequence++) {
        for (const row of await questions(app, wasm, sequences[sequence])) {
          await write({ kind: row.kind, file: file.name, sequence, ...row });
          count++;
        }
      }
    } catch (error) {
      await write({ kind: 'error', file: file.name, ...failure(error) });
      count++;
    }
    written += count;
    say(`${n + 1}/${files.length} ${count} rows ${(performance.now() - fileStarted).toFixed(0)} ms ${file.name}`);
  }
  say(`${written} rows in ${((performance.now() - started) / 1000).toFixed(1)} s -> ${rows}`);
  return rows;
}

/** Every question of one sequence, over every root-to-leaf path: each step's relation to the one it folds from, then every Repeat. */
async function questions(app, wasm, stored) {
  let ids = 0;
  const held = app.readFoldSequence(stored, { newId: (prefix) => `${prefix}-harness-${++ids}` });
  if (!held || held.readOnlyRaw) return [{ kind: 'sequence', skipped: held ? 'read-only' : 'unreadable' }];
  const document = held.document;
  const raw = new wasm.FoldEngine();
  const calls = { ...app.createFoldEngineCalls(raw), ...app.createFoldEngineCompoundCalls(raw) };
  const source = {
    generation: () => 1,
    sheet: async (paper) => calls.sheet(paper),
    step: async (state, op, choices) => calls.step(state, op, choices),
    returnTo: async (current, target, history) => calls.returnTo(current, target, history),
    release: async () => {},
  };
  const port = app.createFoldEnginePort(source, wasm.fold_engine_version());
  const replayer = app.createFoldReplayer(port, { capacity: document.steps.length + 2 });
  const rows = [];
  try {
    const result = await replayer.run({ sequence: document, loadId: 1 });
    if (!result?.sheet.state) return [{ kind: 'sequence', skipped: 'sheet' }];
    const landed = landedTree(document.steps, result);
    const spatial = new Map();
    const placed = (state) => {
      if (!spatial.has(state)) spatial.set(state, calls.summary(state).spatial === true);
      return spatial.get(state);
    };
    for (const { step, parent } of landed) {
      if (!parent) continue;
      const pair = { kind: 'relation', first: parent.step.id, second: step.id };
      const three = [parent.step.before, step.before, step.after];
      if (three.some(placed)) {
        rows.push({ ...pair, placed: true });
        continue;
      }
      const [before, between, after] = three.map((state) => app.flatSceneOf(calls.scene(state)));
      try {
        rows.push({ ...pair, relation: app.verification.stepRelation(before, between, between, after) });
      } catch (error) {
        rows.push({ ...pair, ...failure(error) });
      }
    }
    for (const [index, first] of landed.entries()) {
      for (const axis of axesAt(app, calls, first.step.before)) {
        // Each step of `first`'s subtree ends one range: the path down to it.
        for (const last of landed.slice(index, index + first.size)) {
          const steps = [];
          for (let node = last; ; node = node.parent) {
            steps.unshift(node.step);
            if (node === first) break;
          }
          const request = {
            parent: last.step.after,
            source: { first: first.step.id, last: last.step.id, revision: 'harness' },
            steps,
            axis: axis.sheet,
            baseline: first.parent ? first.parent.step.id : null,
          };
          const started = performance.now();
          const prepared = app.runFoldSearch(app.preparation.prepareRepeatSearch(calls, request), Infinity);
          const ms = performance.now() - started;
          rows.push({
            kind: 'repeat',
            first: first.step.id,
            last: last.step.id,
            axis: axis.sheet,
            side: axis.side,
            placed: [first.step.before, ...steps.map((step) => step.after)].some(placed),
            status: prepared.status,
            ...(prepared.status === 'blocked'
              ? {
                  code: prepared.code,
                  step: prepared.step,
                  refusal: prepared.refusal ?? null,
                  refusedOp: prepared.op ?? null,
                  prefix: prepared.prefix ?? null,
                }
              : {}),
            ...(prepared.status === 'ready' ? { op: prepared.op, matched: prepared.matched } : {}),
            ...(prepared.status === 'choice' ? { step: prepared.step, prefix: prepared.prefix, candidates: prepared.candidates } : {}),
            ms: Number(ms.toFixed(2)),
          });
        }
      }
    }
    return rows;
  } finally {
    replayer.clear();
    await Promise.resolve();
    raw.free();
  }
}

/** What threw: its message, compared, and its stack, which names the run's own bundle and is not. */
function failure(error) {
  return {
    error: error instanceof Error ? `${error.name}: ${error.message}` : JSON.stringify(error),
    ...(error instanceof Error && error.stack ? { stack: error.stack } : {}),
  };
}

/** The axes the worker offers at a state: the checkout's own `repeatAxesAt`, or, before it had one, the worker's flat-only rule. */
function axesAt(app, calls, state) {
  if (app.preparation.repeatAxesAt) return app.preparation.repeatAxesAt(calls, state);
  const scene = app.flatSceneOf(calls.scene(state));
  return scene ? app.geometry.repeatSymmetries(scene, calls.summary(state).sheet) : [];
}

function run(job) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: job });
    worker.on('message', (message) => console.log(message));
    worker.on('error', reject);
    worker.on('exit', (code) => (code === 0 ? resolve(path.join(job.out, `${job.side}.jsonl`)) : reject(new Error(`${job.side} exited with ${code}`))));
  });
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      base: { type: 'string' },
      after: { type: 'string' },
      out: { type: 'string', default: path.join(REPO, 'artifacts', 'repeat-before-after') },
      serial: { type: 'boolean', default: false },
    },
  });
  if (!values.base || !values.after) throw new Error('Name both checkouts: --base <checkout> --after <checkout>');
  const [base, after] = [values.base, values.after].map((checkout) => path.resolve(checkout));
  for (const checkout of [base, after])
    if (!existsSync(path.join(checkout, WASM, 'oristudio_fold_wasm_bg.wasm')))
      throw new Error(`${checkout} has no built Fold wasm: run build:oristudio-fold-wasm there`);
  const inputs = (positionals.length ? positionals : [path.join(after, 'tests', 'fixtures')]).map((input) => path.resolve(input));
  const out = path.resolve(values.out);
  mkdirSync(out, { recursive: true });
  const jobs = [
    { side: 'base', checkout: base, out, inputs },
    { side: 'after', checkout: after, out, inputs },
  ];
  const [baseRows, afterRows] = values.serial
    ? [await run(jobs[0]), await run(jobs[1])]
    : await Promise.all(jobs.map(run));
  const comparison = compareRunFiles(baseRows, afterRows);
  printComparison(comparison);
  process.exitCode = comparison.identical ? 0 : 1;
}

if (isMainThread) await main();
else await runCheckout(workerData);
