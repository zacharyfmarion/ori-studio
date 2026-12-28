// Run `captures.mjs` on two labels' builds, interleaved (base, after, base,
// after, ...), each run a fresh process started only once the 1-minute load
// average is under --max-load; the load before and after each run is recorded
// beside it. Prints each phase's median per side, with every run and the loads.
//
//   node scripts/perf-3d/diagram/series.mjs --base <label> --after <label> --osf <model.osf>
//     [--runs 3] [--rests 3] [--max-load 4] [--wait-max-min 120] [--out <dir>]
//
// Writes each run and `summary.json` to `artifacts/perf/<after>/diagram-series/<model>/`
// unless `--out` says where.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { modelName, options, perfDir, stats } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opt = options();
const base = opt.get('base');
const after = opt.get('after');
const osf = opt.get('osf');
if (!base || !after || !osf || [base, after, osf].includes(true)) {
  throw new Error(
    'usage: node series.mjs --base <label> --after <label> --osf <model> [--runs 3] [--rests 3] [--max-load 4] [--out <dir>]'
  );
}
const runs = Number(opt.get('runs', 3));
const rests = String(opt.get('rests', 3));
const maxLoad = Number(opt.get('max-load', 4));
const waitMaxMs = Number(opt.get('wait-max-min', 120)) * 60_000;
const outDir = resolve(opt.get('out') ?? perfDir(after, 'diagram-series', modelName(osf)));
const sides = [
  ['base', base],
  ['after', after],
];
mkdirSync(outDir, { recursive: true });

const one = () => Math.round(loadavg()[0] * 100) / 100;
async function quiet() {
  const started = Date.now();
  while (one() >= maxLoad) {
    if (Date.now() - started > waitMaxMs)
      throw new Error(`load stayed at or above ${maxLoad} for ${waitMaxMs / 60_000} min`);
    await new Promise((done) => setTimeout(done, 10_000));
  }
  return one();
}

const results = { base: [], after: [] };
const log = [];
for (let run = 1; run <= runs; run += 1) {
  for (const [side, label] of sides) {
    const loadBefore = await quiet();
    const file = join(outDir, `${side}.${run}.json`);
    const child = spawnSync(
      process.execPath,
      [
        join(here, 'captures.mjs'),
        '--label',
        label,
        '--osf',
        resolve(osf),
        '--out',
        file,
        '--rests',
        rests,
      ],
      { encoding: 'utf8' }
    );
    if (child.status !== 0) throw new Error(`${side} run ${run}: ${child.stderr.slice(-400)}`);
    const entry = { side, label, run, loadBefore, loadAfter: one() };
    log.push(entry);
    console.log(JSON.stringify(entry));
    results[side].push(JSON.parse(readFileSync(file, 'utf8')));
  }
}

const counted = (phase) => ({
  scenes: phase.scenes,
  stepActions: phase.stepActions,
  summaries: phase.summaries,
  solves: phase.solves,
  solveOutcomes: phase.solveOutcomes,
  reports: phase.reports.length,
});
const names = results.base[0].phases.map((phase) => phase.name);
const summary = names.map((name) => {
  const of = (side, field) =>
    stats(
      results[side].map(
        (result) => result.phases.find((phase) => phase.name === name)?.[field] ?? NaN
      )
    );
  const first = (side) => results[side][0].phases.find((phase) => phase.name === name);
  return {
    name,
    base: of('base', 'ms'),
    after: of('after', 'ms'),
    baseCounts: first('base') ? counted(first('base')) : null,
    afterCounts: first('after') ? counted(first('after')) : null,
    baseSceneMs: of('base', 'sceneMs').median,
    baseSolveMs: of('base', 'solveMs').median,
    afterSceneMs: of('after', 'sceneMs').median,
    afterSolveMs: of('after', 'solveMs').median,
    meshTypedBytes: first('after')?.meshTypedBytes ?? first('base')?.meshTypedBytes ?? null,
  };
});
writeFileSync(
  join(outDir, 'summary.json'),
  JSON.stringify({ base, after, runs, maxLoad, log, summary }, null, 1) + '\n'
);
for (const row of summary) {
  console.log(
    `${row.name.padEnd(28)} base ${String(row.base.median).padStart(8)} ms [${row.base.runs.join(', ')}]  after ${String(row.after.median).padStart(8)} ms [${row.after.runs.join(', ')}]`
  );
}
console.log(
  `loads: ${log.map((entry) => `${entry.side}${entry.run}:${entry.loadBefore}->${entry.loadAfter}`).join(' ')}`
);
