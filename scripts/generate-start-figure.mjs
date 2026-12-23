#!/usr/bin/env node
/**
 * Fold a crease pattern once, offline, and freeze the result as a 3D figure the
 * start screen can show.
 *
 * ## It is the real fold, not a simulation of one
 *
 * The geometry comes from `oristudio-cp`'s `Fold3dSession` — the exact folded
 * state the `G` key computes, with the kernel's own placement and layer
 * ordering. Not the origami simulator: that relaxes a spring model towards a
 * target and settles somewhere near it, which on a design with real fold angles
 * shows as softened creases and paper that never quite closes. The kernel
 * answers the same question exactly, and its answer is what the app draws
 * everywhere else.
 *
 * So this script is a pipeline, not a solver: extract the pattern, hand it to
 * the kernel, and store the paper of its answer that can be seen, worked out by
 * the app's own mesh code (`apps/web/src/components/start/startFigureSurface.ts`).
 *
 * A model that folds flat is one thin sheet that way, with nothing to say it is made
 * of layers. `--spread` opens them, by the solver behind the app's own Spread, and
 * stores what shows of each (`startFigureLayers.ts`).
 *
 * ## The crease pattern is an input, not a fixture
 *
 * The designs are other people's. Neither the source file nor anything it could be
 * read back from may be in this repository, which is why only the visible paper is
 * stored: no hidden layers, no fold angles, no flat sheet. Point `--source` at a
 * file on disk and commit only what lands in `public/start/`.
 *
 * ## Usage
 *
 * ```sh
 * # The Christmas Tree Card, standing open. MODELS is the folder treecard.osf is in.
 * node scripts/generate-start-figure.mjs --figure christmas-tree-card \
 *   --source "$MODELS/treecard.osf" --component 39 \
 *   --orient -1.5708,0,1.5708 --yaw 0.86
 *
 * # The woven heart, its layers spread. MODELS is the folder julehjerter.cp is in.
 * node scripts/generate-start-figure.mjs --figure woven-heart \
 *   --source "$MODELS/julehjerter.cp" --solution 4 --spread 10 --turn 45 \
 *   --orient -1.5708,0,0.7854
 *
 * # The penguin. CORPUS is $ORISTUDIO_NON_FLAT_CORPUS_DIR.
 * node scripts/generate-start-figure.mjs --figure penguin \
 *   --source "$CORPUS/plant/penguin_other_angles.osf" --component 0 \
 *   --orient 3.1236,1.2208,1.5508
 * ```
 *
 * To add a model: describe it in `apps/web/src/components/start/startFigures.ts`, run
 * this once with no `--orient`, then stand it up in the dev server's
 * `/start-figure-tuner.html?figure=<id>`, which prints the command to run again with
 * the angles it was given.
 *
 * ## Options
 *
 * - `--figure ID` — which model of `startFigures.ts` this is. Required. The file is
 *   written where that model's entry says, and says whose it is: the page credits the
 *   designer in the entry, and will not draw another model's file under their name.
 * - `--source PATH` — `.osf` project, or `.fold` or `.cp` crease pattern. Required.
 * - `--component N` — keep the Nth connected component (descending vertex
 *   count). A canvas can hold several unrelated designs on one sheet, or the
 *   steps of one.
 * - `--document N` — which `workspace.documents` entry of an `.osf` to read.
 * - `--solution N` — which layer ordering, 1-based. A folded state can have
 *   several; the penguin has eight, and `G` shows this one first.
 * - `--spread N` — open the layers this far. Only for a model that folds flat. The app's
 *   Spread slider is at 4 when it says 100%, which is meant to be looked at up close: a
 *   figure this small takes more.
 * - `--turn DEG` — how far it can be turned either side of its rest, for a model whose
 *   layers are spread. Less turning shows less paper, and only that is stored. All the
 *   way round without it.
 * - `--out PATH` — write somewhere else, to look at a figure before replacing it.
 * - `--yaw R` — the angle it rests at, in radians, turned from its front.
 * - `--orient RX,RY,RZ` — a fixed model-space rotation in radians, applied
 *   before the camera. This is what stands the figure up: the kernel hands back
 *   a figure in the paper's frame, where the paper normal is vertical, and a
 *   hero figure wants the design's own line of symmetry vertical instead. There
 *   is no way to derive it — for a folded form with no dominant long axis, which
 *   end is "up" is a fact about the design, not about the point cloud — so it is
 *   chosen by eye and recorded here. A model with its layers spread stands facing the
 *   reader without it.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { readFoldDocument } from './osf-fold-projection.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(REPO, 'apps/web');

const USAGE = `usage: generate-start-figure.mjs --figure ID --source <input.osf|input.fold|input.cp>
  [--component N] [--document N] [--solution N] [--spread N [--turn DEG]]
  [--yaw R] [--orient RX,RY,RZ] [--out PATH]`;

function parseArgs(argv) {
  const options = {
    figure: null,
    source: null,
    component: null,
    document: 0,
    solution: 1,
    spread: null,
    turn: null,
    out: null,
    yaw: 0,
    orient: null,
  };
  const numeric = {
    '--component': 'component',
    '--document': 'document',
    '--solution': 'solution',
    '--spread': 'spread',
    '--turn': 'turn',
    '--yaw': 'yaw',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--figure') options.figure = argv[(i += 1)];
    else if (arg === '--source') options.source = argv[(i += 1)];
    else if (arg === '--out') options.out = argv[(i += 1)];
    else if (arg === '--orient') {
      const parts = String(argv[(i += 1)])
        .split(',')
        .map(Number);
      if (parts.length !== 3 || !parts.every(Number.isFinite)) {
        throw new Error('--orient needs three comma-separated radians, e.g. 1.5708,0,0.28');
      }
      options.orient = parts;
    } else if (numeric[arg]) {
      const value = Number(argv[(i += 1)]);
      if (!Number.isFinite(value)) throw new Error(`${arg} needs a number`);
      options[numeric[arg]] = value;
    } else throw new Error(`${USAGE}\nunknown argument ${arg}`);
  }
  if (!options.figure || !options.source) throw new Error(USAGE);
  if (options.turn !== null && options.spread === null) {
    throw new Error('--turn is for a model whose layers are spread: it needs --spread');
  }
  return options;
}

/**
 * Fold the pattern with the kernel and return its `Folded3dRenderModel`.
 *
 * Shelling out to the example rather than reimplementing anything: the fold, the
 * placement and the layer ordering are all `oristudio-cp`, and the one command
 * that emits a render model already exists. `--release` because a debug build of
 * the census is minutes rather than seconds on a model this size.
 */
