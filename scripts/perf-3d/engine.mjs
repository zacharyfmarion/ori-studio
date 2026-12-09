// The fold engine's work per step of a model's Fold sequences, on a bench
// build (setup.mjs). Each repetition replays every sequence on a fresh wasm
// engine through the app's own reader, replayer, port and engine calls, timing
// each step's engine call (apply + fingerprint, what replay asks), then asks
// every landed state for its summary, fingerprint and scene (cold: the
// state's first scene; warm: a second), and the structured clone of a 3D scene
// (the worker's reply). With --landmarks, every plane of every 3D state is
// asked for its landmarks, front and back, at the point the settle asks
// (`planeAsks` in `useFoldPlacedPicking.ts`).
//
//   node scripts/perf-3d/engine.mjs --label <label> --osf <model.osf> [--reps 5] [--landmarks]
//
// Writes artifacts/perf/<label>/node/<model>/engine.json, and per 3D state
// seq<S>-step<I>.{scene,report,op}.json (and .landmarks.json), which client.mjs
// reads. Counts come from the first run; timings are medians of every run.
// The model is read-only, and read as it is on disk (lib.mjs, `readModel`).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cameraAngles } from './cameras.mjs';
import {
  buildConvention,
  fmt,
  load,
  machine,
  now,
  options,
  perfDir,
  readModel,
  stats,
} from './lib.mjs';

const opt = options();
if (!opt.get('label') || !opt.get('osf')) {
  throw new Error(
    'usage: node scripts/perf-3d/engine.mjs --label <label> --osf <model.osf> [--reps 5] [--landmarks]'
  );
}
const label = opt.get('label');
const reps = Number(opt.get('reps', 5));
const withLandmarks = opt.has('landmarks');
const model = readModel(opt.get('osf'));
const modelName = basename(model.file, extname(model.file));
const buildDir = perfDir(label, 'node-build');
const outDir = perfDir(label, 'node', modelName);
mkdirSync(outDir, { recursive: true });
const loadStart = load();

const app = await import(pathToFileURL(join(buildDir, 'app.mjs')).href);
const wasm = await import(
  pathToFileURL(join(buildDir, 'fold-wasm', 'oristudio_fold_wasm.js')).href
);
wasm.initSync({ module: readFileSync(join(buildDir, 'fold-wasm', 'oristudio_fold_wasm_bg.wasm')) });
const build = JSON.parse(readFileSync(join(buildDir, 'build.json'), 'utf8'));
/** The bench's first fixed camera (cameras.mjs) in this build's orbit angles: where the settle's ask points are read (--landmarks). */
const firstCamera = () => cameraAngles(buildConvention(build))[0];

const sequences = (model.doc.workspace?.foldSequences ?? []).map((raw, index) => ({
  index,
  held: app.readFoldSequence(raw),
}));

/** What a 3D scene holds, by count (never its contents). */
function characterise(scene, summary) {
  const { render, aux_lines: aux, aux_marks: auxMarks } = scene.spatial;
  const F = render.face_count;
  const planes = Array.from({ length: render.plane_count }, () => ({
    faces: 0,
    cells: 0,
    stackedCells: 0,
    deepest: 0,
    stackEntries: 0,
    pairVisits: 0,
    distinctPairs: 0,
  }));
  for (let f = 0; f < F; f++) planes[render.face_attr[4 * f]].faces++;
  const seen = planes.map(() => new Set());
  for (let c = 0; c < render.cell_count; c++) {
    const at = 7 * c;
    const p = render.cell_attr[at];
    const start = render.cell_attr[at + 3];
    const len = render.cell_attr[at + 4];
    const plane = planes[p];
    plane.cells++;
    plane.stackEntries += len;
    plane.deepest = Math.max(plane.deepest, len);
    if (len > 1) {
      plane.stackedCells++;
      plane.pairVisits += (len * (len - 1)) / 2;
      for (let i = 0; i < len; i++)
        for (let j = i + 1; j < len; j++) {
          const a = render.cell_stack[start + i];
          const b = render.cell_stack[start + j];
          seen[p].add(a < b ? a * F + b : b * F + a);
        }
    }
  }
  planes.forEach((plane, p) => (plane.distinctPairs = seen[p].size));
  const bytes = (v) => JSON.stringify(v).length;
  return {
    faces: F,
    planes: render.plane_count,
    cells: render.cell_count,
    edges: render.edge_count,
    ringPoints: render.ring_points.length / 3,
    cellPoints: render.cell_points.length / 3,
    deepestStack: Math.max(0, ...planes.map((p) => p.deepest)),
    undeterminedCells: render.undetermined_cells,
    planesDetail: planes,
    creaseMarks: summary.crease_marks ?? 0,
    auxPieces: aux?.faces?.length ?? 0,
    auxMarks: auxMarks?.length ?? 0,
    summaryPairs: summary.pairs,
    bytes: { scene: bytes(scene), spatial: bytes(scene.spatial), render: bytes(render) },
  };
}

