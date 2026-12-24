import type { Cubic } from '../../lib/cubicBezier';
import {
  pathArrowBack,
  pathArrowDrawn,
  pathArrowFromTail,
  pathArrowPath,
  type PathArrowGeometry,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import { DEFAULT_DIAGRAM_STYLE, type KnownDiagramAnnotation } from '../document/diagramDocument';
import type { PicturePoint } from './annotationModel';
import { annotationDrawing } from './annotationPrimitives';
import { CARD_FRAME_PX } from './canvasInk';

/**
 * A fold arrow as the Annotate canvas paints it, for the tests that hold
 * Annotate's model of it to the painting: the hit test, the run-on's heads
 * and Edit Path. A `.fixtures.ts` module so each reads the same painting.
 */
export interface PaintedPathArrow {
  /** The painter's geometry (`pathArrowDrawn`), in the drawing's px. */
  geometry: PathArrowGeometry;
  /** The drawing's px to one ink. */
  ink: number;
  /** The curve its return is drawn along where it has one of its own (`pathArrowBack`), in picture units. */
  returnCurve: Cubic[] | undefined;
}

/** A fold arrow drawn as a path arrow, painted on a square frame {@link CARD_FRAME_PX} across, as the canvas paints one. */
export function paintedOnCanvas(annotation: KnownDiagramAnnotation): PaintedPathArrow {
  const drawing = annotationDrawing(
    [annotation],
    { width: 1, height: 1 },
    CARD_FRAME_PX,
    DEFAULT_DIAGRAM_STYLE
  );
  const primitive = drawing.primitives[0];
  if (primitive?.kind !== 'path-arrow') throw new Error(`a path arrow, not ${primitive?.kind}`);
  const { project, marks } = drawing.context;
  const back = pathArrowBack(primitive, project);
  const geometry = pathArrowDrawn(
    pathArrowPath(primitive, project),
    primitive.fold,
    project,
    marks,
    back,
    primitive.constantHead === true,
    pathArrowFromTail(primitive)
  );
  if (!geometry) throw new Error('an arrow of no length');
  // The primitives are in picture units with y up.
  const down = ([x, y]: readonly [number, number]): readonly [number, number] => [x, -y];
  return {
    geometry,
    ink: project.ink,
    returnCurve: back?.map(([a, b, c, d]): Cubic => [down(a), down(b), down(c), down(d)]),
  };
}

/** A point of the canvas's drawing, in picture units. */
export function inPicture([x, y]: readonly [number, number]): PicturePoint {
  return [x / CARD_FRAME_PX, y / CARD_FRAME_PX];
}
