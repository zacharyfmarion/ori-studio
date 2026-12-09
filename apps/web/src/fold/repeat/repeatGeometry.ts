/**
 * Material correspondence for Repeat. All coordinates are sheet/model units.
 *
 * Written over a state as Repeat reads it (`repeatState.ts`), each face's
 * pose a motion of space (`repeatPose.ts`); flat paper's poses are its model
 * maps, to the bit. The plane helpers the Diagram and Pleat take from here
 * read a flat scene in place, as they always have.
 *
 * Flat and 3D states are read alike, but for two readings
 * (`implementation-plans/fold-3d-repeat.md`, §2):
 *
 * - **A mirror's side** (`mirrorSide`): on the table, the same side or
 *   behind, as ever; off it, where the mirror takes the table's up — kept,
 *   turned over, or tilted (R5), which repeats as the same side does.
 * - **The layer order** (`orderKept`): a flat scene's as the viewer sees
 *   it, each pair kept or reversed as the side says; the engine's as sides,
 *   which any mirror keeps with no sign at all (R4).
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
  toPair,
  toPoint,
  transformLine,
} from '../canvas/foldCanvasGeometry';
import { foldHomeRotation } from '../canvas/placed/foldPlacedCamera';
import type { FoldModelLine, FoldPaperSide, SheetPoint } from '../document/foldSequenceDocument';
import type { FoldVec3 } from '../engine/foldEngineSpatialWire';
import type {
  FoldAnalysis,
  FoldIsometry,
  FoldRefusalBody,
  FoldScene,
  FoldView,
} from '../engine/foldEngineWire';
import {
  compose,
  composePose,
  dot,
  frontOf,
  IDENTITY_POSE,
  invertPose,
  liftSheetMap,
  placedApart,
  poseAlongSight,
  poseOnTable,
  turnsTableOver,
  type RepeatPose,
} from './repeatPose';
import { repeatStateOf, sheetRing, type RepeatState, type RepeatStateOrScene } from './repeatState';

export { compose, turnsOver } from './repeatPose';
export { modelMap, orderPairs, sheetRing } from './repeatState';

export const REPEAT_TOL = 1e-6;
/**
 * Why a repeat stopped: Repeat's own code, or the engine's refusal of a
 * mirrored step — its code, and the refusal itself, which Repeat's window
 * words as the folding tool's window would (`repeatWords`).
 */
export class RepeatFailure extends Error {
  constructor(
    readonly code: string,
    readonly refusal?: FoldRefusalBody
  ) {
    super(code);
  }

  /** The engine refused a mirrored step. */
  static refused(refusal: FoldRefusalBody): RepeatFailure {
    return new RepeatFailure(refusal.code, refusal);
  }
}
/**
 * Which side a sheet reflection repeats on, as the folded state at the
 * range's start says: `same` where the mirror keeps every layer pair's order
 * (the model is mirrored across a line in its plane), `behind` where it
 * reverses every one (the model is mirrored through its plane, so the front
 * flap's mirror is the back one). Either way each crease keeps its mountain
 * or valley on the paper; only what the viewer sees of it turns behind.
 */
export type RepeatSide = 'same' | 'behind';

/** +1 on the same side, −1 behind: how a mirrored pair of layers is ordered against the source's. */
export const sideSign = (side: RepeatSide): 1 | -1 => (side === 'same' ? 1 : -1);

export interface RepeatSymmetry {
  /** The axis: a line on the sheet, as the crease pattern shows it. */
  sheet: FoldModelLine;
  side: RepeatSide;
}
export function reflection(line: FoldModelLine): FoldIsometry {
  const l = Math.hypot(...line.n);
  if (!Number.isFinite(l) || l < REPEAT_TOL || !Number.isFinite(line.d))
    throw new RepeatFailure('repeat_axis');
  const [x, y] = line.n.map((v) => v / l) as [number, number];
  const d = line.d / l;
  return [1 - 2 * x * x, -2 * x * y, 2 * d * x, -2 * x * y, 1 - 2 * y * y, 2 * d * y];
}
export const mappedPoint = (map: FoldIsometry, p: SheetPoint): SheetPoint =>
  toPair(applyIsometry(map, toPoint(p)));
