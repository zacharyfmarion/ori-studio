// The app's own TypeScript work for one 3D state, on a bench build (setup.mjs),
// in Node: no browser and no GPU. What the main thread and the workers build
// per state shown, per mesh load, per frame (counted at 12 fixed cameras, and
// its JavaScript timed on a GL whose calls cost nothing), per settle (the
// placed map, picks, the plane pick index), per fold-angle slider frame, and
// for the Diagram's 3D capture. Timings are medians of --reps runs (5); counts
// are exact and machine-independent, so they are the first check of a change
// to the renderer's plans.
//
//   node scripts/perf-3d/client.mjs --label <label> --model <name> [--state seq0-step1] [--from <label>] [--reps 5] [--cpu-fallback]
//
// --state names the files engine.mjs wrote (default: every 3D state of the
// model). --from reads the scene another label's engine.mjs saved, so the
// TypeScript of this build runs on the scene of that one: it separates a
// TypeScript change from an engine change. Writes
// artifacts/perf/<label>/node/<model>/<state>.client[.on-<from>].json.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cameraAngles } from './cameras.mjs';
import { buildConvention, fmt, load, machine, options, perfDir, timed } from './lib.mjs';

const opt = options();
if (!opt.get('label') || !opt.get('model')) {
  throw new Error(
    'usage: node scripts/perf-3d/client.mjs --label <label> --model <name> [--state seq0-step1] [--from <label>] [--reps 5]'
  );
}
const label = opt.get('label');
const modelName = opt.get('model');
const from = opt.get('from') ?? label;
const reps = Number(opt.get('reps', 5));
const buildDir = perfDir(label, 'node-build');
const stateDir = perfDir(from, 'node', modelName);
const outDir = perfDir(label, 'node', modelName);
const states = opt.get('state')
  ? [opt.get('state')]
  : readdirSync(stateDir)
      .filter((name) => name.endsWith('.scene.json'))
      .map((name) => name.slice(0, -'.scene.json'.length))
      .sort();
if (!states.length) throw new Error(`no 3D state saved under ${stateDir}: run engine.mjs first`);

const app = await import(pathToFileURL(join(buildDir, 'app.mjs')).href);
const spreadWasm = await import(
  pathToFileURL(join(buildDir, 'spread-wasm', 'oristudio_layer_spread_wasm.js')).href
);
spreadWasm.initSync({
  module: readFileSync(join(buildDir, 'spread-wasm', 'oristudio_layer_spread_wasm_bg.wasm')),
});
const build = JSON.parse(readFileSync(join(buildDir, 'build.json'), 'utf8'));

/** The 12 fixed cameras (cameras.mjs) in the bundled checkout's own orbit angles. */
const ORBITS = cameraAngles(buildConvention(build));

// renderSpatialMesh took the GL first until the draw batch sent only the state
// that changes (item 8); since then it reaches the GL through the batch. A
// build from before it declares 8 parameters before its first default, one
// from after 7.
const renderSpatialTakesGl = app.renderSpatialMesh.length > 7;
const renderSpatial = (gl, mesh, ...rest) =>
  renderSpatialTakesGl
    ? app.renderSpatialMesh(gl, mesh, ...rest)
    : app.renderSpatialMesh(mesh, ...rest);

// WebGL's own values for a clear's buffer bits, which code may test one by one
// (the draw batch's state copy does, since item 8); every other constant gets
// a made-up value of its own, clear of those bits.
const BUFFER_BITS = {
  DEPTH_BUFFER_BIT: 0x0100,
  STENCIL_BUFFER_BIT: 0x0400,
  COLOR_BUFFER_BIT: 0x4000,
};

/** A GL whose every call and constant read is counted, with the answers MeshRenderer's constructor needs. */
function countingGl(width, height) {
  const calls = new Map();
  const seen = new Set();
  const constants = new Map();
  const state = { stencilMask: 0xff, colorMask: true };
  const answers = {
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getParameter: () => 8,
    getAttribLocation: () => 0,
    getUniformLocation: () => ({}),
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getError: () => 0,
    getExtension: () => null,
    stencilMask: (bits) => (state.stencilMask = bits),
    colorMask: (r) => (state.colorMask = r),
  };
  const gl = new Proxy(
    {},
    {
      get(_, key) {
        if (typeof key !== 'string') return undefined;
        if (key === 'drawingBufferWidth') return width;
        if (key === 'drawingBufferHeight') return height;
        if (/^[A-Z0-9_]+$/.test(key)) {
          if (!constants.has(key)) constants.set(key, BUFFER_BITS[key] ?? 0x10000 + constants.size);
          return constants.get(key);
        }
        return (...a) => {
          calls.set(key, (calls.get(key) ?? 0) + 1);
          seen.add(key);
          if (answers[key]) return answers[key](...a);
          if (key.startsWith('create')) return {};
          return undefined;
        };
      },
    }
  );
  return { gl, calls, seen, constants, state };
}

