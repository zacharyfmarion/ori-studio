/**
 * SPIKE (branch claude/fold-insert-real-folds-spike): reference only, never
 * merged. What Insert's walk does with a real fold X — a valley or mountain
 * fold — that should not change the steps after it.
 *
 * X is a small fold of one sheet corner K: the triangle T cut off by the line
 * L through the points a leg's length from K along its two edges, folded
 * over L onto the paper beside it. Built as the Valley or Mountain tool
 * builds it (two clicks along L, the top flap at the line), and checked to
 * crease exactly the segment of L across T.
 *
 * Before the walk, X is classed from the old replay's states along the path
 * on screen, in Fold's model frame (every state flat; a later 3D state skips
 * it). R is T and its image over L at the step X goes in after; R's paper is
 * the paper lying in R there, on the sheet.
 *
 * - At X's parent: R holds one layer (`covered_at_parent`), and the paper
 *   beyond L on K's side is T's alone (`beyond_line_at_parent`), so the fold
 *   moves T and nothing else.
 * - Later steps of the path (each old state): R holds the same paper, one
 *   layer, at the same place (`covered`, `moved`); no crease made after X's
 *   parent crosses R's paper (`creased`); no stored point of the step's op
 *   or choices lies on R's paper (`located_<roles>`, a Repeat's entries
 *   included). The first that fails makes X `interacting`, at that step;
 *   none, X is `disjoint`.
 * - Skipped outright: a later Import CP (`cp_jump`), an Unfold to step whose
 *   target is at or above X's parent (`unfold_above`), a Repeat whose range
 *   would hold X (`repeat_range`), a locked step (`locked`); and before any
 *   interaction, a later 3D state (`later_3d`) or a step that did not land
 *   before (`old_unlanded`).
 *
 * After the walk, the commutation check: on each old state of the path under
 * X where X can still be folded as it was (`commutable`: T flat in one piece,
 * R's paper alone and one layer where T now lies, nothing else beyond L),
 * the same stored X (valley and mountain swapped where T now shows its other
 * side) is folded, and its fingerprint held to the walk's state for that
 * step. Where it is the same, the walk's state is X folded on the old one:
 * X, then the steps, or the steps, then X.
 */