/**
 * Each plane's ask point as the settle makes it (`planeAsks` in
 * `useFoldPlacedPicking.ts`): a corner of the plane's first face, taken
 * toward its middle (`map.inside`), in Fold's sheet frame. Once per state.
 */
const planePointsOf = new Map();
function planePoints(scene, key) {
  if (planePointsOf.has(key)) return planePointsOf.get(key);
  const built = app.foldPlacedMesh(scene.spatial);
  const home = app.foldHomeRotation(scene.view);
  const pivot = app.foldMeshPivot(built, home);
  const orient = app.foldHomeOrient(home, built.kernel);
  const frame = {
    view: { origin: [500, 900], ex: [600, 0], ey: [0, -600] },
    viewport: { width: 1600, height: 1000, dpr: 2 },
  };
  const camera = app.foldPlacedCameraUniforms(
    app.foldPlacedCamera(frame, pivot, app.foldOrbitView(firstCamera(), orient)),
    built.mesh
  );
  const map = app.foldPlacedMap(scene.spatial, built, { camera, pivot, turn: 0, mesh: built.mesh });
  const points = Array.from({ length: map.planes }, (_, p) => {
    const face = map.planeFaces(p)[0];
    return map.inside(face, map.faceRing(face)[0]);
  });
  planePointsOf.set(key, points);
  return points;
}

