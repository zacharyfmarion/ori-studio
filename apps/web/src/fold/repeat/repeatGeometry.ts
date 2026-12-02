/**
 * Material correspondence for Repeat. All coordinates are sheet/model units.
 *
 * Written over a state as Repeat reads it (`repeatState.ts`), each face's
 * pose a motion of space (`repeatPose.ts`); flat paper's poses are its model
 * maps, to the bit. The plane helpers the Diagram and Pleat take from here
 * read a flat scene in place, as they always have.
 *
 * Four readings hold only on flat paper. Each refuses paper off the table as
 * `repeat_placed` until Repeat reads 3D (`implementation-plans/fold-3d-repeat.md`,
 * Wave 2): a frame as a plane isometry (`correspondingFrame`), a mirror's
 * side (`mirrorSide`), the layer order as the viewer sees it (`seenOrder`),
 * and the held gauge's turn-overs (`repeatVerification.ts`).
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
import type { FoldModelLine, SheetPoint } from '../document/foldSequenceDocument';
import type { FoldAnalysis, FoldIsometry, FoldRefusalBody, FoldScene } from '../engine/foldEngineWire';
import {
  composePose,
  IDENTITY_POSE,
  invertPose,
  liftSheetMap,
  placedApart,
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
    readonly refusal?: FoldRefusalBody,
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
  const f = scene.faces.findIndex((_, i) => insideConvex(sheetRing(scene, i), toPoint(p), REPEAT_TOL));
  if (f < 0) throw new RepeatFailure('repeat_reference');
  return f;
}
/** The first face of a state holding sheet point `p`: `faceAt` over the rings a state holds. */
export function faceHolding(state: RepeatState, p: SheetPoint): number {
  const f = state.faces.findIndex((face) => insideConvex(face.ring, toPoint(p), REPEAT_TOL));
  if (f < 0) throw new RepeatFailure('repeat_reference');
  return f;
}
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
export function frameBetween(source: RepeatState, target: RepeatState, map: FoldIsometry, at: SheetPoint): RepeatPose {
  const face = faceHolding(source, at);
  return composePose(
    target.faces[mirroredFaceAt(source, face, target, map, mappedPoint(map, at))]!.pose,
    composePose(liftSheetMap(map), invertPose(source.faces[face]!.pose)),
  );
}
/**
 * `frameBetween` as the plane isometry it is on flat paper, where an op's
 * directions and its lines' roots are read. A frame that tilts the table has
 * none: a 3D state's, which Repeat does not mirror onto (`repeat_placed`).
 */
export function correspondingFrame(
  source: RepeatStateOrScene,
  target: RepeatStateOrScene,
  map: FoldIsometry,
  at: SheetPoint,
): FoldIsometry {
  const frame = poseOnTable(frameBetween(repeatStateOf(source), repeatStateOf(target), map, at));
  if (!frame) throw new RepeatFailure('repeat_placed');
  return frame;
}
/** Less shared area than this is a touch along a boundary, not shared paper. */
const SHARED_AREA = 1e-12;
/** The face of `target` holding `at` that shares the most paper with source face `face` mirrored by `map`. */
function mirroredFaceAt(
  source: RepeatState,
  face: number,
  target: RepeatState,
  map: FoldIsometry,
  at: SheetPoint,
): number {
  const holding = target.faces.flatMap((f, i) => (insideConvex(f.ring, toPoint(at), REPEAT_TOL) ? [i] : []));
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
}

/**
 * The flaps a plain fold moves, from the analysis of its source step on
 * `before`: the ones its seed named and the ones its closure added, each by
 * its witness and its faces' parts on the side that moves.
 */
export function flapMaterial(before: RepeatState, analysis: FoldAnalysis): RepeatMaterial[] {
  const position = new Map(before.faces.map((face, index) => [face.id, index]));
  const keep = analysis.side === 'positive' ? 1 : -1;
  return [...new Set([...analysis.picked, ...analysis.added])].map((f) => {
    const flap = analysis.flaps[f]!;
    const pieces = flap.faces.flatMap((id) => {
      const face = position.get(id);
      if (face === undefined) return [];
      const { ring, inPlane } = before.faces[face]!;
      // The fold line on this face's paper: the line, in the frame of the
      // face's plane, taken back through the face's place in that plane.
      const line = transformLine(invertIsometry(inPlane), analysis.line);
      const piece = clipConvex(ring, line, keep);
      return polygonArea(piece) > SHARED_AREA ? [piece] : [];
    });
    return { witness: flap.witness, pieces };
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
export function mirroredWitness(material: RepeatMaterial, target: RepeatState, map: FoldIsometry): SheetPoint {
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
 * Only a frame that keeps the table is read so. A mirror across a slanted
 * plane, between a half on the table and a half raised about the axis, is
 * neither: read by its tilt alone, a half raised 120° would be behind, and
 * one raised 90° same or behind by the sign of its rounding. It is a third
 * side, tilted (`implementation-plans/fold-3d-repeat.md`, R5), which Repeat
 * does not read yet, so it is refused as `repeat_placed`, as
 * `correspondingFrame` refuses such a frame.
 */
function mirrorSide(m: RepeatPose): RepeatSide | null {
  if (!samePose(composePose(m, m), IDENTITY_POSE)) return null;
  if (!poseOnTable(m)) throw new RepeatFailure('repeat_placed');
  return turnsTableOver(m) ? 'behind' : 'same';
}
/**
 * A state's layer order as the viewer sees it, which Repeat's checks
 * compare. A 3D state's is sides (`RepeatOrder`), which these checks do not
 * compare yet: Repeat runs on flat paper only (`implementation-plans/fold-3d-folds.md`,
 * D6), so a state read with sides is refused as `repeat_placed`.
 */
export function seenOrder(state: RepeatState): ReadonlyMap<string, number> {
  const order = state.order();
  if (order.by !== 'seen') throw new RepeatFailure('repeat_placed');
  return order.pairs;
}
/**
 * Whether the sheet reflection across `sheet` is a symmetry of the folded
 * state, and on which side it repeats: one model map takes every face's pose
 * to its mirror's — whole-region coverage, allowing extra flat subdivisions —
 * and every overlapping pair of layers keeps its order (the same side) or
 * every one reverses (behind), as that map says it must (`mirrorSide`).
 */
export function verifiedSymmetry(state: RepeatStateOrScene, sheet: FoldModelLine): RepeatSymmetry | null {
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
  const side = mirrorSide(h);
  if (!side) return null;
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
  const pairs = seenOrder(read);
  for (const [key, sign] of pairs) {
    const [a, b] = key.split(':').map(Number) as [number, number];
    for (const x of owners[a]!)
      for (const y of owners[b]!) {
        const actual = pairs.get(`${Math.min(x, y)}:${Math.max(x, y)}`);
        if (actual !== undefined && actual !== order * sign * (x < y ? 1 : -1)) return null;
      }
  }
  return { sheet, side };
}
/** Every reflection of a convex polygon permutes its vertices. */
export function repeatSymmetries(state: RepeatStateOrScene, outline: readonly SheetPoint[]): RepeatSymmetry[] {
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
              Math.hypot(...(mappedPoint(m, v).map((x, k) => x - w[k]!) as [number, number])) < REPEAT_TOL,
          ),
        )
      )
        continue;
      if (found.some((s) => sameIsometry(reflection(s.sheet), m))) continue;
      const valid = verifiedSymmetry(read, axis);
      if (valid) found.push(valid);
    }
  return found;
}