export function overlap(a: readonly Point[], b: readonly Point[]): Point[] {
  let result = [...a];
  const twice = b.reduce((sum, p, i) => {
    const q = b[(i + 1) % b.length]!;
    return sum + p.x * q.y - q.x * p.y;
  }, 0);
  const sign = twice >= 0 ? 1 : -1;
  for (let k = 0; k < b.length && result.length; k++) {
    const line = lineThrough(b[k]!, b[(k + 1) % b.length]!);
    if (line) result = clipConvex(result, line, sign);
  }
  return result;
}
/** The first face of a flat scene holding sheet point `p`, its rings read in place. */
export function faceAt(scene: FoldScene, p: SheetPoint): number {
  const f = scene.faces.findIndex((_, i) =>
    insideConvex(sheetRing(scene, i), toPoint(p), REPEAT_TOL)
  );
  if (f < 0) throw new RepeatFailure('repeat_reference');
  return f;
}
/** The first face of a state holding sheet point `p`, or null where none does: `faceHolding` for a question, not a reference. */
export function faceHoldingOrNull(state: RepeatState, p: SheetPoint): number | null {
  const f = state.faces.findIndex((face) => insideConvex(face.ring, toPoint(p), REPEAT_TOL));
  return f < 0 ? null : f;
}
/** The first face of a state holding sheet point `p`: `faceAt` over the rings a state holds. */
export function faceHolding(state: RepeatState, p: SheetPoint): number {
  const f = faceHoldingOrNull(state, p);
  if (f === null) throw new RepeatFailure('repeat_reference');
  return f;
}

/** A segment of the sheet: a crease, or a piece of one. */
export interface RepeatSegment {
  a: Point;
  b: Point;
}
/**
 * How far along segment `s` sheet point `p` lies, from `a` (0) to `b` (1);
 * null where `p` is off its line by more than 1e-7 of its length, or the
 * segment has none.
 */
export function segmentParameter(s: RepeatSegment, p: Point): number | null {
  const x = s.b.x - s.a.x,
    y = s.b.y - s.a.y,
    length = Math.hypot(x, y);
  if (length < 1e-10 || Math.abs(x * (p.y - s.a.y) - y * (p.x - s.a.x)) > 1e-7 * length)
    return null;
  return ((p.x - s.a.x) * x + (p.y - s.a.y) * y) / (length * length);
}
/** Whether segment `s` holds sheet point `p`: on its line, between its ends or within 1e-7 of one. */
export function segmentHolds(s: RepeatSegment, p: Point): boolean {
  const t = segmentParameter(s, p);
  return t !== null && t > -1e-7 && t < 1 + 1e-7;
}

/**
 * The side of paper placed by `pose` that an eye looking from direction
 * `eye` sees: its front where the front looks toward the eye, its back where
 * it looks away, and its front where the eye looks along it, edge on. The
 * one reading of a side Repeat makes, whatever the eye: a flat view's
 * ({@link viewEye}), or a card's camera (`repeatPreparation.ts`, R8).
 */
export function seenSide(pose: RepeatPose, eye: FoldVec3): FoldPaperSide {
  return dot(frontOf(pose), eye) < -REPEAT_TOL ? 'back' : 'front';
}
/**
 * The eye of a state's home camera, in its model frame, straight down its line
 * of sight: from above the table, or from below where the view is turned over.
 * A state turned in 3D looks along its tilt's last row, the same way round
 * (the home camera is the view's turn after the tilt: `foldHomeRotation`).
 */
export function viewEye(view: Pick<FoldView, 'flipped' | 'tilt'>): FoldVec3 {
  const side = view.flipped ? -1 : 1;
  if (!view.tilt) return [0, 0, side];
  const [x, y, z] = view.tilt[2];
  return [side * x, side * y, side * z];
}
/**
 * Whether a state's view looks at the table from below: turned over, or turned
 * in 3D past edge on. Two views compare by this, never by `flipped`, so a tilt
 * counts (`implementation-plans/fold-3d-hold-still.md`, section 8).
 */
export const seenFromBelow = (view: Pick<FoldView, 'flipped' | 'tilt'>): boolean =>
  viewEye(view)[2] < 0;
/**
 * The isometry taking the source state's model frame to the target's for the
 * paper at sheet point `at`: read through a source face holding `at`, and the
 * target face that holds the mirror of that face's paper there. For a sheet
 * reflection it is a reflection of space.
 *
 * A point on a crease or at a vertex is held by several faces, each placed
 * differently. Reading each state through whichever face it lists first can
 * pair a face with the mirror of its neighbour, and the frame then comes out
 * turned by the fold between them.
 */
