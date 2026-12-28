#!/usr/bin/env node
/**
 * The pictures Settings ▸ Paper shows a paper style in: a crease pattern, a simulation, a
 * folded figure and a diagram step.
 *
 * Each is worked out once, offline, by the code the app draws such a picture with, and kept
 * as that code leaves it before any ink: faces and lines in the order they are drawn, what
 * each line is, and which way each lit face is turned. The settings page paints them with the
 * app's own painter, so a change of colour, pen or light shows as it will everywhere else.
 *
 * ## A crane, a tube of diamonds and a penguin
 *
 * The pattern and the step come from the crane the app ships
 * (`apps/web/public/examples/Crane.osf`), from the steps of its diagram that show them.
 *
 * The simulation is Yoshimaru Yoshimura's diamonds, which curl the sheet into a tube as they
 * fold: their crease pattern is made here.
 *
 * The folded figure is Brandon Wong's penguin, which the start screen shows too and
 * credits (`apps/web/src/components/start/startFigures.ts`): folded in 3D by the kernel, as
 * the `G` key folds it, with its layers opened by the solver behind the app's own Spread. Its
 * crease pattern is an input and not a fixture. Neither that file nor anything it could be
 * read back from may be in this repository, so only the paper that shows is kept: no hidden
 * layers, no fold angles, no flat sheet.
 *
 * ## Usage
 *
 * ```sh
 * # CORPUS is $ORISTUDIO_NON_FLAT_CORPUS_DIR.
 * node scripts/generate-paper-style-pictures.mjs \
 *   --penguin "$CORPUS/plant/penguin_other_angles_upright.osf"
 * ```
 *
 * `--out PATH` writes somewhere else, to look at the pictures before replacing them.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { foldWithKernel } from './lib/kernel-fold.mjs';
import { engineOf, REPO, WEB, withWebApp } from './lib/web-app-modules.mjs';

const USAGE = 'usage: generate-paper-style-pictures.mjs --penguin <input.osf> [--out PATH]';

const CRANE = join(WEB, 'public/examples/Crane.osf');
const OUT = join(WEB, 'src/components/settings/paper/paperPictures.json');

/** The size every picture is drawn at, in its own px: a pen of 1 pt is 4/3 of one. */
const SIZE = [400, 296];
/** The least room round a model, in the same px. */
const MARGIN = 16;

/** The crane's steps, counted from 1 as the diagram counts them. */
const COLLAPSE_STEP = 7;
/** The last step folded from a crease pattern: the one with every crease of the crane on it. */
const WHOLE_PATTERN_STEP = 32;

/**
 * The tube: how many diamonds go round it, how many rows of half ones it is long, how high such a row
 * is in halves of a diamond, and how far it is folded. Looked at into its open end, which shows the
 * back of the paper too, and from where no ridge lies right over the valley behind it.
 */
const TUBE = {
  around: 4,
  rows: 8,
  tall: 0.6,
  foldPercent: 50,
  view: { yaw: 0.62, pitch: 0.93, zoom: 1 },
};

/**
 * How the penguin is looked at. Upright, and a little from above, so that its beak, its
 * eyes, its flippers and its feet all show: chosen by eye, since which end of a folded model
 * is up is not something its geometry says.
 */
const PENGUIN = {
  component: 0,
  spread: 1.72,
  view: {
    yaw: 0.493,
    pitch: -1.6743,
    roll: -1.68,
    zoom: 1,
    orient: [0.69584, 0, -0.7182, 0.09669, -0.9909, 0.09368, -0.71166, -0.13462, -0.6895],
  },
};

const round = (value) => {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
};

