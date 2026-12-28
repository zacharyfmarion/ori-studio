// Shared by the Diagram capture bench (`scripts/perf-3d/diagram/`): arguments,
// statistics, the machine and its load, where outputs go, and the model, read
// only. The same helpers as the 3D bench's `scripts/perf-3d/lib.mjs`, which
// landed on its own branch beside this one: fold these into it once both have.
import { readFileSync, statSync } from 'node:fs';
import { cpus, loadavg, release, totalmem } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

/** The repository this bench lives in: its `artifacts/perf/` (ignored by git) holds every output. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Where a label's results go: `<repo>/artifacts/perf/<label>/...`. */
export function perfDir(label, ...parts) {
  return join(REPO_ROOT, 'artifacts', 'perf', label, ...parts);
}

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
  return { get: (name, fallback = null) => (named.has(name) ? named.get(name) : fallback), rest };
}

export const now = () => performance.now();

/** Median, min, max and every run of a list of milliseconds. */
export function stats(runs) {
  const values = runs.filter((x) => typeof x === 'number' && Number.isFinite(x));
  if (!values.length) return { median: null, min: null, max: null, runs: [] };
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const round = (x) => Math.round(x * 100) / 100;
  return {
    median: round(median),
    min: round(sorted[0]),
    max: round(sorted.at(-1)),
    runs: values.map(round),
  };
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

/** A model's name in output paths: its file name without the extension. */
export const modelName = (path) => basename(path).replace(/\.osf$/, '');

/** The model, read-only: parsed as it is on disk. Nothing is written back. */
export function readModel(path) {
  const file = resolve(path);
  return { file, bytes: statSync(file).size, doc: JSON.parse(readFileSync(file, 'utf8')) };
}
