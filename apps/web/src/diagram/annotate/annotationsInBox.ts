import { isKnownAnnotation, type DiagramAnnotation } from '../document/diagramDocument';
import type { PictureBox } from '../zoom/zoomModel';
import { drawnDistance, ringsAmong, type HitOptions, type HitSizes } from './annotationHit';
import type { PicturePoint } from './annotationModel';

/**
 * The marks of `annotations` a box dragged on the canvas touches, by id, in
 * their order: what it selects together
 * (`implementation-plans/diagram-annotate-multi-select.md`, D1). Each is
 * measured as a press measures it (`drawnDistance`): a circle and an enlarge
 * area by their rim, a hollow arrow and a shade anywhere inside. Only what
 * the canvas draws: no angle mark kept out of the drawing, nor an x-ray's
 * window where it shows none.
 */
export function annotationsInBox(
  annotations: readonly DiagramAnnotation[],
  box: PictureBox,
  sizes: HitSizes,
  { xRays = true }: HitOptions = {}
): string[] {
  const known = annotations.filter(isKnownAnnotation).filter((annotation) => !annotation.hidden);
  const rings = ringsAmong(known);
  return known
    .filter((annotation) => xRays || annotation.kind !== 'x-ray')
    .filter((annotation) =>
      reachesInto(box, (point) => drawnDistance(annotation, point, sizes, rings), sizes.px / 2)
    )
    .map(({ id }) => id);
}

/**
 * Whether a shape reaches into `box`, told by nothing but how far a point is
 * from it (`distance`), so every kind of mark is asked the one way. From the
 * middle of a cell of the box: nearer than the cell's edge, the shape is in
 * it; further than its corners, it is not; in between, each half is asked in
 * turn, down to cells `close` across, where it is as good as in.
 */
function reachesInto(
  box: PictureBox,
  distance: (point: PicturePoint) => number,
  close: number
): boolean {
  const cells = [box];
  for (let cell = cells.pop(); cell !== undefined; cell = cells.pop()) {
    const { x, y, width, height } = cell;
    const away = distance([x + width / 2, y + height / 2]);
    if (away <= Math.min(width, height) / 2) return true;
    const corner = Math.hypot(width, height) / 2;
    // Infinitely far, or no distance at all, is out of the cell too.
    if (!(away <= corner)) continue;
    if (corner <= close) return true;
    cells.push(
      ...(width >= height
        ? [
            { x, y, width: width / 2, height },
            { x: x + width / 2, y, width: width / 2, height },
          ]
        : [
            { x, y, width, height: height / 2 },
            { x, y: y + height / 2, width, height: height / 2 },
          ])
    );
  }
  return false;
}