/** The crane example: its crease pattern in the kernel, and its diagram's steps. */
async function openCrane(load) {
  const { workspace } = JSON.parse(readFileSync(CRANE, 'utf8'));
  await engineOf(load, 'oristudio-cp-wasm');
  const { oristudioCpWorkerApi } = await load('/src/workers/oristudioCpWorkerApi.ts');
  const { loadCpDocument } = await load('/src/diagram/capture/loadedCpDocument.ts');
  const pattern = await loadCpDocument(
    oristudioCpWorkerApi,
    workspace.creasePattern.creasePattern.document
  );
  const { steps } = workspace.diagrams[0];
  const { chooseStepCreases, knownCreasesOf } = await load(
    '/src/diagram/capture/captureCreases.ts'
  );
  const step = (number) => steps[number - 1];
  return {
    pattern,
    step,
    creasesOf(number) {
      const { source } = step(number);
      const { document, sheets } = pattern;
      const choice = chooseStepCreases(document, source.scope, sheets, knownCreasesOf(source));
      if (choice.status !== 'found')
        throw new Error(`step ${number}'s creases are ${choice.status}`);
      return choice.creases;
    },
  };
}

/** The lines of the crane's whole crease pattern, its coloured side up: its folds in the fold pens. */
async function patternPicture(load, crane) {
  const { creasePatternScene } = await load('/src/diagram/capture/creasePatternScene.ts');
  const creases = crane.creasesOf(WHOLE_PATTERN_STEP);
  const scene = creasePatternScene(crane.pattern.document, creases, 0, { flipped: true });
  const roles = { 'diagram-mountain': 'mountain', 'diagram-valley': 'valley' };
  return placed({
    ...scene,
    items: scene.items
      .filter((item) => item.kind === 'line')
      .map((item) => ({ ...item, role: roles[item.role] ?? item.role })),
  });
}

/**
 * The crease pattern of a tube of diamonds, as FOLD: their sides are mountains, and a valley goes
 * across each.
 */
function tubePattern({ around, rows, tall }) {
  const fold = { vertices_coords: [], edges_vertices: [], edges_assignment: [] };
  const right = 2 * around;
  const corners = new Map();
  const corner = (x, row) => {
    const at = `${x} ${row}`;
    if (!corners.has(at)) corners.set(at, fold.vertices_coords.push([x, row * tall]) - 1);
    return corners.get(at);
  };
  const crease = (from, to, assignment) => {
    fold.edges_vertices.push([corner(...from), corner(...to)]);
    fold.edges_assignment.push(assignment);
  };
  // A diamond has a corner at every other place of a row, and the next row's are between them.
  const isCorner = (x, row) => (x + row) % 2 === 0;
  for (let row = 0; row <= rows; row += 1) {
    const across = Array.from({ length: right + 1 }, (_, x) => x).filter(
      (x) => isCorner(x, row) || x === 0 || x === right
    );
    for (let i = 1; i < across.length; i += 1)
      crease([across[i - 1], row], [across[i], row], row === 0 || row === rows ? 'B' : 'V');
    if (row === rows) break;
    for (const side of [0, right]) crease([side, row], [side, row + 1], 'B');
    for (let x = 0; x < right; x += 1) {
      const [left, next] = isCorner(x, row) ? [row, row + 1] : [row + 1, row];
      crease([x, left], [x + 1, next], 'M');
    }
  }
  return fold;
}

