// The Diagram's capture of a Fold step's 3D state, end to end, on a bench build
// (`setup.mjs`), in Node: the Fold session replays the model over the real
// fold wasm in-process, then the import of the last step's state ("after")
// runs as the app runs it — the From Fold… card's capture, then Add's — then
// Pose opens it (the read and the skins mesh it draws), its view rests at
// --rests cameras (one capture each), and Spread Layers asks a spread twice.
// Each phase's wall time is measured, with what it asked of the engine
// (scenes, step actions, summaries), the spread solves it ran, and the Sentry
// reports it made.
//
//   node scripts/perf-3d/diagram/captures.mjs --label <name> --osf <model.osf>
//     [--out <file.json>] [--rests 3] [--scenes [<dir>]] [--all-steps]
//
// Writes `artifacts/perf/<label>/diagram/<model>.json` unless `--out` says
// where. `--scenes` writes each capture's stored scene (JSON), by default to
// `artifacts/perf/<label>/diagram/<model>-scenes/`, for a byte comparison of
// two builds (`compare.mjs`). `--all-steps` also captures every step of the
// path to the last, before and after, as a pull does, and a 3D one at an
// orbit too. Outputs drawn from a private model stay under `artifacts/`.
//
// Workers are stood in for in-process: the spread solve runs on this thread,
// its time counted apart (`solveMs`), and answers as the tree's own workers
// do — through its `answerSolve`, with the settings `spread.worker.ts` and
// `spatial.worker.ts` give it, or, for a tree without one, every failure
// `unavailable`. A spread's vector picture is drawn here too
// (`spatialCaptureMs`); its raster picture, which needs a GPU canvas, fails as
// a spread that could not be drawn, on both sides alike. The model is
// read-only, and read as it is on disk (`readModel`).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { load, machine, modelName, now, options, perfDir, readModel } from './lib.mjs';

const opt = options();
const label = opt.get('label');
const osf = opt.get('osf');
if (!label || label === true || !osf || osf === true) {
  throw new Error(
    'usage: node captures.mjs --label <name> --osf <model> [--out <file.json>] [--rests 3] [--scenes [<dir>]] [--all-steps]'
  );
}
const name = modelName(osf);
const buildDir = perfDir(label, 'diagram-build');
const outFile = resolve(opt.get('out') ?? perfDir(label, 'diagram', `${name}.json`));
const rests = Number(opt.get('rests', 3));
const scenesOpt = opt.get('scenes');
const scenesDir =
  scenesOpt === null
    ? null
    : scenesOpt === true
      ? perfDir(label, 'diagram', `${name}-scenes`)
      : resolve(scenesOpt);
const allSteps = opt.get('all-steps', false) !== false;
const loadStart = load();
const build = JSON.parse(readFileSync(join(buildDir, 'build.json'), 'utf8'));

const app = await import(pathToFileURL(join(buildDir, 'app.mjs')).href);
const foldWasm = await import(
  pathToFileURL(join(buildDir, 'fold-wasm', 'oristudio_fold_wasm.js')).href
);
foldWasm.initSync({
  module: readFileSync(join(buildDir, 'fold-wasm', 'oristudio_fold_wasm_bg.wasm')),
});
const spreadWasm = await import(
  pathToFileURL(join(buildDir, 'spread-wasm', 'oristudio_layer_spread_wasm.js')).href
);
spreadWasm.initSync({
  module: readFileSync(join(buildDir, 'spread-wasm', 'oristudio_layer_spread_wasm_bg.wasm')),
});

// What every phase is charged with.
const counts = {
  scenes: 0,
  sceneMs: 0,
  stepActions: 0,
  summaries: 0,
  solves: 0,
  solveMs: 0,
  captures: 0,
  captureMs: 0,
  solveOutcomes: [],
  reports: [],
};
const snapshot = () => ({
  ...counts,
  solveOutcomes: [...counts.solveOutcomes],
  reports: [...counts.reports],
});