export function frameBetween(
  source: RepeatState,
  target: RepeatState,
  map: FoldIsometry,
  at: SheetPoint
): RepeatPose {
  const face = faceHolding(source, at);
  return composePose(
    target.faces[mirroredFaceAt(source, face, target, map, mappedPoint(map, at))]!.pose,
    composePose(liftSheetMap(map), invertPose(source.faces[face]!.pose))
  );
}
/**
 * `frameBetween` as the plane isometry it is on flat paper, where an op's
 * directions and its lines' roots are read, as seen down the line of sight:
 * exactly, for a frame that keeps the table, as every frame between flat
 * states does; to within {@link REPEAT_TOL}, for one between 3D states
 * that keeps the line of sight. A frame that tilts it has none, and an op
 * read through the view — a turn over, a rotation — has no mirror there
 * (`repeat_view_axis`, `implementation-plans/fold-3d-repeat.md`, R13).
 */
export function correspondingFrame(
  source: RepeatStateOrScene,
  target: RepeatStateOrScene,
  map: FoldIsometry,
  at: SheetPoint
): FoldIsometry {
  return planeOfFrame(frameBetween(repeatStateOf(source), repeatStateOf(target), map, at));
}

/** A frame's plane isometry, down the line of sight (`correspondingFrame`). */
export function planeOfFrame(frame: RepeatPose): FoldIsometry {
  const plane = poseOnTable(frame) ?? poseAlongSight(frame, REPEAT_TOL);
  if (!plane) throw new RepeatFailure('repeat_view_axis');
  return plane;
}

/** Whether two motions turn space alike: their linear parts, to within {@link REPEAT_TOL}. A view operation reads nothing else. */
const sameTurn = (a: RepeatPose, b: RepeatPose): boolean =>
  [0, 1, 2, 4, 5, 6, 8, 9, 10].every((i) => Math.abs(a[i]! - b[i]!) < REPEAT_TOL);

/**
 * The frame a view operation — a turn over, a rotation — is read through
 * between two states of a range read with poses (R13). A view turns the
 * whole model, while `frameBetween` is read at a face, and differs from face
 * to face wherever the range folded paper and not its mirror: beside a raised
 * wall, paper on the table has a mirror the range stood up. So no face, and
 * no order of faces, stands for the model:
 *
 * - `carried`, the range's own mirror carried from its start to these states
 *   by their re-bases, where paper confirms it: some face of `source`, and
 *   the mirror of its paper in `target`, are placed by it;
 * - else the one frame every face's paper agrees on: a fold that lays the
 *   model flat off the table re-bases it onto paper that moved, so the
 *   re-bases carry no paper's frame, while every face reads one;
 * - else none: the view operation has no mirror (`repeat_view_axis`).
 */
export function viewFrameBetween(
  source: RepeatState,
  target: RepeatState,
  map: FoldIsometry,
  carried: RepeatPose | undefined
): RepeatPose {
  const read: RepeatPose[] = [];
  for (const face of source.faces) {
    let frame: RepeatPose;
    try {
      frame = frameBetween(source, target, map, toPair(polygonCentroid(face.ring)));
    } catch (error) {
      // A face whose mirror no face of the target holds reads no frame.
      if (error instanceof RepeatFailure) continue;
      throw error;
    }
    if (carried && sameTurn(frame, carried)) return carried;
    read.push(frame);
  }
  if (read.length && read.every((frame) => sameTurn(frame, read[0]!))) return read[0]!;
  throw new RepeatFailure('repeat_view_axis');
}

/**
 * The map from the source state's display to the target's through `frame`,
 * the frame between their model frames (`viewFrameBetween`), as the plane
 * isometry it is down the line of sight: what a view operation's mirror is
 * read through (R13). Each display is the model as its home camera shows it,
 * a state turned in 3D through its tilt (`foldHomeRotation`), so this is
 * `H_t·F·H_sᵀ` — its linear part alone, since a view operation turns
 * directions and reads no place. Where it tilts the line of sight, the
 * mirror of a turn over is no turn over: it has none (`repeat_view_axis`).
 *
 * Between two views with no tilt it is, to rounding, the plane's reading:
 * each view's transform about `planeOfFrame(frame)`, which Repeat keeps
 * there to the bit (`mirrorOperation`).
 */
