/**
 * 3D folds and 3D states on the Fold engine's wire
 * (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints" and
 * "Scene payload"). Mirrors `crates/oristudio-fold-wasm/src/spatial` and the
 * engine's `SpatialRefusal` and `SceneError`; the Rust side is the truth.
 *
 * A held state is flat or 3D. A 3D state's summary says so (`spatial`, with
 * its open creases), its scene carries a `spatial` block in place of every
 * flat field ({@link FoldSpatialScene}), and a 3D fold's step reports what it
 * turned ({@link FoldSpatialFoldReport}). Any state's poses read it in Fold's
 * own frame, flat or 3D ({@link FoldStatePoses}). What needs flat paper refuses a 3D
 * parent as `placed_parent`, a refusal or, for a query answering a plain
 * value, a thrown `{ code: 'placed_parent' }`.
 *
 * Pure types, constants and predicates: no React, no store, no wasm.
 */

import type {
  OristudioCpFolded3dAuxLines,
  OristudioCpFolded3dRenderModel,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import type { FoldPaperSide } from '../document/foldSequenceDocument';
// Types only: `foldEngineWire.ts` imports this module's lists, so nothing here runs from it.
import type {
  FoldIsometry,
  FoldReport,
  FoldSceneCrease,
  FoldSceneCreaseMark,
  FoldView,
} from './foldEngineWire';

/**
 * A 3D state's and a 3D fold's own refusals, in `SpatialRefusal::code`'s
 * order (`oristudio-fold/src/spatial/refusal.rs`): the 3D state's gate, the
 * return to flat, and the 3D fold's rules. Two of its codes are held once in
 * another list with the same meaning: `crease_not_found` the bridge's, and
 * `internal` the flat engine's.
 */
export const FOLD_SPATIAL_REFUSAL_CODES = [
  'open_unknown_crease',
  'open_not_folded',
  'local_crossing',
  // Edit's own near-coplanar alarm, also among Edit's codes below: held here.
  'tolerance_window_closed',
  'open_in_one_plane',
  'face_map',
  'hinge_mismatch',
  'plane_off_placement',
  'order_unknown_face',
  'order_missing_pairs',
  'order_across_planes',
  'plane_order',
  'interleaving',
  'faces_cross',
  'wall',
  'edit_seed_unordered',
  'edit_seed',
  'edit_crossing',
  'needs_up',
  'compound_working_plane',
  'compound_clearance',
  'squash_working_plane',
  'squash_clearance',
  'up_not_in_face',
  'fold_paper_held',
  'folds_past_flat',
  'fold_sweeps_through_paper',
  'edge_on_contact',
  'standing_paper_pierces',
  'invalid_turn',
  'tuck_needs_flat_landing',
  'tuck_needs_full_turn',
  'crease_not_hinge',
  // A 3D turn (`rotate-3d`) asked of flat paper, which is turned over or rotated instead.
  'flat_parent',
] as const;

/** The codes `SpatialRefusal::code` shares with another list, which holds them. */
export const FOLD_SPATIAL_SHARED_CODES = ['crease_not_found', 'internal'] as const;

/**
 * Edit's 3D fold's refusals of a 3D state's crease pattern with angles, in
 * the engine's `edit_code` order (the 3D state's gate keeps Edit's codes).
 * Its near-coplanar alarm, `tolerance_window_closed`, is held in
 * {@link FOLD_SPATIAL_REFUSAL_CODES}.
 */
export const FOLD_EDIT_3D_REFUSAL_CODES = [
  'no_faces',
  'faces_unresolved',
  'disconnected',
  'non_crease_join',
  'interior_cut',
  'flat_foldability',
  'vertex_indeterminate',
  'vertex_closure',
  'loop_not_closed',
] as const;

/**
 * Why a 3D state's scene could not be built (`SceneError::code`): thrown, as
 * a defect is, never a refusal.
 */
export const FOLD_SCENE_ERROR_CODES = [
  'scene_render',
  'scene_undetermined',
  'scene_pair_across_planes',
  'scene_unknown_face',
  'scene_mismatch',
  'scene_edge_without_crease',
] as const;

export type FoldSceneErrorCode = (typeof FOLD_SCENE_ERROR_CODES)[number];

/**
 * Whether a query threw because it needs flat paper and the state is 3D (the
 * landmarks, the face seen at a point, Send to Edit, the FOLD export): the
 * caller asked what a 3D state has no answer for yet.
 */
export function isFoldPlacedParent(error: unknown): boolean {
  return Boolean(
    error && typeof error === 'object' && 'code' in error && error.code === 'placed_parent'
  );
}

/** A 3D state's open creases, front-relative, and how many planes its paper lies in. */
export interface FoldOpenCreases {
  mountain: number;
  valley: number;
  planes: number;
}

/**
 * A 3D state's picture in 3D (`SpatialScene`): Edit's render model of it,
 * with Fold's order as every cell's stack, in the kernel's frame (Edit's
 * model units, y down), so the 3D paper core draws it as it draws Edit's
 * figures. Every cell is determined.
 */
export interface FoldSpatialScene {
  render: OristudioCpFolded3dRenderModel;
  /** Per face of `render`, in its order: Fold's face id. */
  face_ids: number[];
  /** Per edge of `render`, in its order: Fold's crease id. */
  edge_ids: number[];
  /** The crease marks on `render`'s faces: one piece per face each mark crosses. */
  aux_lines: OristudioCpFolded3dAuxLines;
  /** Per piece of `aux_lines`: its mark, an index into the scene's `crease_marks`. */
  aux_marks: number[];
  /** Fold's model frame (sheet units, y up) to the kernel's: three rows of `[linear | translation]`. */
  model_to_kernel: [
    [number, number, number, number],
    [number, number, number, number],
    [number, number, number, number],
  ];
}

/** A point or direction in Fold's model frame, `[x, y, z]`. */
export type FoldVec3 = [number, number, number];

/** A plane's frame in Fold's model frame: a plane point `[x, y]` lies at `origin + x·u + y·v`, and `up` is `u × v`. */
export interface FoldPlaneFrame {
  origin: FoldVec3;
  u: FoldVec3;
  v: FoldVec3;
  up: FoldVec3;
}

/**
 * Where a 3D parent's analysis is read (`Analysed::spatial`): the plane of
 * the op's reference face, whose frame the analysis's line is in, and the
 * faces off that plane that move with the fold (every face that moves is in
 * the analysis's `moving`).
 */
export interface FoldPlaneAnalysed {
  plane: number;
  frame: FoldPlaneFrame;
  carried: number[];
}

/**
 * How a 3D parent's picture or section is drawn (`PlaneSeen`): the plane,
 * its frame, the side of the reference face it is seen from, and whether
 * that side turns the plane over, so that a point `[x, y]` of the answer is
 * the plane's point `[−x, y]`.
 */
export interface FoldPlaneSeen {
  plane: number;
  frame: FoldPlaneFrame;
  seen: FoldPaperSide;
  flipped: boolean;
}

/** A hinge a 3D fold turned: its crease in the landed state, and its signed angle before and after, in 1e-7° units, valley positive. */
export interface FoldHinge {
  edge: number;
  from: number;
  to: number;
}

/** What a 3D fold did (`SpatialFoldReport`): its plane's report, and what turned. */
export interface FoldSpatialFoldReport {
  /**
   * The flat kernel's report of the fold, read in the plane it folded in:
   * its line (after snapping) in that plane's frame, which is the model
   * frame for paper on the table, its direction toward that plane's up, and
   * every face that moved, carried faces included. On a flat parent at a
   * full turn it is the flat fold's own report.
   */
  fold: FoldReport;
  /** The plane it folded in, by its index among the parent's planes; 0 on flat paper. */
  plane: number;
  /** The parent's faces off that plane that moved with it. */
  carried: number[];
  /** Every hinge the turn moved, in crease order. */
  hinges: FoldHinge[];
  /** A point of the fold line and the unit axis the paper turned about, right-handed, in the parent's model frame. */
  pivot: FoldVec3;
  axis: FoldVec3;
}

/**
 * A rigid motion of the model frame, `x ↦ r x + t`, its rotation row by row:
 * the engine's `Pose` (`oristudio-fold/src/spatial/pose.rs`). How a step
 * re-based the frame (D5), or a face's pose in a state's poses.
 */
export interface FoldRigidMotion {
  r: [FoldVec3, FoldVec3, FoldVec3];
  t: FoldVec3;
}

/** What a fold that stands stores to end at an angle: its kind, the letter its crease ends with, and the angle, in degrees. */
export interface FoldCreaseTarget {
  kind: 'valley' | 'mountain';
  angle: number;
}

/** One face's place in a state's poses ({@link FoldStatePoses}). */
export interface FoldFacePose {
  id: number;
  /** Its vertices, counter-clockwise on the sheet: indices into `sheet_points`. */
  ring: number[];
  /** Its sheet, at z = 0, into Fold's model frame; its front looks along the rotation's third column. */
  pose: FoldRigidMotion;
  /** The plane it lies in: an index into this state's `planes`, never compared with another state's. */
  plane: number;
  /**
   * Its sheet into that plane's 2D frame: a plane point `[x, y]` lies at
   * `origin + x·u + y·v`. Front up (determinant +1) where its front looks
   * along the plane's up. Off the table it is read in this state's frame for
   * the plane, so it can change between two states in which the face did not
   * move: compare `pose` instead.
   */
  in_plane: FoldIsometry;
}

/** A crease in a state's poses: the scene's crease, with its angle. */
export interface FoldCreasePose extends FoldSceneCrease {
  /**
   * Its signed angle in 1e-7° units, valley positive: ±1,800,000,000 folded
   * flat, the open angle when it stands open, 0 unfolded; null for the border.
   */
  units: number | null;
}

/** A crease mark in a state's poses: the scene's, without the flat picture's pieces. */
export type FoldMarkPose = Omit<FoldSceneCreaseMark, 'pieces'>;

/**
 * A state's poses (`oristudio-fold/src/spatial/poses.rs`): what a comparison
 * of states reads (Repeat), for a flat state and a 3D state alike. Every face's
 * pose in Fold's model frame, its plane and its isometry there; each plane's
 * frame; the order as sides; and every crease's signed angle. Unlike a 3D
 * scene it is in Fold's model frame, nothing in it is fitted, the order needs
 * no plane's up, and it fails only for a handle the engine does not hold
 * (`unknown_state`).
 *
 * Faces are named by id, as the engine's reports name them; `faces` is in id
 * order. A flat state's poses are its isometries embedded, every entry copied,
 * in one plane, the table. A 3D state's root pose is exact and every other pose
 * is Edit's placement, to rounding.
 *
 * The planes hold for one state only. The table's frame is exactly the model
 * frame's, and the table is found by that frame, never by its index. Any other
 * plane is read in Edit's frame for it, chosen per state: its up is the placed
 * normal of its lowest-indexed member face in Edit's numbering, its origin is
 * that face's centroid, and its axes are Edit's tangent frame for that up. So
 * between two states a face that did not move can find its plane in another
 * frame, and its `in_plane` changes with it: the axes can turn about the same
 * up even when no paper in that plane moved, and the origin move and the up
 * flip when some of it did. Plane indices follow Edit's partition, the table's
 * included. So two states are compared through `pose` and `sides` (and the
 * creases), never through `plane`, `planes` or `in_plane`: those read one
 * state's own planes, such as an analysis's line or an axiom root.
 */
export interface FoldStatePoses {
  /** How many steps led here. */
  step: number;
  /** The sheet's outline, counter-clockwise, in sheet coordinates. */
  outline: [number, number][];
  /** Sheet coordinates of every crease-pattern vertex, by vertex id. */
  sheet_points: Point[];
  /** Every face, in id order. */
  faces: FoldFacePose[];
  /**
   * Each plane's frame, by an index that holds for this state only: the
   * table's exactly the model frame's (find it by that, never by its index),
   * any other plane's Edit's frame for it in this state. A flat state's one
   * plane is the table.
   */
  planes: FoldPlaneFrame[];
  /**
   * Every pair of faces lying in one plane and overlapping, packed as
   * `lo, hi, side`: the two faces' ids, `lo` the smaller, and 1 when `lo` lies
   * on `hi`'s front side, else 0. A side belongs to the paper, so it reads the
   * same whichever way a plane's up points.
   */
  sides: number[];
  /** Every crease, in edge id order. */
  creases: FoldCreasePose[];
  /** The crease marks, in the state's order. */
  marks: FoldMarkPose[];
  /** The id of the face every fold keeps still, whose pose the others are placed from. */
  root: number;
  /** The home camera. */
  view: FoldView;
  /** Model frame to display, as the scene's `view_transform`. */
  view_transform: FoldIsometry;
}