// Each worker's solver, as its worker file sets it up.
const solvers = {
  flat: {
    ready: Promise.resolve(),
    solve: (input) => spreadWasm.solve_layer_spread(input),
    valid: app.validSolution,
    failedCheck: 'unavailable',
    failedCheckMessage: 'Invalid layer spread result',
  },
  spatial: {
    ready: Promise.resolve(),
    solve: (input) => spreadWasm.solve_spatial_spread(input),
    valid: app.validSpatialSolution,
    failedCheck: 'refused',
    failedCheckMessage: 'Invalid spatial spread result',
  },
};

/** The worker's answer, as the tree's workers give it. */
async function answer(kind, request) {
  if (build.answerSolve) return app.answerSolve(request, solvers[kind]);
  const solver = solvers[kind];
  try {
    const solution = solver.solve(request.input);
    if (!solver.valid(solution, request.input)) throw new Error(solver.failedCheckMessage);
    return { generation: request.generation, kind: 'ready', solution };
  } catch (error) {
    return {
      generation: request.generation,
      kind: 'unavailable',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * The spatial capture worker's answer (`spatialCapture.worker.ts`), to a copy
 * of the request as a worker gets one: its vector picture, or `budget` past
 * the picture's budget. Its raster picture needs a GPU canvas, which Node has
 * none of: an `error`, which the app answers as a failed spread.
 */
function captureAnswer(request) {
  const { mesh, camera, style, raster } = structuredClone(request);
  if (raster) return { kind: 'error', message: 'bench: no raster capture in Node' };
  try {
    return { kind: 'scene', scene: app.spatialPaperScene(mesh, camera, style) };
  } catch (error) {
    return {
      kind: error instanceof app.SpreadComplexityError ? 'budget' : 'error',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

// The spread and spatial capture workers, in-process.
globalThis.Worker = class BenchWorker {
  constructor(url) {
    const href = String(url);
    this.kind = href.includes('spatialCapture.worker')
      ? 'capture'
      : href.includes('spatial.worker')
        ? 'spatial'
        : href.includes('spread.worker')
          ? 'flat'
          : null;
    if (!this.kind) throw new Error(`bench: no stand-in for the worker ${href}`);
    this.onmessage = null;
    this.onerror = null;
  }
  postMessage(request) {
    if (this.kind === 'capture') {
      setTimeout(() => {
        const started = now();
        const data = captureAnswer(request);
        counts.captures += 1;
        counts.captureMs += now() - started;
        this.onmessage?.({ data });
      });
      return;
    }
    setTimeout(async () => {
      const started = now();
      const data = await answer(this.kind, request);
      counts.solves += 1;
      counts.solveMs += now() - started;
      counts.solveOutcomes.push(`${this.kind}:${data.kind}`);
      this.onmessage?.({ data });
    });
  }
  terminate() {}
};

// Sentry, counted.
app.setMonitoringEnabled(true);
app.setMonitoringClient({
  init() {},
  captureException(error, hint) {
    counts.reports.push({
      surface: hint?.captureContext?.tags?.surface ?? null,
      message: String(error?.message ?? error).slice(0, 100),
    });
    return 'bench';
  },
  setUser() {},
  getCurrentScope: () => ({ clearBreadcrumbs() {} }),
});

// i18next's `t`, English defaults only: an "after" picture has no words.
const t = (key, fallback) =>
  typeof fallback === 'string' ? fallback : (fallback?.defaultValue ?? key);

// The model, as the app reads it.
const model = readModel(osf);
const [held] = app.readFoldSequences(model.doc.workspace.foldSequences);
const document = held.document;
const ids = document.steps.map((step) => step.id);
const last = ids.at(-1);

const runtime = app.inProcessFoldRuntime(() => {
  const calls = app.createFoldEngineCalls(new foldWasm.FoldEngine());
  return {
    ...calls,
    scene: (state) => {
      const started = now();
      const scene = calls.scene(state);
      counts.scenes += 1;
      counts.sceneMs += now() - started;
      return scene;
    },
    stepAction: (state) => {
      counts.stepActions += 1;
      return calls.stepAction(state);
    },
    summary: (state) => {
      counts.summaries += 1;
      return calls.summary(state);
    },
  };
}, foldWasm.fold_engine_version());
const source = app.memoryFoldDocument({
  held: { document, readOnlyRaw: null },
  reader: app.withFoldCursor(app.initialFoldReaderState(document.id), document, last),
});
const session = app.createFoldSession({ document: source, runtime });
const replayStarted = now();
session.retain();
for (;;) {
  const node = app.selectFoldNode(session.store.getState(), last);
  if (node?.state) break;
  if (node?.status === 'broken' || node?.status === 'locked')
    throw new Error(`the last step is ${node.status}`);
  if (now() - replayStarted > 600_000) throw new Error('replay timeout');
  await new Promise((done) => setTimeout(done, 5));
}
const replayMs = now() - replayStarted;

const phases = [];
const scenes = {};
const keep = (key, captured) => {
  if (captured?.kind !== 'picture' || captured.picture.kind !== 'scene') return null;
  const json = captured.picture.sceneJson;
  scenes[key] = {
    chars: json.length,
    sha256: createHash('sha256').update(json).digest('hex'),
    key: captured.picture.key,
  };
  if (scenesDir) writeFileSync(join(scenesDir, `${key}.json`), json);
  return scenes[key];
};
async function phase(title, run) {
  const before = snapshot();
  const started = now();
  const value = await run();
  const ms = now() - started;
  const after = snapshot();
  phases.push({
    name: title,
    ms: Math.round(ms * 10) / 10,
    scenes: after.scenes - before.scenes,
    sceneMs: Math.round((after.sceneMs - before.sceneMs) * 10) / 10,
    stepActions: after.stepActions - before.stepActions,
    summaries: after.summaries - before.summaries,
    solves: after.solves - before.solves,
    solveMs: Math.round((after.solveMs - before.solveMs) * 10) / 10,
    spatialCaptures: after.captures - before.captures,
    spatialCaptureMs: Math.round((after.captureMs - before.captureMs) * 10) / 10,
    solveOutcomes: after.solveOutcomes.slice(before.solveOutcomes.length),
    reports: after.reports.slice(before.reports.length).map((report) => report.surface),
  });
  return value;
}
if (scenesDir) mkdirSync(scenesDir, { recursive: true });
mkdirSync(dirname(outFile), { recursive: true });
const style = app.DEFAULT_DIAGRAM_STYLE;
const target = { kind: 'step', step: last, moment: 'after' };

// The import: the From Fold… card's capture, then Add's.
const card = await phase('import: card (From Fold…)', () =>
  app.captureFoldTarget(
    session,
    document.id,
    target,
    app.foldPullRender(document, document.id, target),
    { t, style }
  )
);
if (card.status === 'captured') keep('card', card.captured);
const added = await phase('import: Add', () =>
  app.pullFoldTargets(session, document.id, [target], { t, style })
);
const sent = added.sent.find((entry) => !('kind' in entry));
if (sent) keep('add', { kind: 'picture', picture: sent.picture });
const pulled = sent?.source ?? null;

if (pulled?.render.mode === 'folded-3d') {
  // Pose opens it: the read, then the skins mesh its live view draws (no spread: the import dropped it).
  const view = await phase('pose open: read', () => app.readFoldStep3dView(session, pulled, t));
  if (!view) throw new Error('pose: no view');
  const skins = await phase('pose open: skins mesh', () =>
    build.sharedMesh
      ? app.folded3dSceneMesh(view.view.model, view.view.aux)
      : app.folded3dMesh(view.view.model, view.view.aux)
  );
  // What the mesh holds in typed arrays: what a kept mesh costs while its model is kept.
  const typedBytes = (value, seen = new Set()) => {
    if (!value || typeof value !== 'object' || seen.has(value)) return 0;
    seen.add(value);
    if (ArrayBuffer.isView(value)) return value.byteLength;
    return Object.values(value).reduce((sum, child) => sum + typedBytes(child, seen), 0);
  };
  phases.at(-1).meshTypedBytes = skins?.kind === 'mesh' ? typedBytes(skins.mesh) : null;

  // The view rests at --rests cameras: one capture each, as an orbit's.
  const home = pulled.render.camera;
  for (let k = 1; k <= rests; k += 1) {
    const camera = { ...home, yaw: home.yaw + 0.35 * k, pitch: home.pitch - 0.05 * k };
    const rested = await phase(`pose rest ${k}`, () =>
      app.captureFoldStep(
        session,
        {
          sequence: document.id,
          step: last,
          moment: 'after',
          render: { ...pulled.render, camera },
        },
        { t, style }
      )
    );
    if (rested.status !== 'captured') throw new Error(`rest ${k}: ${rested.status}`);
    keep(`rest${k}`, rested.captured);
  }

  // Spread Layers, asked twice: the spatial spread at its default.
  for (let k = 1; k <= 2; k += 1) {
    const spread = await phase(`spread layers ${k}`, () =>
      app.captureFoldStep(
        session,
        {
          sequence: document.id,
          step: last,
          moment: 'after',
          render: { ...pulled.render, spread: { kind: 'spatial', version: 1, amount: 1 } },
        },
        { t, style }
      )
    );
    if (spread.status !== 'captured') throw new Error(`spread ${k}: ${spread.status}`);
    keep(`spread${k}`, spread.captured);
    phases.at(-1).render = spread.source.render.spread ? 'spread' : 'at rest';
  }
}

// Every step of the path to the last, before and after, as a pull captures it; a 3D one at an orbit as well.
const sweep = [];
if (allSteps) {
  const byId = new Map(document.steps.map((step) => [step.id, step]));
  const path = [];
  for (let at = byId.get(last); at; at = at.parent ? byId.get(at.parent) : undefined)
    path.unshift(at.id);
  for (const id of path) {
    for (const moment of ['before', 'after']) {
      const each = { kind: 'step', step: id, moment };
      const key = `step-${path.indexOf(id)}-${moment}`;
      let result;
      // Marks' ids in a fixed order, so two builds' marks compare.
      let made = 0;
      const newId = (prefix) => `${prefix}-bench-${(made += 1)}`;
      try {
        result = await app.captureFoldStep(
          session,
          {
            sequence: document.id,
            step: id,
            moment,
            render: app.foldPullRender(document, document.id, each),
          },
          { t, style, newId }
        );
      } catch (error) {
        sweep.push({ name: key, status: `threw: ${String(error?.message ?? error).slice(0, 80)}` });
        continue;
      }
      const captured = result.status === 'captured';
      sweep.push({
        name: key,
        status: result.status,
        render: captured ? result.source.render.mode : null,
        scene: captured ? (keep(key, result.captured)?.sha256 ?? result.captured.kind) : null,
        sentence: captured ? (result.source.sentence ?? null) : null,
        marks: captured
          ? createHash('sha256').update(JSON.stringify(result.marks)).digest('hex').slice(0, 16)
          : null,
      });
      if (captured && result.source.render.mode === 'folded-3d') {
        const camera = {
          ...result.source.render.camera,
          yaw: result.source.render.camera.yaw + 0.5,
        };
        const orbited = await app.captureFoldStep(
          session,
          { sequence: document.id, step: id, moment, render: { ...result.source.render, camera } },
          { t, style }
        );
        sweep.push({
          name: `${key}-orbit`,
          status: orbited.status,
          scene:
            orbited.status === 'captured'
              ? (keep(`${key}-orbit`, orbited.captured)?.sha256 ?? orbited.captured.kind)
              : null,
        });
      }
    }
  }
}
session.dispose();

const out = {
  script: 'captures.mjs',
  machine: machine(),
  loadStart,
  loadEnd: load(),
  build,
  model: { name, bytes: model.bytes },
  steps: ids.length,
  replayMs: Math.round(replayMs),
  phases,
  scenes,
  sweep,
};
writeFileSync(outFile, JSON.stringify(out, null, 1) + '\n');
for (const p of phases) {
  console.log(
    `${p.name.padEnd(28)} ${String(p.ms).padStart(8)} ms  scenes ${p.scenes} (${p.sceneMs} ms)  actions ${p.stepActions}  summaries ${p.summaries}  solves ${p.solves} (${p.solveMs} ms ${p.solveOutcomes.join(',')})  reports ${p.reports.length}`
  );
}
console.log(
  `replay ${out.replayMs} ms; load ${loadStart.join(' ')} -> ${out.loadEnd.join(' ')}; wrote ${outFile}`
);