export function displayFrameBetween(
  source: FoldView,
  frame: RepeatPose,
  target: FoldView
): FoldIsometry {
  const turn: RepeatPose = [
    frame[0],
    frame[1],
    frame[2],
    0,
    frame[4],
    frame[5],
    frame[6],
    0,
    frame[8],
    frame[9],
    frame[10],
    0,
  ];
  const display = composePose(homePose(target), composePose(turn, invertPose(homePose(source))));
  const plane = poseAlongSight(display, REPEAT_TOL);
  if (!plane) throw new RepeatFailure('repeat_view_axis');
  return plane;
}

/** A view's home camera (`foldHomeRotation`) as a motion of space: the turn alone, no translation. */
function homePose(view: FoldView): RepeatPose {
  const m = foldHomeRotation(view);
  return [m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0];
}

/**
 * The map from the source's plane at sheet point `at` to the target's plane
 * at its mirror, each in its own 2D frame (`RepeatFace.inPlane`): what a
 * line an op stores in its plane — an axiom's root, read on a 3D parent in
 * the plane of the op's reference face — or a direction there maps through.
 * It is `inPlane(f′) ∘ s ∘ inPlane(f)⁻¹`, read through the source face `f`
 * holding `at` and the target face `f′` that holds the mirror of its paper
 * there: two flat states' model maps, or two planes' frames, needing no
 * frame of space at all.
 *
 * Where the op names its reference face by a point of its own (`on`), its
 * mirror names `f′` by the target's point, `atTarget`: the spot the mirrored
 * op will name, which the mirror of `at` need not be when that lies on a
 * crease of the target (`mirroredWitness`).
 */
export function planeFrameBetween(
  source: RepeatState,
  target: RepeatState,
  map: FoldIsometry,
  at: SheetPoint,
  atTarget?: SheetPoint
): FoldIsometry {
  const face = faceHolding(source, at);
  const mirrored =
    atTarget === undefined
      ? mirroredFaceAt(source, face, target, map, mappedPoint(map, at))
      : faceHolding(target, atTarget);
  return compose(
    target.faces[mirrored]!.inPlane,
    compose(map, invertIsometry(source.faces[face]!.inPlane))
  );
}
/** Less shared area than this is a touch along a boundary, not shared paper. */
const SHARED_AREA = 1e-12;
/** The face of `target` holding `at` that shares the most paper with source face `face` mirrored by `map`. */
function mirroredFaceAt(
  source: RepeatState,
  face: number,
  target: RepeatState,
  map: FoldIsometry,
  at: SheetPoint
): number {
  const holding = target.faces.flatMap((f, i) =>
    insideConvex(f.ring, toPoint(at), REPEAT_TOL) ? [i] : []
  );
  if (!holding.length) throw new RepeatFailure('repeat_reference');
  if (holding.length === 1) return holding[0]!;
  const mirrored = source.faces[face]!.ring.map((p) => applyIsometry(map, p));
  let best = holding[0]!,
    most = SHARED_AREA;
  for (const i of holding) {
    const shared = Math.abs(polygonArea(overlap(mirrored, target.faces[i]!.ring)));
    if (shared > most) {
      best = i;
      most = shared;
    }
  }
  return best;
}

/**
 * Paper a source step moves, as its mirror names it: the sheet point the
 * step's own fold named it by (`witness`), and the convex sheet polygons it
 * covers (`pieces`), which hold that point.
 */
export interface RepeatMaterial {
  witness: SheetPoint;
  pieces: readonly (readonly Point[])[];
  /**
   * Per piece, the face of the state the step was read on that it is part
   * of, by index: where the paper was read from the step's analysis
   * (`flapMaterial`). Whether a step is its own mirror reads which way each
   * piece faces (`repeatPreparation.ts`, R10).
   */
  faces?: readonly number[];
}

/**
 * The flaps a plain fold moves, from the analysis of its source step on
 * `before`: the ones its seed named and the ones its closure added, each by
 * its witness and its faces' parts on the side that moves.
 *
 * On a 3D parent the analysis answers in the plane of the op's reference
 * face, `plane` (`FoldAnalysed.spatial`): its line is that plane's, so only
 * the flap's faces lying there are cut by it. A face off that plane is
 * carried whole and needs no witness: the engine carries it, and Repeat's
 * test of the step checks where it lands.
 */
