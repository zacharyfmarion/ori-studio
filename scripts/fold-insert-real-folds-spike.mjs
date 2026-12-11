#!/usr/bin/env node
/**
 * SPIKE (branch claude/fold-insert-real-folds-spike): reference only, never
 * merged. Insert with a real fold X across a corpus: in every Fold sequence a
 * small valley or mountain fold of a sheet corner is put in part way along the
 * path on screen — after the sheet, a third and two thirds along, and before
 * the tip — classed beforehand as disjoint from every later step or
 * interacting with one, walked by Insert's walk with its gate widened,
 * written, replayed afresh and held to the walk's word, and folded again on
 * each old state of the path (the commutation check). What is asked, and how
 * X is built and classed: `apps/web/src/fold/rebase/foldInsertRealFolds.spike.ts`.
 *
 * Rows go to `<out>/rows.jsonl` (naming files from the folder named, and step
 * ids), the summary to stdout and `<out>/summary.txt`, counts only. Run by
 * hand, locally:
 *
 *   PATH=$HOME/.nvm/versions/node/v22.14.0/bin:$PATH
 *   node scripts/fold-insert-real-folds-spike.mjs --out <dir> [--jobs n] [--only s] [--sample k]
 *     [--case '<RealFoldOptions as JSON>'] [--verbose] <paths...>
 *
 * `--case` narrows or widens what is asked (`RealFoldOptions`: `afters`,
 * `corners`, `cornerAt`, `kinds`, `dropSteps`, `legShare`,
 * `interactingPerPosition`, and `everyStep` for X after every step of the
 * path as well, disjoint Xs only there); `--verbose` prints every insert and
 * step row as well as the summary. A step the walk calls different where X
 * commutes carries a `probe` row field: why the relative test refused it.
 */

import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const WASM = 'apps/web/src/generated/oristudio-fold-wasm';

const ENTRY = `
export { realFoldFileRows } from './apps/web/src/fold/rebase/foldInsertRealFolds.spike';
`;

async function runWorker({ bundle, wasmDir, options }) {
  const app = await import(pathToFileURL(bundle).href);
  const wasm = await import(pathToFileURL(path.join(wasmDir, 'oristudio_fold_wasm.js')).href);
  wasm.initSync({ module: await readFile(path.join(wasmDir, 'oristudio_fold_wasm_bg.wasm')) });
  parentPort.on('message', async (file) => {
    let rows;
    try {
      const text = await readFile(file.path, 'utf8');
      rows = await app.realFoldFileRows(wasm, { name: file.name, text }, options);
    } catch (error) {
      rows = [{ kind: 'error', file: file.name, error: String(error).slice(0, 300) }];
    }
    parentPort.postMessage({ index: file.index, rows });
  });
  parentPort.postMessage({ ready: true });
}