import type { Point } from '../../lib/geometry';
import {
  applyIsometry,
  clipConvex,
  insideConvex,
  invertIsometry,
  lineThrough,
  polygonArea,
  polygonCentroid,
  sideOf,
  toPoint,
} from '../canvas/foldCanvasGeometry';
import { foldPickIndex } from '../canvas/foldPicking';
import { canonicalJson } from '../document/foldDigest';
import {
  rebaseFoldSteps,
  type FoldRebaseComparison,
  type FoldRebaseNode,
  type FoldRebasePort,
} from '../document/foldRebase';
import {
  foldReaderActivePath,
  initialFoldReaderState,
  withFoldCursor,
  type FoldReaderState,
} from '../document/foldReaderState';
import { createFoldReplayer, type FoldReplayProgress } from '../document/foldReplay';
import {
  isLockedStep,
  type FoldChoices,
  type FoldModelLine,
  type FoldOp,
  type FoldSequenceDocument,
  type FoldStepNode,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import { foldInsertTarget, insertFoldStep } from '../document/foldSequenceEdits';
import { foldStepTree, subtreeIds } from '../document/foldStepTree';
import type { FoldWasmEngine } from '../engine/foldEngineCalls';
import type { FoldWasmCompoundEngine } from '../engine/foldEngineCompoundCalls';
import type { FoldIsometry, FoldScene } from '../engine/foldEngineWire';
import type { FlatFoldEngineCalls } from '../engine/foldFlatScenes.fixtures';
import { overlap, RepeatFailure, sameIsometry } from '../repeat/repeatGeometry';
import {
  compose,
  composePose,
  invertPose,
  placedApart,
  type RepeatPose,
} from '../repeat/repeatPose';
import { posesRepeatState, type RepeatState } from '../repeat/repeatState';
import { verifySameStep } from '../repeat/repeatVerification';
import { buildFoldStep, freePicksAlong, type FoldStepIntent } from '../tools/foldStepBuilder';
import type { FoldResolvedSeed } from '../tools/foldToolState';
import { lineSectionProbe, topFlapSeed } from '../tools/topFlapSeed';
import { mapFoldOpPoints } from './foldOpPoints';
import { foldInsertBridge, foldInsertMismatches, openedFoldSequences } from './foldRebase.fixtures';
import { rebaseReseatIn } from './foldRebaseCalls';
import { faceHolding } from './foldSameStep';

/** X's id: one no sequence holds. */
const X = 'fstep-real-fold-x';

export type RealFoldKind = 'valley' | 'mountain';

export interface RealFoldOptions {
  /** The leg, as a share of the sheet's shorter side. */
  legShare?: number;
  kinds?: readonly RealFoldKind[];
  /** Outline corners by index; absent for every corner. */
  corners?: readonly number[];
  /** The outline corner nearest this sheet point, in place of `corners`. */
  cornerAt?: SheetPoint;
  /** Where X goes, by `after` (null: the sheet), in place of the default positions. */
  afters?: readonly (string | null)[];
  /** Steps taken out of the document, with their subtrees, before anything runs. */
  dropSteps?: readonly string[];
  /** How many interacting Xs are walked per position: the rest are only counted. */
  interactingPerPosition?: number;
  /** After every step of the path as well, walking only disjoint Xs there. */
  everyStep?: boolean;
}

export interface RealFoldWasm {
  FoldEngine: new () => FoldWasmEngine & FoldWasmCompoundEngine & { free(): void };
}

export type RealFoldRow = Record<string, unknown> & { kind: string };
type Emit = (row: RealFoldRow) => void;

// ---------------------------------------------------------------------------
// A flat state's paper in the model frame

interface Paper {
  state: number;
  step: number;
  flipped: boolean;
  scene: FoldScene;
  /** Per face: its ring on the sheet, and its map from the sheet to the model frame. */
  faces: readonly { ring: Point[]; map: FoldIsometry }[];
  /** Per subface: its polygon in the model frame, and its faces top to bottom. */
  cells: readonly { polygon: Point[]; stack: readonly number[] }[];
  /** Creases and crease marks, on the sheet. */
  creases: readonly { a: Point; b: Point; madeAt: number; border: boolean }[];
}

function paperOf(flat: FlatFoldEngineCalls, state: number): Paper {
  const scene = flat.scene(state);
  const toModel = invertIsometry(scene.view_transform);
  return {
    state,
    step: flat.summary(state).step,
    flipped: scene.view.flipped,
    scene,
    faces: scene.faces.map((face, i) => {
      const transform = scene.face_transforms[i]!;
      const back = invertIsometry(transform);
      return {
        ring: face.outline.map((p) => applyIsometry(back, p)),
        map: compose(toModel, transform),
      };
    }),
    cells: scene.subfaces.map((cell) => ({
      polygon: cell.polygon.map((p) => applyIsometry(toModel, p)),
      stack: cell.faces_top_to_bottom,
    })),
    creases: [
      ...scene.creases.map((c) => ({
        a: c.from,
        b: c.to,
        madeAt: c.made_at,
        border: c.kind === 'border',
      })),
      ...(scene.crease_marks ?? []).map((m) => ({
        a: m.from,
        b: m.to,
        madeAt: m.made_at,
        border: false,
      })),
    ],
  };
}

const AREA_EPS = 1e-12;
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (a: number, b: number, scale: number) => Math.abs(a - b) <= 1e-9 + 1e-6 * scale;

interface Piece {
  face: number;
  polygon: Point[];
}

/** The paper over a region of convex pieces: each face's part of it, the deepest stack there, and the area covered. */
function paperOver(paper: Paper, region: readonly Point[][]) {
  const pieces: Piece[] = [];
  let deepest = 0;
  let area = 0;
  for (const cell of paper.cells) {
    for (const part of region) {
      const polygon = overlap(cell.polygon, part);
      if (polygon.length < 3) continue;
      const a = polygonArea(polygon);
      if (a <= AREA_EPS) continue;
      deepest = Math.max(deepest, cell.stack.length);
      area += a;
      for (const face of cell.stack) pieces.push({ face, polygon });
    }
  }
  return { pieces, deepest, area };
}

/** Whether a piece of `paper` is the same paper at the same place in `base`: each corner and the middle, back to the sheet and forward again. */
function samePaperAt(base: Paper, paper: Paper, piece: Piece): boolean {
  const back = invertIsometry(paper.faces[piece.face]!.map);
  return [...piece.polygon, polygonCentroid(piece.polygon)].every((m) => {
    const s = applyIsometry(back, m);
    return base.faces.some(
      (face) => insideConvex(face.ring, s, 1e-7) && dist(applyIsometry(face.map, s), m) < 1e-6
    );
  });
}

/** The paper area on the positive side of `line`, every layer counted. */
function paperBeyond(paper: Paper, line: FoldModelLine): number {
  let total = 0;
  for (const cell of paper.cells) {
    const clipped = clipConvex(cell.polygon, line, 1);
    if (clipped.length >= 3) total += polygonArea(clipped) * cell.stack.length;
  }
  return total;
}

/** Whether a segment runs through the inside of a convex polygon, not only along an edge or through a corner. */
function crossesInside(segment: { a: Point; b: Point }, polygon: readonly Point[]): boolean {
  let twice = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i]!;
    const q = polygon[(i + 1) % polygon.length]!;
    twice += p.x * q.y - q.x * p.y;
  }
  const orient = twice >= 0 ? 1 : -1;
  const { a, b } = segment;
  const d = { x: b.x - a.x, y: b.y - a.y };
  let t0 = 0;
  let t1 = 1;
  const normals: { p: Point; n: Point }[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i]!;
    const q = polygon[(i + 1) % polygon.length]!;
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length === 0) continue;
    const n = { x: (-(q.y - p.y) / length) * orient, y: ((q.x - p.x) / length) * orient };
    normals.push({ p, n });
    const num = n.x * (a.x - p.x) + n.y * (a.y - p.y);
    const den = n.x * d.x + n.y * d.y;
    if (Math.abs(den) < 1e-15) {
      if (num < 0) return false;
      continue;
    }
    const t = -num / den;
    if (den > 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  if (Math.hypot(d.x, d.y) * (t1 - t0) < 1e-7) return false;
  const t = (t0 + t1) / 2;
  const mid = { x: a.x + d.x * t, y: a.y + d.y * t };
  return normals.every(({ p, n }) => n.x * (mid.x - p.x) + n.y * (mid.y - p.y) > 1e-7);
}

// ---------------------------------------------------------------------------
// X's region

interface CornerRegion {
  corner: number;
  K: Point;
  A: Point;
  B: Point;
  /** T on the sheet. */
  triangle: Point[];
  /** L in the model frame at X's parent, its normal toward K. */
  line: FoldModelLine;
  /** R in the model frame: T, then its image over L. */
  model: Point[][];
  /** R's paper on the sheet. */
  sheetPieces: Point[][];
  /** T's area, and the paper area over R at X's parent. */
  area: number;
  covered: number;
}

/** The sheet's outline corners, counter-clockwise: a summary's. */
type Outline = readonly (readonly [number, number])[];