export function flapMaterial(
  before: RepeatState,
  analysis: FoldAnalysis,
  plane?: number
): RepeatMaterial[] {
  const position = new Map(before.faces.map((face, index) => [face.id, index]));
  const keep = analysis.side === 'positive' ? 1 : -1;
  return [...new Set([...analysis.picked, ...analysis.added])].map((f) => {
    const flap = analysis.flaps[f]!;
    const pieces: Point[][] = [];
    const faces: number[] = [];
    for (const id of flap.faces) {
      const face = position.get(id);
      if (face === undefined) continue;
      if (plane !== undefined && before.faces[face]!.plane !== plane) continue;
      const { ring, inPlane } = before.faces[face]!;
      // The fold line on this face's paper: the line, in the frame of the
      // face's plane, taken back through the face's place in that plane.
      const line = transformLine(invertIsometry(inPlane), analysis.line);
      const piece = clipConvex(ring, line, keep);
      if (!(polygonArea(piece) > SHARED_AREA)) continue;
      pieces.push(piece);
      faces.push(face);
    }
    return { witness: flap.witness, pieces, faces };
  });
}

/**
 * Where a step's mirror names a piece of moved paper on the paper it folds,
 * `target`: the mirror of the piece's witness while one face of the target
 * holds it; else the middle of the largest part of the piece's mirror that
 * one face holds. A witness is the middle of its piece, so it lies on any
 * line the piece is symmetric about, and the mirror can take that line onto
 * a crease the target has: the two diagonals of a square are each other's
 * mirror across a center line, so the middle of a half the first diagonal
 * moves lands, mirrored, on the first diagonal itself — a spot the engine
 * refuses, as no one layer lies there.
 */
export function mirroredWitness(
  material: RepeatMaterial,
  target: RepeatState,
  map: FoldIsometry
): SheetPoint {
  const at = mappedPoint(map, material.witness);
  const holding = target.faces.filter((face) => insideConvex(face.ring, toPoint(at), REPEAT_TOL));
  if (holding.length === 1) return at;
  let best: Point | null = null;
  let most = SHARED_AREA;
  for (const piece of material.pieces) {
    const mirrored = piece.map((p) => applyIsometry(map, p));
    for (const face of target.faces) {
      const part = overlap(mirrored, face.ring);
      const area = polygonArea(part);
      if (area > most) {
        most = area;
        best = polygonCentroid(part);
      }
    }
  }
  return best ? toPair(best) : at;
}

export function sameImages(a: FoldIsometry, b: FoldIsometry, points: readonly Point[]): boolean {
  return points.every((p) => {
    const x = applyIsometry(a, p),
      y = applyIsometry(b, p);
    return Math.hypot(x.x - y.x, x.y - y.y) < REPEAT_TOL;
  });
}
/** Whether two poses put each of `points` in one place: `sameImages` in space. */
export function samePlaces(a: RepeatPose, b: RepeatPose, points: readonly Point[]): boolean {
  return points.every((p) => placedApart(a, b, p) < REPEAT_TOL);
}
const UNIT: readonly Point[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
];
/** Whether two isometries are one, as their images of the unit triangle say. */
export const sameIsometry = (a: FoldIsometry, b: FoldIsometry): boolean => sameImages(a, b, UNIT);
/**
 * Whether two poses are one, as their images of the unit triangle on the
 * sheet say: enough for two rotations, or two reflections, of space.
 */
export const samePose = (a: RepeatPose, b: RepeatPose): boolean => samePlaces(a, b, UNIT);

/**
 * Where a mirror takes the table: R5's sides (`implementation-plans/fold-3d-repeat.md`).
 * `same` and `behind` are flat paper's; `tilted`, a mirror across a plane
 * that is neither upright nor the table's, repeats as the same side does,
 * stored and worded so.
 */
export type RepeatMirrorSide = RepeatSide | 'tilted';

