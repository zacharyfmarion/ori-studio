// Bundle one source tree's Diagram capture path for the Node bench
// (`captures.mjs`): the Fold session over the real fold wasm, the Diagram's
// Fold step capture, the From Fold… card and Add, Pose's read of a 3D state
// and its skins mesh. Every module is the tree's own, unchanged; nothing in
// the tree is written.
//
//   node scripts/perf-3d/diagram/setup.mjs --label <name> [--src <tree>] [--modules <checkout>]
//
// `--src` holds the tree's `apps/web/src`, its built wasm under `generated/`
// included (default: this checkout); `--modules` a checkout whose
// `node_modules` resolve its packages (default: this checkout). Writes
// `artifacts/perf/<label>/diagram-build/{app.mjs, fold-wasm/, spread-wasm/, build.json}`.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { options, perfDir, REPO_ROOT } from './lib.mjs';

const opt = options();
const label = opt.get('label');
if (!label || label === true)
  throw new Error('usage: node setup.mjs --label <name> [--src <tree>] [--modules <checkout>]');
const src = resolve(opt.get('src') ?? REPO_ROOT);
const modules = resolve(opt.get('modules') ?? REPO_ROOT);
const out = perfDir(label, 'diagram-build');
mkdirSync(out, { recursive: true });

const wasm = {};
for (const [from, to] of [
  ['oristudio-fold-wasm', 'fold-wasm'],
  ['oristudio-layer-spread-wasm', 'spread-wasm'],
]) {
  const source = join(src, 'apps/web/src/generated', from);
  const target = join(out, to);
  mkdirSync(target, { recursive: true });
  for (const name of readdirSync(source)) {
    const file = join(source, name);
    if (!statSync(file).isFile()) continue;
    copyFileSync(file, join(target, name));
    if (name.endsWith('.wasm')) wasm[to] = { file: name, bytes: statSync(file).size };
  }
}

const web = join(src, 'apps/web/src');
const has = (file, text) => readFileSync(join(web, file), 'utf8').includes(text);
// What the tree has: Pose's skins mesh shared with the captures, and the spread
// workers' answer as one function (`answerSolve`), which the bench's stand-in
// workers answer with. A tree without it answers as the workers did before:
// every failure `unavailable`, and nothing kept.
const sharedMesh = has(
  'cp-workspace/folded/folded3dStoredScene.ts',
  'export function folded3dSceneMesh'
);
const answerSolve = has('layer-spread/protocol.ts', 'export async function answerSolve');

const entry = `
export { readFoldSequences } from './fold/document/foldSequenceFile';
export { createFoldEngineCalls } from './fold/engine/foldEngineCalls';
export { inProcessFoldRuntime, memoryFoldDocument } from './fold/session/foldSession.fixtures';
export { createFoldSession } from './fold/session/foldSession';
export { selectFoldNode } from './fold/session/foldSessionState';
export { initialFoldReaderState, withFoldCursor } from './fold/document/foldReaderState';
export { isPlacedFoldScene } from './fold/engine/foldEngineWire';
export { captureFoldStep } from './diagram/fold/foldStepCapture';
export { readFoldStep3dView } from './diagram/fold/foldStep3dView';
export { captureFoldTarget, foldPullRender, pullFoldTargets } from './diagram/fold/foldPull';
export { DEFAULT_DIAGRAM_STYLE } from './diagram/document/diagramDocument';
export { setMonitoringClient, setMonitoringEnabled } from './monitoring/runtime';
export { folded3dMesh } from './paper3d/folded3dMesh';
export { validSpatialSolution } from './layer-spread/spatialProtocol';
export { validSolution } from './layer-spread/protocol';
export { spatialPaperScene } from './paper3d/folded3dSpatialScene';
export { SpreadComplexityError } from '@oristudio/layer-spread';
${answerSolve ? "export { answerSolve } from './layer-spread/protocol';" : ''}
${sharedMesh ? "export { folded3dSceneMesh } from './cp-workspace/folded/folded3dStoredScene';" : ''}
`;

const { build } = createRequire(join(modules, 'package.json'))('esbuild');
const started = Date.now();
await build({
  stdin: { contents: entry, resolveDir: web, loader: 'ts' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: join(out, 'app.mjs'),
  logLevel: 'error',
  // CommonJS dependencies (react-dom's server build) require Node's built-ins.
  banner: {
    js: "import { createRequire as __benchRequire } from 'node:module'; const require = __benchRequire(import.meta.url);",
  },
  nodePaths: [join(modules, 'apps/web/node_modules'), join(modules, 'node_modules')],
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'empty', '.woff2': 'empty' },
  define: {
    __APP_COMMIT__: JSON.stringify('bench'),
    __SENTRY_RELEASE__: JSON.stringify('bench'),
    'import.meta.env': JSON.stringify({ DEV: false, PROD: true, MODE: 'production' }),
  },
});

const info = {
  src,
  modules,
  label,
  sharedMesh,
  answerSolve,
  wasm,
  bundledAt: new Date().toISOString(),
  bundleMs: Date.now() - started,
  node: process.version,
  fixtures: existsSync(join(src, 'tests/fixtures/fold-examples')),
};
writeFileSync(join(out, 'build.json'), JSON.stringify(info, null, 1) + '\n');
console.log(JSON.stringify(info, null, 1));