function cornerRegion(
  base: Paper,
  outline: Outline,
  corner: number,
  legShare: number
): CornerRegion | { skip: string } {
  const n = outline.length;
  const at = (k: number) => toPoint(outline[((k % n) + n) % n]! as [number, number]);
  const K = at(corner);
  const next = at(corner + 1);
  const prev = at(corner - 1);
  const xs = outline.map(([x]) => x);
  const ys = outline.map(([, y]) => y);
  const shorter = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const leg = legShare * shorter;
  const toNext = dist(K, next);
  const toPrev = dist(K, prev);
  if (leg > 0.45 * Math.min(toNext, toPrev)) return { skip: 'short_edge' };
  const cross = (next.x - K.x) * (prev.y - K.y) - (next.y - K.y) * (prev.x - K.x);
  if (cross <= 1e-12) return { skip: 'reflex_corner' };
  const A = { x: K.x + ((next.x - K.x) * leg) / toNext, y: K.y + ((next.y - K.y) * leg) / toNext };
  const B = { x: K.x + ((prev.x - K.x) * leg) / toPrev, y: K.y + ((prev.y - K.y) * leg) / toPrev };
  const triangle = [K, A, B];
  const area = polygonArea(triangle);

  const maps = base.faces
    .filter(({ ring }) => {
      const shared = overlap(ring, triangle);
      return shared.length >= 3 && polygonArea(shared) > AREA_EPS;
    })
    .map(({ map }) => map);
  const map = maps[0];
  if (!map) return { skip: 'corner_missing' };
  if (!maps.every((each) => sameIsometry(each, map))) return { skip: 'corner_folded' };
  const [Km, Am, Bm] = triangle.map((p) => applyIsometry(map, p)) as [Point, Point, Point];
  let line = lineThrough(Am, Bm);
  if (!line) return { skip: 'no_line' };
  if (sideOf(line, Km) < 0) line = { n: [-line.n[0], -line.n[1]], d: -line.d };
  const s = sideOf(line, Km);
  const image = { x: Km.x - 2 * s * line.n[0], y: Km.y - 2 * s * line.n[1] };
  const model = [
    [Km, Am, Bm],
    [image, Am, Bm],
  ];
  const over = paperOver(base, model);
  if (over.deepest > 1) return { skip: 'covered_at_parent' };
  if (!near(paperBeyond(base, line), area, area)) return { skip: 'beyond_line_at_parent' };
  const sheetPieces = over.pieces.map(({ face, polygon }) => {
    const back = invertIsometry(base.faces[face]!.map);
    return polygon.map((p) => applyIsometry(back, p));
  });
  return { corner, K, A, B, triangle, line, model, sheetPieces, area, covered: over.area };
}

/** How a later state treats R, or null where it leaves it be; with what told, for the rows. */
function interactionAt(
  region: CornerRegion,
  base: Paper,
  paper: Paper
): { reason: string; detail: string } | null {
  const over = paperOver(paper, region.model);
  if (over.deepest > 1) return { reason: 'covered', detail: `deepest ${over.deepest}` };
  if (!near(over.area, region.covered, region.covered))
    return {
      reason: over.area > region.covered ? 'covered' : 'moved',
      detail: `area ${(over.area / region.covered).toFixed(4)} of the parent's`,
    };
  const away = over.pieces.find((piece) => !samePaperAt(base, paper, piece));
  if (away) return { reason: 'moved', detail: `paper away, face ${away.face}` };
  const creased = paper.creases.find(
    (c) =>
      !c.border &&
      c.madeAt > base.step &&
      region.sheetPieces.some((piece) => crossesInside(c, piece))
  );
  return creased ? { reason: 'creased', detail: `made at ${creased.madeAt}` } : null;
}

/** An axiom's edge input's end (`op.line.inputs[1].a`): the edge is a line, which the re-seat cuts back to the part X leaves (`cutEdge`). */
const EDGE_END = /\.inputs\[\d+\]\.[ab]$/;

/**
 * The roles of the stored points of `op` and `choices` that lie on R's
 * paper, and how many axiom edge ends lie there, which locate a line rather
 * than a point and are not counted as locating on R.
 */
function locatedOn(
  region: CornerRegion,
  op: FoldOp,
  choices: FoldChoices | undefined
): { roles: string[]; edgeEnds: number } {
  const roles: string[] = [];
  let edgeEnds = 0;
  mapFoldOpPoints(
    op,
    choices,
    (point, path, role) => {
      const p = toPoint(point as [number, number]);
      if (!region.sheetPieces.some((piece) => insideConvex(piece, p, 1e-6))) return undefined;
      if (EDGE_END.test(path)) edgeEnds += 1;
      else roles.push(role);
      return undefined;
    },
    { descendRepeat: true }
  );
  return { roles, edgeEnds };
}

// ---------------------------------------------------------------------------
// X, as the Valley and Mountain tools build it

type XBuild =
  | {
      status: 'built';
      op: FoldOp;
      choices?: FoldChoices;
      scope: string;
      swapped: boolean;
      overridden: boolean;
    }
  | { status: 'unbuilt'; code: string };

function buildCornerX(
  flat: FlatFoldEngineCalls,
  base: Paper,
  region: CornerRegion,
  kind: RealFoldKind
): XBuild {
  const scene = base.scene;
  const index = foldPickIndex(scene, flat.landmarks(base.state, []), []);
  // L's ends, and K, as the folded pane draws them: the model frame through the view.
  const view = scene.view_transform;
  const [Km, Am, Bm] = region.model[0]! as [Point, Point, Point];
  const kScene = applyIsometry(view, Km);
  const sceneLine = lineThrough(applyIsometry(view, Am), applyIsometry(view, Bm));
  if (!sceneLine) return { status: 'unbuilt', code: 'no_line' };
  const picks = freePicksAlong(index, sceneLine);
  if (!picks) return { status: 'unbuilt', code: 'line_misses_paper' };
  for (const swapped of [false, true]) {
    // The top flap at the line, as the canvas resolves it (`useFoldLineSection`).
    const probe = lineSectionProbe(
      { tool: kind, lineMode: 'free', picks, swapped, override: null },
      index,
      null
    );
    if (!probe) return { status: 'unbuilt', code: 'no_line_to_section' };
    const sectioned = flat.crossSection(base.state, probe.line, probe.side);
    if (sectioned.status !== 'ok')
      return { status: 'unbuilt', code: `no_section_${sectioned.refusal.code}` };
    const seed: FoldResolvedSeed = topFlapSeed(sectioned.section);
    const intent: FoldStepIntent = {
      kind,
      precreaseDirection: 'valley',
      lineMode: 'free',
      picks,
      candidate: null,
      swapped,
      seed,
    };
    const built = buildFoldStep(intent, index);
    if (built.status === 'unlocated') return { status: 'unbuilt', code: 'unlocated' };
    if (built.status === 'refused') return { status: 'unbuilt', code: built.refused.refusal.code };
    // K's side must move: else Swap, as a folder would.
    if (Math.sign(sideOf(built.sceneLine, kScene)) !== built.movingSign) continue;
    let op = built.op;
    if (op.kind !== kind || !('line' in op) || op.line.via !== 'free')
      return { status: 'unbuilt', code: 'not_a_free_line' };
    // X's line is stored by two sheet points: kept on R's paper, so the
    // commutation check reads it through faces no later step moves.
    let overridden = false;
    const inR = (p: SheetPoint) =>
      region.sheetPieces.some((piece) => insideConvex(piece, toPoint(p), 1e-6));
    if (!op.line.through.every(inR)) {
      const lerp = (t: number): SheetPoint => [
        region.A.x + (region.B.x - region.A.x) * t,
        region.A.y + (region.B.y - region.A.y) * t,
      ];
      op = { ...op, line: { via: 'free', through: [lerp(0.25), lerp(0.75)] } };
      overridden = true;
    }
    // The moving point and the seed's points lie on T.
    let off = false;
    mapFoldOpPoints(op, built.choices, (point, _path, role) => {
      if (
        role === 'paper' &&
        !insideConvex(region.triangle, toPoint(point as [number, number]), 1e-6)
      )
        off = true;
      return undefined;
    });
    if (off) return { status: 'unbuilt', code: 'seed_off_corner' };
    return {
      status: 'built',
      op,
      ...(built.choices ? { choices: built.choices } : {}),
      scope: built.scope,
      swapped,
      overridden,
    };
  }
  return { status: 'unbuilt', code: 'wrong_side' };
}

