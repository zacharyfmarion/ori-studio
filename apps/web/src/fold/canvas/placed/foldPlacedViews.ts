/**
 * The folded pane's named 3D views (`implementation-plans/fold-3d-folds.md`,
 * "The pane turns 3D", D9): a state's default view, the views the cube, the
 * ⋯ menu and the keys turn to, and the camera that follows a re-base (D5).
 *
 * Every view is a {@link FoldOrbitAngles}: a rotation of the display frame,
 * relative to the state's home camera, the top view being none.
 *
 * Pure: no React, no DOM, no worker.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import {
  FOLDED_3D_EDGE_ATTR_STRIDE,
  FOLDED_3D_FACE_ATTR_STRIDE,
} from '../../../engine/oristudioCpTypes';
import type { Point } from '../../../lib/geometry';
import { viewCubeSnapAt } from '../../../paper3d/orbit/viewCube/viewCubeTween';
import type {
  FoldRigidMotion,
  FoldSpatialFoldReport,
  FoldSpatialScene,
} from '../../engine/foldEngineSpatialWire';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import {
  FOLD_TOP_VIEW,
  IDENTITY,
  applyMat3,
  dot,
  foldKernelFrame,
  foldOrbitAnglesOf,
  foldOrbitAnglesOfView,
  foldOrbitRotation,
  foldOrbitView,
  kernelDirectionToModel,
  kernelToModel,
  normalize,
  rotationAbout,
  type FoldKernelFrame,
  type FoldOrbitAngles,
  type Vec3,
} from './foldPlacedCamera';
import { foldSpatialPlaneFrame, isTablePlane } from './foldTablePlane';

/**
 * How high above the table the default view's eye is: 50°, the mockup's, so
 * the paper that stayed reads as the table the flap rises from.
 */
export const FOLD_DEFAULT_ELEVATION = (50 * Math.PI) / 180;

/**
 * The default view's height for a flap raised from paper that stands off the
 * table (the mockup's 38°, for the strip along a standing flap's edge):
 * lower, so the standing paper's face shows as well as the flap.
 */
export const FOLD_RAISED_ELEVATION = (38 * Math.PI) / 180;

/**
 * How far the default view turns from the front, at most: 30°, the mockup's.
 * Enough to see the face of a flap stood up on a hinge that runs toward the
 * eye, little enough that the model is still seen from the front, as the
 * step's view and the crease pattern beside it lay it out.
 */
export const FOLD_DEFAULT_LEAN = (30 * Math.PI) / 180;

/**
 * The turn view (`implementation-plans/fold-3d-hold-still.md`, L28): yaw 0 at
 * the default view's height, {@link FOLD_DEFAULT_ELEVATION}, with no lean.
 * What a state a 3D turn landed is seen at, and where Reset view goes while a
 * turn is pending: the turn chose the model's front, so the eye stands in
 * front of it, and from that height the table reads as a plane under it.
 */
export const FOLD_TURN_VIEW: FoldOrbitAngles = {
  yaw: 0,
  pitch: FOLD_DEFAULT_ELEVATION - Math.PI / 2,
  roll: 0,
};

/** Below this a flap lies flat: 1e-7° is Edit's unit, so anything this close is 0 or 180. */
const FLAT_DEGREES = 1e-6;

const isOpen = (degrees: number) =>
  Math.abs(degrees) > FLAT_DEGREES && Math.abs(Math.abs(degrees) - 180) > FLAT_DEGREES;

/** The raised hinge a default view looks at, read in the display frame. */
export interface FoldRaisedHinge {
  /** The hinge's direction, unit. */
  axis: Vec3;
  /**
   * The normal of the side of the flap that faced the eye before it was
   * raised, unit: the face "you just lifted".
   */
  seen: Vec3;
  /**
   * The way across the table the eye looks from to see the flap, unit, z 0:
   * the way its lifted face looks; on paper that stands off the table, the
   * side of that paper the flap lies on. Null where neither leans any way.
   */
  lean: Vec3 | null;
  /** The paper the flap is hinged to stands off the table. */
  raised: boolean;
}

