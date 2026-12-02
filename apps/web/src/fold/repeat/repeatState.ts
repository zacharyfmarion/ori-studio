/**
 * A folded state as Repeat reads it (`implementation-plans/fold-3d-repeat.md`,
 * §2, "Two readers, one implementation"): per face its paper on the sheet,
 * its pose in the model frame and the plane it lies in; the layer order; the
 * creases' values. Repeat's checks — the axis's symmetry, each mirrored step,
 * an op's mirror — are written once, over this.
 *
 * Here it is read from a flat state's scene, as Repeat has always read one
 * (`flatRepeatState`): a face's pose is its model map (`modelMap`) embedded,
 * so every check's numbers are the plane's to the last bit
 * (`repeatPose.ts`). A 3D state is to be read from the engine's poses — the
 * same fields, with the engine's sides for the order; until then a range
 * through one is refused as `repeat_placed` (`repeatPreparation.ts`).
 *
 * Pure: no engine, no store.
 */
import type { Point } from '../../lib/geometry';
import { invertIsometry } from '../canvas/foldCanvasGeometry';
import type { FoldPlaneFrame } from '../engine/foldEngineSpatialWire';
import type { FoldIsometry, FoldScene, FoldView } from '../engine/foldEngineWire';
import { compose, embedPose, type RepeatPose } from './repeatPose';

/** A face's paper, as a flat scene gives it: a convex ring on the sheet. */
export function sheetRing(scene: FoldScene, face: number): Point[] {
  return scene.faces[face]!.points.map((p) => scene.sheet_points[p]!);
}

/** A face's map from the sheet to the model frame, as a flat scene gives it: read back through the view. */
export function modelMap(scene: FoldScene, face: number): FoldIsometry {
  return compose(invertIsometry(scene.view_transform), scene.face_transforms[face]!);
}

/** A flat scene's overlapping pairs of faces, `lo:hi`: 1 where `lo` lies above `hi` as the viewer sees it, −1 below. */
export function orderPairs(scene: FoldScene): Map<string, number> {
  const pairs = new Map<string, number>();
  for (const cell of scene.subfaces)
    for (let i = 0; i < cell.faces_top_to_bottom.length; i++)
      for (let j = i + 1; j < cell.faces_top_to_bottom.length; j++) {
        const a = cell.faces_top_to_bottom[i]!,
          b = cell.faces_top_to_bottom[j]!;
        pairs.set(`${Math.min(a, b)}:${Math.max(a, b)}`, a < b ? 1 : -1);
      }
  return pairs;
}

/** A face of a state. */
export interface RepeatFace {
  /** Fold's id for it (a flat scene's `lineage`): how an analysis names it. */
  readonly id: number;
  /** Its paper: a convex ring on the sheet. */
  readonly ring: readonly Point[];
  /** Its sheet points, at z = 0, into the model frame. */
  readonly pose: RepeatPose;
  /** The plane it lies in: an index into its state's `planes`. */
  readonly plane: number;
  /** Its sheet points into its plane's own 2D frame: on the table, its model map. */
  readonly inPlane: FoldIsometry;
}

/**
 * A state's layer order, each pair of overlapping faces keyed `lo:hi` by
 * their indices, as its reader has it:
 *
 * - `seen`, a flat scene's (`orderPairs`): 1 where `lo` lies above `hi` as
 *   the viewer sees the state, −1 below;
 * - `sides`, the engine's, for faces that share a plane: whether `lo` lies
 *   on `hi`'s front side — which no turn of the paper changes.
 */
export type RepeatOrder =
  | { readonly by: 'seen'; readonly pairs: ReadonlyMap<string, number> }
  | { readonly by: 'sides'; readonly pairs: ReadonlyMap<string, boolean> };

/** A crease or crease mark, on the sheet. */
export interface RepeatCrease {
  readonly a: Point;
  readonly b: Point;
  /** What Repeat compares: `kind:letter`, a crease mark's `flat:letter`. */
  readonly value: string;
  /** The step that made it; 0 for the sheet's border. */
  readonly madeAt: number;
  readonly border: boolean;
}

/**
 * A state as Repeat reads it. Faces are named by index into `faces`, in the
 * reader's order: a flat scene's, by its own index.
 */
export interface RepeatState {
  readonly faces: readonly RepeatFace[];
  /** Each plane's frame in the model frame: flat paper's one plane is the table. */
  readonly planes: readonly FoldPlaneFrame[];
  /** The layer order, read when first asked for: from a flat scene it is a pass over every stack. */
  readonly order: () => RepeatOrder;
  /** Its creases, then its crease marks. */
  readonly creases: readonly RepeatCrease[];
  /** The face the others are placed from (the engine's root), by index; null where the reader does not say, as a flat scene does not. */
  readonly root: number | null;
  readonly view: FoldView;
  /** The model frame to the scene's. */
  readonly viewTransform: FoldIsometry;
}

/** Flat paper's planes: the table alone, the model frame's own x, y and +z (the engine's `PlaneFrame::TABLE`). */
const TABLE_ONLY: readonly FoldPlaneFrame[] = [{ origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], up: [0, 0, 1] }];

/** A flat state, read from its scene as Repeat always has: each face's pose its model map embedded, every face on the table. */
export function flatRepeatState(scene: FoldScene): RepeatState {
  let order: RepeatOrder | undefined;
  return {
    faces: scene.faces.map((_, i) => {
      const inPlane = modelMap(scene, i);
      return { id: scene.lineage[i]!.id, ring: sheetRing(scene, i), pose: embedPose(inPlane), plane: 0, inPlane };
    }),
    planes: TABLE_ONLY,
    order: () => (order ??= { by: 'seen', pairs: orderPairs(scene) }),
    creases: flatCreases(scene),
    root: null,
    view: scene.view,
    viewTransform: scene.view_transform,
  };
}

/** A flat scene's creases, then its crease marks, as `flatRepeatState` reads them. */
function flatCreases(scene: FoldScene): RepeatCrease[] {
  return [
    ...scene.creases.map((c) => ({
      a: c.from,
      b: c.to,
      value: `${c.kind}:${c.letter}`,
      madeAt: c.made_at,
      border: c.kind === 'border',
    })),
    ...(scene.crease_marks ?? []).map((c) => ({ a: c.from, b: c.to, value: `flat:${c.letter}`, madeAt: c.made_at, border: false })),
  ];
}

/** What Repeat's checks take: a state read already, or a flat state's scene, as the Diagram and the tests hand one over. */
export type RepeatStateOrScene = RepeatState | FoldScene;

/** A state for Repeat's checks: one read already, as it is, or a flat state's scene, read here. */
export function repeatStateOf(state: RepeatStateOrScene): RepeatState {
  return 'face_transforms' in state ? flatRepeatState(state) : state;
}

/** A state's creases alone, where a flat scene's need not be read whole: the cheap tests Repeat asks first. */
export function creasesOf(state: RepeatStateOrScene): readonly RepeatCrease[] {
  return 'face_transforms' in state ? flatCreases(state) : state.creases;
}
