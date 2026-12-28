#!/usr/bin/env node
/**
 * How a video moves the paper, across a corpus
 * (`implementation-plans/fold-video-export.md`). Every Fold sequence is folded
 * as opening its file folds it, every branch of it, and the engine is asked how
 * each step's paper moves, as the video's window asks
 * (`fold/engine/foldEngineMotionCalls.ts`). It counts, by kind of step, how many
 * move and why the rest jump to where they land, and how long an answer and a
 * whole sequence take. By hand, locally, never in CI, and it keeps no goldens:
 * to see what a change to the engine does, run it on both builds and name the
 * first run's rows in `--before`.
 *
 * One JSON line per step goes to `<out>/rows.jsonl`: `file`, from the folder
 * named, `sequence` and `step`, by their ids; `op`, its kind; `cut`, why its
 * paper jumps, the first reason among its folds (`null` when all of them move);
 * `panels`, how many its largest paper has (0 when it only turns the model);
 * and `ms`. A file, a sequence or a step that throws is a row with an `error`.
 *
 * The summary holds counts only: it names no file, and only it goes into a PR
 * (`tests/corpus/README.md`). `--before` also writes `<out>/changes.jsonl`,
 * which names the steps whose answer changed.
 *
 *   PATH=$HOME/.nvm/versions/node/v22.14.0/bin:$PATH
 *   node scripts/fold-motion-corpus.mjs [--out dir] [--before rows.jsonl] [--jobs n] [--only substring] [--sample k] <paths...>
 *
 * `--out` moves the output from `artifacts/fold-motion-corpus/` (gitignored).
 * `--jobs` is how many files are read at once (the CPU count less two), `--only`
 * keeps the files whose name holds the substring, and `--sample k` every k-th.
 * The exit code is 1 when anything threw.
 */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const WASM = 'apps/web/src/generated/oristudio-fold-wasm';

/** The app modules a run calls. */
const ENTRY = `
export { createFoldReplayer } from './apps/web/src/fold/document/foldReplay';
export { createFoldEngineMotionCalls } from './apps/web/src/fold/engine/foldEngineMotionCalls';
export { foldInsertBridge, openedFoldSequences } from './apps/web/src/fold/rebase/foldRebase.fixtures';
export { foldVideoPace } from './apps/web/src/fold/video/foldVideoPace';
`;

/** What a step's `cut` reads as in the summary when nothing jumps. */
const MOVES = 'moves';

// ---------------------------------------------------------------------------
// One thread: files off a shared counter, a wasm of its own

async function readFiles({ files, next, bundle, wasmDir }) {
  const app = await import(pathToFileURL(bundle).href);
  const wasm = await import(pathToFileURL(path.join(wasmDir, 'oristudio_fold_wasm.js')).href);
  wasm.initSync({ module: readFileSync(path.join(wasmDir, 'oristudio_fold_wasm_bg.wasm')) });
  for (;;) {
    const file = files[Atomics.add(next, 0, 1)];
    if (!file) return;
    parentPort.postMessage(await fileRows(app, wasm, file));
  }
}

async function fileRows(app, wasm, { name, path: at }) {
  const rows = [];
  const tried = async (where, work) => {
    try {
      await work();
    } catch (error) {
      rows.push({ ...where, error: String(error?.message ?? error).replace(/\d+/g, '#') });
    }
  };
  await tried({ file: name }, async () => {
    for (const { document } of app.openedFoldSequences(readFileSync(at, 'utf8'))) {
      const where = { file: name, sequence: document.id };
      await tried(where, async () => {
        const raw = new wasm.FoldEngine();
        const { calls, port } = app.foldInsertBridge(raw);
        const motion = app.createFoldEngineMotionCalls(raw, calls.foldsMade);
        const folded = await app
          .createFoldReplayer(port)
          .run({ loadId: 1, sequence: document, activeChild: {} });
        for (const { id, op } of document.steps) {
          const state = folded?.steps.get(id)?.state ?? null;
          if (state === null) continue;
          await tried({ ...where, step: id, op: op.kind }, () => {
            const started = performance.now();
            const legs = motion.motion(state);
            const paced = app.foldVideoPace(op).length;
            if (legs.length !== paced)
              throw new Error(`${legs.length} folds move, and the video has time for ${paced}`);
            rows.push({
              ...where,
              step: id,
              op: op.kind,
              cut: legs.find((leg) => leg.cut)?.cut ?? null,
              panels: Math.max(...legs.map(({ paper }) => (paper?.ring_start.length ?? 1) - 1)),
              ms: Number((performance.now() - started).toFixed(2)),
            });
          });
        }
        raw.free();
      });
    }
  });
  return rows;
}