/** The tube in the app's simulator, part way through its folding. */
async function simulationPicture(load) {
  const simulator = await load(join(REPO, 'packages/origami-simulator/src/index.ts'));
  const { parseImportedCreasePatternFromFold } = await load('/src/lib/creasePatternImport.ts');
  const { foldScaledForSolver } = await load('/src/simulator/simulatorSession.ts');

  const source = { format: 'fold', filename: 'Tube.fold', path: null };
  const { foldArtifacts } = parseImportedCreasePatternFromFold(tubePattern(TUBE), source);
  const model = new simulator.OrigamiModel(
    simulator.prepareFoldModel(foldScaledForSolver(foldArtifacts.simulation_model.fold), {
      triangulate: true,
      auxLines: true,
    })
  );
  // Raised as a hand on the slider raises it, and left to come to rest.
  const solver = new simulator.ReferenceSolver(model, { foldPercent: 0 });
  for (let percent = 0; percent < TUBE.foldPercent; percent += 0.5) {
    solver.setFoldPercent(percent);
    solver.step(60);
  }
  solver.setFoldPercent(TUBE.foldPercent);
  solver.step(6000);

  const positions = Float32Array.from(model.positions);
  const topology = simulator.meshTopologyFor(model.prepared);
  const center = simulator.centroid(positions);
  const camera = simulator.cameraUniforms(
    TUBE.view,
    center,
    simulator.boundingRadius(positions, center),
    900,
    900
  );
  const faceGroups = simulator.sourceFaceGroups(topology);
  const scene = simulator.meshToPaperScene(positions, topology, camera, {
    sheet: simulator.sheetExtent(model.originalPositions),
    faceGroups,
  });
  const corner = (index) =>
    simulator.toViewSpace(...positions.subarray(3 * index, 3 * index + 3), camera);
  const triangles = Array.from(faceGroups, (_, triangle) =>
    [0, 1, 2].map((k) => corner(topology.faceIndices[3 * triangle + k]))
  );
  const trianglesOf = Map.groupBy(triangles.keys(), (triangle) => faceGroups[triangle]);

  // A face with other paper between its pieces is painted in its pieces' places. The first of them
  // brings the rest of it, or the page would show as a hairline wherever two of them meet.
  const shown = scene.items.filter(({ hidden }) => !hidden);
  const pieces = Map.groupBy(
    shown.filter(({ kind }) => kind === 'face'),
    ({ face, side }) => `${face} ${side}`
  );
  const first = new Map(
    [...pieces.values()].map((of) => [of[0], of.flatMap(({ rings }) => rings)])
  );
  const items = creasesJoined(shown).map((item) =>
    first.has(item) ? { ...item, rings: first.get(item) } : item
  );
  const picture = placed({ ...scene, items }, ({ face }) =>
    normalOf(trianglesOf.get(face).map((triangle) => triangles[triangle]))
  );
  return { ...picture, items: linesCutToShow(picture.items) };
}

/**
 * Each crease that was cut in pieces as one line again, where no paper is painted between them. In
 * pieces, its dashes would start anew at every cut, and it would be darker there when it is faint.
 */
function creasesJoined(items) {
  let faces = 0;
  const creases = Map.groupBy(items, (item) => {
    if (item.kind === 'face') return (faces += 1);
    const { a, b } = item.whole ?? item;
    return `${faces} ${a} ${b}`;
  });
  return [...creases.values()].flatMap((pieces) => {
    if (pieces.length === 1) return pieces;
    const { a: start } = pieces[0].whole;
    const lines = [];
    for (const piece of pieces.sort((p, q) => distance(start, p.a) - distance(start, q.a))) {
      const last = lines.at(-1);
      if (last && distance(last.b, piece.a) < 1e-6)
        lines.splice(-1, 1, { ...last, b: piece.b, joined: [last.joined[0], piece.joined[1]] });
      else lines.push(piece);
    }
    return lines;
  });
}

/** How far a line goes on under the paper that hides the rest of it, so that a wide pen's end is under it. */
const UNDER = 3;

/**
 * Items as the file has them, without what the paper hides of their lines. That is painted over, but a
 * wide pen's ink came out past the paper's edge. Where less than a px of a line shows, it is nothing
 * but such ink.
 */
