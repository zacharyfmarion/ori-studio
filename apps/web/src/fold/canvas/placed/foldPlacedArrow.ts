/**
 * The fold's arrow on a 3D picture (`implementation-plans/fold-3d-folds.md`,
 * Phase 2, "the fold's arrow on 3D states"): the step diagram's arrow, drawn
 * on the plane the fold happens in and carried onto the picture through the
 * projection, where the flat layer (`FoldActionLayer`) draws it in the flat
 * frame.
 *
 * - **A full fold on a 3D state** (the pane shows the state it folds from):
 *   the engine pictures the fold in its plane (`FoldActed.spatial`), so the
 *   arrow is the flat one, from the grip on the moving paper to where the
 *   fold puts it, bulging away from the plane's paper — computed in the
 *   plane's frame and drawn where the picture draws that plane.
 * - **A fold short of flat** (the pane shows its posed result, from a flat
 *   state or a 3D one): from where the grip lay on the plane to where the
 *   result draws it, turned about the fold's axis
 *   (`FoldSpatialFoldReport.pivot`, `axis`) as far as the picture is posed.
 *   Its ends are those two points as the pane draws them; between them it is
 *   the diagram's arc on screen, bulging away from the hinge as the grip's
 *   path does. The grip's path itself would vanish: the default view looks
 *   along the hinge of the fold just raised, which sees that path edge on.
 *
 * A plane's arc is drawn as the circle through its start, middle and end on
 * screen, the way the diagram's arc crosses a change of frame
 * (`arcSamplePoints`); seen edge on it has none, and no arrow is drawn.
 *
 * Pure: no React, no store, no engine.
 */
import { convexHull, type Point } from '../../../lib/geometry';
import { arcSamplePoints, arcThroughPoints, foldArrowArc, type DiagramArc } from '../../../lib/stepDiagram/stepDiagramGeometry';
import type { FoldDirection, FoldPaperSide } from '../../document/foldSequenceDocument';
import type { FoldPlaneSeen, FoldSpatialFoldReport } from '../../engine/foldEngineSpatialWire';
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
  out: DiagramArc;
  /** The paper it is drawn over, in the pane's frame: where it takes the style's ink rather than the ground's. */
  outline: Point[];
  /** As the eye sees the fold. */
  direction: FoldDirection;
}

/**
 * The letter of a fold as the eye reads it: a picture in a plane is seen
 * from a side of its reference face (`spatial.seen`), and the eye saw
 * `seen` at the first pick; a flat state's picture is as its view shows it.
 */
export function foldSeenDirection(action: FoldShownAction, seen: FoldPaperSide | null): FoldDirection {
  const { spatial, direction } = action;
  if (!spatial || seen === null || seen === spatial.seen) return direction;
  return direction === 'valley' ? 'mountain' : 'valley';
}

/** The arc through three points as the pane draws them; null behind the eye or edge on. */
function drawnArc(points: readonly (Point | null)[]): DiagramArc | null {
  const [a, b, c] = points;
  return a && b && c ? arcThroughPoints([a.x, a.y], [b.x, b.y], [c.x, c.y]) : null;
}

/** The hull of points as the pane draws them. */
function drawnHull(points: readonly Point[], place: (point: Point) => Point | null): Point[] {
  return convexHull(points.flatMap((point) => {
    const at = place(point);
    return at ? [at] : [];
  }));
}

/** The paper of an index's scene, every cell's corners. */
const paperOf = (index: FoldPickIndex): Point[] => index.subfaces.flatMap((cell) => cell.polygon);

/**
 * A full fold's arrow on a 3D state: `action` pictured in its plane, `index`
 * that plane's pick index (whose scene frame is the plane's and whose
 * `toPane` places it on the picture), and `seen` the side of the picked
 * paper the eye saw at the first pick, which the arrow's head reads. Null
 * when the picture has no grip, or is of another plane than the index's.
 */
export function foldPlacedPlaneArrow(action: FoldShownAction, index: FoldPickIndex, seen: FoldPaperSide | null): FoldPlacedArrowPicture | null {
  const { grip, spatial } = action;
  const toPane = index.placed?.toPane;
  if (!grip || !spatial || !toPane || index.placed?.plane !== spatial.plane) return null;
  // The answer is seen from a side of the plane: a point [x, y] of it is the plane's [−x, y] when that side turns it over.
  const inPlane = (point: Point): [number, number] => [spatial.flipped ? -point.x : point.x, point.y];
  const paper = paperOf(index);
  const hull = convexHull(paper);
  const centre: [number, number] = hull.length
    ? [hull.reduce((sum, p) => sum + p.x, 0) / hull.length, hull.reduce((sum, p) => sum + p.y, 0) / hull.length]
    : inPlane(grip.at);
  const arc = foldArrowArc(inPlane(grip.at), inPlane(grip.image), centre);
  const out = arc ? drawnArc(arcSamplePoints(arc).map(([x, y]) => toPane({ x, y }))) : null;
  if (!out) return null;
  return { out, outline: drawnHull(paper, toPane), direction: foldSeenDirection(action, seen) };
}