/**
 * The side a state's own frame for a sheet reflection repeats on
 * (`frameBetween` the state and itself), or null when it is no mirror of
 * the reflection: it must undo itself (`m∘m` the identity). A frame that
 * keeps the table's up — in the plane, a reflection — keeps the paper's
 * front up where its mirror's was, with the layers in their order: the same
 * side. One that turns the table over — in the plane, the identity or a
 * half-turn — turns the front to face the other way, so the layers must
 * reverse for each crease to keep its letter on the paper: behind. (A
 * reflection with the layers reversed — a half-turn about a line in the
 * plane — would turn every crease's letter on the paper; it is no repeat,
 * and the layer check refuses it.)
 *
 * A frame between flat states keeps the table exactly and is read so, as
 * it always was. A 3D state's is read by where it takes the table's up, all
 * of it, never by its tilt alone, `r22`: a mirror across a slanted plane,
 * between a half on the table and a half raised about the axis, takes +z
 * aside, and read by its tilt alone a half raised 120° would be behind, one
 * raised 90° same or behind by the sign of its rounding. It is tilted.
 */
export function mirrorSide(m: RepeatPose): RepeatMirrorSide | null {
  if (!samePose(composePose(m, m), IDENTITY_POSE)) return null;
  if (poseOnTable(m)) return turnsTableOver(m) ? 'behind' : 'same';
  if (poseAlongSight(m, REPEAT_TOL)) return m[10] < 0 ? 'behind' : 'same';
  return 'tilted';
}

/**
 * Whether face `f` lies on face `g`'s front side, in a state whose order is
 * sides (`RepeatOrder`), held once per pair as whether its lower index lies
 * on its higher's front; undefined where the pair is not held. The other
 * reading follows from how the two fronts look (`spatial/sides.rs`): the
 * same way, `g` on `f`'s front iff `f` is not on `g`'s; opposite ways, iff
 * it is.
 */
export function sideOf(
  state: RepeatState,
  pairs: ReadonlyMap<string, boolean>,
  f: number,
  g: number
): boolean | undefined {
  if (f < g) return pairs.get(`${f}:${g}`);
  const held = pairs.get(`${g}:${f}`);
  if (held === undefined) return undefined;
  const alike = dot(frontOf(state.faces[f]!.pose), frontOf(state.faces[g]!.pose)) > 0;
  return alike ? !held : held;
}

/**
 * Whether the layer order of `from`, mirrored, is the order of `to`: every
 * pair of `from`'s that `asked` keeps, its faces `a` and `b` mirrored onto
 * the faces of `to` that `owners[a]` and `owners[b]` name, holds among each
 * such pair as it held — where `to` holds the pair at all.
 *
 * - **As the viewer sees it** (a flat scene's): each pair keeps its order
 *   times `sign` — the same side's +1, behind's −1, times what else turns
 *   the viewer between the two.
 * - **As sides** (the engine's): each pair keeps its side, with no sign. A
 *   side belongs to the paper, and the mirror takes fronts to fronts.
 *   Where `b`'s mirror is held by paper `y` of `to` that lies the other way
 *   up from where the frame that placed `a`'s mirror in `x` takes `b`
 *   (`turned`), `y`'s front faces away from where `b`'s front maps, and `x`
 *   lies as `a` did on the far side of it: the side reads reversed. It is
 *   the mirror of paper the parent holds otherwise than the mirror of the
 *   source's, as a kite fold repeated onto paper with the other kite flap
 *   already folded across where its mirror lands: the seen order is kept,
 *   flap over flap, while the flap it lands on shows its back. Each part of
 *   `a`'s mirror is read in its own frame: one face of the source can land
 *   across layers of the parent that face both ways.
 *
 * Two states read by two readers are never compared: a preparation reads a
 * range with one (`repeatPreparation.ts`).
 */
export function orderKept(
  from: RepeatState,
  to: RepeatState,
  owners: readonly (readonly number[])[],
  sign: 1 | -1,
  asked: (a: number, b: number) => boolean = () => true,
  turned: (a: number, b: number, x: number, y: number) => boolean = () => false
): boolean {
  const source = from.order(),
    target = to.order();
  if (source.by === 'seen' && target.by === 'seen') {
    for (const [key, held] of source.pairs) {
      const [a, b] = key.split(':').map(Number) as [number, number];
      if (!asked(a, b)) continue;
      for (const x of owners[a]!)
        for (const y of owners[b]!) {
          const actual = target.pairs.get(`${Math.min(x, y)}:${Math.max(x, y)}`);
          if (actual !== undefined && actual !== sign * held * (x < y ? 1 : -1)) return false;
        }
    }
    return true;
  }
  if (source.by === 'sides' && target.by === 'sides') {
    for (const [key, held] of source.pairs) {
      const [a, b] = key.split(':').map(Number) as [number, number];
      if (!asked(a, b)) continue;
      for (const x of owners[a]!)
        for (const y of owners[b]!) {
          if (x === y) continue;
          const actual = sideOf(to, target.pairs, x, y);
          if (actual !== undefined && actual !== (turned(a, b, x, y) ? !held : held)) return false;
        }
    }
    return true;
  }
  throw new Error('Repeat compared a state read from its scene with one read from its poses');
}