function linesCutToShow(items) {
  return items.flatMap((item, index) => {
    if (isFace(item)) return [item];
    const over = items
      .slice(index + 1)
      .filter(isFace)
      .map(ringsOf);
    const [role, [ax, ay, bx, by], joined, ...rest] = item;
    const length = distance([ax, ay], [bx, by]);
    const under = UNDER / length;
    const at = (t, off = 0) => [
      ax + t * (bx - ax) - (off * (by - ay)) / length,
      ay + t * (by - ay) + (off * (bx - ax)) / length,
    ];
    // Paper that ends along the line hides none of it, and rounding has put that to either side.
    const shows = (t) =>
      [-0.15, 0, 0.15].some((off) => !over.some((rings) => holds(rings, at(t, off))));
    const cuts = cutsAlong(at(0), at(1), sidesOf(over.flat()));
    const runs = [];
    for (let i = 0; i + 1 < cuts.length; i += 1) {
      const [from, to] = [cuts[i], cuts[i + 1]];
      if (!shows((from + to) / 2)) continue;
      const last = runs.at(-1);
      if (last && from - last.to <= 2 * under) {
        last.to = to;
        last.seen += to - from;
      } else runs.push({ from, to, seen: to - from });
    }
    return runs
      .filter(({ seen }) => seen * length >= 1)
      .map(({ from, to }) => {
        const [start, end] = [Math.max(0, from - under), Math.min(1, to + under)];
        const ends = (start === 0 ? joined & 1 : 0) + (end === 1 ? joined & 2 : 0);
        return [role, [...at(start), ...at(end)].map(round), ends, ...rest];
      });
  });
}

/** The penguin folded in 3D, its layers spread: every fold an edge, as a folded figure draws it. */
async function foldedPicture(load, source) {
  const model = foldWithKernel({ source, component: PENGUIN.component, document: 0, solution: 1 });
  const { solve_spatial_spread } = await engineOf(load, 'oristudio-layer-spread-wasm');
  const { cameraUniforms } = await load(join(REPO, 'packages/origami-simulator/src/index.ts'));
  const { visibleFragments } = await load(join(REPO, 'packages/layer-spread/src/index.ts'));
  const spread = await load('/src/cp-workspace/folded/folded3dSpread.ts');
  const { posedMesh } = await load('/src/paper3d/posedMesh.ts');
  const { projectSpatialMesh, spatialPaperScene } = await load(
    '/src/paper3d/folded3dSpatialScene.ts'
  );
  const { DEFAULT_PAPER_STYLE } = await load('/src/lib/paper/paperStyle.ts');

  const solution = solve_spatial_spread(spread.spatialSource(model).input);
  const mesh = posedMesh(spread.spatialBaseMesh(model, null, solution), PENGUIN.spread);
  const camera = cameraUniforms(PENGUIN.view, mesh.center, mesh.radius, 900, 900);
  const scene = spatialPaperScene(mesh, camera, DEFAULT_PAPER_STYLE);

  // The faces that show are the projection's fragments, in its order: each knows its triangle.
  const projection = projectSpatialMesh(mesh, camera);
  const fragments = visibleFragments(projection.projected);
  const shown = scene.items.filter((item) => item.kind === 'face' && !item.hidden);
  if (
    shown.length !== fragments.length ||
    shown.some((face, k) => face.face !== fragments[k].face)
  ) {
    throw new Error('the figure and its fragments are not the same faces');
  }
  const pieces = shown.map((face, k) => ({
    ...face,
    corners: projection.projected.triangles[fragments[k].triangle].map(
      (v) => projection.corners[v].view
    ),
  }));
  // What shows of a face of the pattern is one face of several rings: filled one by one, its pieces
  // would have a hairline of the page between them.
  const faces = [...Map.groupBy(pieces, ({ face, side }) => `${face} ${side}`).values()].map(
    (of) => ({
      ...of[0],
      rings: of.flatMap(({ rings }) => rings),
      normal: normalOf(of.map(({ corners }) => corners)),
    })
  );
  const lines = scene.items
    .filter((item) => item.kind === 'line')
    .map((line) => ({ ...line, role: 'edge' }));
  return placed({ ...scene, items: [...faces, ...lines] }, ({ normal }) => normal);
}

