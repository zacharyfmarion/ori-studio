/**
 * A fold the tools make that leaves the model flat but off the table
 * (`implementation-plans/fold-3d-folds.md`, D5, "As built (#712)"): the
 * engine re-bases the frame onto the plane of the paper that stayed still,
 * and needs `up` to know which side faces the viewer. The tools leave `up`
 * unsent, so such a fold is refused `needs_up`, and asked once more with the
 * side D5 names ({@link foldUpSide}).
 *
 * D5's top is the side of the paper that stayed still that faced the camera
 * when the fold was made. The engine reads `up` on the face at `on` once the
 * fold has landed (`crates/oristudio-fold/src/spatial/flat.rs`, `Upward`), so
 * the side sent is the side of that face which then lies on the camera's side
 * of the staying paper's plane. Which side of any paper faced the camera is
 * read as it was at the first pick, as the fold's letter is
 * (`FoldPickPlaced.seesUp`).
 *
 * Pure.
 */
import {
  FOLDED_3D_EDGE_ATTR_STRIDE,
  FOLDED_3D_FACE_ATTR_STRIDE,
} from '../../engine/oristudioCpTypes';
import { faceNormal, planeFrame } from '../../paper3d/folded3dModelReader';
import type { FoldOp, FoldPaperSide, FoldPlainOp } from '../document/foldSequenceDocument';
import type { FoldPlacedScene } from '../engine/foldEngineWire';
import type { FoldPickPlaced } from '../canvas/foldPicking';
import type { FoldRefused } from './refusalNotice';

/**
 * The side to send as `up` when `op` was refused for want of one: a valley or
 * mountain that names its reference face (`on`), sent with no `up`, refused
 * `needs_up`, with the side to send known ({@link foldUpSide}). Null when
 * there is nothing to retry — another refusal, or an op that already says
 * its `up`.
 */
export function needsUpRetry(
  op: FoldOp,
  refused: FoldRefused | null,
  side: FoldPaperSide | undefined
): FoldPaperSide | null {
  if (refused?.refusal.code !== 'needs_up' || side === undefined) return null;
  if (op.kind !== 'valley' && op.kind !== 'mountain') return null;
  return op.on !== undefined && op.up === undefined ? side : null;
}

/** `op` with its `up`: a valley's or a mountain's; any other op as it is. */
export function withFoldUp(op: FoldOp, up: FoldPaperSide): FoldOp {
  return op.kind === 'valley' || op.kind === 'mountain' ? { ...op, up } : op;
}

/** What {@link foldUpSide} reads besides the op. */
export interface FoldUpSight {
  /** The 3D state the fold is made from. */
  scene: FoldPlacedScene;
  /** Where the first pick was made: the face at `on`, the side of it the eye saw, and the side of each plane. */
  first: FoldPickPlaced;
  /**
   * The open crease the fold turns about, by its id: a fold that stands's own
   * crease, or the one a line fold runs along. Only a fold about a crease
   * that stands can lay the model flat, so with none there is no `up` to read.
   */
  hinge: number | null;
  /** A fold along a line: whether the face at `on` lies on the paper that moves. A fold that stands always turns it. */
  moves?: boolean;
}

/**
 * D5's `up` for `op`, made from the 3D state `sight.scene` (see the module
 * notes). Where `on` stays, its face lies in the staying paper's plane and
 * keeps its place: the side the first pick saw. Where it moves, it lands in
 * that plane turned about the hinge, and the side it shows the camera is
 * read off the hinge's two faces:
 *
 * - the paper across the hinge stays, and the side of it the eye saw names
 *   the camera's side of the plane;
 * - across a crease left folded flat the two faces show opposite sides, and
 *   across one left open the same side;
 * - the face at `on` turns with the hinge's face in its plane, showing the
 *   side that face shows when their fronts look the same way.
 *
 * A fold that stands leaves its crease where its angle says (180° folded
 * flat, 0° open); a line fold along it folds it flat when it turns the face
 * at `on` toward the paper across, as its letter on that face's front says.
 * The first pick's side when it cannot be read (an older pick, no hinge).
 */
export function foldUpSide(op: FoldPlainOp, sight: FoldUpSight): FoldPaperSide {
  const { scene, first, hinge } = sight;
  const fallback = first.seen;
  if (sight.moves === false) return fallback;
  const render = scene.spatial.render;
  const own = first.face;
  if (hinge === null || own === undefined || !first.seesUp) return fallback;
  const planeOf = (face: number) => render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE] ?? -1;
  const faces = hingeFaces(scene, hinge);
  const plane = planeOf(own);
  const mover = faces?.find((face) => planeOf(face) === plane);
  const across = faces?.find((face) => planeOf(face) !== plane);
  if (mover === undefined || across === undefined) return fallback;
  const seesUp = first.seesUp[planeOf(across)];
  if (seesUp === undefined) return fallback;
  const frontUp = (face: number) =>
    dot(faceNormal(render, face), planeFrame(render, planeOf(face)).up) > 0;
  // The paper across, as the eye saw it then.
  const acrossSeenFront = frontUp(across) === seesUp;
  // The face at `on` and the hinge's face in its plane look the same way.
  const alike = dot(faceNormal(render, own), faceNormal(render, mover)) > 0;
  const letter = scene.creases.find((crease) => crease.id === hinge)?.letter ?? null;
  const folded =
    op.line.via === 'crease'
      ? op.angle === 180
      : letter !== null && (op.kind === 'valley') === ((letter === 'valley') === alike);
  return (acrossSeenFront !== folded) !== !alike ? 'front' : 'back';
}

/** The two faces of the render model along a crease, by its id; null where no edge of it joins two. */
export function hingeFaces(scene: FoldPlacedScene, crease: number): [number, number] | null {
  const { render, edge_ids: edges } = scene.spatial;
  for (let edge = 0; edge < edges.length; edge += 1) {
    if (edges[edge] !== crease) continue;
    const a = render.edge_attr[edge * FOLDED_3D_EDGE_ATTR_STRIDE];
    const b = render.edge_attr[edge * FOLDED_3D_EDGE_ATTR_STRIDE + 1];
    if (a !== undefined && b !== undefined && a >= 0 && b >= 0 && a !== b) return [a, b];
  }
  return null;
}

const dot = (a: readonly number[], b: readonly number[]) =>
  (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0);
