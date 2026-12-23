// Prepare the Node bench's copy of one checkout: its built fold and
// layer-spread wasm, and the app's own TypeScript (the Fold reader, replayer
// and engine calls, the 3D paper core, Fold's placed pane, the Diagram's 3D
// capture, the simulator's renderer) bundled unchanged with that checkout's
// esbuild. Nothing in the checkout is written.
//
//   node scripts/perf-3d/setup.mjs --repo <checkout> [--label <name>]
//
// Writes artifacts/perf/<label>/node-build/{app.mjs, fold-wasm/, spread-wasm/,
// build.json} in this repository; build.json says, among the rest, what the
// checkout's orbit angles mean (`orbitConvention`), which client.mjs and
// engine.mjs set its cameras by. The label defaults to the checkout's short
// HEAD. The checkout's wasm must be built (`npm --workspace @treemaker/web run
// build:wasm`) and its packages' `dist` current (`@treemaker/origami-simulator`,
// `@oristudio/layer-spread`): the bundle imports their `dist`, as the app does.
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { checkoutInfo, options, orbitConvention, perfDir } from './lib.mjs';

const opt = options();
if (!opt.get('repo'))
  throw new Error('usage: node scripts/perf-3d/setup.mjs --repo <checkout> [--label <name>]');
const repo = resolve(opt.get('repo'));
const info = checkoutInfo(repo);
const label = opt.get('label') ?? info.short;
const out = perfDir(label, 'node-build');
mkdirSync(out, { recursive: true });

// The wasm the checkout's app loads, copied so a run can be repeated after the
// checkout rebuilds it.
for (const [from, to] of [
  ['oristudio-fold-wasm', 'fold-wasm'],
  ['oristudio-layer-spread-wasm', 'spread-wasm'],
]) {
  const source = join(repo, 'apps/web/src/generated', from);
  const target = join(out, to);
  mkdirSync(target, { recursive: true });
  for (const name of readdirSync(source)) {
    const file = join(source, name);
    if (statSync(file).isFile()) copyFileSync(file, join(target, name));
  }
}

// The app's code as the app has it: every module below is imported unchanged.
const entry = `
export { readFoldSequence } from './apps/web/src/fold/document/foldSequenceFile';
export { createFoldReplayer } from './apps/web/src/fold/document/foldReplay';
export { createFoldEnginePort } from './apps/web/src/fold/engine/foldEnginePort';
export { createFoldEngineCalls } from './apps/web/src/fold/engine/foldEngineCalls';
export { createFoldEnginePlaneCalls } from './apps/web/src/fold/engine/foldEnginePlaneCalls';
export { isPlacedFoldScene } from './apps/web/src/fold/engine/foldEngineWire';

export { prepareSpatialMaterial, spatialRestMesh } from './apps/web/src/paper3d/folded3dMaterial';
export { folded3dMesh } from './apps/web/src/paper3d/folded3dMesh';
export { spatialDrawLayout } from './apps/web/src/paper3d/spatialDrawLayout';
export { spatialDrawSchedule, prepareSpatialDrawPlan } from './apps/web/src/paper3d/spatialDrawPlan';
export { prepareSpatialInkPlan } from './apps/web/src/paper3d/spatialInkPlan';
export { spatialDrawWork } from './apps/web/src/paper3d/spatialDrawWork';
export { renderSpatialMesh } from './apps/web/src/paper3d/spatialMeshRenderer';
export { spatialScreenIndex } from './apps/web/src/paper3d/spatialScreenIndex';
export { folded3dDrawPasses } from './apps/web/src/paper3d/foldedMeshSource';
export { folded3dMeshPayload, folded3dWindowRenderSettings } from './apps/web/src/paper3d/folded3dWindow';
export { folded3dFrameRadius } from './apps/web/src/paper3d/folded3dCamera';
export { folded3dSceneCamera } from './apps/web/src/paper3d/folded3dScene';
export { spatialPaperScene } from './apps/web/src/paper3d/folded3dSpatialScene';
export { spatialVisibility, spatialPlaneSide } from '@oristudio/layer-spread';

export { foldPlacedMesh, foldMeshPivot } from './apps/web/src/fold/canvas/placed/foldPlacedMesh';
export { foldPlacedMap, foldPlacedPixels } from './apps/web/src/fold/canvas/placed/foldPlacedMap';
export { foldPlacedPlaneIndex } from './apps/web/src/fold/canvas/placed/foldPlacedPicking';
export { foldHomeRotation, foldHomeOrient, foldOrbitView, foldPlacedCamera, foldPlacedCameraUniforms } from './apps/web/src/fold/canvas/placed/foldPlacedCamera';
export { foldPlacedCpuScene, FOLD_KERNEL_TOLERANCES } from './apps/web/src/fold/canvas/placed/foldPlacedCpuScene';
export { foldReposedScene, foldReposeTurn } from './apps/web/src/fold/canvas/placed/foldReposedScene';
export { foldPlacedSpreadAmount, foldPosedMesh } from './apps/web/src/fold/canvas/placed/foldPlacedSpread';
export { FOLD_USER_PER_UNIT } from './apps/web/src/fold/canvas/foldCanvasGeometry';

export { folded3dFigureScene } from './apps/web/src/cp-workspace/folded/folded3dStoredScene';
export { spatialSource, spatialBaseMesh } from './apps/web/src/cp-workspace/folded/folded3dSpread';
export { folded3dLocalFrameSide } from './apps/web/src/cp-workspace/adapters/cpFoldedToScene';
export { validSpatialSolution } from './apps/web/src/layer-spread/spatialProtocol';
export { foldStateDiagramCamera } from './apps/web/src/diagram/fold/foldStep3dCamera';
export { diagramPaperStyle } from './apps/web/src/diagram/pictures/diagramPaperStyle';
export { DEFAULT_DOCUMENT_PAPER_STYLE } from './apps/web/src/lib/paper/documentPaperStyle';
export { DEFAULT_PAPER_STYLE } from './apps/web/src/lib/paper/paperStyle';
export { surfacePaperStyle, PAPER_STYLE_POLICIES } from './apps/web/src/lib/paper/paperStyleResolve';

export { cameraUniforms, MeshRenderer } from '@treemaker/origami-simulator';
${optionalExports(repo)}`;

/** Modules only some checkouts have, exported where the checkout has them,
 * so one bench runs on a base without them and on a branch with them. */
function optionalExports(checkout) {
  return [['spatialMaskCopy', 'apps/web/src/paper3d/spatialMaskCopy']]
    .filter(([, path]) => existsSync(join(checkout, `${path}.ts`)))
    .map(([name, path]) => `export { ${name} } from './${path}';\n`)
    .join('');
}

// The checkout's own esbuild, so the bundle is what that checkout's toolchain makes.
const { build } = createRequire(join(repo, 'package.json'))('esbuild');
const started = Date.now();
await build({
  stdin: { contents: entry, resolveDir: repo, loader: 'ts' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: join(out, 'app.mjs'),
  logLevel: 'error',
  loader: { '.css': 'empty' },
});

const record = {
  label,
  ...info,
  orbitConvention: orbitConvention(repo),
  bundledAt: new Date().toISOString(),
  bundleMs: Date.now() - started,
  node: process.version,
};
writeFileSync(join(out, 'build.json'), JSON.stringify(record, null, 1) + '\n');
console.log(
  `bundled ${repo} (${info.short}, app sources dirty: ${info.appSourcesDirty}) in ${record.bundleMs} ms -> ${out}`
);