/** Every file through a pool of workers, one file at a time each; rows written in file order. */
function runFiles(files, { bundle, wasmDir, options, jobs, rowsFile, started }) {
  return new Promise((resolve, reject) => {
    const results = new Array(files.length).fill(null);
    const all = [];
    let next = 0;
    let flushed = 0;
    let finished = 0;
    let writing = Promise.resolve();
    const tally = { inserts: 0, mismatches: 0, leaks: 0, errors: 0 };
    const flush = () => {
      while (flushed < files.length && results[flushed] !== null) {
        const rows = results[flushed];
        results[flushed] = [];
        flushed += 1;
        all.push(...rows);
        const text = rows.map((row) => JSON.stringify(row) + '\n').join('');
        writing = writing.then(() => appendFile(rowsFile, text));
      }
    };
    const done = (index, rows) => {
      results[index] = rows;
      finished += 1;
      for (const row of rows) {
        if (row.kind === 'insert' && row.status === 'walked') tally.inserts += 1;
        if (row.kind === 'insert') tally.mismatches += row.mismatches?.length ?? 0;
        if (row.kind === 'insert' && leaked(row)) tally.leaks += 1;
        if (row.kind === 'error') tally.errors += 1;
      }
      flush();
      const seconds = ((performance.now() - started) / 1000).toFixed(0);
      process.stderr.write(
        `[${finished}/${files.length} files] ${tally.inserts} inserts, ${tally.mismatches} mismatches, ${tally.leaks} leaks, ${tally.errors} errors, ${seconds} s\n`
      );
      if (finished === files.length) writing.then(() => resolve(all), reject);
    };
    const spawn = () => {
      const worker = new Worker(fileURLToPath(import.meta.url), {
        workerData: { bundle, wasmDir, options },
      });
      let ready = false;
      let holding = null;
      const give = () => {
        if (next >= files.length) {
          holding = null;
          worker.terminate();
          return;
        }
        holding = next;
        next += 1;
        const file = files[holding];
        worker.postMessage({ index: holding, path: file.path, name: file.name });
      };
      worker.on('message', (message) => {
        if (message.ready) {
          ready = true;
          return give();
        }
        holding = null;
        done(message.index, message.rows);
        give();
      });
      const lost = (why) => {
        if (!ready) return reject(new Error(`a worker could not start: ${why}`));
        if (holding === null) return;
        const index = holding;
        holding = null;
        done(index, [{ kind: 'error', file: files[index].name, error: `worker ${why}` }]);
        if (next < files.length) spawn();
      };
      worker.on('error', (error) => lost(String(error).slice(0, 200)));
      worker.on('exit', (code) => lost(`exited with ${code}`));
    };
    if (files.length === 0) return resolve(all);
    for (let k = 0; k < jobs; k++) spawn();
  });
}

// ---------------------------------------------------------------------------
// The summary: counts only

function stateBalance(row) {
  const freed = row.freed ?? 0;
  const kept = (row.leak ?? 0) + freed;
  return { held: Math.max(0, kept), released: freed + Math.max(0, -kept) };
}

function leaked(row) {
  const { held, released } = stateBalance(row);
  return held > 0 || released > 0;
}

function countBy(items, key) {
  const counts = new Map();
  for (const item of items) {
    const k = key(item);
    if (k === undefined || k === null) continue;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
}

const listed = (counts) =>
  counts.length ? counts.map(([k, n]) => `${k} ${n}`).join(', ') : 'none';
const counted = (items, key) =>
  items.length ? `${items.length} (${listed(countBy(items, key))})` : '0';

function spread(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => {
    if (sorted.length === 0) return '0.0';
    const rank = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.min(sorted.length - 1, Math.max(0, rank))].toFixed(1);
  };
  return `n ${sorted.length}, p50 ${at(50)}, p90 ${at(90)}, p99 ${at(99)}, max ${at(100)}`;
}

/**
 * The walk's word held to the commutation check along each insert's path.
 * Where X commuted at the step just before (X itself, to start), a step X
 * still commutes with folds as it did — both states are X folded on the old
 * ones — so a walk that calls it otherwise is too strict; so is a walk that
 * breaks where X still folds on the old state. Where X first stops commuting,
 * one of the steps since it last commuted changed something, so a walk that
 * calls every one of them the same is a candidate false "same". Asked: X
 * could be folded as it was there (not `invalid_*`), on a flat old state that
 * landed.
 */