/**
 * Whether the sheet reflection across `sheet` is a symmetry of the folded
 * state, and on which side it repeats: one model map takes every face's pose
 * to its mirror's — whole-region coverage, allowing extra flat subdivisions —
 * and every overlapping pair of layers keeps its order (the same side) or
 * every one reverses (behind), as that map says it must (`mirrorSide`); on
 * a state read with sides, keeps its side. A tilted mirror repeats as the
 * same side does.
 */
export function verifiedSymmetry(
  state: RepeatStateOrScene,
  sheet: FoldModelLine
): RepeatSymmetry | null {
  return verifiedSymmetryFrame(state, sheet)?.symmetry ?? null;
}

/**
 * {@link verifiedSymmetry} with the model map it verified: the motion of
 * space taking every face's pose to its mirror's, one for the whole state.
 * What a range's view operations are read through (`repeatPreparation.ts`,
 * R13): no face's alone.
 */
export function verifiedSymmetryFrame(
  state: RepeatStateOrScene,
  sheet: FoldModelLine
): { symmetry: RepeatSymmetry; frame: RepeatPose } | null {
  const read = repeatStateOf(state);
  if (read.faces.length > 512) throw new RepeatFailure('repeat_limit');
  const map = reflection(sheet),
    first = toPair(polygonCentroid(read.faces[0]!.ring));
  let h: RepeatPose;
  try {
    h = frameBetween(read, read, map, first);
  } catch {
    return null;
  }
  const mirror = mirrorSide(h);
  if (!mirror) return null;
  const side: RepeatSide = mirror === 'behind' ? 'behind' : 'same';
  const order = sideSign(side);
  const lifted = liftSheetMap(map);
  const owners: number[][] = [];
  for (const face of read.faces) {
    const polygon = face.ring.map((p) => applyIsometry(map, p));
    const expected = composePose(h, composePose(face.pose, lifted));
    let area = 0;
    const matches: number[] = [];
    for (let j = 0; j < read.faces.length; j++) {
      const part = overlap(polygon, read.faces[j]!.ring),
        a = Math.abs(polygonArea(part));
      if (a < 1e-12) continue;
      if (!samePlaces(expected, read.faces[j]!.pose, part)) return null;
      area += a;
      matches.push(j);
    }
    if (Math.abs(area - Math.abs(polygonArea(polygon))) > 1e-9) return null;
    owners.push(matches);
  }
  if (!orderKept(read, read, owners, order)) return null;
  return { symmetry: { sheet, side }, frame: h };
}
/** Every reflection of a convex polygon permutes its vertices. */
export function repeatSymmetries(
  state: RepeatStateOrScene,
  outline: readonly SheetPoint[]
): RepeatSymmetry[] {
  const read = repeatStateOf(state);
  const found: RepeatSymmetry[] = [];
  for (let i = 0; i < outline.length; i++)
    for (let j = i + 1; j < outline.length; j++) {
      const p = outline[i]!,
        q = outline[j]!,
        l = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (l < REPEAT_TOL) continue;
      const n: [number, number] = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
      const axis = { n, d: (n[0] * (p[0] + q[0]) + n[1] * (p[1] + q[1])) / 2 };
      const m = reflection(axis);
      if (
        !outline.every((v) =>
          outline.some(
            (w) =>
              Math.hypot(...(mappedPoint(m, v).map((x, k) => x - w[k]!) as [number, number])) <
              REPEAT_TOL
          )
        )
      )
        continue;
      if (found.some((s) => sameIsometry(reflection(s.sheet), m))) continue;
      const valid = verifiedSymmetry(read, axis);
      if (valid) found.push(valid);
    }
  return found;
}