/**
 * Whether X can be folded on a later state as it was on its parent, so that
 * folding it there is the fold the walk put first: T lies flat in one piece
 * wherever it went, the paper in R' (T and its image over L, both where T is
 * now) is R's own paper and one layer, and the paper beyond L is T's alone.
 * Null where it can, with whether T shows the same side as on X's parent
 * (else valley and mountain swap, as the viewer names them); else why not.
 */
function commutable(
  region: CornerRegion,
  base: Paper,
  paper: Paper
): { sameSide: boolean } | { invalid: string } {
  const holding = (p: Paper) =>
    p.faces.flatMap(({ ring, map }, i) => {
      const shared = overlap(ring, region.triangle);
      return shared.length >= 3 && polygonArea(shared) > AREA_EPS ? [{ i, map }] : [];
    });
  const here = holding(paper);
  const first = here[0];
  if (!first) return { invalid: 't_missing' };
  if (!here.every(({ map }) => sameIsometry(map, first.map))) return { invalid: 't_folded' };
  const [Km, Am, Bm] = region.triangle.map((p) => applyIsometry(first.map, p)) as [
    Point,
    Point,
    Point,
  ];
  let line = lineThrough(Am, Bm);
  if (!line) return { invalid: 'no_line' };
  if (sideOf(line, Km) < 0) line = { n: [-line.n[0], -line.n[1]], d: -line.d };
  const s = sideOf(line, Km);
  const image = { x: Km.x - 2 * s * line.n[0], y: Km.y - 2 * s * line.n[1] };
  const over = paperOver(paper, [
    [Km, Am, Bm],
    [image, Am, Bm],
  ]);
  if (over.deepest > 1) return { invalid: 'covered' };
  if (!near(over.area, region.covered, region.covered)) return { invalid: 'uncovered' };
  const ours = over.pieces.every(({ face, polygon }) => {
    const back = invertIsometry(paper.faces[face]!.map);
    return [...polygon, polygonCentroid(polygon)].every((m) => {
      const sheet = applyIsometry(back, m);
      return region.sheetPieces.some((piece) => insideConvex(piece, sheet, 1e-6));
    });
  });
  if (!ours) return { invalid: 'other_paper' };
  if (!near(paperBeyond(paper, line), region.area, region.area)) return { invalid: 'beyond' };
  const before = holding(base)[0];
  const sideUp = (p: Paper, i: number) => p.scene.faces[i]!.front_up;
  return { sameSide: before !== undefined && sideUp(base, before.i) === sideUp(paper, first.i) };
}

/**
 * At T, for a step the walk calls different where X commutes: the relative
 * test's own answer on the step's four states (`compareFoldSteps` reads them
 * so), and how far T's corners lie from where it now lies under two poses.
 * With P, Q T's poses at the old and new parent, R = Q∘P⁻¹ (X's reflection,
 * read at the parent) and M T's motion in the old step: `expected`, R∘M∘P,
 * which `verifyMirrored` measures T's landing against (its `frame` composed
 * with the old landing); `commuted`, M∘R∘P, the old motion carrying X's flap.
 */
function poseProbe(
  calls: Bridge['calls'],
  region: CornerRegion,
  states: { oldParent: number; old: number; newParent: number; now: number }
): Record<string, unknown> {
  const read = (state: number) => posesRepeatState(calls.poses(state));
  const before = read(states.oldParent);
  const after = read(states.old);
  const tb = read(states.newParent);
  const ta = read(states.now);
  let test = 'same';
  try {
    verifySameStep(before, after, tb, ta);
  } catch (error) {
    if (!(error instanceof RepeatFailure)) throw error;
    test = error.code;
  }
  // A point of T off its axis, where a diagonal crease of the sheet would run, held by a face in all four.
  const { K, A, B } = region;
  const samples = [
    [0.5, 0.3, 0.2],
    [0.2, 0.5, 0.3],
    [0.3, 0.2, 0.5],
  ].map(([k, a, b]) => ({
    x: k! * K.x + a! * A.x + b! * B.x,
    y: k! * K.y + a! * A.y + b! * B.y,
  }));
  const middle = samples.find((p) =>
    [before, after, tb, ta].every((state) => faceHolding(state, p) !== undefined)
  );
  if (!middle) return { test, probe: 'no_face' };
  const at = (state: RepeatState) => faceHolding(state, middle)!.pose;
  const [pb, pa, qb, qa] = [at(before), at(after), at(tb), at(ta)];
  const apart = (a: RepeatPose, b: RepeatPose) =>
    Math.max(...region.triangle.map((v) => placedApart(a, b, v)));
  const R = composePose(qb, invertPose(pb));
  const M = composePose(pa, invertPose(pb));
  const tiny = (d: number) => Number(d.toPrecision(3));
  return {
    test,
    tMoved: tiny(apart(pa, pb)),
    expected: tiny(apart(composePose(R, pa), qa)),
    commuted: tiny(apart(composePose(M, qb), qa)),
  };
}