function judgedLines(pathNodes) {
  const inserts = new Map();
  for (const row of pathNodes) {
    const k = [row.file, row.sequence, row.after, row.corner, row.x].join('\0');
    if (!inserts.has(k)) inserts.set(k, []);
    inserts.get(k).push(row);
  }
  const asked = (row) =>
    row.commute === 'commutes' ||
    row.commute === 'differs' ||
    row.commute === 'walk_unlanded' ||
    row.commute?.startsWith('x_refused_');
  const tooStrict = [];
  const parting = [];
  for (const rows of inserts.values()) {
    rows.sort((a, b) => a.j - b.j);
    let lastAsked = 'commutes';
    let previous = 'commutes';
    let since = [];
    for (const row of rows) {
      since.push(row);
      const isAsked = asked(row);
      if (isAsked) {
        if (
          previous === 'commutes' &&
          (row.commute === 'commutes' || row.commute === 'walk_unlanded') &&
          row.outcome !== 'same'
        )
          tooStrict.push(row);
        if (lastAsked === 'commutes' && row.commute === 'differs') parting.push(since);
        lastAsked = row.commute;
        since = [];
      }
      previous = isAsked ? row.commute : 'unknown';
    }
  }
  const word = (row) => `${row.outcome}${row.code ? `:${row.code}` : ''}`;
  return [
    `  steps the walk calls otherwise than the same (or breaks) while X commutes there (or folds on the old state) and at the step before: ${counted(tooStrict, (row) => `${row.op} ${word(row)} / ${row.commute}`)}`,
    `  where X first stops commuting, the walk's words on the steps since it last commuted: ${counted(parting, (steps) => steps.map(word).join(' > '))}`,
    `  ... every one of them the same (candidate false "same"): ${parting.filter((steps) => steps.every((row) => row.outcome === 'same')).length}`,
  ];
}

const FACE_BUCKETS = [
  { label: 'under 50', below: 50 },
  { label: '50-200', below: 200 },
  { label: '200-1000', below: 1000 },
  { label: '1000 and over', below: Infinity },
];