function foldWithKernel(options) {
  const scratch = mkdtempSync(join(tmpdir(), 'start-figure-'));
  try {
    const pattern = patternFile(options, scratch);
    const json = execFileSync(
      'cargo',
      [
        'run',
        '--quiet',
        '--release',
        '-p',
        'oristudio-cp',
        '--example',
        'fold3d_render_model',
        '--',
        '--source',
        pattern,
        '--solution',
        String(options.solution),
      ],
      { cwd: REPO, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }
    );
    return JSON.parse(json);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** The file to fold: a `.cp` as it is, or the pattern taken out of a project or a document. */
function patternFile({ source, document, component }, scratch) {
  if (extname(source).toLowerCase() === '.cp') {
    if (component !== null) throw new Error('--component is for an .osf or a .fold, not a .cp');
    return resolve(source);
  }
  const path = join(scratch, 'pattern.fold');
  writeFileSync(path, JSON.stringify(readFoldDocument(source, { document, component })));
  return path;
}

/**
 * Run `fn` with a loader for the web app's own modules, so the figure is reduced by the
 * code the app draws folded models with and not by a second copy of it.
 *
 * Without the app's config, for the reasons `apps/web/scripts/prerender-landing.mjs`
 * gives: nothing in it has to do with running a function, and some of it would act.
 */
async function withWebApp(fn) {
  const vite = await createServer({
    root: WEB,
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true },
    logLevel: 'warn',
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    return await fn((path) => vite.ssrLoadModule(path));
  } finally {
    await vite.close();
  }
}

/** The solver behind the app's Spread. */
async function layerSolver(load) {
  const solver = 'src/generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm';
  const wasm = join(WEB, `${solver}_bg.wasm`);
  if (!existsSync(wasm)) {
    throw new Error(
      'build the layer solver first: ' +
        'npm --workspace @treemaker/web run build:oristudio-layer-spread-wasm'
    );
  }
  const { initSync, solve_spatial_spread } = await load(`/${solver}.js`);
  initSync({ module: readFileSync(wasm) });
  return solve_spatial_spread;
}

/** What the figure's file says about its paper: the two sides of it, or its layers opened. */
async function paperOf(load, model, entry, options) {
  const asset = await load('/src/components/start/startFigureAsset.ts');
  if (options.spread === null) {
    const { startFigureSurface } = await load('/src/components/start/startFigureSurface.ts');
    return {
      version: asset.SURFACE_FIGURE_VERSION,
      view: { yaw: options.yaw, orient: options.orient ?? [0, 0, 0] },
      surface: startFigureSurface(model),
    };
  }

  const { startFigureFraming } = await load('/src/components/start/startFigures.ts');
  const { spreadMesh, startFigureLayers } = await load(
    '/src/components/start/startFigureLayers.ts'
  );
  const view = {
    yaw: options.yaw,
    // The kernel leaves a flat fold lying on the table.
    orient: options.orient ?? [-Math.PI / 2, 0, 0],
    ...(options.turn === null ? {} : { turn: (options.turn * Math.PI) / 180 }),
  };
  const { layers, share } = startFigureLayers(
    model,
    spreadMesh(model, options.spread, await layerSolver(load)),
    view,
    startFigureFraming(entry)
  );
  process.stderr.write(`kept every piece that shows: ${(share * 100).toFixed(0)}% of its paper\n`);
  return { version: asset.LAYERED_FIGURE_VERSION, view, spread: options.spread, layers };
}

/** A model's entry in `startFigures.ts`. */
async function entryOf(load, figure) {
  const { START_FIGURES } = await load('/src/components/start/startFigures.ts');
  const entry = START_FIGURES[figure];
  if (entry) return entry;
  throw new Error(
    `startFigures.ts has no model called ${figure}: it has ${Object.keys(START_FIGURES).join(', ')}`
  );
}

async function generate(load, options) {
  const entry = await entryOf(load, options.figure);
  const model = foldWithKernel(options);
  if (model.undetermined_cells > 0) {
    // Not fatal — the renderer draws those cells translucent, which is the
    // honest way to show a stack whose order the kernel could not decide — but
    // a hero figure should not be the one model in the corpus that has them.
    process.stderr.write(
      `warning: ${model.undetermined_cells} cell(s) have an undecided layer order\n`
    );
  }
  process.stderr.write(
    `folded ${basename(options.source)}: ${model.face_count} faces, ` +
      `${model.plane_count} planes, ${model.cell_count} cells, ${model.edge_count} creases ` +
      `(solution ${options.solution})\n`
  );

  const { version, ...paper } = await paperOf(load, model, entry, options);
  const asset = {
    version,
    figure: options.figure,
    // Provenance, not decoration: the asset is the only thing committed, so if
    // nobody can tell what produced it, nobody can regenerate it.
    source: basename(options.source),
    document: options.document,
    component: options.component,
    solution: options.solution,
    ...paper,
  };

  const out = resolve(options.out ?? join(WEB, 'public/start', entry.file));
  mkdirSync(dirname(out), { recursive: true });
  const json = `${JSON.stringify(asset)}\n`;
  writeFileSync(out, json);
  process.stderr.write(`wrote ${out} (${(Buffer.byteLength(json) / 1024).toFixed(1)} KiB)\n`);
}

async function main(argv) {
  const options = parseArgs(argv);
  await withWebApp((load) => generate(load, options));
}

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
});