/** The same op with valley and mountain swapped: the same fold, named from the paper's other side. */
function turned(op: FoldOp): FoldOp {
  if (op.kind === 'valley') return { ...op, kind: 'mountain' };
  if (op.kind === 'mountain') return { ...op, kind: 'valley' };
  return op;
}

// ---------------------------------------------------------------------------
// The walk, with a listener on its port (as `scripts/fold-insert-corpus.mjs` probes it)

type Bridge = ReturnType<typeof foldInsertBridge>;
type Port = Bridge['port'];

interface StepInfo {
  ms: number;
  compare?: FoldRebaseComparison;
  reseat?: { moved: number; cut: number; refined: number; left: number; reopened: number };
}

function probed(port: Port, engine: Bridge['flat']) {
  const info = new Map<string, StepInfo>();
  let pending: Omit<StepInfo, 'ms'> = {};
  let mark = performance.now();
  let aside = 0;
  const listened: Port = {
    ...port,
    reseat: async (input) => {
      const reseated = await port.reseat(input);
      const started = performance.now();
      const { op, choices, inserted, oldParent, oldResult, newParent } = input;
      const told = rebaseReseatIn(engine, {
        op,
        ...(choices ? { choices } : {}),
        inserted,
        oldParent,
        oldResult,
        newParent,
      });
      pending.reseat = {
        moved: told.moved,
        cut: told.cut,
        refined: told.refined,
        left: told.left,
        reopened: told.reopened,
      };
      aside += performance.now() - started;
      return reseated;
    },
    compare: async (input) => {
      const comparison = await port.compare(input);
      if (input.newParent === null) mark = performance.now();
      else pending.compare = comparison;
      return comparison;
    },
  };
  return {
    info,
    port: listened as FoldRebasePort<number, unknown> & Port,
    onProgress: ({ node }: { node: FoldRebaseNode<number> }) => {
      const at = performance.now();
      info.set(node.id, { ...pending, ms: at - mark - aside });
      pending = {};
      aside = 0;
      mark = at;
    },
  };
}

/** What an insert left of the engine's states: as `scripts/fold-insert-corpus.mjs` counts them. */
function stateCounts(
  calls: FlatFoldEngineCalls,
  live: number,
  oldStates: readonly number[]
): { leak: number; freed: number } {
  let freed = 0;
  for (const state of oldStates) {
    try {
      calls.summary(state);
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== 'unknown_state') throw error;
      freed += 1;
    }
  }
  return { leak: calls.live() - live, freed };
}

/** Released states reach the engine a microtask later. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));
const round = (ms: number) => Math.round(ms * 100) / 100;

function failure(error: unknown): { error: string } {
  const text =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : error && typeof error === 'object' && 'code' in error
        ? `${String((error as { code: unknown }).code)}: ${String((error as { message?: unknown }).message ?? '')}`
        : String(error);
  return { error: text.replace(/-?\d+(\.\d+)?(e[-+]?\d+)?/gi, '#').slice(0, 300) };
}

// ---------------------------------------------------------------------------
// One file

/**
 * Where X goes on a path: after the sheet, a third and two thirds along, and
 * before the tip; with `every`, after every other step of the path too
 * (`step`), where only disjoint Xs are walked.
 */
function positionsOf(
  path: readonly FoldStepNode[],
  every: boolean
): { position: string; after: string | null }[] {
  const at = (index: number) => path[Math.max(0, Math.min(path.length - 1, index))]?.id ?? null;
  const all = [
    { position: 'sheet', after: null as string | null },
    { position: 'third', after: at(Math.round(path.length / 3) - 1) },
    { position: 'two_thirds', after: at(Math.round((path.length * 2) / 3) - 1) },
    { position: 'before_tip', after: path.length >= 2 ? at(path.length - 2) : null },
    ...(every
      ? path.slice(0, -1).map((node) => ({ position: 'step', after: node.id as string | null }))
      : []),
  ];
  const seen = new Set<string | null>();
  return all.filter(({ position, after }) => {
    if (position !== 'sheet' && after === null) return false;
    if (seen.has(after)) return false;
    seen.add(after);
    return true;
  });
}

function dropped(document: FoldSequenceDocument, ids: readonly string[]): FoldSequenceDocument {
  if (ids.length === 0) return document;
  const tree = foldStepTree(document.steps);
  const gone = new Set<string>();
  for (const id of ids) for (const each of subtreeIds(tree, id)) gone.add(each);
  return { ...document, steps: document.steps.filter((step) => !gone.has(step.id)) };
}

/** Every row of one file: each sequence's Xs at each position, or what threw. */
export async function realFoldFileRows(
  wasm: RealFoldWasm,
  file: { name: string; text: string },
  options: RealFoldOptions = {}
): Promise<RealFoldRow[]> {
  const rows: RealFoldRow[] = [];
  const emit: Emit = (row) => rows.push({ ...row, file: file.name });
  let sequences;
  try {
    let ids = 0;
    sequences = openedFoldSequences(file.text, {
      newId: (prefix) => `${prefix}-real-fold-${++ids}`,
    });
  } catch (error) {
    emit({ kind: 'error', ...failure(error) });
    return rows;
  }
  for (const opened of sequences) {
    try {
      if (opened.readOnly) {
        emit({ kind: 'sequence', sequence: opened.document.id, skipped: 'read_only' });
        continue;
      }
      const drop = options.dropSteps ?? [];
      const document = dropped(opened.document, drop);
      const reader = drop.length ? initialFoldReaderState(document.id) : opened.reader;
      await sequenceRows(wasm, document, reader, options, emit);
    } catch (error) {
      emit({ kind: 'error', sequence: opened.document.id, ...failure(error) });
    }
  }
  return rows;
}

interface PositionJob {
  document: FoldSequenceDocument;
  reader: FoldReaderState;
  old: FoldReplayProgress<number>;
  oldStates: readonly number[];
  path: readonly FoldStepNode[];
  /** `after`'s index on the path; −1 for the sheet. */
  at: number;
  /** The path's steps under X, in order. */
  later: readonly FoldStepNode[];
  after: string | null;
  before: string;
  parent: number;
  paper: (state: number) => Paper;
  placed: (state: number) => boolean;
  where: Record<string, unknown>;
  options: RealFoldOptions;
}