/** `point` turned by `degrees` about the line through `pivot` along the unit `axis`, right-handed (Rodrigues). */
function turned(point: Vec3, pivot: Vec3, axis: Vec3, degrees: number): Vec3 {
  const t = (degrees * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const p: Vec3 = [point[0] - pivot[0], point[1] - pivot[1], point[2] - pivot[2]];
  const d = axis[0] * p[0] + axis[1] * p[1] + axis[2] * p[2];
  const x: Vec3 = [axis[1] * p[2] - axis[2] * p[1], axis[2] * p[0] - axis[0] * p[2], axis[0] * p[1] - axis[1] * p[0]];
  return [
    pivot[0] + p[0] * c + x[0] * s + axis[0] * d * (1 - c),
    pivot[1] + p[1] * c + x[1] * s + axis[1] * d * (1 - c),
    pivot[2] + p[2] * c + x[2] * s + axis[2] * d * (1 - c),
  ];
}

/** The point of the line through `pivot` along the unit `axis` nearest `point`. */
function footOn(point: Vec3, pivot: Vec3, axis: Vec3): Vec3 {
  const d = (point[0] - pivot[0]) * axis[0] + (point[1] - pivot[1]) * axis[1] + (point[2] - pivot[2]) * axis[2];
  return [pivot[0] + axis[0] * d, pivot[1] + axis[1] * d, pivot[2] + axis[2] * d];
}

/** How far a 3D fold turned its moving paper about its axis, degrees: a hinge it moved, from its angle before to after. */
export function foldReportTurn(report: FoldSpatialFoldReport): number | null {
  const hinge = report.hinges.find((each) => each.to !== each.from);
  return hinge ? Math.abs(hinge.to - hinge.from) * 1e-7 : null;
}

/**
 * A fold short of flat, on its posed result: from where the grip lay on the
 * plane to that point turned `turn` degrees about `report`'s axis, through
 * `project` (the posed frame's, model frame to the pane's). `index` is the
 * pick index of the plane the fold happens in — on a flat state the state's
 * own, whose scene frame `toModel` reads — whose paper the arrow is inked
 * over; `direction` the letter as the eye reads it. Null without a grip, or
 * with a plane picture of another plane than the index's.
 */
export function foldPosedArrow(input: {
  action: FoldShownAction;
  index: FoldPickIndex;
  report: FoldSpatialFoldReport;
  turn: number;
  project: (model: Vec3) => Point | null;
  direction: FoldDirection;
}): FoldPlacedArrowPicture | null {
  const { action, index, report, turn, project, direction } = input;
  const { grip, spatial } = action;
  if (!grip) return null;
  // The action's frame in the model frame: the plane's (seen from a side of it), or a flat state's scene frame on the table.
  let model: (point: Point) => Vec3;
  if (spatial) {
    if (index.placed && index.placed.plane !== spatial.plane) return null;
    model = (point) => foldPlanePoint(spatial.frame, [spatial.flipped ? -point.x : point.x, point.y]);
  } else {
    model = (point) => {
      const at = index.toModel(point);
      return [at.x, at.y, 0];
    };
  }
  // The index's scene frame: a 3D state's is the plane's, unflipped; a flat state's its own.
  const paperModel = (point: Point): Vec3 => (spatial ? foldPlanePoint(spatial.frame, [point.x, point.y]) : model(point));
  const start = model(grip.at);
  const from = project(start);
  const to = project(turned(start, report.pivot, report.axis, turn));
  // Bulging away from the hinge as the grip's path does, but as the diagram draws an arrow, on screen: the
  // default view looks along the hinge, where the path itself is seen edge on.
  const foot = project(footOn(start, report.pivot, report.axis));
  const out = from && to && foot ? foldArrowArc([from.x, from.y], [to.x, to.y], [foot.x, foot.y]) : null;
  if (!out) return null;
  return { out, outline: drawnHull(paperOf(index), (point) => project(paperModel(point))), direction };
}