async function replayOnce(sequence, rep) {
  const raw = new wasm.FoldEngine();
  const calls = app.createFoldEngineCalls(raw);
  const nodeOfOp = new Map(sequence.steps.map((node) => [node.op, node.id]));
  const stepMs = new Map();
  const reports = new Map();
  let sheetMs = null;
  const source = {
    generation: () => 1,
    sheet: async (paper) => {
      const t = now();
      const answer = calls.sheet(paper);
      sheetMs = now() - t;
      return answer;
    },
    step: async (state, op, choices) => {
      const t = now();
      const answer = calls.step(state, op, choices);
      const id = nodeOfOp.get(op);
      stepMs.set(id, now() - t);
      // A 3D fold's report (`FoldStepLanded.spatial`): what the angle slider's re-pose turns.
      if (answer.status === 'ok') reports.set(id, answer.spatial ?? null);
      return answer;
    },
    returnTo: async (current, target, history) => calls.returnTo(current, target, history),
    release: async (states) => calls.release(states),
  };
  const replayer = app.createFoldReplayer(
    app.createFoldEnginePort(source, wasm.fold_engine_version()),
    {
      capacity: sequence.steps.length + 1,
    }
  );
  const started = now();
  const result = await replayer.run({ sequence, loadId: 1 });
  const replayMs = now() - started;
  const steps = [];
  for (const [k, node] of sequence.steps.entries()) {
    const replayed = result.steps.get(node.id);
    const row = {
      index: k,
      id: node.id,
      kind: node.op?.kind ?? null,
      angle: node.op?.angle ?? null,
      status: replayed?.status ?? null,
      refusal: replayed?.refusal?.code ?? null,
      stepMs: stepMs.get(node.id) ?? null,
    };
    const handle = replayed?.state;
    if (handle) {
      const id = handle.id;
      let t = now();
      const summary = calls.summary(id);
      row.summaryMs = now() - t;
      t = now();
      calls.fingerprint(id);
      row.fingerprintMs = now() - t;
      t = now();
      const scene = calls.scene(id);
      row.sceneColdMs = now() - t;
      row.placed = app.isPlacedFoldScene(scene);
      t = now();
      calls.scene(id);
      row.sceneWarmMs = now() - t;
      if (row.placed) {
        t = now();
        structuredClone(scene);
        row.cloneMs = now() - t;
      }
      if (rep === 0) {
        row.counts = row.placed
          ? characterise(scene, summary)
          : {
              faces: summary.faces,
              summaryPairs: summary.pairs,
              bytes: { scene: JSON.stringify(scene).length },
            };
        if (row.placed) {
          const base = join(outDir, `seq${sequence.index}-step${k}`);
          writeFileSync(`${base}.scene.json`, JSON.stringify(scene));
          writeFileSync(`${base}.report.json`, JSON.stringify(reports.get(node.id) ?? null));
          writeFileSync(
            `${base}.op.json`,
            JSON.stringify({ op: node.op, spread: node.spread ?? null })
          );
          row.saved = `${base}.scene.json`;
        }
      }
      if (row.placed && withLandmarks) {
        const planeCalls = app.createFoldEnginePlaneCalls(raw);
        row.landmarksMs = {};
        const answers = [];
        for (const [p, on] of planePoints(scene, `${sequence.index}:${k}`).entries()) {
          for (const seen of ['front', 'back']) {
            const key = `plane${p}-${seen}`;
            t = now();
            try {
              const answer = planeCalls.planeLandmarks(id, on, seen, []);
              row.landmarksMs[key] = now() - t;
              if (rep === 0) {
                answers.push({ plane: p, seen, on, answer });
                (row.landmarkCounts ??= {})[key] = {
                  points: answer.points?.length ?? 0,
                  segments: answer.segments?.length ?? 0,
                  creaseMarks: answer.crease_marks?.length ?? 0,
                  bytes: JSON.stringify(answer).length,
                };
              }
            } catch (error) {
              row.landmarksMs[key] = null;
              row.landmarksError = String(error?.code ?? error?.message ?? error).slice(0, 120);
            }
          }
        }
        // The answers, for client.mjs's plane pick index (the first hover after a settle).
        if (rep === 0)
          writeFileSync(
            join(outDir, `seq${sequence.index}-step${k}.landmarks.json`),
            JSON.stringify(answers)
          );
      }
    }
    steps.push(row);
  }
  replayer.clear();
  await Promise.resolve();
  raw.free();
  return { sheetMs, replayMs, steps };
}

const report = {
  script: 'engine.mjs',
  machine: machine(),
  loadStart,
  build,
  model: { name: modelName, bytes: model.bytes },
  engineVersion: wasm.fold_engine_version(),
  reps,
  sequences: [],
};