/**
 * The newest raised fold's hinge in a 3D state, in the display frame.
 *
 * Its crease is the step's own when the step that landed the state turned one
 * (`report.hinges`: the last that stands); otherwise the newest crease that
 * stands, by Fold's crease id. Of its two faces the flap is the one that
 * moved (`report.fold.moving_faces`), or else the one that stands further
 * from the table. The flap's seen side is its paper side that faced the eye
 * before the fold: the side of the paper that stayed which faces the eye now,
 * carried across the crease — reversed when the crease was folded flat
 * before (`from` ±180°), since then the flap lay over, showing its other side.
 */
export function foldRaisedHinge(
  spatial: Pick<FoldSpatialScene, 'render' | 'edge_ids' | 'face_ids' | 'model_to_kernel'>,
  home: Mat3,
  report?: Pick<FoldSpatialFoldReport, 'hinges' | 'fold'> | null
): FoldRaisedHinge | null {
  const { render } = spatial;
  const stepHinge = report?.hinges.filter((hinge) => isOpen(hinge.to / ANGLE_UNITS)).at(-1) ?? null;
  let edge = stepHinge ? spatial.edge_ids.indexOf(stepHinge.edge) : -1;
  if (edge < 0) {
    let newest = -1;
    for (let e = 0; e < render.edge_count; e += 1) {
      if (!isOpen(render.edge_fold_degrees[e] ?? 0)) continue;
      const id = spatial.edge_ids[e] ?? -1;
      if (id > newest) {
        newest = id;
        edge = e;
      }
    }
  }
  return hingeOfEdge(spatial, home, edge, stepHinge, new Set(report?.fold.moving_faces ?? []));
}

/** Edit's angle unit on the wire: 1e-7°. */
const ANGLE_UNITS = 1e7;

/** Within this two faces stand equally far from level with the table, and their places on the sheet decide. */
const LEVEL_TIE = 1e-9;

/** `fs1`'s unit for a sheet coordinate: 1e-9 of the sheet, so the last bits of a sine never reorder two creases. */
const SHEET_UNITS = 1e9;

/**
 * A crease's place on the sheet as `fs1` spells it (its `c:` key): its end
 * points in {@link SHEET_UNITS}, the smaller first.
 */
function sheetPlace(from: Point, to: Point): readonly [number, number, number, number] {
  const a = [Math.round(from.x * SHEET_UNITS), Math.round(from.y * SHEET_UNITS)] as const;
  const b = [Math.round(to.x * SHEET_UNITS), Math.round(to.y * SHEET_UNITS)] as const;
  return a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1])
    ? [a[0], a[1], b[0], b[1]]
    : [b[0], b[1], a[0], a[1]];
}

function placeBefore(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return a[i]! < b[i]!;
  }
  return false;
}

/** A face's place on the sheet: the mean of its ring's sheet points, or null where the picture carries no material. */
function faceWitness(render: FoldSpatialScene['render'], face: number): [number, number] | null {
  const ring = render.material?.faces[face];
  if (!ring || ring.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const v of ring) {
    const point = render.material!.sheet[v];
    if (!point) return null;
    x += point[0];
    y += point[1];
  }
  return [x / ring.length, y / ring.length];
}

/** A face's middle, in the display frame: the mean of its ring's corners. */
function faceMiddle(
  render: FoldSpatialScene['render'],
  kernel: FoldKernelFrame,
  home: Mat3,
  face: number
): Vec3 | null {
  const start = render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE + 1] ?? 0;
  const length = render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE + 2] ?? 0;
  if (length <= 0) return null;
  const sum = [0, 0, 0];
  for (let k = 0; k < length; k += 1) {
    const at = (start + k) * 3;
    const point = applyMat3(
      home,
      kernelToModel(kernel, [
        render.ring_points[at] ?? 0,
        render.ring_points[at + 1] ?? 0,
        render.ring_points[at + 2] ?? 0,
      ])
    );
    for (let i = 0; i < 3; i += 1) sum[i]! += point[i]!;
  }
  return [sum[0]! / length, sum[1]! / length, sum[2]! / length];
}

/** Below this a direction has no part across the table: it points straight up or down. */
const ACROSS_TIE = 1e-6;

/** A direction's part across the table, unit; null where it points straight up or down. */
function across(v: Vec3): Vec3 | null {
  const length = Math.hypot(v[0], v[1]);
  return length > ACROSS_TIE ? [v[0] / length, v[1] / length, 0] : null;
}

