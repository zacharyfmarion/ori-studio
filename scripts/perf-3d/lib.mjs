// Shared by the 3D performance bench (`scripts/perf-3d/`): arguments, timing,
// statistics, the machine and its load, the measured checkout and its orbit
// convention, the model. The 12 fixed cameras are in cameras.mjs.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus, loadavg, release, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { orbitConventionOf } from './cameras.mjs';

/** The repository this bench lives in: its `artifacts/perf/` holds every output. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** `--name value` and bare `--flag` arguments; the rest in order. */
export function options(argv = process.argv.slice(2)) {
  const named = new Map();
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) named.set(argv[i].slice(2), true);
      else named.set(argv[i].slice(2), argv[++i]);
    } else rest.push(argv[i]);
  }
  return {
    get: (name, fallback = null) => (named.has(name) ? named.get(name) : fallback),
    has: (name) => named.has(name),
    rest,
  };
}

export const now = () => performance.now();
const round2 = (x) => Math.round(x * 100) / 100;

/** The value at fraction `p` of a sorted list (nearest rank). */
export function percentile(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

/** Median, p95, min, max and every run of a list of numbers. */
export function stats(runs) {
  const values = runs.filter((x) => typeof x === 'number' && Number.isFinite(x));
  if (!values.length) return { n: 0, median: null, p95: null, min: null, max: null, runs: [] };
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return {
    n: values.length,
    median: round2(median),
    p95: round2(percentile(sorted, 0.95)),
    min: round2(sorted[0]),
    max: round2(sorted.at(-1)),
    runs: values.map(round2),
  };
}

/**
 * Whether two sides' runs are within noise of each other, by the bench's
 * coarse rule: their ranges across runs, [min, max], overlap ('within'), or
 * one side's every run lies past the other's ('beyond'). With three runs a
 * side it is a generous rule: 'beyond' says no run of one side came near the
 * other. Null when a side has no value.
 */
export function noise(base, after) {
  const a = stats(base);
  const b = stats(after);
  if (!a.n || !b.n) return null;
  return a.min <= b.max && b.min <= a.max ? 'within' : 'beyond';
}

/**
 * Run `f` `reps` times (after `warm` untimed runs), each with a fresh input
 * from `setup` when given. A run longer than `stopAfterMs` ends the
 * repetitions there (`truncated`), so one pathological run cannot hold the
 * bench for hours.
 */
export function timed(f, { reps = 5, warm = 0, setup = null, stopAfterMs = Infinity } = {}) {
  let value;
  for (let i = 0; i < warm; i++) value = f(setup ? setup() : undefined);
  const runs = [];
  let truncated = false;
  for (let i = 0; i < reps; i++) {
    const input = setup ? setup() : undefined;
    const start = now();
    value = f(input);
    runs.push(now() - start);
    if (runs.at(-1) > stopAfterMs && i < reps - 1) {
      truncated = true;
      break;
    }
  }
  return { ...stats(runs), ...(truncated ? { truncated } : {}), value };
}

export function machine() {
  const cpu = cpus();
  return {
    cpu: cpu[0]?.model ?? 'unknown',
    cores: cpu.length,
    memoryGB: Math.round(totalmem() / 2 ** 30),
    node: process.version,
    platform: `${process.platform} ${release()}`,
  };
}

/** The 1, 5 and 15 minute load averages, as `uptime` prints them. */
export const load = () => loadavg().map((x) => Math.round(x * 100) / 100);

/** Milliseconds for a table: two decimals under 10, one under 100, none above (a difference may be negative). */
export const fmt = (ms) =>
  ms === undefined || ms === null
    ? '-'
    : Math.abs(ms) < 10
      ? ms.toFixed(2)
      : Math.abs(ms) < 100
        ? ms.toFixed(1)
        : ms.toFixed(0);

function git(repo, ...args) {
  try {
    return execFileSync('git', ['-C', repo, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);

/**
 * What a checkout's app is made of: its HEAD, whether the app's sources differ
 * from it, the git trees of the app, its packages and the engine crates (equal
 * trees mean equal app code, whatever the commits on top), and every built
 * wasm under `apps/web/src/generated` by size, time and hash (the wasm is not
 * tracked, so the tree says nothing about it).
 */
export function checkoutInfo(repo) {
  const generated = join(repo, 'apps/web/src/generated');
  const wasm = {};
  if (existsSync(generated)) {
    for (const bridge of readdirSync(generated)) {
      const dir = join(generated, bridge);
      if (!statSync(dir).isDirectory()) continue;
      for (const name of readdirSync(dir)) {
        if (!name.endsWith('.wasm')) continue;
        const file = join(dir, name);
        wasm[bridge] = {
          file: name,
          bytes: statSync(file).size,
          mtime: statSync(file).mtime.toISOString(),
          sha256: sha256(file),
        };
      }
    }
  }
  const dirty = git(repo, 'status', '--porcelain', '--', 'apps', 'packages', 'crates');
  return {
    repo,
    head: git(repo, 'rev-parse', 'HEAD'),
    short: git(repo, 'rev-parse', '--short', 'HEAD'),
    subject: git(repo, 'log', '-1', '--format=%s'),
    mergeBaseMain: git(repo, 'merge-base', 'HEAD', 'origin/main'),
    appSourcesDirty: dirty === null ? null : dirty.split('\n').filter(Boolean).length,
    trees: {
      app: git(repo, 'rev-parse', 'HEAD:apps/web'),
      packages: git(repo, 'rev-parse', 'HEAD:packages'),
      crates: git(repo, 'rev-parse', 'HEAD:crates'),
    },
    wasm,
  };
}

/**
 * What a checkout's Fold orbit angles mean (`cameras.mjs`): 'facing' where
 * its `foldPlacedCamera.ts` has `FACING`, 'table' where it has `FACE_ON`, or
 * where its `paper3d/roomCamera.ts` does. `FACE_ON` moved there with the
 * room's helpers Pose's 3D view shares (`implementation-plans/pose-floor-rotation.md`,
 * section 3), so both files are read: a checkout from before the move and
 * one after it each name it once. The bench's 12 cameras are rotations, and
 * `cameraAngles` of this is how that checkout is set to them.
 */
export function orbitConvention(repo) {
  const file = join(repo, 'apps/web/src/fold/canvas/placed/foldPlacedCamera.ts');
  if (!existsSync(file)) throw new Error(`no ${file}: is ${repo} a checkout of this repository?`);
  const room = join(repo, 'apps/web/src/paper3d/roomCamera.ts');
  const sources = existsSync(room) ? [file, room] : [file];
  return orbitConventionOf(sources.map((path) => readFileSync(path, 'utf8')).join('\n'));
}

/**
 * The orbit convention a Node bench build recorded (setup.mjs, `build.json`).
 * A build from before the record is made again rather than guessed at: its
 * angles would draw other cameras in the other convention.
 */
export function buildConvention(build) {
  if (build.orbitConvention === 'table' || build.orbitConvention === 'facing')
    return build.orbitConvention;
  throw new Error(
    `the build for ${build.label} records no orbit convention: run setup.mjs for it again`
  );
}

/**
 * Playwright's Chromium or WebKit as every browser run of the bench launches
 * it: Chromium headless with hardware WebGL (`--enable-gpu
 * --ignore-gpu-blocklist --use-angle=metal`, as `scripts/large-osf-perf.mjs`
 * launches it; without them the canvas draws through SwiftShader and the
 * numbers stop resembling a user's), WebKit headless (WebGL2 and workers work
 * headless on macOS). `headed` shows the window.
 */
export async function launchBrowser(engine, { headed = false } = {}) {
  const { chromium, webkit } = createRequire(join(REPO_ROOT, 'package.json'))('playwright');
  if (engine === 'webkit') return webkit.launch({ headless: !headed });
  if (engine !== 'chromium') throw new Error('--engine is chromium or webkit');
  return chromium.launch({
    headless: !headed,
    ignoreDefaultArgs: ['--hide-scrollbars'],
    args:
      process.platform === 'darwin'
        ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal']
        : ['--enable-gpu', '--ignore-gpu-blocklist'],
  });
}

/** Where a label's results go: `<repo>/artifacts/perf/<label>/...` (ignored by git). */
export function perfDir(label, ...parts) {
  return join(REPO_ROOT, 'artifacts', 'perf', label, ...parts);
}

/**
 * The model, read-only, as it is on disk: its text, which the browser driver
 * drops into the app, and the text parsed. Nothing is written back.
 */
export function readModel(path) {
  const file = resolve(path);
  const text = readFileSync(file, 'utf8');
  return { file, bytes: statSync(file).size, text, doc: JSON.parse(text) };
}