for (const { index, held } of sequences) {
  if (!held) {
    report.sequences.push({ index, status: 'unreadable' });
    continue;
  }
  if (held.readOnlyRaw) {
    report.sequences.push({ index, status: 'read-only (a newer build wrote it)' });
    continue;
  }
  const sequence = { ...held.document, index };
  const runs = [];
  for (let rep = 0; rep < reps; rep++) {
    runs.push(await replayOnce(sequence, rep));
    console.log(
      `  sequence ${index}: run ${rep + 1}/${reps}, replay ${fmt(runs.at(-1).replayMs)} ms, load ${load()[0]}`
    );
  }
  const first = runs[0];
  const pick = (k, key) => stats(runs.map((r) => r.steps[k][key]));
  const rows = first.steps.map((row, k) => {
    // Replay to this step: the sheet and every step on its path, each run's own.
    const toHere = runs.map((r) => {
      let total = r.sheetMs ?? 0;
      const byId = new Map(r.steps.map((s) => [s.id, s]));
      for (
        let at = sequence.steps[k];
        at;
        at = at.parent ? sequence.steps.find((s) => s.id === at.parent) : null
      )
        total += byId.get(at.id)?.stepMs ?? 0;
      return total;
    });
    return {
      index: row.index,
      id: row.id,
      kind: row.kind,
      angle: row.angle,
      status: row.status,
      refusal: row.refusal,
      placed: row.placed ?? null,
      stepMs: pick(k, 'stepMs'),
      toHereMs: stats(toHere),
      summaryMs: pick(k, 'summaryMs'),
      fingerprintMs: pick(k, 'fingerprintMs'),
      sceneColdMs: pick(k, 'sceneColdMs'),
      sceneWarmMs: pick(k, 'sceneWarmMs'),
      cloneMs: row.placed ? pick(k, 'cloneMs') : undefined,
      landmarksMs: row.landmarksMs
        ? Object.fromEntries(
            Object.keys(row.landmarksMs).map((key) => [
              key,
              stats(runs.map((r) => r.steps[k].landmarksMs?.[key])),
            ])
          )
        : undefined,
      landmarkCounts: row.landmarkCounts,
      counts: row.counts,
      saved: row.saved,
    };
  });
  report.sequences.push({
    index,
    steps: rows.length,
    sheetMs: stats(runs.map((r) => r.sheetMs)),
    replayMs: stats(runs.map((r) => r.replayMs)),
    rows,
  });
}
report.loadEnd = load();
writeFileSync(join(outDir, 'engine.json'), JSON.stringify(report, null, 1) + '\n');

console.log(
  `engine ${report.engineVersion}, ${reps} runs, load ${loadStart.join(' ')} -> ${report.loadEnd.join(' ')}`
);
for (const s of report.sequences) {
  if (!s.rows) {
    console.log(`sequence ${s.index}: ${s.status}`);
    continue;
  }
  console.log(
    `sequence ${s.index}: whole replay ${fmt(s.replayMs.median)} ms (median; min ${fmt(s.replayMs.min)}, max ${fmt(s.replayMs.max)})`
  );
  for (const r of s.rows) {
    console.log(
      `  step ${r.index} ${r.kind}${r.angle !== null ? ` ${r.angle}deg` : ''} ${r.status}${r.placed ? ' 3D' : ''}: ` +
        `step ${fmt(r.stepMs.median)}, to here ${fmt(r.toHereMs.median)}, fingerprint ${fmt(r.fingerprintMs.median)}, ` +
        `scene cold ${fmt(r.sceneColdMs.median)} warm ${fmt(r.sceneWarmMs.median)}` +
        (r.cloneMs ? `, clone ${fmt(r.cloneMs.median)}` : '') +
        (r.landmarksMs
          ? `, landmarks ${Object.entries(r.landmarksMs)
              .map(([key, t]) => `${key} ${fmt(t.median)}`)
              .join(', ')}`
          : '') +
        ' ms'
    );
    if (r.placed && r.counts) {
      const c = r.counts;
      console.log(
        `    faces ${c.faces}, planes ${c.planes} (faces ${c.planesDetail.map((p) => p.faces).join('/')}), cells ${c.cells}, ` +
          `deepest stack ${c.deepestStack}, distinct stacked pairs ${c.planesDetail.map((p) => p.distinctPairs).join('/')}, ` +
          `crease marks ${c.creaseMarks}, scene ${(c.bytes.scene / 1024).toFixed(0)} KB`
      );
    }
  }
}
console.log(`wrote ${join(outDir, 'engine.json')}`);
