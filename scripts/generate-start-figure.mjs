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
 * ## The crease pattern is an input, not a fixture
 *
 * The designs are other people's. Neither the source file nor anything it could be
 * read back from may be in this repository, which is why only the visible paper is
 * stored: no hidden layers, no fold angles, no flat sheet. Point `--source` at a
 * file on disk and commit only what lands in `--out`.
 *
 * ## Usage
 *
 * ```sh
 * # The Christmas Tree Card, standing open. MODELS is the folder treecard.osf is in.
 * node scripts/generate-start-figure.mjs \
 *   --source "$MODELS/treecard.osf" --component 39 \
 *   --orient -1.5708,0,1.5708 --yaw 0.86 \
 *   --out apps/web/public/start/christmas-tree-card.json
 *
 * # The penguin. CORPUS is $ORISTUDIO_NON_FLAT_CORPUS_DIR.
 * node scripts/generate-start-figure.mjs \
 *   --source "$CORPUS/plant/penguin_other_angles.osf" --component 0 \
 *   --orient 3.1236,1.2208,1.5508 \
 *   --out apps/web/public/start/penguin.json
 * ```
 *
 * To add a model: run this once with no `--orient`, describe the figure in
 * `apps/web/src/components/start/startFigures.ts`, then stand it up in the dev
 * server's `/start-figure-tuner.html?figure=<id>`, which prints the command to run
 * again with the angles it was given.
 *
 * ## Options
 *
 * - `--source PATH` — `.osf` project or `.fold` document. Required.
 * - `--component N` — keep the Nth connected component (descending vertex
 *   count). A canvas can hold several unrelated designs on one sheet, or the
 *   steps of one.
 * - `--document N` — which `workspace.documents` entry of an `.osf` to read.
 * - `--solution N` — which layer ordering, 1-based. A folded state can have
 *   several; the penguin has eight, and `G` shows this one first.
 * - `--out PATH` — where to write the figure. Defaults to
 *   `apps/web/public/start/<source stem>.json`.
 * - `--yaw R` — the angle it rests at, in radians, turned from its front.
 * - `--orient RX,RY,RZ` — a fixed model-space rotation in radians, applied
 *   before the camera. This is what stands the figure up: the kernel hands back
 *   a figure in the paper's frame, where the paper normal is vertical, and a
 *   hero figure wants the design's own line of symmetry vertical instead. There
 *   is no way to derive it — for a folded form with no dominant long axis, which
 *   end is "up" is a fact about the design, not about the point cloud — so it is
 *   chosen by eye and recorded here.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { readFoldDocument } from './osf-fold-projection.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const USAGE = `usage: generate-start-figure.mjs --source <input.osf|input.fold>
  [--component N] [--document N] [--solution N] [--out PATH]
  [--yaw R] [--orient RX,RY,RZ]`;

function parseArgs(argv) {
  const options = {
    source: null,
    component: null,
    document: 0,
    solution: 1,
    out: null,
    yaw: 0,
    orient: [0, 0, 0],
  };
  const numeric = {
    '--component': 'component',
    '--document': 'document',
    '--solution': 'solution',
    '--yaw': 'yaw',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--source') options.source = argv[(i += 1)];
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
  if (!options.source) throw new Error(USAGE);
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
  const document = readFoldDocument(options.source, {
    document: options.document,
    component: options.component,
  });
  const scratch = mkdtempSync(join(tmpdir(), 'start-figure-'));
  try {
    const foldPath = join(scratch, 'pattern.fold');
    writeFileSync(foldPath, JSON.stringify(document));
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
        foldPath,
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

/**
 * Run `fn` with a loader for the web app's own modules, so the figure is reduced by the
 * code the app draws folded models with and not by a second copy of it.
 *
 * Without the app's config, for the reasons `apps/web/scripts/prerender-landing.mjs`
 * gives: nothing in it has to do with running a function, and some of it would act.
 */
async function withWebApp(fn) {
  const vite = await createServer({
    root: join(REPO, 'apps/web'),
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

function defaultOut(source) {
  const stem = basename(source, extname(source));
  return join(REPO, 'apps/web/public/start', `${stem}.json`);
}

async function main(argv) {
  const options = parseArgs(argv);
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

  const asset = await withWebApp(async (load) => {
    const { START_FIGURE_VERSION } = await load('/src/components/start/startFigureAsset.ts');
    const { startFigureSurface } = await load('/src/components/start/startFigureSurface.ts');
    return {
      version: START_FIGURE_VERSION,
      // Provenance, not decoration: the asset is the only thing committed, so if
      // nobody can tell what produced it, nobody can regenerate it.
      source: basename(options.source),
      document: options.document,
      component: options.component,
      solution: options.solution,
      view: { yaw: options.yaw, orient: options.orient },
      surface: startFigureSurface(model),
    };
  });

  const out = resolve(options.out ?? defaultOut(options.source));
  mkdirSync(dirname(out), { recursive: true });
  const json = `${JSON.stringify(asset)}\n`;
  writeFileSync(out, json);
  process.stderr.write(`wrote ${out} (${(Buffer.byteLength(json) / 1024).toFixed(1)} KiB)\n`);
}

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
});