async function sequenceRows(
  wasm: RealFoldWasm,
  document: FoldSequenceDocument,
  reader: FoldReaderState,
  options: RealFoldOptions,
  emit: Emit
) {
  const sequence = document.id;
  const raw = new wasm.FoldEngine();
  const bridge = foldInsertBridge(raw);
  const { calls, flat, port } = bridge;
  const replayer = createFoldReplayer(port);
  try {
    const old = await replayer.run({
      loadId: 1,
      sequence: document,
      activeChild: reader.activeChild,
    });
    if (!old?.done || old.sheet.state === null)
      return emit({ kind: 'sequence', sequence, skipped: 'sheet' });
    const oldStates = [
      ...new Set([old.sheet.state, ...[...old.steps.values()].map((replay) => replay.state)]),
    ].filter((state): state is number => state !== null);
    const path = foldReaderActivePath(document, reader);
    const papers = new Map<number, Paper>();
    const paper = (state: number) => {
      let known = papers.get(state);
      if (!known) papers.set(state, (known = paperOf(flat, state)));
      return known;
    };
    const placed = (state: number) => calls.summary(state).spatial === true;
    const positions = options.afters
      ? options.afters.map((after) => ({ position: 'chosen', after }))
      : positionsOf(path, options.everyStep === true);
    for (const { position, after } of positions) {
      const where = { sequence, position, after, pathLength: path.length };
      const target = foldInsertTarget(document, reader.activeChild, after);
      const parent = after === null ? old.sheet : old.steps.get(after);
      if (target.status !== 'insert') {
        emit({ kind: 'skip', ...where, reason: target.status });
        continue;
      }
      if (parent?.state == null) {
        emit({ kind: 'skip', ...where, reason: 'parent_unlanded' });
        continue;
      }
      if (placed(parent.state)) {
        emit({ kind: 'skip', ...where, reason: 'placed_parent' });
        continue;
      }
      const at = after === null ? -1 : path.findIndex((node) => node.id === after);
      const later = path.slice(at + 1);
      if (later[0]?.id !== target.before) {
        emit({ kind: 'skip', ...where, reason: 'off_path' });
        continue;
      }
      await positionRows(
        bridge,
        {
          document,
          reader,
          old,
          oldStates,
          path,
          at,
          later,
          after,
          before: target.before,
          parent: parent.state,
          paper,
          placed,
          where,
          options,
        },
        emit
      );
    }
  } finally {
    replayer.clear();
    await settled();
    raw.free();
  }
}

/** Each X at one position: classed, then walked where it is disjoint, or interacting up to the cap. */
async function positionRows(bridge: Bridge, job: PositionJob, emit: Emit) {
  const { flat, calls } = bridge;
  const { options, where, paper, parent } = job;
  const base = paper(parent);
  const outline = calls.summary(parent).sheet;
  const corners =
    options.cornerAt !== undefined
      ? [nearestCorner(outline, options.cornerAt)]
      : (options.corners ?? outline.map((_, k) => k));
  const kinds = options.kinds ?? (['valley', 'mountain'] as const);
  const legShare = options.legShare ?? 0.07;
  const cap = where.position === 'step' ? 0 : (options.interactingPerPosition ?? 2);
  let interactingWalked = 0;
  for (const corner of corners) {
    const region = cornerRegion(base, outline, corner, legShare);
    const classed = 'skip' in region ? null : classify(job, base, region);
    for (const kind of kinds) {
      const head = { ...where, corner, x: kind };
      if ('skip' in region) {
        emit({ kind: 'candidate', ...head, family: null, reason: region.skip });
        continue;
      }
      if (!classed || classed.family === null) {
        emit({
          kind: 'candidate',
          ...head,
          family: null,
          reason: classed?.reason ?? 'unclassed',
          ...(classed?.j !== undefined ? { j: classed.j } : {}),
        });
        continue;
      }
      const built = buildCornerX(flat, base, region, kind);
      if (built.status !== 'built') {
        emit({
          kind: 'candidate',
          ...head,
          family: classed.family,
          reason: `unbuilt_${built.code}`,
        });
        continue;
      }
      emit({
        kind: 'candidate',
        ...head,
        family: classed.family,
        ...(classed.family === 'interacting'
          ? {
              firstStep: classed.j,
              interaction: classed.reason,
              detail: classed.detail,
              firstOp: classed.op,
            }
          : {}),
        beyondLater: classed.beyondLater,
        edgeEnds: classed.edgeEnds,
      });
      if (classed.family === 'interacting') {
        if (interactingWalked >= cap) continue;
        interactingWalked += 1;
      }
      try {
        await insertRows(bridge, job, { head, classed, built, region }, emit);
      } catch (error) {
        emit({ kind: 'error', ...head, ...failure(error) });
      }
    }
  }
}

function nearestCorner(outline: Outline, at: SheetPoint): number {
  let best = 0;
  let bestDistance = Infinity;
  outline.forEach(([x, y], k) => {
    const d = Math.hypot(x - at[0], y - at[1]);
    if (d < bestDistance) {
      bestDistance = d;
      best = k;
    }
  });
  return best;
}

type Classed =
  | { family: null; reason: string; j?: number }
  | { family: 'disjoint'; beyondLater: boolean; edgeEnds: number }
  | {
      family: 'interacting';
      j: number;
      reason: string;
      detail: string;
      op: string;
      beyondLater: boolean;
      edgeEnds: number;
    };

