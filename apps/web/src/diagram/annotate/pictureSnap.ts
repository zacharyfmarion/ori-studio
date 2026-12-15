/**
 * Where a mark put down near a point lands (implementation-plans/
 * diagram-annotate.md, 3; Q9): the nearest point of the picture within the
 * snap radius — a vertex, a line's end, a corner of the paper, a References
 * mark, a crossing of two lines — or of the step's other annotations, so a
 * line meets a circle or another line. Nothing within the radius leaves the
 * mark where it was put.
 *
 * The radius comes in picture units: the canvas turns Edit's snap setting
 * (Q10) into them at its zoom, as it does its hit reach.
 *
 * Pure: no DOM, no store.
 */
import type { IndexedSegment } from '../../cp-workspace/picking/lineHitIndex';
import {
  isKnownAnnotation,
  type DiagramAnnotation,
  type DiagramAsset,
  type DiagramStep,
  type DiagramStyle,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { divisionsPartsOf, type PicturePoint } from './annotationModel';
import {
  crossingsNear,
  distanceTo,
  distanceToDrawnGuide,
  drawnGuideCrossings,
  footOnDrawnGuide,
  PICTURE_POINT_EPSILON,
  type DrawnGuide,
  type PicturePointKind,
} from './pictureGeometry';
import { markGeometry } from '../zoom/stepView';
import { insideXRay, xraySnap } from '../xray/xraySnap';

/** What a snap landed on, for its preview to show. */
export type SnapTargetKind = PicturePointKind | 'crossing' | 'annotation';

export interface SnapTarget {
  at: PicturePoint;
  kind: SnapTargetKind;
}

export interface SnapOptions {
  /** The step's annotations as the canvas holds them now; the step's own when left out. */
  annotations?: readonly DiagramAnnotation[];
  /** An annotation never snapped to: the one being drawn or dragged, which would find itself. */
  ignore?: string;
  /** The diagram's style, which says whether the picture's aux lines are drawn; all are read without one. */
  style?: DiagramStyle;
}

/**
 * Which kind a target is reported as where two lie on one point: the
 * picture's own before a crossing worked out from it, and both before an
 * annotation, which was most likely snapped there in the first place.
 */
const TARGET_RANK: Readonly<Record<SnapTargetKind, number>> = {
  point: 5,
  corner: 4,
  vertex: 3,
  end: 2,
  crossing: 1,
  annotation: 0,
};

/**
 * The point near `point` a mark snaps to within `radius`, both in picture
 * units; null when nothing is that near.
 */
export function pictureSnapTarget(
  step: DiagramStep,
  assets: Readonly<Record<string, DiagramAsset>>,
  point: PicturePoint,
  radius: number,
  options: SnapOptions = {}
): SnapTarget | null {
  return nearestTarget(pictureSnapCandidates(step, assets, point, radius, options), point, radius);
}

/**
 * Every target within `radius` of `point` a snap there chooses from
 * ({@link pictureSnapTarget}). `through` is a line in hand, which crosses the
 * picture's lines and the drawn ones as a drawn line does: where Shift holds a
 * line to a direction (`angleSteps.ts`), the places its end can land.
 */
export function pictureSnapCandidates(
  step: DiagramStep,
  assets: Readonly<Record<string, DiagramAsset>>,
  point: PicturePoint,
  radius: number,
  options: SnapOptions & { through?: IndexedSegment } = {}
): SnapTarget[] {
  if (!(radius > 0)) return [];
  const geometry = markGeometry(step, assets, options.style);
  const annotations = annotationsOf(step, options);
  const candidates: SnapTarget[] = [];
  // Inside an x-ray's window, the picture as the window shows it (Revision 3, R3-22 B): the corners and edges of the
  // faces it shows, not the points and lines of those it takes away.
  const xray = xraySnap(step, annotations);
  const inWindow = (at: PicturePoint) => xray !== null && insideXRay(xray, at);
  // Every point of the picture in reach outside the windows, not the nearest alone: the nearest may be one a window
  // takes away, or off the way Shift holds a line to.
  for (const { id } of geometry.pointIndex.segmentsNear(point[0], point[1], radius)) {
    const vertex = geometry.points[id];
    if (vertex && !inWindow(vertex.at)) candidates.push(vertex);
  }
  if (xray !== null) {
    for (const at of xray.corners) {
      if (Math.hypot(at[0] - point[0], at[1] - point[1]) <= radius)
        candidates.push({ at, kind: 'vertex' });
    }
  }
  // Equal parts on the page are equal on the paper only where the picture
  // has no perspective: a camera's picture offers no division points.
  const divisionPoints = geometry.kind !== 'projected';
  for (const annotation of annotations) {
    // A circle's centre is a point the picture marks, as References' ring is
    // (17d): a ring lifted from a card snaps as the card's point did, and so
    // does one drawn by hand. A star's names a point as a ring does (Revision 3).
    const kind: SnapTargetKind =
      annotation.kind === 'circle' || annotation.kind === 'star' ? 'point' : 'annotation';
    for (const at of annotationSnapPoints(annotation, { divisionPoints }))
      candidates.push({ at, kind });
  }
  // In a window, the drawn lines' crossings with each other and with the edges it shows: the picture's own lines there
  // are the faces taken away.
  const drawn = drawnLines(annotations);
  if (options.through) drawn.push(options.through);
  const crossings = crossingsNear(geometry, drawn, point, radius, {
    pictureLines: !inWindow(point),
    shownLines: xray?.edges ?? [],
  });
  for (const at of crossings) {
    candidates.push({ at, kind: 'crossing' });
  }
  return candidates;
}

/**
 * How near a point of the picture or of an annotation must be to a guide —
 * the line an axiom gives, as the picture draws it, which the Line tool's
 * Axiom 2 mode puts ends down along — to lie on it, in picture units: past
 * the rounding of a stored picture and of the points the guide was worked
 * out from, and far under anything a pointer tells apart (half a px of a
 * 500 px frame).
 */
export const ON_GUIDE = 1e-3;

/**
 * The point on `guide` an end put down near `point` snaps to: the nearest,
 * within `radius` of the pointer's foot on the guide, of the points of the
 * picture and of the step's annotations that lie on it — taken as they are,
 * so the end lands on the point itself — and of where it crosses a line of
 * the picture, the paper's edge or a drawn line. Inside an x-ray's window, as
 * {@link pictureSnapTarget} reads one: the corners and edges of the faces it
 * shows, not the points and lines of those it takes away. Null when nothing
 * on it is that near.
 */
export function guideSnapTarget(
  step: DiagramStep,
  assets: Readonly<Record<string, DiagramAsset>>,
  guide: DrawnGuide,
  point: PicturePoint,
  radius: number,
  options: SnapOptions = {}
): SnapTarget | null {
  if (!(radius > 0)) return null;
  const foot = footOnDrawnGuide(guide, point);
  if (!foot) return null;
  const geometry = markGeometry(step, assets, options.style);
  const annotations = annotationsOf(step, options);
  const xray = xraySnap(step, annotations);
  const inWindow = (at: PicturePoint) => xray !== null && insideXRay(xray, at);
  const onGuide = (at: PicturePoint) => distanceToDrawnGuide(guide, at) <= ON_GUIDE;
  const points: SnapTarget[] = [];
  for (const { id } of geometry.pointIndex.segmentsNear(foot[0], foot[1], radius)) {
    const vertex = geometry.points[id];
    if (vertex && onGuide(vertex.at) && !inWindow(vertex.at)) points.push(vertex);
  }
  for (const at of xray?.corners ?? []) {
    if (onGuide(at)) points.push({ at, kind: 'vertex' });
  }
  const divisionPoints = geometry.kind !== 'projected';
  for (const annotation of annotations) {
    const kind: SnapTargetKind =
      annotation.kind === 'circle' || annotation.kind === 'star' ? 'point' : 'annotation';
    for (const at of annotationSnapPoints(annotation, { divisionPoints })) {
      if (onGuide(at)) points.push({ at, kind });
    }
  }
  // Where the guide crosses a line: on the page whatever the picture is, as a drawn line crosses one. A crossing a
  // point of its own already stands on is that point.
  const crossings: SnapTarget[] = [];
  const cross = (segment: IndexedSegment, taken: boolean) => {
    for (const at of drawnGuideCrossings(guide, segment, ON_GUIDE)) {
      if (taken && inWindow(at)) continue;
      if (points.some((each) => Math.hypot(each.at[0] - at[0], each.at[1] - at[1]) <= ON_GUIDE))
        continue;
      crossings.push({ at, kind: 'crossing' });
    }
  };
  for (const segment of geometry.segmentIndex.segmentsNear(foot[0], foot[1], radius))
    cross(segment, true);
  for (const segment of xray?.edges ?? []) cross(segment, false);
  for (const segment of drawnLines(annotations)) cross(segment, false);
  return nearestTarget([...points, ...crossings], foot, radius);
}

/**
 * The nearest of `candidates` to `point` within `radius`, two on one point
 * reported as the better kind of it ({@link TARGET_RANK}); null for none.
 */
export function nearestTarget(
  candidates: readonly SnapTarget[],
  point: PicturePoint,
  radius: number
): SnapTarget | null {
  let best: SnapTarget | null = null;
  let bestDistance = radius;
  for (const candidate of candidates) {
    const distance = Math.hypot(candidate.at[0] - point[0], candidate.at[1] - point[1]);
    if (distance > radius) continue;
    // Two targets on one point are one: the better kind of it is reported.
    const tie = best !== null && Math.abs(distance - bestDistance) <= PICTURE_POINT_EPSILON;
    if (
      best === null ||
      (tie ? TARGET_RANK[candidate.kind] > TARGET_RANK[best.kind] : distance < bestDistance)
    ) {
      // A copy: what the caller does with it never reaches the picture's cache.
      best = { at: [candidate.at[0], candidate.at[1]], kind: candidate.kind };
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * The lines that pass within `reach` of `point`, whole, as a snap meets them:
 * the picture's own — inside an x-ray's window, the edges of the faces it
 * shows instead — and the lines drawn on it. The lines a line drawn from there
 * can run straight on along (`angleSteps.ts`).
 */
export function linesThrough(
  step: DiagramStep,
  assets: Readonly<Record<string, DiagramAsset>>,
  point: PicturePoint,
  reach: number,
  options: SnapOptions = {}
): IndexedSegment[] {
  const geometry = markGeometry(step, assets, options.style);
  const annotations = annotationsOf(step, options);
  const xray = xraySnap(step, annotations);
  const near = (segment: IndexedSegment) => distanceTo(point, segment) <= reach;
  return [
    ...(xray !== null && insideXRay(xray, point)
      ? []
      : geometry.segmentIndex.segmentsNear(point[0], point[1], reach)),
    ...(xray?.edges ?? []).filter(near),
    ...drawnLines(annotations).filter(near),
  ];
}

/** The known annotations a snap reads, less the one it is ignoring. */
export function annotationsOf(
  step: DiagramStep,
  { annotations, ignore }: SnapOptions
): KnownDiagramAnnotation[] {
  return (annotations ?? step.annotations).filter(
    (annotation): annotation is KnownDiagramAnnotation =>
      isKnownAnnotation(annotation) && !annotation.hidden && annotation.id !== ignore
  );
}

/**
 * The points of an annotation another snaps to (Q9): a line's two ends, where
 * a line meets another, a circle's or a star's centre, the corner a right angle marks,
 * the point a callout marks (its box is no point), and the ends of the line
 * equal divisions measure and — with `divisionPoints`, on a picture whose
 * equal parts are the paper's — each point dividing it, so a line drawn from
 * the first quarter lands on it (Revision 2). Each of these was snapped onto
 * a point of the picture, or put on purpose where it is.
 */
export function annotationSnapPoints(
  annotation: KnownDiagramAnnotation,
  { divisionPoints = true }: { divisionPoints?: boolean } = {}
): readonly PicturePoint[] {
  switch (annotation.kind) {
    case 'divisions': {
      const { from, to } = annotation;
      if (!divisionPoints) return [from, to];
      const parts = divisionsPartsOf(annotation);
      return Array.from({ length: parts + 1 }, (_, i): PicturePoint =>
        i === 0
          ? from
          : i === parts
            ? to
            : [from[0] + ((to[0] - from[0]) * i) / parts, from[1] + ((to[1] - from[1]) * i) / parts]
      );
    }
    case 'valley-line':
    case 'mountain-line':
    case 'hidden-line':
    case 'uncreased-line':
    case 'solid-line':
      return [annotation.from, annotation.to];
    case 'circle':
    case 'star':
    case 'right-angle':
    case 'callout':
    case 'angle-mark':
      return [annotation.from];
    // An arrow is drawn where it is drawn, a few px off the point it shows
    // (Zach, 2026-10-05): its end would pull a circle off that point. A sign
    // or a letter is put beside what it names, never on it.
    case 'valley-arrow':
    case 'mountain-arrow':
    case 'fold-unfold-arrow':
    case 'pleat-arrow':
    case 'push-arrow':
    case 'white-arrow':
    case 'turn-over':
    case 'rotate':
    case 'label':
      return [];
    // A close-up's rings are round an area and beside the picture, on no
    // point; so is an enlarge area's outline, and an x-ray's window (Revision 3).
    case 'close-up':
    case 'zoom':
    case 'x-ray':
      return [];
    // An eye stands where the viewer does, off the paper as often as on it,
    // put down freely (Revision 3, R3-24 A): its centre is no point of the picture.
    case 'eye':
      return [];
    // An oval or a rectangle rings an area, on no point of it (Revision 3, R3-24 A).
    case 'oval':
    case 'rectangle':
      return [];
    default: {
      // Every kind says what it offers: a new one is a compile error here.
      const _unsaid: never = annotation.kind;
      return [];
    }
  }
}

/**
 * The lines drawn on a picture by its annotations, which meet and cross as
 * its own lines do — on any picture, an upload's included.
 */
export function drawnLines(annotations: readonly KnownDiagramAnnotation[]): IndexedSegment[] {
  const lines: IndexedSegment[] = [];
  for (const annotation of annotations) {
    switch (annotation.kind) {
      case 'valley-line':
      case 'mountain-line':
      case 'hidden-line':
      case 'uncreased-line':
      case 'solid-line': {
        const [ax, ay] = annotation.from;
        const [bx, by] = annotation.to;
        lines.push({ id: lines.length, a: { x: ax, y: ay }, b: { x: bx, y: by } });
        break;
      }
      default:
        break;
    }
  }
  return lines;
}