/** The collapse as the crane's diagram draws it, on the pale side, with its arrows. */
async function stepPicture(load, crane) {
  const { readPaperScene } = await load('/src/lib/paper/paperSceneValidate.ts');
  const { picture, annotations } = crane.step(COLLAPSE_STEP);
  const scene = readPaperScene(JSON.parse(picture.sceneJson));
  const items = scene.items.map((item) =>
    item.kind === 'face' ? { ...item, side: 'back' } : item
  );
  const { at, ...drawn } = placed({ ...scene, items });
  const [x, y] = at([scene.bounds.minX, scene.bounds.minY]);
  const [right, bottom] = at([scene.bounds.maxX, scene.bounds.maxY]);
  return {
    ...drawn,
    // What the arrows' ends are measured on: the picture's own frame.
    frame: [x, y, right - x, bottom - y].map(round),
    annotations: annotations.map(({ id: _, ...arrow }) => ({
      ...arrow,
      from: arrow.from.map(share),
      to: arrow.to.map(share),
      bend: share(arrow.bend),
    })),
  };
}

const share = (value) => Math.round(value * 1e4) / 1e4;

/**
 * Which way the paper of these triangles is turned on the whole, for a face bends a little: to the
 * eye, and one long. View space, y up, z toward the eye.
 */
function normalOf(triangles) {
  const sum = [0, 0, 0];
  for (const [a, b, c] of triangles) {
    const u = b.map((v, i) => v - a[i]);
    const v = c.map((w, i) => w - a[i]);
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const toEye = cross[2] < 0 ? -1 : 1;
    cross.forEach((w, i) => (sum[i] += toEye * w));
  }
  const length = Math.hypot(...sum);
  if (!(length > 0)) return [0, 0, 1];
  return sum.map((w) => Math.round((w * 1e3) / length) / 1e3);
}

/**
 * What shows of a scene, set in the middle of a picture: as `paperPictures.ts` reads it.
 *
 * A face is `[side, normal or 0, ring, …]`, 0 the paper's front and 1 its back, a ring its
 * corners' coordinates one after the other. A line is
 * `[role, [x1, y1, x2, y2], joined, retreats]`, and for an aux crease in pieces the ends of the
 * whole crease after that: `joined` and `retreats` say it of either end, 1 for the first and 2
 * for the second, `retreats` of the whole crease where there is one.
 */
function placed(scene, normalOfFace = () => 0) {
  const shown = scene.items.filter((item) => !item.hidden);
  const points = shown.flatMap((item) =>
    item.kind === 'face' ? item.rings.flat() : [item.a, item.b]
  );
  const [xs, ys] = [0, 1].map((axis) => points.map((point) => point[axis]));
  const [minX, maxX, minY, maxY] = [min(xs), max(xs), min(ys), max(ys)];
  const scale = Math.min(
    (SIZE[0] - 2 * MARGIN) / (maxX - minX),
    (SIZE[1] - 2 * MARGIN) / (maxY - minY)
  );
  const at = ([x, y]) => [
    SIZE[0] / 2 + (x - (minX + maxX) / 2) * scale,
    SIZE[1] / 2 + (y - (minY + maxY) / 2) * scale,
  ];
  const flat = (...ends) => ends.flatMap((end) => at(end).map(round));
  const bits = ([first, second] = [false, false]) => (first ? 1 : 0) + (second ? 2 : 0);

  const items = [];
  for (const item of shown) {
    if (item.kind === 'face') {
      const rings = item.rings
        .map((ring) => cornersOf(ring.map((corner) => at(corner).map(round))).flat())
        .filter((ring) => ring.length);
      if (rings.length === 0) continue;
      items.push([item.side === 'back' ? 1 : 0, normalOfFace(item), ...rings]);
      continue;
    }
    const line = flat(item.a, item.b);
    if (line[0] === line[2] && line[1] === line[3]) continue;
    const whole = item.role === 'aux' ? item.whole : undefined;
    items.push([
      item.role,
      line,
      bits(item.joined),
      item.role === 'aux' ? bits((whole ?? item).onBoundary) : 0,
      ...(whole ? [flat(whole.a, whole.b)] : []),
    ]);
  }
  return {
    sheet: round(scene.sheet * scale),
    items,
    rims: [0, 1].map((side) => rimOf(items.filter(isFace), side)),
    at,
  };
}