/** X's family, from the old states along the path under it (see the module notes). */
function classify(job: PositionJob, base: Paper, region: CornerRegion): Classed {
  const { later, path, at, old, paper, placed } = job;
  const index = new Map(path.map((node, k) => [node.id, k]));
  let interaction: { j: number; reason: string; detail: string; op: string } | null = null;
  let beyondLater = false;
  let edgeEnds = 0;
  for (let k = 0; k < later.length; k++) {
    const node = later[k]!;
    const j = k + 1;
    if (isLockedStep(node)) return { family: null, reason: 'locked', j };
    const { op } = node;
    if (op.kind === 'cp-jump') return { family: null, reason: 'cp_jump', j };
    if (op.kind === 'unfold-to') {
      const target = op.target === null ? -1 : (index.get(op.target) ?? -2);
      if (target <= at) return { family: null, reason: 'unfold_above', j };
    }
    if (op.kind === 'repeat' && at >= 0) {
      const first = index.get(op.source.first) ?? Infinity;
      const last = index.get(op.source.last) ?? -Infinity;
      if (first <= at && last > at) return { family: null, reason: 'repeat_range', j };
    }
    if (interaction) continue;
    const replay = old.steps.get(node.id);
    if (replay?.state == null) return { family: null, reason: 'old_unlanded', j };
    if (placed(replay.state)) return { family: null, reason: 'later_3d', j };
    const state = paper(replay.state);
    const touched = interactionAt(region, base, state);
    const located = touched ? { roles: [], edgeEnds: 0 } : locatedOn(region, op, node.choices);
    edgeEnds += located.edgeEnds;
    if (touched || located.roles.length > 0) {
      interaction = {
        j,
        reason: touched?.reason ?? `located_${[...new Set(located.roles)].sort().join('+')}`,
        detail: touched?.detail ?? '',
        op: op.kind,
      };
      continue;
    }
    if (!near(paperBeyond(state, region.line), region.area, region.area)) beyondLater = true;
  }
  return interaction
    ? { family: 'interacting', ...interaction, beyondLater, edgeEnds }
    : { family: 'disjoint', beyondLater, edgeEnds };
}

interface InsertJob {
  head: Record<string, unknown>;
  classed: Exclude<Classed, { family: null }>;
  built: Extract<XBuild, { status: 'built' }>;
  region: CornerRegion;
}

type MismatchRow = {
  what: string;
  step: string;
  op: string;
  expected: { status: string; code: string | null } | null;
  replayed: { status: string; code: string | null } | null;
};

/**
 * One insert: X folded on its parent and checked to crease L across T alone,
 * the walk, the commutation check, the write, the written document replayed
 * afresh and held to the walk's word, and every state let go again.
 */
