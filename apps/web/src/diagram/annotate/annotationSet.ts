/**
 * Several marks taken as one (`implementation-plans/diagram-annotate-multi-select.md`):
 * moved by one delta, kept within reach together (D6), and turned over about
 * the middle of them all, as one picture (D7). A mark on its own is moved and
 * flipped by `annotationModel.ts`.
 *
 * Pure: no DOM, no store.
 */
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  ARROW_KINDS,
  LINE_KINDS,
  angleMarkArms,
  arrowShape,
  carryAnnotation,
  deltaWithinReach,
  divisionsAlikeEitherSide,
  flipCentre,
  flipMove,
  flipPoints,
  middleOf,
  moveAnnotation,
  placedPoints,
  rightAngleDiagonal,
  sameAnnotation,
  shadeCorners,
  type FlipAxis,
  type PicturePoint,
} from './annotationModel';

/**
 * `annotations` moved together by `delta`, each of them whole, and no further
 * than keeps every one within reach: the delta is cut short once for them
 * all, so at reach's edge they stop together rather than close up on each
 * other.
 */
export function moveAnnotations(
  annotations: readonly KnownDiagramAnnotation[],
  delta: PicturePoint
): KnownDiagramAnnotation[] {
  const together = deltaWithinReach(annotations.flatMap(placedPoints), delta);
  return annotations.map((annotation) => moveAnnotation(annotation, together));
}

/**
 * `annotations` turned over together, left to right (`horizontal`) or top to
 * bottom (`vertical`), about the middle of them all: as a mirrored picture
 * carries each, a mark that has no Flip of its own — a circle, a label — put
 * across like the rest, its words upright.
 */
export function flipAnnotations(
  annotations: readonly KnownDiagramAnnotation[],
  axis: FlipAxis
): KnownDiagramAnnotation[] {
  if (annotations.length === 0) return [];
  const move = flipMove(middleOf(annotations.flatMap(flipPoints)), axis);
  return annotations.map((annotation) => carryAnnotation(annotation, move));
}

/** How far apart two marks' numbers may be and the two draw alike: a tenth of a px on a frame 1000 px long. */
const ALIKE = 1e-4;

/**
 * Whether turning `annotations` over together changes what they draw: not
 * where each lands on another that draws the same, as a mirrored pair does,
 * which only swaps places.
 */
export function flipChangesAnnotations(
  annotations: readonly KnownDiagramAnnotation[],
  axis: FlipAxis
): boolean {
  const drawn = annotations.map((mark) => ({ mark, at: flipCentre(mark) }));
  return flipAnnotations(annotations, axis).some((flipped) => {
    const [x, y] = flipCentre(flipped);
    return !drawn.some(
      ({ mark, at }) =>
        mark.kind === flipped.kind &&
        Math.hypot(at[0] - x, at[1] - y) <= 2 * ALIKE &&
        drawsAlike(flipped, mark)
    );
  });
}

/** Whether two marks of one kind draw the same in the same place, whichever way round either was laid. */
function drawsAlike(a: KnownDiagramAnnotation, b: KnownDiagramAnnotation): boolean {
  const [drawn] = waysLaid(a);
  return waysLaid(b).some((way) => sameAnnotation(drawn, way, ALIKE));
}

/**
 * What a mark draws, less its name and whose it is, written each way round it
 * could have been laid: a line and equal divisions from either end, an angle
 * mark from either arm, a shade from any corner either way about. A fold
 * arrow and a right angle are written as what they draw, which leaves one way.
 */
function waysLaid(mark: KnownDiagramAnnotation): readonly object[] {
  const { id: _id, imported: _whose, from, to, ...says } = mark;
  if (LINE_KINDS.has(mark.kind)) {
    const { behind, runsOn, ...line } = says;
    const first = runsOn?.first && (runsOn.first === 'from' ? 'to' : 'from');
    return [
      { ...says, from, to },
      {
        ...line,
        from: to,
        to: from,
        behind: behind && { from: behind.to, to: behind.from },
        runsOn: runsOn && { from: runsOn.to, to: runsOn.from, first },
      },
    ];
  }
  if (ARROW_KINDS.has(mark.kind)) {
    const { bend: _bend, path: _path, standsOn: _tip, ...arrow } = says;
    return [{ ...arrow, from, to, shape: arrowShape(mark) }];
  }
  switch (mark.kind) {
    case 'divisions': {
      // The side their line stands off to is told by the way they run: from the other end, the other side.
      const { mirrored, ...line } = says;
      const left = divisionsAlikeEitherSide(mark) ? null : mirrored === true;
      return [
        { ...line, from, to, left },
        { ...line, from: to, to: from, left: left === null ? null : !left },
      ];
    }
    case 'right-angle':
      return [{ ...says, from, opens: rightAngleDiagonal(mark) }];
    case 'angle-mark': {
      const { other: _other, ...angle } = says;
      const arms = angleMarkArms(mark) ?? [];
      return [
        { ...angle, from, arms },
        { ...angle, from, arms: [...arms].reverse() },
      ];
    }
    case 'shade': {
      const { points: _points, ...tone } = says;
      const corners = shadeCorners(mark);
      const back = [...corners].reverse();
      return corners.flatMap((_, start) =>
        [corners, back].map((ring) => ({
          ...tone,
          corners: [...ring.slice(start), ...ring.slice(0, start)],
        }))
      );
    }
    default:
      return [{ ...says, from, to }];
  }
}