export function summaryLines(rows, { files, found, seconds, jobs }) {
  const of = (kind) => rows.filter((row) => row.kind === kind);
  const candidates = of('candidate');
  const inserts = of('insert');
  const nodes = of('node');
  const sequences = new Set(
    rows.filter((row) => row.sequence !== undefined).map((row) => `${row.file}\0${row.sequence}`)
  );
  const lines = [
    `files: ${files} run of ${found} found; sequences ${sequences.size}, skipped whole ${counted(of('sequence'), (row) => row.skipped)}; errors ${counted(of('error'), (row) => row.error)}`,
    `positions skipped: ${counted(of('skip'), (row) => row.reason)}`,
    `candidates (corner x kind): ${candidates.length}; by family ${listed(countBy(candidates, (row) => row.family ?? 'none'))}`,
    `  not classed, by reason: ${listed(
      countBy(
        candidates.filter((row) => row.family === null),
        (row) => row.reason
      )
    )}`,
    `  classed but X not built: ${counted(
      candidates.filter((row) => row.family !== null && row.reason),
      (row) => `${row.family}:${row.reason}`
    )}`,
    `  interacting, first interaction by reason: ${listed(
      countBy(
        candidates.filter((row) => row.family === 'interacting'),
        (row) => row.interaction
      )
    )}`,
    `  interacting, first interacting step's op: ${listed(
      countBy(
        candidates.filter((row) => row.family === 'interacting'),
        (row) => row.firstOp
      )
    )}`,
  ];
  for (const family of ['disjoint', 'interacting']) {
    const these = inserts.filter((row) => row.family === family);
    const walked = these.filter((row) => row.status === 'walked');
    const theseNodes = nodes.filter((row) => row.family === family);
    const pathNodes = theseNodes.filter((row) => row.j !== null);
    lines.push(
      ``,
      `${family}: ${these.length} inserts tried; walked ${walked.length}; X refused ${counted(
        these.filter((row) => row.status === 'x_refused'),
        (row) => row.code
      )}; walk refused ${counted(
        these.filter((row) => row.status === 'walk_refused'),
        (row) => row.code
      )}; X unexpected ${these.filter((row) => row.status === 'x_unexpected').length}`,
      `  verdict (path steps): ${listed(countBy(walked, (row) => row.verdict))}`,
      `  verdict by X kind: ${listed(countBy(walked, (row) => `${row.x}:${row.verdict}`))}`,
      `  verdict by position: ${listed(countBy(walked, (row) => `${row.position}:${row.verdict}`))}`,
      `  differs, the first differing step's code: ${listed(
        countBy(
          walked.filter((row) => row.verdict === 'differs'),
          (row) => row.differsCodes?.[0]
        )
      )}`,
      `  differs, every differing step's code: ${listed(
        countBy(
          walked.flatMap((row) => row.differsCodes ?? []),
          (code) => code
        )
      )}`,
      `  broken, by code: ${listed(
        countBy(
          walked.filter((row) => row.verdict === 'broken'),
          (row) => row.brokenCode
        )
      )}`,
      `  off-path changes: ${walked.filter((row) => row.report.offPathBroken > 0 || row.report.offPathDiffers > 0).length}; stops at an import: ${walked.filter((row) => row.report.stops).length}`,
      `  X's line stored through R's paper by the builder ${walked.filter((row) => !row.overridden).length}, moved onto it ${walked.filter((row) => row.overridden).length}; swapped ${walked.filter((row) => row.swapped).length}; seed scope ${listed(countBy(walked, (row) => row.scope))}`,
      `  path steps: ${pathNodes.length}: ${listed(countBy(pathNodes, (row) => row.outcome))}`,
      `  path steps, same by: ${listed(
        countBy(
          pathNodes.filter((row) => row.outcome === 'same'),
          (row) => row.by
        )
      )}`,
      `  path steps, outcome x commutation: ${listed(countBy(pathNodes, (row) => `${row.outcome}/${row.commute}`))}`,
      `  tip commutation: ${listed(countBy(walked, (row) => row.tip))}`,
      `  clean with the tip not commuting: ${walked.filter((row) => row.verdict === 'clean' && row.tip !== 'commutes').length}`,
      `  path steps where X cannot be folded as it was (commutation not asked): ${counted(
        pathNodes.filter((row) => row.commute?.startsWith('invalid_')),
        (row) => row.commute
      )}`,
      `  inserts where X, asked, never differs or is refused: ${walked.filter((row) => !row.parted).length}, of which the walk calls ${listed(
        countBy(
          walked.filter((row) => !row.parted),
          (row) => row.verdict
        )
      )}`,
      `  the first path step X differs or is refused at, as the walk judged it: ${listed(
        countBy(
          walked.filter((row) => row.parted),
          (row) =>
            `${row.parted.outcome}${row.parted.code ? `:${row.parted.code}` : row.parted.by ? `:${row.parted.by}` : ''}`
        )
      )}`,
      `  ... and its commutation: ${listed(
        countBy(
          walked.filter((row) => row.parted),
          (row) => row.parted.commute
        )
      )}`,
      ...judgedLines(pathNodes),
      `  off-path steps: ${theseNodes.length - pathNodes.length}: ${listed(
        countBy(
          theseNodes.filter((row) => row.j === null),
          (row) => row.outcome
        )
      )}`,
      `  re-seats on path steps: moved ${pathNodes.filter((row) => (row.reseat?.moved ?? 0) > 0).length}, cut ${pathNodes.filter((row) => (row.reseat?.cut ?? 0) > 0).length}, refined ${pathNodes.filter((row) => (row.reseat?.refined ?? 0) > 0).length}, left ${pathNodes.filter((row) => (row.reseat?.left ?? 0) > 0).length}, reopened ${pathNodes.filter((row) => (row.reseat?.reopened ?? 0) > 0).length}`
    );
    if (family === 'interacting') {
      const firsts = theseNodes.filter((row) => row.first);
      lines.push(
        `  the first interacting step: ${listed(countBy(firsts, (row) => `${row.outcome}${row.code ? `:${row.code}` : row.by ? `:${row.by}` : ''}`))}`,
        `  inserts whose path steps are all the same (candidate false "same"): ${walked.filter((row) => row.verdict === 'clean').length}`
      );
    }
  }
  const folded = nodes.filter((row) => row.outcome !== 'inherited');
  const mismatches = inserts.flatMap((row) => row.mismatches ?? []);
  const balances = inserts.map(stateBalance);
  lines.push(
    ``,
    `ms per step, inherited left out, by face count:`,
    ...FACE_BUCKETS.map(({ label, below }, k) => {
      const floor = k === 0 ? 0 : FACE_BUCKETS[k - 1].below;
      const inBucket = folded.filter(
        (row) => row.faces !== undefined && row.faces >= floor && row.faces < below
      );
      return `  ${label}: ${spread(inBucket.map((row) => row.ms))}`;
    }),
    `ms per insert, the walk: ${spread(inserts.filter((row) => row.status === 'walked').map((row) => row.ms))}`,
    `ms per insert, the commutation check: ${spread(inserts.filter((row) => row.status === 'walked').map((row) => row.commuteMs))}`,
    `leaks: ${balances.filter(({ held }) => held > 0).length} inserts held ${balances.reduce((s, { held }) => s + held, 0)} states; ${balances.filter(({ released }) => released > 0).length} released ${balances.reduce((s, { released }) => s + released, 0)} they did not land`,
    `mismatches: ${mismatches.length} in ${inserts.filter((row) => (row.mismatches?.length ?? 0) > 0).length} inserts; by what ${listed(countBy(mismatches, (m) => m.what))}; by op ${listed(countBy(mismatches, (m) => m.op))}`,
    `time: ${seconds.toFixed(0)} s wall, ${jobs} jobs`
  );
  return lines;
}

