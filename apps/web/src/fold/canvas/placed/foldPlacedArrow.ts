/**
 * The fold's arrow on a 3D picture (`implementation-plans/fold-3d-folds.md`,
 * Phase 2, "the fold's arrow on 3D states"): the step diagram's arrow, drawn
 * on the plane the fold happens in and carried onto the picture through the
 * projection, where the flat layer (`FoldActionLayer`) draws it in the flat
 * frame.
 *
 * The arrow is the fold's picture's (`FoldActed`): from the grip on the moving
 * paper to where a full fold puts it, bulging away from the plane's paper,
 * computed in the frame of the plane's pick index — on a 3D state the
 * plane's own (the engine pictures the fold in it, `FoldActed.spatial`), on a
 * flat state its scene frame — and drawn where the picture on screen draws
 * that plane:
 *
 * - **a full fold on a 3D state**: the picture is the state the fold is made
 *   on, and the index places its plane on it (`FoldPickIndexPlane.toPane`);
 * - **a fold short of flat**: the picture is its posed result, from a flat
 *   state or a 3D one, whose paper that stayed is where it was, so the plane
 *   is placed through the posed frame's camera (`foldPosedPlace`). The arrow
 *   is the one the step's diagram draws on its parent, as for a full fold;
 *   the words say where it stops ("Stop at 90°"). The grip's own path would
 *   not do: the default view looks along the hinge of the fold just raised,
 *   which sees that path nearly edge on and along its chord.
 *
 * The plane's arc is drawn as the circle through its start, middle and end
 * on screen, the way the diagram's arc crosses a change of frame
 * (`arcSamplePoints`); a plane seen edge on has none, and no arrow is drawn.
 *
 * Pure: no React, no store, no engine.
 */
import { convexHull, type Point } from '../../../lib/geometry';
import {
  arcSamplePoints,
  arcThroughPoints,
  foldArrowArc,
  type DiagramArc,
} from '../../../lib/stepDiagram/stepDiagramGeometry';
import type { FoldDirection, FoldPaperSide } from '../../document/foldSequenceDocument';
import type { FoldPlaneSeen } from '../../engine/foldEngineSpatialWire';
import type { FoldActed, FoldActionGeometry } from '../../engine/foldEngineWire';
import type { FoldPickIndex } from '../foldPicking';
import type { Vec3 } from './foldPlacedCamera';
import { foldPlanePoint } from './foldPlacedMap';

/** A fold's picture as the tools hold it: on a 3D state, with the plane it is drawn in and the side it is seen from. */
export type FoldShownAction = FoldActionGeometry & { spatial?: FoldPlaneSeen };

const shown = new WeakMap<FoldActed, FoldShownAction>();

/** An answer's picture with its plane, the same object for the same answer. */
export function foldShownAction(acted: FoldActed): FoldShownAction {
  if (!acted.spatial) return acted.action;
  let held = shown.get(acted);
  if (!held) {
    held = { ...acted.action, spatial: acted.spatial };
    shown.set(acted, held);
  }
  return held;
}

/** The fold's arrow on the picture, in the pane's frame. */
export interface FoldPlacedArrowPicture {
  out: DiagramArc | null;
  pleat?: FoldActionGeometry['pleat'];
  push?: FoldActionGeometry['push'];
  /** The paper it is drawn over, in the pane's frame: where it takes the style's ink rather than the ground's. */
  outline: Point[];
  /** As the eye sees the fold. */
  direction: FoldDirection;
}

/** Where the picture on screen draws a point of a pick index's scene frame; null behind the eye. */
export type FoldPlaneToPane = (point: Point) => Point | null;

/**
 * The letter of a fold as the eye reads it: a picture in a plane is seen
 * from a side of its reference face (`spatial.seen`), and the eye saw
 * `seen` at the first pick; a flat state's picture is as its view shows it.
 */
export function foldSeenDirection(
  action: FoldShownAction,
  seen: FoldPaperSide | null
): FoldDirection {
  const { spatial, direction } = action;
  if (!spatial || seen === null || seen === spatial.seen) return direction;
  return direction === 'valley' ? 'mountain' : 'valley';
}

/**
 * The fold's arrow on the plane of `index` (the pick index the tools read:
 * on a 3D state the plane's, on a flat one the state's), drawn where `place`
 * puts that index's scene frame on the picture — by default the index's own
 * placement on a 3D state's picture. `seen` is the side of the picked paper
 * the eye saw at the first pick, which the head reads. Null without a grip,
 * for a picture of another plane than the index's, or with nowhere to place
 * the plane.
 */
export function foldPlacedPlaneArrow(
  action: FoldShownAction,
  index: FoldPickIndex,
  seen: FoldPaperSide | null,
  place: FoldPlaneToPane | null = index.placed?.toPane ?? null
): FoldPlacedArrowPicture | null {
  const { grip, pleat, push, spatial } = action;
  if ((!grip && !pleat && !push) || !place) return null;
  // A plane picture is of the index's plane; a flat state's, of a flat index.
  if (spatial ? index.placed?.plane !== spatial.plane : index.placed !== undefined) return null;
  // The answer is seen from a side of the plane: a point [x, y] of it is the plane's [−x, y] when that side turns it over.
  const inFrame = (point: Point): [number, number] => [
    spatial?.flipped ? -point.x : point.x,
    point.y,
  ];
  const paper = index.subfaces.flatMap((cell) => cell.polygon);
  const outline = convexHull(
    paper.flatMap((point) => {
      const at = place(point);
      return at ? [at] : [];
    })
  );
  const direction = foldSeenDirection(action, seen);
  const project = (p: Point) => place({ x: spatial?.flipped ? -p.x : p.x, y: p.y });
  if (pleat) {
    const from = project(pleat.from);
    const to = project(pleat.to);
    return from && to
      ? { out: null, outline, direction, pleat: { from, to, kinks: pleat.kinks } }
      : null;
  }
  const at = push && project(push.at);
  const toward = push && project(push.toward);
  const picture = { outline, direction, ...(at && toward ? { push: { at, toward } } : {}) };
  if (!grip) return picture.push ? { ...picture, out: null } : null;
  const hull = convexHull(paper);
  const centre: [number, number] = hull.length
    ? [
        hull.reduce((sum, p) => sum + p.x, 0) / hull.length,
        hull.reduce((sum, p) => sum + p.y, 0) / hull.length,
      ]
    : inFrame(grip.at);
  const arc = foldArrowArc(inFrame(grip.at), inFrame(grip.image), centre);
  const drawn = arc ? arcSamplePoints(arc).map(([x, y]) => place({ x, y })) : [];
  const [a, b, c] = drawn;
  const out = a && b && c ? arcThroughPoints([a.x, a.y], [b.x, b.y], [c.x, c.y]) : null;
  return out || picture.push ? { ...picture, out } : null;
}

/**
 * Where a posed result draws a point of the index's scene frame, through
 * `project` (the posed frame's camera, model frame to the pane's): on a 3D
 * state the plane's frame, as the fold's picture names it; on a flat state
 * its scene frame on the table. The paper that stayed is where it was, so
 * the plane is where the result draws it.
 */
export function foldPosedPlace(
  action: FoldShownAction,
  index: FoldPickIndex,
  project: (model: Vec3) => Point | null
): FoldPlaneToPane {
  const { spatial } = action;
  if (spatial) return (point) => project(foldPlanePoint(spatial.frame, [point.x, point.y]));
  return (point) => {
    const model = index.toModel(point);
    return project([model.x, model.y, 0]);
  };
}