/** The same methods as plain no-op functions (no Proxy): the frame's JavaScript with GL calls that cost nothing. */
function freeGl(counting) {
  const gl = {};
  for (const name of new Set([...counting.seen, 'clear', 'scissor', 'clearStencil']))
    gl[name] = () => undefined;
  Object.assign(gl, {
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getParameter: () => 8,
    getAttribLocation: () => 0,
    getUniformLocation: () => ({}),
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getError: () => 0,
    getExtension: () => null,
    drawingBufferWidth: 2048,
    drawingBufferHeight: 2048,
  });
  for (const [name, value] of counting.constants) gl[name] = value;
  for (const name of [
    'createShader',
    'createProgram',
    'createVertexArray',
    'createBuffer',
    'createTexture',
    'createFramebuffer',
    'createRenderbuffer',
  ])
    gl[name] = () => ({});
  return gl;
}

function benchState(state) {
  const statePath = join(stateDir, state);
  const out = {
    script: 'client.mjs',
    machine: machine(),
    loadStart: load(),
    build,
    model: modelName,
    state,
    sceneFrom: from,
    reps,
    sections: {},
  };
  const T = (f, o = {}) => timed(f, { reps, ...o });
  const strip = ({ value: _value, ...rest }) => rest;
  const log = (name, t, extra = '') =>
    console.log(
      `${name}: ${fmt(t.median)} ms (min ${fmt(t.min)}, max ${fmt(t.max)})${extra ? `  ${extra}` : ''}`
    );

  const scene = JSON.parse(readFileSync(`${statePath}.scene.json`, 'utf8'));
  const report = existsSync(`${statePath}.report.json`)
    ? JSON.parse(readFileSync(`${statePath}.report.json`, 'utf8'))
    : null;
  const stepOp = existsSync(`${statePath}.op.json`)
    ? JSON.parse(readFileSync(`${statePath}.op.json`, 'utf8'))
    : { op: null, spread: null };
  const { spatial } = scene;
  const { render, aux_lines: aux } = spatial;
  console.log(`\n# ${modelName} ${state} (scene from ${from}, build ${label})`);

  // ---- A. A state shown, main thread: Fold's pane mesh, and the skins mesh.
  console.log('== A. Per state shown (main thread) ==');
  const prepare = T((r) => app.prepareSpatialMaterial(r), { setup: () => structuredClone(render) });
  const prepared = prepare.value;
  log('prepareSpatialMaterial', prepare);
  const visibility = T(() =>
    app.spatialVisibility(prepared.source.faces.length, prepared.planes, [0, 0, 0])
  );
  log('  of which spatialVisibility (the mask budget)', visibility);
  const drawWork = T(() =>
    app.spatialDrawWork(prepared.source.faces, prepared.planes, prepared.input.triangle_faces)
  );
  log(
    '  of which spatialDrawWork (the draw budget)',
    drawWork,
    `relations ${drawWork.value.relations}, mask triangles a frame ${drawWork.value.draws}`
  );
  const rest = T(() => app.spatialRestMesh(render, prepared, aux));
  const mesh = rest.value;
  log(
    'spatialRestMesh',
    rest,
    `${mesh.positions.length / 3} vertices, ${mesh.topology.faceIndices.length / 3} triangles`
  );
  const placed = T((s) => app.foldPlacedMesh(s), { setup: () => structuredClone(spatial) });
  const built = placed.value;
  log('foldPlacedMesh (whole: prepare + rest mesh)', placed, `kind ${built?.kind}`);
  const skins = T(() => app.folded3dMesh(render, aux, { faceRuns: true }));
  const skinsMesh = skins.value.kind === 'mesh' ? skins.value.mesh : null;
  log(
    'folded3dMesh (skins mesh: Diagram Pose without a spread)',
    skins,
    skinsMesh ? `${skinsMesh.topology.faceIndices.length / 3} triangles` : skins.value.kind
  );
  const payload = T(() => app.folded3dMeshPayload(mesh));
  out.sections.stateShown = {
    sceneJsonBytes: JSON.stringify(scene).length,
    prepareSpatialMaterialMs: strip(prepare),
    spatialVisibilityMs: strip(visibility),
    spatialDrawWorkMs: strip(drawWork),
    drawWork: drawWork.value,
    spatialRestMeshMs: strip(rest),
    restMesh: {
      vertices: mesh.positions.length / 3,
      triangles: mesh.topology.faceIndices.length / 3,
      edges: mesh.topology.edgeIndices.length / 2,
    },
    foldPlacedMeshMs: strip(placed),
    skinsMeshMs: strip(skins),
    skinsMesh: skinsMesh
      ? {
          vertices: skinsMesh.positions.length / 3,
          triangles: skinsMesh.topology.faceIndices.length / 3,
        }
      : null,
    payloadMs: strip(payload),
  };

  // ---- B. A mesh load, simulator worker (`FoldedMeshSource.create`).
  console.log('== B. Per mesh load (simulator worker) ==');
  const layout = T(() => app.spatialDrawLayout(mesh.spatial, mesh.topology.faceIndices));
  const laid = layout.value;
  log('spatialDrawLayout', layout);
  const scheduling = T(() => app.spatialDrawSchedule(laid.order.ranges.length, laid.order.planes));
  const schedule = scheduling.value;
  log('spatialDrawSchedule', scheduling);
  const planning = T(() => app.prepareSpatialDrawPlan(laid.order, schedule));
  const plan = planning.value;
  log('prepareSpatialDrawPlan', planning);
  const inking = T(() =>
    app.prepareSpatialInkPlan(laid.order, plan, mesh.topology.edgeIndices, schedule)
  );
  const ink = inking.value;
  log('prepareSpatialInkPlan', inking);
  // The masks copied a run each into the mesh's second index buffer, on a
  // build that has the copy; every frame below then draws from it.
  const copying = app.spatialMaskCopy
    ? T(() => app.spatialMaskCopy(laid.faceIndices, plan, ink))
    : null;
  const maskCopy = copying?.value ?? null;
  const maskRuns = maskCopy?.runs ?? null;
  if (copying)
    log(
      'spatialMaskCopy',
      copying,
      `${maskCopy.runs.size} masks, ${maskCopy.indices.length} indices (${((maskCopy.indices.length * 4) / 1e6).toFixed(2)} MB)`
    );
  const planSizes = plan.map((entry, p) => {
    const side = (groups) => ({
      groups: groups.length,
      groupsWithBlockers: groups.filter((g) => g.blockers.length > 0).length,
      maskIndexRuns: groups.reduce((n, g) => n + g.maskRanges.length, 0),
      maskTriangles: groups.reduce(
        (n, g) => n + g.maskRanges.reduce((m, r) => m + r.count / 3, 0),
        0
      ),
    });
    return {
      faces: entry.plane.faces.length,
      displayLayers: schedule[p].layers.members.length,
      layerRelations: schedule[p].layers.upper.reduce((n, ups) => n + ups.size, 0),
      cyclic: schedule[p].layers.cyclic,
      front: side(entry.front),
      back: side(entry.back),
    };
  });
  const ownerRuns = { front: 0, back: 0 };
  for (const g of ink)
    for (const o of g.owners)
      ((ownerRuns.front += o.front.length), (ownerRuns.back += o.back.length));
  const inkSizes = {
    groups: ink.length,
    rankTested: ink.filter((g) => g.rank && (g.rank.front || g.rank.back)).length,
    ownerMaskIndexRuns: ownerRuns,
  };
  for (const [p, s] of planSizes.entries())
    console.log(
      `  plane ${p}: ${s.faces} faces, ${s.displayLayers} display layers, ${s.layerRelations} relations; mask index runs front ${s.front.maskIndexRuns}, back ${s.back.maskIndexRuns}`
    );
  console.log(
    `  ink: ${inkSizes.groups} groups, ${inkSizes.rankTested} rank-tested; owner mask index runs front ${ownerRuns.front}, back ${ownerRuns.back}`
  );

  // ---- C. A frame at each of the 12 cameras: counted by kind (a recording
  // renderer), every WebGL call counted (the real MeshRenderer on a counting
  // GL), and its JavaScript timed (the real MeshRenderer on a free GL).
  console.log('== C. Per frame (simulator worker; GPU work counted, not timed) ==');
  const settings = {
    ...app.folded3dWindowRenderSettings({
      style: app.DEFAULT_PAPER_STYLE,
      displayStyle: 'Paper5',
      devicePixelRatio: 2,
    }),
    displacementScale: app.foldPlacedSpreadAmount(stepOp.spread ?? null),
  };
  const FRAME = {
    view: { origin: [500, 900], ex: [600, 0], ey: [0, -600] },
    userView: {
      origin: [500, 900],
      ex: [600 / app.FOLD_USER_PER_UNIT, 0],
      ey: [0, 600 / app.FOLD_USER_PER_UNIT],
    },
    viewport: { width: 1600, height: 1000, dpr: 2 },
  };
  const home = app.foldHomeRotation(scene.view);
  const pivot = app.foldMeshPivot(built, home);
  const orient = app.foldHomeOrient(home, built.kernel);
  const cameraAt = (angles) =>
    app.foldPlacedCameraUniforms(
      app.foldPlacedCamera(FRAME, pivot, app.foldOrbitView(angles, orient)),
      built.mesh
    );

  /** One frame against a recording renderer: draws by kind (by the stencil bits and colour mask they set) and clears by bits. */
  function recordFrame(camera) {
    const probe = countingGl(camera.width, camera.height);
    const draws = {
      fillMask: 0,
      coverage: 0,
      inkMask: 0,
      rankField: 0,
      paint: 0,
      stroke: 0,
      other: 0,
    };
    let maskTriangles = 0;
    const clears = new Map();
    const gl = new Proxy(
      {},
      {
        get(_, key) {
          if (key === 'clear')
            return () =>
              clears.set(probe.state.stencilMask, (clears.get(probe.state.stencilMask) ?? 0) + 1);
          return probe.gl[key];
        },
      }
    );
    const recording = {
      withDrawBatch: (draw) => draw(gl),
      render: (_camera, used, _target, o = {}) => {
        // A run of the face buffer, or of the mask copy.
        const range = o.maskRange ?? o.faceRange;
        if (used.showFaces && range && range.count > 0) {
          // MeshRenderer.render resets both before the caller's draw state.
          probe.state.colorMask = true;
          probe.state.stencilMask = 0xff;
          o.configureDrawState?.(probe.gl);
          const kind = probe.state.colorMask
            ? 'paint'
            : ({ 1: 'fillMask', 2: 'coverage', 4: 'inkMask', 0xf8: 'rankField' }[
                probe.state.stencilMask
              ] ?? 'other');
          draws[kind]++;
          if (kind !== 'paint') maskTriangles += range.count / 3;
        }
        if (used.showEdges && o.edgeRange && o.edgeRange.count > 0) draws.stroke++;
      },
    };
    renderSpatial(
      gl,
      recording,
      laid.order,
      plan,
      ink,
      camera,
      settings,
      null,
      null,
      null,
      maskRuns
    );
    return {
      draws,
      totalDraws: Object.values(draws).reduce((a, b) => a + b, 0),
      clears: Object.fromEntries(
        [...clears].map(([bits, n]) => [bits === 0xf8 ? 'rank' : String(bits), n])
      ),
      totalClears: [...clears.values()].reduce((a, b) => a + b, 0),
      maskTriangles: Math.round(maskTriangles),
    };
  }

  const counting = countingGl(2048, 2048);
  const topology = {
    faceIndices: laid.faceIndices,
    edgeIndices: mesh.topology.edgeIndices,
    edgeAssignments: mesh.topology.edgeAssignments,
    auxEnds: mesh.topology.auxEnds,
    auxRuns: mesh.topology.auxRuns,
    textureDim: mesh.topology.textureDim,
    ...(maskCopy ? { maskIndices: maskCopy.indices } : {}),
  };
  const renderer = new app.MeshRenderer({ gl: counting.gl, getTexture: () => ({}) }, topology, {
    sheet: mesh.sheet,
    perspectiveDepth: true,
  });
  const frames = ORBITS.map((angles) => {
    const camera = cameraAt(angles);
    const recorded = recordFrame(camera);
    counting.calls.clear();
    renderSpatial(
      counting.gl,
      renderer,
      laid.order,
      plan,
      ink,
      camera,
      settings,
      null,
      null,
      null,
      maskRuns
    );
    const webgl = [...counting.calls.values()].reduce((a, b) => a + b, 0);
    const top = Object.fromEntries([...counting.calls].sort((a, b) => b[1] - a[1]).slice(0, 12));
    return {
      angles,
      recorded,
      webglCalls: webgl,
      gpuCommands: recorded.totalDraws + recorded.totalClears,
      topCalls: top,
    };
  });
  for (const [i, f] of frames.entries()) {
    const r = f.recorded;
    console.log(
      `  camera ${i} (yaw ${((f.angles.yaw * 180) / Math.PI).toFixed(0)}, pitch ${((f.angles.pitch * 180) / Math.PI).toFixed(0)}, roll ${((f.angles.roll * 180) / Math.PI).toFixed(0)}): ` +
        `draws ${r.totalDraws} [fill mask ${r.draws.fillMask}, paint ${r.draws.paint}, ink mask ${r.draws.inkMask}, rank ${r.draws.rankField}, coverage ${r.draws.coverage}, strokes ${r.draws.stroke}] ` +
        `+ clears ${r.totalClears} = ${f.gpuCommands} GPU commands; WebGL calls ${f.webglCalls}; mask triangles ${r.maskTriangles}`
    );
  }
  const plain = freeGl(counting);
  const rendererBuild = T(
    () =>
      new app.MeshRenderer({ gl: plain, getTexture: () => ({}) }, topology, {
        sheet: mesh.sheet,
        perspectiveDepth: true,
      })
  );
  log('new MeshRenderer (JavaScript side, on a free GL)', rendererBuild);
  const freeRenderer = rendererBuild.value;
  const frameJs = [0, 8].map((k) => {
    const camera = cameraAt(ORBITS[k]);
    const t = T(
      () =>
        renderSpatial(
          plain,
          freeRenderer,
          laid.order,
          plan,
          ink,
          camera,
          settings,
          null,
          null,
          null,
          maskRuns
        ),
      { warm: 1 }
    );
    log(`one frame's JavaScript on a free GL, camera ${k}`, t);
    return { camera: k, ...strip(t) };
  });
  // The skins mesh's frame (Pose with no spread): draw passes, each one MeshRenderer.render.
  const skinsPasses = skinsMesh
    ? ORBITS.map((angles) => {
        const camera = app.cameraUniforms(
          app.foldOrbitView(angles, orient),
          skinsMesh.center,
          skinsMesh.radius,
          1600,
          1000
        );
        return app.folded3dDrawPasses(
          {
            skins: skinsMesh.skins,
            translucent: skinsMesh.translucent,
            undetermined: skinsMesh.undetermined,
            undeterminedFaceAlpha: 0.5,
          },
          settings,
          camera
        ).length;
      })
    : null;
  out.sections.perMeshLoad = {
    spatialDrawLayoutMs: strip(layout),
    spatialDrawScheduleMs: strip(scheduling),
    prepareSpatialDrawPlanMs: strip(planning),
    prepareSpatialInkPlanMs: strip(inking),
    spatialMaskCopyMs: copying ? strip(copying) : null,
    maskCopy: maskCopy ? { masks: maskCopy.runs.size, indices: maskCopy.indices.length } : null,
    meshRendererJsMs: strip(rendererBuild),
    planSizes,
    inkSizes,
  };
  out.sections.perFrame = {
    settings: { showEdges: settings.showEdges, displacementScale: settings.displacementScale },
    frames,
    frameJsMs: frameJs,
    skinsPasses,
  };

  // ---- F. The main-thread no-GPU picture (WebKitGTK only), on request.
  const camera0 = cameraAt(ORBITS[0]);
  if (opt.has('cpu-fallback')) {
    console.log('== F. No-GPU picture (main thread) ==');
    const cpu = T(
      () =>
        app.foldPlacedCpuScene(
          built.mesh,
          render,
          camera0,
          FRAME.userView,
          app.DEFAULT_PAPER_STYLE
        ),
      { stopAfterMs: 30_000 }
    );
    log('foldPlacedCpuScene (one orbit picture)', cpu, `${cpu.value.items.length} items`);
    out.sections.cpuFallback = { foldPlacedCpuSceneMs: strip(cpu), items: cpu.value.items.length };
  }

  // ---- D. A settle (main thread): the placed map, picks, the plane pick index.
  console.log('== D. Per settle (main thread) ==');
  const drawn = {
    camera: camera0,
    pivot,
    turn: Math.atan2(FRAME.view.ex[1], FRAME.view.ex[0]),
    mesh: built.mesh,
  };
  const mapping = T(() => app.foldPlacedMap(spatial, built, drawn));
  const map = mapping.value;
  log('foldPlacedMap (the settle)', mapping, `planes ${map?.planes}`);
  const indexing = T(() => app.spatialScreenIndex(built.mesh, camera0, render.material.sheet));
  log('  of which spatialScreenIndex', indexing);
  const pixels = app.foldPlacedPixels(drawn);
  const pickPoints = [];
  for (let i = 0; i < 40; i++)
    for (let j = 0; j < 25; j++)
      pickPoints.push(
        pixels.toPane([((i + 0.5) * camera0.width) / 40, ((j + 0.5) * camera0.height) / 25])
      );
  const picks = T(() => pickPoints.map((point) => map.paperAt(point)));
  const answers = picks.value.map((hit) => (hit ? JSON.stringify(hit) : null));
  log('1,000 paperAt picks over the frame', picks, `${answers.filter(Boolean).length} on paper`);
  // The first hover or pick on a plane after each settle builds that plane's
  // pick index from the engine's landmarks for the side the eye sees it.
  const planeIndexes = [];
  if (existsSync(`${statePath}.landmarks.json`)) {
    const landmarks = JSON.parse(readFileSync(`${statePath}.landmarks.json`, 'utf8'));
    for (let plane = 0; plane < map.planes; plane++) {
      const face = map.planeFaces(plane)[0];
      const seen = map.seen(face);
      const up = map.facesUp(face) === (seen === 'front');
      const saved = landmarks.find((a) => a.plane === plane && a.seen === seen);
      if (!saved) continue;
      const t = T(() => app.foldPlacedPlaneIndex(scene, map, plane, saved.answer, [], up), {
        stopAfterMs: 20_000,
      });
      log(
        `foldPlacedPlaneIndex, plane ${plane} (${map.planeFaces(plane).length} faces, seen ${seen}): the first hover or pick after a settle`,
        t
      );
      planeIndexes.push({ plane, faces: map.planeFaces(plane).length, seen, ms: strip(t) });
    }
  } else
    console.log('  (no landmarks saved: run engine.mjs with --landmarks for the plane pick index)');
  out.sections.perSettle = {
    foldPlacedMapMs: strip(mapping),
    spatialScreenIndexMs: strip(indexing),
    picks1000Ms: strip(picks),
    picksOnPaper: answers.filter(Boolean).length,
    // Equal answers on both sides are the check that a faster pick path picks the same.
    picksDigest: digest(answers.join('\n')),
    planeIndexes,
  };

  // ---- E. The fold-angle slider: one slider frame's work.
  console.log('== E. Fold-angle slider ==');
  const op = stepOp.op;
  if (report && op && (op.kind === 'valley' || op.kind === 'mountain') && op.angle !== undefined) {
    const dragged = Math.max(1, op.angle - 30);
    const turn = app.foldReposeTurn(report, {
      along: 'line',
      kind: op.kind,
      answered: { angle: op.angle, kind: op.kind },
      dragged,
    });
    const repose = T(() => app.foldReposedScene(scene, report, turn));
    log(`foldReposedScene (${op.angle} -> ${dragged} deg)`, repose);
    const mainFrame = T(() => {
      const s = app.foldReposedScene(scene, report, turn) ?? scene;
      const b = app.foldPlacedMesh(s.spatial);
      return { b, p: app.folded3dMeshPayload(b.mesh) };
    });
    log('slider frame, main thread (re-pose + foldPlacedMesh + payload)', mainFrame);
    const b = mainFrame.value.b;
    const workerFrame = T(() => {
      const l = app.spatialDrawLayout(b.mesh.spatial, b.mesh.topology.faceIndices);
      const s = app.spatialDrawSchedule(l.order.ranges.length, l.order.planes);
      const p = app.prepareSpatialDrawPlan(l.order, s);
      const i = app.prepareSpatialInkPlan(l.order, p, b.mesh.topology.edgeIndices, s);
      // The worker makes the mask copy at every load too, on a build with one.
      return app.spatialMaskCopy ? app.spatialMaskCopy(l.faceIndices, p, i) : i;
    });
    log(
      `slider frame, simulator worker (the four plans${app.spatialMaskCopy ? ' and the mask copy' : ''} for the new mesh)`,
      workerFrame
    );
    out.sections.slider = {
      dragged,
      reposeMs: strip(repose),
      mainThreadFrameMs: strip(mainFrame),
      workerPlansMs: strip(workerFrame),
    };
  } else {
    console.log('  skipped: no 3D fold report, or not an angled valley or mountain fold');
    out.sections.slider = null;
  }

  // ---- G. The Diagram's 3D capture of the step.
  console.log('== G. Diagram capture ==');
  const STATE_FOLD = {
    verdict: { verdict: 'folded' },
    diagnostics: { tolerances: app.FOLD_KERNEL_TOLERANCES },
  };
  const diagramStyle = app.diagramPaperStyle(app.DEFAULT_DOCUMENT_PAPER_STYLE);
  const figureCamera = app.foldStateDiagramCamera(scene, 'default', 'front');
  const capture = (r) =>
    app.folded3dFigureScene(
      {
        camera: figureCamera,
        displayStyle: 'Paper5',
        folded3d: STATE_FOLD,
        frameRadius: app.folded3dFrameRadius(r),
      },
      r,
      { style: diagramStyle, space: 'document', markHidden: true, aux }
    );
  const noSpread = T(capture, { setup: () => structuredClone(render), stopAfterMs: 30_000 });
  const stored = noSpread.value ? JSON.stringify(noSpread.value) : '';
  log(
    'capture without a spread: folded3dFigureScene (skins mesh + vector scene)',
    noSpread,
    `${noSpread.value?.items.length ?? 0} items, ${(stored.length / 1024).toFixed(0)} KB`
  );
  const warm = structuredClone(render);
  const recapture = T(() => capture(warm), { warm: 1, stopAfterMs: 30_000 });
  log('recapture, skins mesh cached (a Pose rest)', recapture);
  let spread = null;
  if (settings.displacementScale > 0) {
    let refusal = null;
    const solving = T(() => {
      try {
        return spreadWasm.solve_spatial_spread(prepared.input);
      } catch (error) {
        refusal = String(error?.message ?? error).slice(0, 200);
        return null;
      }
    });
    const solution = solving.value;
    log(
      'spread solve: solve_spatial_spread (spread worker)',
      solving,
      solution ? `status ${solution.status}` : `refused: ${refusal}`
    );
    spread = { amount: settings.displacementScale, solveMs: strip(solving), refusal };
    if (solution) {
      const base = T((r) => app.spatialBaseMesh(r, aux, solution), {
        setup: () => {
          const r = structuredClone(render);
          app.spatialSource(r);
          return r;
        },
      });
      log('spatialBaseMesh', base);
      const posed = app.foldPosedMesh(base.value, settings.displacementScale);
      const side = app.folded3dLocalFrameSide(app.folded3dFrameRadius(render));
      const captureCamera = app.folded3dSceneCamera(figureCamera, posed, side);
      const vector = T(
        () =>
          app.spatialPaperScene(
            posed,
            captureCamera,
            app.surfacePaperStyle(diagramStyle, app.PAPER_STYLE_POLICIES['folded-3d'])
          ),
        { stopAfterMs: 30_000 }
      );
      log('capture worker: spatialPaperScene', vector, `${vector.value.items.length} items`);
      spread = {
        ...spread,
        valid: app.validSpatialSolution(solution, prepared.input),
        baseMeshMs: strip(base),
        vectorMs: strip(vector),
        vectorItems: vector.value.items.length,
      };
    }
  }
  out.sections.diagram = {
    noSpread: {
      ms: strip(noSpread),
      items: noSpread.value?.items.length ?? 0,
      bytes: stored.length,
      digest: digest(stored),
    },
    recaptureWarmMs: strip(recapture),
    spread,
  };
  out.loadEnd = load();
  const file = join(outDir, `${state}.client${from === label ? '' : `.on-${from}`}.json`);
  // A build run on another label's scenes has no folder of its own yet.
  mkdirSync(outDir, { recursive: true });
  writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
  console.log(`load ${out.loadStart.join(' ')} -> ${out.loadEnd.join(' ')}; wrote ${file}`);
}

/** A short content hash: equal digests on two sides mean equal answers. */
const digest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

for (const state of states) benchState(state);