function positiveInteger(name, value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} takes a whole number from 1`);
  return n;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      jobs: { type: 'string' },
      only: { type: 'string' },
      sample: { type: 'string' },
      case: { type: 'string' },
      verbose: { type: 'boolean' },
    },
  });
  if (!values.out) throw new Error('Name the output folder: --out <dir>');
  if (positionals.length === 0) throw new Error('Name the folders or .osf files to read');
  if (!existsSync(path.join(REPO, WASM, 'oristudio_fold_wasm_bg.wasm')))
    throw new Error('No built Fold wasm');
  // The corpus script's file listing, imported on the main thread only: in a
  // worker its module would start its own worker loop.
  const { inventory, chosenFiles } = await import('./fold-insert-corpus.mjs');
  const sample = values.sample === undefined ? 1 : positiveInteger('--sample', values.sample);
  const found = positionals.flatMap((input) => inventory(input));
  const files = chosenFiles(found, { only: values.only, sample });
  const wanted =
    values.jobs === undefined
      ? Math.max(1, os.availableParallelism() - 2)
      : positiveInteger('--jobs', values.jobs);
  const jobs = Math.min(wanted, Math.max(1, files.length));
  const options = values.case ? JSON.parse(values.case) : {};

  const out = path.resolve(values.out);
  mkdirSync(out, { recursive: true });
  const bundle = path.join(out, 'fold-insert-real-folds-app.mjs');
  const { build } = await import('esbuild');
  await build({
    stdin: { contents: ENTRY, resolveDir: REPO, loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'error',
  });
  const wasmDir = path.join(out, 'oristudio-fold-wasm');
  cpSync(path.join(REPO, WASM), wasmDir, { recursive: true });
  const rowsFile = path.join(out, 'rows.jsonl');
  await writeFile(rowsFile, '');

  const started = performance.now();
  const rows = await runFiles(files, { bundle, wasmDir, options, jobs, rowsFile, started });
  if (values.verbose)
    for (const row of rows)
      if (row.kind !== 'candidate' || row.family === null) console.log(JSON.stringify(row));
  const lines = summaryLines(rows, {
    files: files.length,
    found: found.length,
    seconds: (performance.now() - started) / 1000,
    jobs,
  });
  for (const line of lines) console.log(line);
  await writeFile(path.join(out, 'summary.txt'), lines.join('\n') + '\n');
}

if (!isMainThread) await runWorker(workerData);
else if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  await main();