const isFace = ([kind]) => typeof kind === 'number';

/** The corners of a face as the file has it, ring by ring. */
const ringsOf = ([, , ...rings]) =>
  rings.map((ring) => ring.flatMap((_, i) => (i % 2 ? [] : [[ring[i], ring[i + 1]]])));

/** The sides of rings, each as its ends. */
const sidesOf = (rings) =>
  rings.flatMap((ring) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]));

/** Where `a`–`b` crosses any of these lines, as shares of the way along it, from 0 to 1 and with both. */
function cutsAlong(a, b, lines) {
  const cuts = [0, 1];
  for (const line of lines) {
    const t = crossing(a, b, ...line);
    if (t !== null) cuts.push(Math.min(1, Math.max(0, t)));
  }
  return cuts.sort((s, t) => s - t);
}

const min = (values) => values.reduce((least, value) => Math.min(least, value), Infinity);
const max = (values) => values.reduce((most, value) => Math.max(most, value), -Infinity);

/** The area in a ring, less than nothing when it goes round the other way. */
function areaOf(ring) {
  return ring.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = ring[(i + 1) % ring.length];
    return sum + (x * nextY - nextX * y) / 2;
  }, 0);
}

/**
 * A ring without the corners rounding brought together; empty when it holds no paper. They all go
 * round one way: Safari leaves a gap between two of one face that do not.
 */
function cornersOf(ring) {
  const kept = ring.filter((corner, i) => distance(corner, ring[(i + 1) % ring.length]) > 0);
  const area = areaOf(kept);
  if (Math.abs(area) < 1e-9) return [];
  return area > 0 ? kept : kept.toReversed();
}

/** How far to either side of an edge the paper is looked at: less of it than that is under the line. */
const BESIDE = [0.4, 0.8, 1.2];

/**
 * The outline of what shows of one side of the paper, as an SVG path: what the page rings when
 * that side's colour is pointed at.
 *
 * Every edge of every face is cut where it meets another, and a piece is kept where the side
 * showing is `side` all along one hand of it and nowhere along the other.
 */
function rimOf(faces, side) {
  const paper = faces.map((face) => ({ shown: face[0], rings: ringsOf(face) }));
  const showing = (point) => paper.findLast(({ rings }) => holds(rings, point))?.shown;
  const edges = sidesOf(paper.flatMap(({ rings }) => rings));
  const kept = new Map();
  for (const [a, b] of edges) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(dx, dy);
    if (length < 0.5) continue;
    const cuts = cutsAlong(a, b, edges);
    for (let i = 0; i + 1 < cuts.length; i += 1) {
      const [from, to] = [cuts[i], cuts[i + 1]];
      if ((to - from) * length < 0.4) continue;
      const [x, y] = [a[0] + (dx * (from + to)) / 2, a[1] + (dy * (from + to)) / 2];
      const [left, right] = [1, -1].map((hand) =>
        BESIDE.map((far) => {
          const by = (hand * far) / length;
          return showing([x - by * dy, y + by * dx]) === side;
        })
      );
      const parts = (one, other) => one.every(Boolean) && !other.some(Boolean);
      if (!parts(left, right) && !parts(right, left)) continue;
      const ends = [from, to].map((t) => [round(a[0] + dx * t), round(a[1] + dy * t)]);
      kept.set([...ends].map(String).sort().join(' '), ends);
    }
  }
  return pathOf([...kept.values()]);
}

/** Whether a point lies in paper of these rings: even-odd, as they are filled. */
function holds(rings, [x, y]) {
  let inside = false;
  for (const ring of rings) {
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    });
  }
  return inside;
}

/** How far along `a`–`b` it crosses `c`–`d`, or null when it does not. */
function crossing(a, b, c, d) {
  const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const turn = ux * vy - uy * vx;
  if (Math.abs(turn) < 1e-9) return null;
  const t = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / turn;
  const u = ((c[0] - a[0]) * uy - (c[1] - a[1]) * ux) / turn;
  return t >= -1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6 ? t : null;
}