async function insertRows(
  { calls, flat, port }: Bridge,
  job: PositionJob,
  { head, classed, built, region }: InsertJob,
  emit: Emit
) {
  const { document, reader, old, oldStates, after, before, parent, later } = job;
  const x = { op: built.op, ...(built.choices ? { choices: built.choices } : {}) };
  const live = calls.live();
  const xRow = {
    kind: 'insert',
    ...head,
    family: classed.family,
    scope: built.scope,
    swapped: built.swapped,
    overridden: built.overridden,
  };
  const landed = await port.step(parent, x);
  if (!landed.landed) return emit({ ...xRow, status: 'x_refused', code: landed.code });

  // X creases L across T, and nothing else: its creases (split where older
  // creases cross it) lie on the segment from A to B and add up to it.
  const step = calls.summary(landed.state).step;
  const made = paperOf(flat, landed.state).creases.filter((c) => c.madeAt === step);
  const ab = dist(region.A, region.B);
  const onAB = (p: Point) =>
    Math.abs(
      ((region.B.x - region.A.x) * (p.y - region.A.y) -
        (region.B.y - region.A.y) * (p.x - region.A.x)) /
        ab
    ) < 1e-6 &&
    dist(p, region.A) <= ab + 1e-6 &&
    dist(p, region.B) <= ab + 1e-6;
  const across =
    made.length > 0 &&
    made.every((c) => onAB(c.a) && onAB(c.b)) &&
    Math.abs(made.reduce((sum, c) => sum + dist(c.a, c.b), 0) - ab) < 1e-6;
  if (!across) {
    port.release(landed.state);
    await settled();
    return emit({ ...xRow, status: 'x_unexpected', creases: made.length });
  }

  const probe = probed(port, flat);
  const started = performance.now();
  let result;
  try {
    result = await rebaseFoldSteps(probe.port, {
      document,
      activeChild: reader.activeChild,
      after,
      before,
      inserted: { id: X, ...x, state: landed.state, fingerprint: landed.fingerprint },
      old,
      current: () => true,
      onProgress: probe.onProgress,
    });
  } catch (error) {
    port.release(landed.state);
    throw error;
  }
  const ms = round(performance.now() - started);
  if (result.status !== 'done') {
    if (result.status === 'stopped') for (const state of result.owned) port.release(state);
    port.release(landed.state);
    await settled();
    return emit({
      ...xRow,
      status: 'walk_refused',
      code: result.status === 'refused' ? result.code : result.status,
      ...stateCounts(flat, live, oldStates),
      ms,
    });
  }

  // The commutation check, on each old state of the path under X where X can
  // be folded as it was (`commutable`).
  const commute = new Map<string, string>();
  let commuteMs = 0;
  const base = job.paper(parent);
  for (const node of later) {
    const was = old.steps.get(node.id)?.state ?? null;
    const now = result.nodes.get(node.id);
    if (was === null) {
      commute.set(node.id, 'old_unlanded');
      continue;
    }
    if (calls.summary(was).spatial) {
      commute.set(node.id, 'old_3d');
      continue;
    }
    const t = performance.now();
    const can = commutable(region, base, job.paper(was));
    if ('invalid' in can) {
      commuteMs += performance.now() - t;
      commute.set(node.id, `invalid_${can.invalid}`);
      continue;
    }
    const op = can.sameSide ? x.op : turned(x.op);
    const again = await port.step(was, { op, ...(x.choices ? { choices: x.choices } : {}) });
    commuteMs += performance.now() - t;
    if (!again.landed) {
      commute.set(node.id, `x_refused_${again.code}`);
      continue;
    }
    commute.set(
      node.id,
      now?.replay.state == null
        ? 'walk_unlanded'
        : now.replay.fingerprint === again.fingerprint
          ? 'commutes'
          : 'differs'
    );
    port.release(again.state);
  }

  // Where the walk calls a step different and X commutes there: why (`poseProbe`).
  const probes = new Map<string, Record<string, unknown>>();
  for (let k = 0; k < later.length; k++) {
    const node = later[k]!;
    const now = result.nodes.get(node.id);
    if (commute.get(node.id) !== 'commutes' || now?.outcome !== 'differs') continue;
    const above = later[k - 1];
    const oldParent = above ? (old.steps.get(above.id)?.state ?? null) : parent;
    const newParent = above ? (result.nodes.get(above.id)?.replay.state ?? null) : landed.state;
    const was = old.steps.get(node.id)?.state ?? null;
    if (oldParent === null || newParent === null || was === null || now.replay.state === null)
      continue;
    probes.set(
      node.id,
      poseProbe(calls, region, { oldParent, old: was, newParent, now: now.replay.state })
    );
  }

  const written = insertFoldStep(document, result.draft, result.repins, () => X);
  const writtenDocument = written?.document ?? result.document;
  const replayer = createFoldReplayer(port);
  let mismatches: MismatchRow[];
  // Each step's face count, read while its state is held: its new state's, or its old one's.
  const faceCounts = new Map<string, number>();
  for (const [id, node] of result.nodes) {
    const state = node.replay.state ?? old.steps.get(id)?.state ?? null;
    if (state !== null) faceCounts.set(id, calls.summary(state).faces);
  }
  try {
    const now = await replayer.run({
      loadId: 2,
      sequence: writtenDocument,
      activeChild: withFoldCursor(reader, writtenDocument, X).activeChild,
    });
    if (!now?.done) throw new Error('the replay of the written document did not finish');
    mismatches = foldInsertMismatches({
      engine: flat,
      old,
      walk: result,
      written: writtenDocument,
      now,
      x: { id: X, fingerprint: landed.fingerprint },
    }).map(({ what, id, kind, expected, replayed }) => ({
      what,
      step: id === X ? 'X' : id,
      op: kind,
      expected: expected ? { status: expected.status, code: expected.code } : null,
      replayed: replayed ? { status: replayed.status, code: replayed.code } : null,
    }));
    if (!written || canonicalJson(written.document) !== canonicalJson(result.document))
      mismatches.push({
        what: 'written',
        step: 'X',
        op: x.op.kind,
        expected: null,
        replayed: null,
      });
  } finally {
    replayer.clear();
    for (const state of result.owned) port.release(state);
    port.release(landed.state);
  }
  await settled();

  // Each step under X: its outcome, the comparison it was judged by, its time and its commutation.
  const onPath = new Map(later.map((node, k) => [node.id, k + 1]));
  const stepsById = new Map(document.steps.map((s) => [s.id, s]));
  const nodeRows: RealFoldRow[] = [];
  const pathNodes: {
    j: number;
    op: string;
    outcome: string;
    code?: string;
    by?: string;
    before: string;
    commute?: string;
  }[] = [];
  for (const [id, node] of result.nodes) {
    const stored = stepsById.get(id);
    const op = stored && !isLockedStep(stored) ? stored.op : null;
    const told = probe.info.get(id);
    const j = onPath.get(id) ?? null;
    if (j !== null)
      pathNodes.push({
        j,
        op: op?.kind ?? 'locked',
        outcome: node.outcome,
        ...(node.code !== undefined ? { code: node.code } : {}),
        ...(told?.compare?.outcome === 'same' ? { by: told.compare.by } : {}),
        before: node.before,
        ...(commute.has(id) ? { commute: commute.get(id) } : {}),
      });
    const faces = faceCounts.get(id);
    nodeRows.push({
      kind: 'node',
      ...head,
      family: classed.family,
      step: id,
      j,
      op: op?.kind ?? 'locked',
      outcome: node.outcome,
      before: node.before,
      ...(told?.compare?.outcome === 'same' ? { by: told.compare.by } : {}),
      ...(node.code !== undefined ? { code: node.code } : {}),
      ...(node.rebuilt ? { rebuilt: true } : {}),
      placed: node.placed,
      ms: round(told?.ms ?? 0),
      ...(faces !== undefined ? { faces } : {}),
      ...(told?.reseat ? { reseat: told.reseat } : {}),
      ...(commute.has(id) ? { commute: commute.get(id) } : {}),
      ...(probes.has(id) ? { probe: probes.get(id) } : {}),
      ...(classed.family === 'interacting' && j === classed.j ? { first: true } : {}),
      ...(node.outcome === 'broken' && node.replay.refusal
        ? { refusal: node.replay.refusal.code }
        : {}),
    });
  }
  pathNodes.sort((a, b) => a.j - b.j);
  const newlyBroken = pathNodes.find(
    (n) => n.outcome === 'broken' && (n.before === 'ok' || n.before === 'changed')
  );
  const differs = pathNodes.filter((n) => n.outcome === 'differs');
  const unchecked = pathNodes.filter((n) => n.outcome === 'unchecked');
  const verdict = newlyBroken
    ? 'broken'
    : differs.length > 0
      ? 'differs'
      : unchecked.length > 0
        ? 'unchecked'
        : 'clean';
  const tip = later.at(-1)?.id;
  // The first path step X, folded as it was, does not commute with (or is
  // refused on): where the walk's word can first be wrong.
  const parted = pathNodes.find(
    (n) => n.commute === 'differs' || n.commute?.startsWith('x_refused_') === true
  );
  emit({
    ...xRow,
    status: 'walked',
    verdict,
    ...(parted
      ? {
          parted: {
            j: parted.j,
            op: parted.op,
            outcome: parted.outcome,
            ...(parted.code ? { code: parted.code } : {}),
            ...(parted.by ? { by: parted.by } : {}),
            commute: parted.commute,
          },
        }
      : {}),
    ...(newlyBroken ? { brokenAt: newlyBroken.j, brokenCode: newlyBroken.code } : {}),
    ...(differs.length
      ? { differsAt: differs[0]!.j, differsCodes: differs.map((n) => n.code ?? '') }
      : {}),
    pathSteps: pathNodes.length,
    nodes: result.nodes.size,
    report: {
      broken: result.report.path.broken !== null,
      differs: result.report.path.differs.length,
      stops: result.report.path.stopsAt !== null,
      offPathBroken: result.report.offPath.brokenBranches,
      offPathDiffers: result.report.offPath.differsBranches,
    },
    tip: tip ? (commute.get(tip) ?? 'none') : 'none',
    commuting: [...commute.values()].filter((word) => word === 'commutes').length,
    commuteMs: round(commuteMs),
    mismatches,
    ...stateCounts(flat, live, oldStates),
    ms,
  });
  for (const row of nodeRows) emit(row);
}