/**
 * The hinge of render edge `edge`: its direction, the side of its flap the
 * eye saw before the flap was raised, and which way the eye leans to see the
 * flap. The flap is the face in `moved` (by Fold's face id) when one of the
 * two is; otherwise the face that stands further from level with the table,
 * and between two that stand equally far, the one later on the sheet.
 * `stepHinge` is the step's report of the crease, when a step turned it.
 */
function hingeOfEdge(
  spatial: Pick<FoldSpatialScene, 'render' | 'face_ids' | 'model_to_kernel'>,
  home: Mat3,
  edge: number,
  stepHinge: FoldSpatialFoldReport['hinges'][number] | null,
  moved: ReadonlySet<number>
): FoldRaisedHinge | null {
  if (edge < 0) return null;
  const { render } = spatial;
  const kernel = foldKernelFrame(spatial);
  const faceA = render.edge_attr[edge * FOLDED_3D_EDGE_ATTR_STRIDE] ?? -1;
  const faceB = render.edge_attr[edge * FOLDED_3D_EDGE_ATTR_STRIDE + 1] ?? -1;
  if (faceA < 0 || faceB < 0) return null;
  const at = edge * 6;
  const a = applyMat3(
    home,
    kernelToModel(kernel, [
      render.edge_points[at]!,
      render.edge_points[at + 1]!,
      render.edge_points[at + 2]!,
    ])
  );
  const b = applyMat3(
    home,
    kernelToModel(kernel, [
      render.edge_points[at + 3]!,
      render.edge_points[at + 4]!,
      render.edge_points[at + 5]!,
    ])
  );
  const axis = normalize([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
  if (!axis) return null;
  const front = (face: number): [number, number, number] =>
    applyMat3(
      home,
      kernelDirectionToModel(kernel, [
        render.face_normals[face * 3]!,
        render.face_normals[face * 3 + 1]!,
        render.face_normals[face * 3 + 2]!,
      ])
    );
  const movedA = moved.has(spatial.face_ids[faceA] ?? -1);
  const movedB = moved.has(spatial.face_ids[faceB] ?? -1);
  // Without a report, the paper that stayed is the face nearer level with the table.
  const levelA = Math.abs(front(faceA)[2]);
  const levelB = Math.abs(front(faceB)[2]);
  const laterB = () => {
    const [wa, wb] = [faceWitness(render, faceA), faceWitness(render, faceB)];
    return !wa || !wb || !placeBefore(wb, wa);
  };
  const flapIsB =
    movedA !== movedB ? movedB : Math.abs(levelA - levelB) > LEVEL_TIE ? levelA > levelB : laterB();
  const [stayedFace, flapFace] = flapIsB ? [faceA, faceB] : [faceB, faceA];
  const stayed = front(stayedFace);
  const flap = front(flapFace);
  // The paper that stayed faces the eye with the side whose normal points at it.
  const side = stayed[2] >= 0 ? 1 : -1;
  const wasFlat =
    stepHinge !== null && Math.abs(Math.abs(stepHinge.from / ANGLE_UNITS) - 180) <= FLAT_DEGREES;
  const sign = wasFlat ? -side : side;
  const seen = normalize([flap[0] * sign, flap[1] * sign, flap[2] * sign]);
  if (!seen) return null;
  const plane = foldSpatialPlaneFrame(
    spatial,
    render.face_attr[stayedFace * FOLDED_3D_FACE_ATTR_STRIDE] ?? -1
  );
  const raised = plane !== null && !isTablePlane(plane);
  // On paper standing off the table the side read for `seen` came from a normal that may point
  // across the table rather than up, so the eye looks from the side of that paper the flap lies on.
  let lean = across(seen);
  if (raised) {
    const middle = faceMiddle(render, kernel, home, flapFace);
    const toward = middle
      ? dot(stayed, [
          middle[0] - (a[0] + b[0]) / 2,
          middle[1] - (a[1] + b[1]) / 2,
          middle[2] - (a[2] + b[2]) / 2,
        ])
      : 0;
    lean = across(toward >= 0 ? stayed : [-stayed[0], -stayed[1], -stayed[2]]) ?? lean;
  }
  return { axis, seen, lean, raised };
}

/**
 * A state's default view (D9, as the mockup's camera has it; owner,
 * 2026-11-30): a turntable view ({@link FOLD_TURNTABLE}), so the paper that
 * stayed lies on the table and up is up.
 *
 * - **Height.** The eye is {@link FOLD_DEFAULT_ELEVATION} above the table,
 *   looking down at it, so the paper that stayed reads as the table the flap
 *   rises from; {@link FOLD_RAISED_ELEVATION} for a flap on paper that
 *   stands off the table.
 * - **Side.** The eye starts in front of the model (yaw 0: over the bottom
 *   edge of the step's 2D picture, which comes nearest), and turns about the
 *   table toward the way it should look from (`lean`), by at most
 *   {@link FOLD_DEFAULT_LEAN}. A flap stood on a hinge
 *   running toward the eye shows its face rather than its edge: one on the
 *   left is seen from 30° right, one on the right from 30° left, as the
 *   mockup has them. A flap at the back, whose face already looks at the eye,
 *   is seen straight on. A flap folded down hangs below the table with its
 *   lifted face looking away from the paper that stayed, so the eye leans to
 *   that side, where no paper hides it.
 * - **Behind.** A flap raised at the front ("fold the bottom edge up") lifts
 *   its face toward the back, and from the front the eye would see only its
 *   back, standing as a wall before the paper that stayed. Its eye is behind
 *   the model instead (yaw π, turned by at most {@link FOLD_DEFAULT_LEAN}
 *   toward the lean): over the paper that stayed, looking at the face the
 *   flap lifted, as the mockup's eye is for its flaps. Straight sideways is
 *   the front's.
 *
 * The top view when the state has no raised hinge to look at.
 */
export function foldDefaultView(hinge: FoldRaisedHinge | null): FoldOrbitAngles {
  if (!hinge) return { ...FOLD_TOP_VIEW };
  const elevation = hinge.raised ? FOLD_RAISED_ELEVATION : FOLD_DEFAULT_ELEVATION;
  return { yaw: leanYaw(hinge.lean), pitch: elevation - Math.PI / 2, roll: 0 };
}

/**
 * The yaw whose eye looks most nearly from `lean`, within
 * {@link FOLD_DEFAULT_LEAN} of the front, or of the back where the lean looks
 * back. The eye at yaw y looks from (sin y, −cos y) across the table, so the
 * front is 0 and the back ±π; a lean with no part toward the back, straight
 * sideways included, keeps the front.
 */
function leanYaw(lean: Vec3 | null): number {
  if (!lean) return 0;
  const toward = Math.atan2(lean[0], -lean[1]);
  if (lean[1] <= ACROSS_TIE)
    return Math.max(-FOLD_DEFAULT_LEAN, Math.min(FOLD_DEFAULT_LEAN, toward));
  return toward >= 0
    ? Math.max(toward, Math.PI - FOLD_DEFAULT_LEAN)
    : Math.min(toward, FOLD_DEFAULT_LEAN - Math.PI);
}

/**
 * The view a state is seen at by default (`implementation-plans/fold-3d-hold-still.md`,
 * L9, L28): the turn view ({@link FOLD_TURN_VIEW}) for a state a 3D turn
 * landed (`atTurnView`, which only `foldStepLandsAtTurnView` answers) — the
 * turn chose the model's front — and otherwise D9's view of its newest
 * raised flap ({@link foldDefaultView}), read from the home after any
 * earlier turn, `hinge` asked only then. The one answer the folded pane
 * turns to the first time a sequence is 3D and on Reset view, and that
 * Import CP reads the side seen from before the first orbit.
 */
export function foldLandedDefaultView(
  atTurnView: boolean,
  hinge: () => FoldRaisedHinge | null
): FoldOrbitAngles {
  return atTurnView ? { ...FOLD_TURN_VIEW } : foldDefaultView(hinge());
}

/**
 * A state's raised hinge read off the state alone, as its `fs1` reads it:
 * of the creases that stand, the one first by its place on the sheet (its
 * end points, the smaller first, as `fs1`'s `c:` key spells a crease), and
 * of its faces the flap the one further from level with the table. Never a
 * crease's id or a face's number, which follow the order the paper was
 * folded in and which `fs1` leaves out, so two histories that reach one
 * state read one hinge.
 */
export function foldStateHinge(
  scene: Pick<FoldPlacedScene, 'spatial' | 'creases'>,
  home: Mat3
): FoldRaisedHinge | null {
  const { spatial } = scene;
  const { render } = spatial;
  const places = new Map(
    scene.creases.map((crease) => [crease.id, sheetPlace(crease.from, crease.to)])
  );
  let edge = -1;
  let first: readonly number[] | null = null;
  for (let e = 0; e < render.edge_count; e += 1) {
    if (!isOpen(render.edge_fold_degrees[e] ?? 0)) continue;
    const place = places.get(spatial.edge_ids[e] ?? -1);
    if (place && (!first || placeBefore(place, first))) {
      first = place;
      edge = e;
    }
  }
  return hingeOfEdge(spatial, home, edge, null, new Set());
}

/**
 * A state's default view read off the state alone, with no step's report
 * ({@link foldStateHinge}). Two steps that land one state (one `fs1`) can
 * have turned different paper, so the pane's view after a step may differ;
 * this one is the state's, which its card is drawn at and its words are read
 * from (`implementation-plans/fold-3d-folds.md` §4: the card key names one
 * picture, with whether it is seen at the turn view).
 *
 * `atTurnView`: a 3D turn landed the state (`foldStepLandsAtTurnView`), so it
 * is seen at the turn view ({@link FOLD_TURN_VIEW}, L28), as the pane sees it
 * ({@link foldLandedDefaultView}) and the Diagram draws it.
 */
export function foldStateDefaultView(
  scene: Pick<FoldPlacedScene, 'spatial' | 'creases'>,
  home: Mat3,
  atTurnView = false
): FoldOrbitAngles {
  return atTurnView ? { ...FOLD_TURN_VIEW } : foldDefaultView(foldStateHinge(scene, home));
}

/** The eye direction an orbit looks from, in the display frame. */
export function foldEyeDirection(angles: FoldOrbitAngles): [number, number, number] {
  return applyMat3(transposeMat3(foldOrbitRotation(angles)), [0, 0, 1]);
}

/** A rigid motion of the model frame, `x ↦ r x + t`. */
export interface FoldFrameMotion {
  r: Mat3;
  t: Vec3;
}

export const FOLD_NO_MOTION: FoldFrameMotion = { r: IDENTITY, t: [0, 0, 0] };

/** A re-base as the wire carries it, as a motion. */
export function foldFrameMotionOf(rebase: FoldRigidMotion | null | undefined): FoldFrameMotion {
  if (!rebase) return FOLD_NO_MOTION;
  const [r0, r1, r2] = rebase.r;
  return {
    r: [r0[0], r0[1], r0[2], r1[0], r1[1], r1[2], r2[0], r2[1], r2[2]],
    t: [rebase.t[0], rebase.t[1], rebase.t[2]],
  };
}

/** `second` after `first`: `x ↦ second(first(x))`. */
export function composeFrameMotion(
  first: FoldFrameMotion,
  second: FoldFrameMotion
): FoldFrameMotion {
  const t = applyMat3(second.r, first.t);
  return {
    r: multiplyMat3(second.r, first.r),
    t: [t[0] + second.t[0], t[1] + second.t[1], t[2] + second.t[2]],
  };
}

export function invertFrameMotion(motion: FoldFrameMotion): FoldFrameMotion {
  const r = transposeMat3(motion.r);
  const t = applyMat3(r, motion.t);
  return { r, t: [-t[0], -t[1], -t[2]] };
}

export function isFrameMotionIdentity(motion: FoldFrameMotion, epsilon = 1e-12): boolean {
  return (
    motion.r.every((value, i) => Math.abs(value - IDENTITY[i]!) <= epsilon) &&
    motion.t.every((value) => Math.abs(value) <= epsilon)
  );
}

/** What the frame motion between two steps needs of the step tree. */
export interface FoldFrameSteps {
  /** A step's parent, null for a first step; undefined for no such step. */
  parentOf: (id: string) => string | null | undefined;
  /** The motion a step's own re-base made of its parent's frame (D5); none for most steps. */
  rebaseOf: (id: string) => FoldRigidMotion | null | undefined;
  /** The step a return lands at (Unfold to step), null for the sheet; undefined for any other step. */
  returnTargetOf: (id: string) => string | null | undefined;
}

function ancestry(steps: FoldFrameSteps, id: string | null): (string | null)[] {
  const chain: (string | null)[] = [id];
  let at = id;
  for (let guard = 0; at !== null && guard < 100_000; guard += 1) {
    const parent = steps.parentOf(at);
    if (parent === undefined) break;
    chain.push(parent);
    at = parent;
  }
  return chain;
}

/**
 * How a step's frame sits in its parent's: its own re-base, or, for a return,
 * the way back from its parent's frame to its target's, which a return lands
 * in and does not report (`FoldStepLanded.rebase`: "a return reports none"),
 * so the steps' own re-bases between them are composed.
 */
export function foldStepFrameMotion(steps: FoldFrameSteps, id: string): FoldFrameMotion {
  const target = steps.returnTargetOf(id);
  if (target === undefined) return foldFrameMotionOf(steps.rebaseOf(id));
  const parent = steps.parentOf(id);
  if (parent === undefined) return FOLD_NO_MOTION;
  return foldFrameMotionBetween(steps, parent, target);
}

/**
 * How the model frame of step `from` (null for the sheet) maps to step `to`'s:
 * the re-bases along the tree path between them, undone going up and made
 * going down. Identity when no re-base lies between.
 */
export function foldFrameMotionBetween(
  steps: FoldFrameSteps,
  from: string | null,
  to: string | null
): FoldFrameMotion {
  if (from === to) return FOLD_NO_MOTION;
  const up = ancestry(steps, from);
  const down = ancestry(steps, to);
  const common = up.find((id) => down.includes(id));
  if (common === undefined) return FOLD_NO_MOTION;
  let motion = FOLD_NO_MOTION;
  for (const id of up) {
    if (id === common || id === null) break;
    motion = composeFrameMotion(motion, invertFrameMotion(foldStepFrameMotion(steps, id)));
  }
  const descent = down.slice(0, down.indexOf(common)).reverse();
  for (const id of descent) {
    if (id !== null) motion = composeFrameMotion(motion, foldStepFrameMotion(steps, id));
  }
  return motion;
}

/**
 * The orbit that shows the next state's paper exactly as the last one showed
 * it, when the frame moved under it (D5: the paper that stayed keeps its
 * place; the camera takes the re-base into its orbit at the switch). With
 * `x_next = r · x_last + t`, the picture is kept when
 * `O_next · H_next · r = O_last · H_last`. A step that moved no frame keeps
 * the orbit as it is, relative to its home camera: Turn over and Rotate turn
 * the home camera, and the orbit with it, as a model is turned in the hands.
 */
export function foldFollowingOrbit(
  last: FoldOrbitAngles,
  lastHome: Mat3,
  nextHome: Mat3,
  motion: FoldFrameMotion
): FoldOrbitAngles {
  if (isFrameMotionIdentity(motion)) return last;
  const kept = multiplyMat3(
    multiplyMat3(foldOrbitRotation(last), lastHome),
    multiplyMat3(transposeMat3(motion.r), transposeMat3(nextHome))
  );
  return foldOrbitAnglesOf(kept);
}

/**
 * The orbit, under `nextHome`, that shows the model as `last` showed it under
 * `lastHome` (`O_next · H_next = O_last · H_last`): where Turn over and
 * Rotate on a 3D state start the camera, which then turns to the orbit kept
 * relative to the new home camera, so the model is seen turning in the hands
 * rather than flipping at once.
 */
export function foldPictureKeptOrbit(
  last: FoldOrbitAngles,
  lastHome: Mat3,
  nextHome: Mat3
): FoldOrbitAngles {
  return foldOrbitAnglesOf(
    multiplyMat3(multiplyMat3(foldOrbitRotation(last), lastHome), transposeMat3(nextHome))
  );
}

/**
 * The orbit a fraction `progress` of the way from `from` to `to` (both under
 * the same home camera) as the view cube snaps on the turntable
 * (`viewCubeSnapAt`, `FOLD_TURNTABLE`): yaw and roll each eased the
 * short way round, pitch the direct way, so the eye never goes over a pole.
 * From the Bottom view back to the top view it passes the horizon, where the
 * short way round, a tie at a half turn, would swing it over the far side
 * upside down. How the camera turns into 3D and back. Exactly `to` at the end.
 */
export function foldSnapAt(
  from: FoldOrbitAngles,
  to: FoldOrbitAngles,
  progress: number
): FoldOrbitAngles {
  return foldOrbitAnglesOfView(
    viewCubeSnapAt(foldOrbitView(from, IDENTITY), foldOrbitView(to, IDENTITY), progress, {
      turntable: true,
    })
  );
}

/**
 * Below this a turn is no turn (rounding alone reads a few 1e-8 rad off an
 * identity), and within this of a half turn its axis is read from the diagonal.
 */
const TURN_EPSILON = 1e-6;
const HALF_TURN_BAND = 1e-6;

/** A rotation's axis and angle (`0 ≤ angle ≤ π`); a half turn's axis has its largest part positive. */
function axisAngle(m: Mat3): { axis: Vec3; angle: number } | null {
  const angle = Math.acos(Math.min(1, Math.max(-1, (m[0] + m[4] + m[8] - 1) / 2)));
  if (angle < TURN_EPSILON) return null;
  if (angle < Math.PI - HALF_TURN_BAND) {
    const axis = normalize([m[7] - m[5], m[2] - m[6], m[3] - m[1]]);
    return axis ? { axis, angle } : null;
  }
  // A half turn is 2·a·aᵀ − I: the axis from its largest diagonal entry and that entry's row.
  const k = m[0] >= m[4] && m[0] >= m[8] ? 0 : m[4] >= m[8] ? 1 : 2;
  const ak = Math.sqrt(Math.max(0, (m[4 * k]! + 1) / 2));
  const part = (i: number) => (i === k ? ak : (m[3 * k + i]! + m[3 * i + k]!) / (4 * ak));
  const axis = normalize([part(0), part(1), part(2)]);
  return axis ? { axis, angle } : null;
}

/** The rotation a fraction `share` of the way from `from` to `to`, as one turn about one axis: `from` itself where there is none to make, exactly `to` at the end. */
export function foldRotationToward(from: Mat3, to: Mat3, share: number): Mat3 {
  if (share >= 1) return to;
  const turn = axisAngle(multiplyMat3(to, transposeMat3(from)));
  return turn ? multiplyMat3(rotationAbout(turn.axis, turn.angle * share), from) : from;
}

/**
 * The orbit a fraction `progress` of the way from `from` to `to` (both under
 * the same home camera) as one turn about one axis, eased in and out: the
 * camera's turn when Turn over or Rotate turns the model on a 3D state.
 * Easing yaw, pitch and roll apart (the view cube's snap) would swing a
 * model turned over through about a quarter more turn than the half turn it
 * makes, so it would wobble rather than turn over. Exactly `to` at the end.
 */
export function foldOrbitTurnAt(
  from: FoldOrbitAngles,
  to: FoldOrbitAngles,
  progress: number
): FoldOrbitAngles {
  if (progress >= 1) return to;
  if (isFoldOrbitStill(from, to)) return from;
  const t = 0.5 - Math.cos(Math.PI * Math.max(0, progress)) / 2;
  return foldOrbitAnglesOf(foldRotationToward(foldOrbitRotation(from), foldOrbitRotation(to), t));
}

/**
 * Whether `from` and `to` (both under one home camera) show the model the
 * same way to within rounding, so {@link foldOrbitTurnAt} has no turn to make
 * between them. A 3D turn's step lands the picture its preview already showed
 * (`implementation-plans/fold-3d-hold-still.md` §5), with the angles it
 * records kept to a millionth of a degree, so the switch reads the turn left
 * over as none and lands at once rather than tweening a few 1e-8 rad.
 */
export function isFoldOrbitStill(from: FoldOrbitAngles, to: FoldOrbitAngles): boolean {
  return isSameFoldRotation(foldOrbitRotation(from), foldOrbitRotation(to));
}

/** Whether two rotations are one, to within rounding. */
export const isSameFoldRotation = (one: Mat3, other: Mat3): boolean =>
  axisAngle(multiplyMat3(other, transposeMat3(one))) === null;