/** Pieces of outline joined end to end into an SVG path. Ends a hair apart are one corner. */
function pathOf(pieces) {
  const corners = [];
  const cornerAt = (point) => {
    const found = corners.findIndex((corner) => distance(corner, point) < 0.45);
    return found >= 0 ? found : corners.push(point) - 1;
  };
  const left = new Map();
  for (const ends of pieces) {
    const [i, j] = ends.map(cornerAt).sort((s, t) => s - t);
    if (i !== j) left.set(`${i} ${j}`, [i, j]);
  }
  const pull = (corner) => {
    for (const [key, [i, j]] of left) {
      if (i !== corner && j !== corner) continue;
      left.delete(key);
      return i === corner ? j : i;
    }
    return null;
  };
  let path = '';
  while (left.size > 0) {
    // From a loose end, where there is one: a run started in its middle comes out in two.
    const degree = new Map();
    for (const ends of left.values()) {
      for (const end of ends) degree.set(end, (degree.get(end) ?? 0) + 1);
    }
    const loose = [...degree].find(([, count]) => count % 2 === 1)?.[0];
    const run = [loose ?? [...degree.keys()][0]];
    for (let next = pull(run[0]); next !== null; next = pull(next)) run.push(next);
    const line = straightened(run.map((corner) => corners[corner]));
    if (line.reduce((sum, point, i) => sum + (i ? distance(line[i - 1], point) : 0), 0) < 3)
      continue;
    const closed = run[0] === run.at(-1);
    const drawn = closed ? line.slice(0, -1) : line;
    path += `M${drawn.map((point) => point.join(' ')).join('L')}${closed ? 'Z' : ''}`;
  }
  return path;
}

/** A run without the corners it goes straight through. Where it turns back on itself is an end of it. */
function straightened(run) {
  const kept = [run[0]];
  for (let i = 1; i + 1 < run.length; i += 1) {
    const [a, b, c] = [kept.at(-1), run[i], run[i + 1]];
    const off = Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0]));
    const back = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0;
    if (back || off / Math.max(1e-6, distance(a, c)) > 0.25) kept.push(b);
  }
  return [...kept, run.at(-1)];
}

function distance(a, b) {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** One item to a line, so a change to one picture reads as a change to that one. */
function written(pictures) {
  const lines = Object.entries(pictures).map(([id, { at: _, items, ...rest }]) => {
    const head = JSON.stringify({ ...rest, items: [] }).slice(0, -2);
    return `${JSON.stringify(id)}:${head}\n${items.map((item) => JSON.stringify(item)).join(',\n')}\n]}`;
  });
  return `{"version":1,"size":${JSON.stringify(SIZE)},"pictures":{\n${lines.join(',\n')}\n}}\n`;
}

async function main(argv) {
  const options = { penguin: null, out: OUT };
  for (let i = 0; i < argv.length; i += 2) {
    const value = argv[i + 1];
    if (argv[i] === '--penguin' && value) options.penguin = value;
    else if (argv[i] === '--out' && value) options.out = resolve(value);
    else throw new Error(USAGE);
  }
  if (!options.penguin) throw new Error(USAGE);

  const pictures = await withWebApp(async (load) => {
    const crane = await openCrane(load);
    return {
      pattern: await patternPicture(load, crane),
      simulation: await simulationPicture(load),
      folded: await foldedPicture(load, options.penguin),
      step: await stepPicture(load, crane),
    };
  });
  const json = written(pictures);
  writeFileSync(options.out, json);
  for (const [id, { items }] of Object.entries(pictures)) {
    process.stderr.write(`${id}: ${items.length} faces and lines\n`);
  }
  process.stderr.write(`wrote ${options.out} (${(json.length / 1024).toFixed(1)} KiB)\n`);
}

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`${error.stack ?? error.message}\n`);
  process.exit(1);
});
