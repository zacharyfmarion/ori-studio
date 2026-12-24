import type { DiagramAnnotationKind, KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  ANNOTATION_KINDS,
  angleMarkAt,
  createAnnotation,
  withShadeCorners,
  type PictureFrame,
} from './annotationModel';

const FRAME: PictureFrame = { width: 1, height: 0.75 };

/**
 * A mark of `kind` laid in the middle of the picture as its tool lays one,
 * lopsided, so a mirror shows: a slanted drag, an arc to one side, a shade
 * with no two sides alike. Its id is its kind, unless given.
 */
export function markOfKind(kind: DiagramAnnotationKind, id: string = kind): KnownDiagramAnnotation {
  const laid = createAnnotation(kind, [0.4, 0.3], [0.56, 0.38], FRAME, () => id);
  switch (kind) {
    case 'circle':
      return { ...laid, radius: 0.06 };
    case 'angle-mark':
      return { ...laid, ...angleMarkAt([0.4, 0.3], [0.6, 0.32], [0.5, 0.5])!, ticks: 2 };
    case 'shade':
      return withShadeCorners(laid, [
        [0.4, 0.3],
        [0.56, 0.33],
        [0.5, 0.45],
        [0.42, 0.4],
      ]);
    default:
      return laid;
  }
}

/** One of every kind. */
export const EVERY_KIND: readonly KnownDiagramAnnotation[] = ANNOTATION_KINDS.map((kind) =>
  markOfKind(kind)
);