// ---------------------------------------------------------------------------
// The run, on the main thread

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', default: path.join(REPO, 'artifacts', 'fold-motion-corpus') },
      before: { type: 'string' },
      jobs: { type: 'string', default: String(Math.max(1, os.availableParallelism() - 2)) },
      only: { type: 'string' },
      sample: { type: 'string', default: '1' },
    },
  });
  if (positionals.length === 0) throw new Error('Name the folders or .osf files to read.');
  // Read before anything is written: it may be the last run's, in the same folder.
  const before = values.before && rowsIn(values.before);
  const { chosenFiles, inventory } = await import('./fold-insert-corpus.mjs');
  const { build } = await import('esbuild');
  const found = positionals.flatMap((input) => inventory(input));
  const files = chosenFiles(found, { only: values.only, sample: Number(values.sample) });

  const out = path.resolve(values.out);
  const wasmDir = path.join(out, 'oristudio-fold-wasm');
  const bundle = path.join(out, 'fold-motion-app.mjs');
  mkdirSync(out, { recursive: true });
  // Copied aside, so a rebuild during the run changes nothing.
  cpSync(path.join(REPO, WASM), wasmDir, { recursive: true });
  await build({
    stdin: { contents: ENTRY, resolveDir: REPO, loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'error',
  });

  const started = performance.now();
  const rows = [];
  const next = new Int32Array(new SharedArrayBuffer(4));
  const thread = () =>
    new Promise((resolve, reject) => {
      const worker = new Worker(fileURLToPath(import.meta.url), {
        workerData: { files, next, bundle, wasmDir },
      });
      worker.on('message', (read) => rows.push(...read));
      worker.on('error', reject);
      worker.on('exit', resolve);
    });
  const jobs = Math.min(Number(values.jobs), files.length);
  await Promise.all(Array.from({ length: jobs }, thread));
  rows.sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  writeRows(path.join(out, 'rows.jsonl'), rows);

  const seconds = ((performance.now() - started) / 1000).toFixed(0);
  const lines = [`${files.length} of ${found.length} files, ${seconds} s`, ...summaryLines(rows)];
  if (before) {
    const changes = changedRows(before, rows);
    writeRows(path.join(out, 'changes.jsonl'), changes);
    lines.push('', ...changeLines(changes));
  }
  console.log(lines.join('\n'));
  writeFileSync(path.join(out, 'summary.txt'), lines.join('\n') + '\n');
  process.exitCode = rows.some((row) => row.error) ? 1 : 0;
}

const rowsIn = (file) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const writeRows = (file, rows) =>
  writeFileSync(file, rows.map((row) => JSON.stringify(row) + '\n').join(''));

const keyOf = ({ file, sequence = '', step = '' }) => `${file}\n${sequence}\n${step}`;
const answerOf = ({ cut, error }) => (error ? 'error' : (cut ?? MOVES));

// ---------------------------------------------------------------------------
// The summary: counts only, from the rows (pure, and tested)

export function summaryLines(rows) {
  const asked = rows.filter((row) => !row.error);
  const folds = asked.filter((row) => row.panels > 0);
  const moving = folds.filter((row) => row.cut === null);
  const share = folds.length ? ((100 * moving.length) / folds.length).toFixed(1) : '0';
  const bySequence = new Map();
  for (const row of asked) {
    const key = `${row.file}\n${row.sequence}`;
    bySequence.set(key, (bySequence.get(key) ?? 0) + row.ms);
  }
  return [
    `${asked.length} steps, ${rows.length - asked.length} errors`,
    `${moving.length} of ${folds.length} that fold paper move (${share}%)`,
    ...[...groups(asked, (row) => row.op)].map(
      ([op, of]) => `  ${op.padEnd(16)} ${listed(counted(of, answerOf))}`
    ),
    `ms a step: ${spread(asked.map((row) => row.ms))}`,
    `ms a sequence: ${spread([...bySequence.values()])}`,
  ];
}

/** The steps both runs asked about whose answers differ, with what the first one said. */
export function changedRows(before, after) {
  const said = new Map(before.map((row) => [keyOf(row), answerOf(row)]));
  return after
    .filter((row) => said.has(keyOf(row)) && said.get(keyOf(row)) !== answerOf(row))
    .map((row) => ({ ...row, before: said.get(keyOf(row)) }));
}

export function changeLines(changes) {
  const change = (row) => `${row.before} -> ${answerOf(row)}`;
  return [
    `${changes.length} steps changed`,
    ...[...groups(changes, (row) => row.op ?? 'file')].map(
      ([op, of]) => `  ${op.padEnd(16)} ${listed(counted(of, change))}`
    ),
  ];
}

/** Items by what `key` makes of them, in its order. */
function groups(items, key) {
  const all = new Map();
  for (const item of items) all.set(key(item), [...(all.get(key(item)) ?? []), item]);
  return new Map([...all].sort(([a], [b]) => a.localeCompare(b)));
}

const counted = (items, key) => [...groups(items, key)].map(([name, of]) => [name, of.length]);
const listed = (counts) => counts.map(([name, count]) => `${name} ${count}`).join(', ');

function spread(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (share) => (sorted[Math.ceil(share * sorted.length) - 1] ?? 0).toFixed(1);
  return `p50 ${at(0.5)}, p90 ${at(0.9)}, p99 ${at(0.99)}, max ${at(1)}`;
}

if (!isMainThread) await readFiles(workerData);
else if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  await main();
