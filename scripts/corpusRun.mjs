/**
 * A run of the app's code over a corpus of `.osf` files, for the scripts that
 * ask one thing about every step in it (`fold-motion-corpus.mjs`,
 * `recognise-corpus.mjs`): their options, the files, threads that take them one
 * by one, the rows and the summary they write, and what changed since the rows
 * of an earlier run. What to ask, what a row holds and what of it to count are
 * the scripts' own.
 *
 * `fold-insert-corpus.mjs` has a run of its own: it is long, so it tells how far
 * it is, writes its rows as they come, and gets over a thread that dies.
 */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const GENERATED = 'apps/web/src/generated';

/** The folder of a wasm bridge, by the name of its module. */
const folderOf = (bridge) => bridge.replaceAll('_', '-');

/**
 * Runs `script`, given by its `import.meta.url`, when that is the command that
 * was started; a test that imports it runs nothing. Its threads run it too.
 *
 * - `entry`: TypeScript that exports the app modules it calls.
 * - `wasm`: the bridges those call, by their modules, as `oristudio_fold_wasm`.
 * - `readFile(text, { app, file, rows, tried })`: adds the rows of one file, on
 *   a thread. `app` has what `entry` exports, and each bridge by its name;
 *   `file` is the file's name; and `tried(where, work)` makes a row of whatever
 *   `work` throws, `where` with an `error`.
 * - `sortKey(row)`: what the rows are sorted by.
 * - `summaryLines(rows)`, and for `--before` `changedRows(before, rows)` and
 *   `changeLines(changes)`: what it prints.
 */
export async function runCorpus(script, run) {
  if (!isMainThread) await readFiles(workerData, run);
  else if (process.argv[1] && script === pathToFileURL(path.resolve(process.argv[1])).href)
    await main(fileURLToPath(script), run);
}

// ---------------------------------------------------------------------------
// One thread: files off a shared counter, a wasm of its own

async function readFiles({ files, next, out, bundle }, { wasm, readFile }) {
  const app = await import(pathToFileURL(bundle).href);
  for (const bridge of wasm)
    app[bridge].initSync({
      module: readFileSync(path.join(out, folderOf(bridge), `${bridge}_bg.wasm`)),
    });
  for (;;) {
    const file = files[Atomics.add(next, 0, 1)];
    if (!file) return;
    const rows = [];
    const tried = async (where, work) => {
      try {
        await work();
      } catch (error) {
        rows.push({ ...where, error: String(error?.message ?? error).replace(/\d+/g, '#') });
      }
    };
    await tried({ file: file.name }, () =>
      readFile(readFileSync(file.path, 'utf8'), { app, file: file.name, rows, tried })
    );
    parentPort.postMessage(rows);
  }
}

// ---------------------------------------------------------------------------
// The run, on the main thread

async function main(script, { entry, wasm, sortKey, summaryLines, changedRows, changeLines }) {
  const name = path.basename(script, '-corpus.mjs');
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', default: path.join(REPO, 'artifacts', `${name}-corpus`) },
      before: { type: 'string' },
      jobs: { type: 'string', default: String(Math.max(1, os.availableParallelism() - 2)) },
      only: { type: 'string' },
      sample: { type: 'string', default: '1' },
    },
  });
  if (positionals.length === 0) throw new Error('Name the folders or .osf files to read.');
  // Read before anything is written: it may be the last run's, in the same folder.
  const before = values.before && rowsIn(values.before);
  // Not at the top: imported on a thread, that script would start a run of its own.
  const { chosenFiles, inventory } = await import('./fold-insert-corpus.mjs');
  const found = positionals.flatMap((input) => inventory(input));
  const files = chosenFiles(found, { only: values.only, sample: Number(values.sample) });

  const out = path.resolve(values.out);
  const bundle = path.join(out, `${name}-app.mjs`);
  mkdirSync(out, { recursive: true });
  // Copied aside, so a rebuild during the run changes nothing.
  for (const folder of wasm.map(folderOf))
    cpSync(path.join(REPO, GENERATED, folder), path.join(out, folder), { recursive: true });
  await bundleApp(entry, wasm, bundle);

  const started = performance.now();
  const rows = [];
  const next = new Int32Array(new SharedArrayBuffer(4));
  const thread = () =>
    new Promise((resolve, reject) => {
      const worker = new Worker(script, { workerData: { files, next, out, bundle } });
      worker.on('message', (read) => rows.push(...read));
      worker.on('error', reject);
      worker.on('exit', resolve);
    });
  const jobs = Math.min(Number(values.jobs), files.length);
  await Promise.all(Array.from({ length: jobs }, thread));
  rows.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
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

/** The app modules of `entry` and the bridges they call, as one module. */
async function bundleApp(entry, wasm, outfile) {
  const { build } = await import('esbuild');
  const bridges = wasm.map(
    (bridge) => `export * as ${bridge} from './${GENERATED}/${folderOf(bridge)}/${bridge}';`
  );
  await build({
    stdin: { contents: [entry, ...bridges].join('\n'), resolveDir: REPO, loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile,
    logLevel: 'error',
    // As in a build that ships.
    define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
    // For packages that `require` Node's own modules, as an ES module cannot.
    banner: {
      js: "import { createRequire as requireFrom } from 'node:module'; const require = requireFrom(import.meta.url);",
    },
  });
}

const rowsIn = (file) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const writeRows = (file, rows) =>
  writeFileSync(file, rows.map((row) => JSON.stringify(row) + '\n').join(''));

// ---------------------------------------------------------------------------
// What the summaries are made of: counts only, from the rows (pure, and tested
// with the scripts)

/** The rows both runs have whose answers differ, each with the first run's answer as `before`. */
export function changesBetween(before, after, { keyOf, answerOf }) {
  const said = new Map(before.map((row) => [keyOf(row), answerOf(row)]));
  return after
    .filter((row) => said.has(keyOf(row)))
    .map((row) => ({ ...row, before: said.get(keyOf(row)) }))
    .filter((row) => !isDeepStrictEqual(row.before, answerOf(row)));
}

/** A line for each kind of item, with what `textOf` says of those. */
export const linesBy = (items, kindOf, textOf) =>
  [...groups(items, kindOf)].map(([kind, of]) => `  ${kind.padEnd(16)} ${textOf(of)}`);

/** How many items there are of each kind: `crossing 2, moves 9`. */
export const counts = (items, kindOf) =>
  [...groups(items, kindOf)].map(([kind, of]) => `${kind} ${of.length}`).join(', ');

/** How many of some do a thing: `9 of 11 that fold paper move (81.8%)`. */
export const share = (part, whole, what) =>
  `${part} of ${whole} ${what} (${whole ? ((100 * part) / whole).toFixed(1) : '0'}%)`;

/** What `valueOf` comes to for each kind of item, all of them together. */
export const totals = (items, kindOf, valueOf) =>
  [...groups(items, kindOf).values()].map((of) => of.reduce((sum, item) => sum + valueOf(item), 0));

/** How some values lie: `p50 0.4, p90 2.0, p99 8.8, max 11.7`. */
export function spread(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (part) => (sorted[Math.ceil(part * sorted.length) - 1] ?? 0).toFixed(1);
  return `p50 ${at(0.5)}, p90 ${at(0.9)}, p99 ${at(0.99)}, max ${at(1)}`;
}

/** Items by what `kindOf` makes of them, in its order. */
function groups(items, kindOf) {
  const all = new Map();
  for (const item of items) all.set(kindOf(item), [...(all.get(kindOf(item)) ?? []), item]);
  return new Map([...all].sort(([a], [b]) => a.localeCompare(b)));
}
