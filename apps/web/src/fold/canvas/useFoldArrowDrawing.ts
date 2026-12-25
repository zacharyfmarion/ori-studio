import { useId, useMemo } from 'react';
import { DEFAULT_ORISTUDIO_CP_LINE_WIDTH } from '../../lib/creasePatternViewport';
import { PT_TO_CSS_PX, type Pen } from '../../lib/paper/paperStyle';
import type { DiagramInlineInk } from '../../lib/stepDiagram/diagramColors';
import {
  canvasDiagramInk,
  DIAGRAM_MARKS,
  REFERENCES_VIEW_MARKS,
} from '../../lib/stepDiagram/diagramInk';
import {
  createDiagramRenderContext,
  type DiagramRenderContext,
} from '../../lib/stepDiagram/DiagramPrimitives';
import { arrowRuns } from '../../lib/stepDiagram/markReach';
import {
  createOverlayProjector,
  type DiagramProjector,
  type SvgPoint,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import type { FoldArrowSizes, FoldDrawnArrows, FoldPreviewArrows } from './foldPreviewArrows';

/** The References view's marks, whose sizes the pane's are, in CSS px. */
const viewMark = (mark: keyof typeof REFERENCES_VIEW_MARKS) =>
  REFERENCES_VIEW_MARKS[mark] * canvasDiagramInk(DEFAULT_ORISTUDIO_CP_LINE_WIDTH);

/**
 * One ink of an arrow, in CSS px: at it a diagram's arrowhead is the pane's
 * size, and what is measured in it — a loop, a U round an edge, a push, a
 * pleat's bends — stands to the head as it does on a card, however far the
 * camera zooms.
 */
const ARROW_INK = viewMark('arrowheadLength') / DIAGRAM_MARKS.arrowheadLength;
/** The pane's rings, which an arrow stops at the rim of, in that ink. */
const ARROW_MARKS = { ...DIAGRAM_MARKS, ringRadius: viewMark('ringRadius') / ARROW_INK };

/** A previewed step's arrows, ready to be painted by the diagram's own primitives (`diagramShapes`). */
export interface FoldArrowDrawing extends FoldDrawnArrows {
  context: DiagramRenderContext;
  /** The lines they are drawn in, in CSS px of the canvas box: what a letter keeps off. */
  runs: readonly (readonly SvgPoint[])[];
}

/**
 * The arrows of the step previewed, in a projection of their own: the pane's
 * camera (`pane`) from the space they were laid in, at the size of the pane's
 * marks and in its arrow pen. `lines` are the pens they are drawn in and beside:
 * the paper's edges' and those of the fold lines they cross.
 */
export function useFoldArrowDrawing(
  arrows: FoldPreviewArrows | null,
  pane: DiagramProjector,
  inline: DiagramInlineInk,
  lines: Record<keyof FoldArrowSizes['pens'], Pen>
): FoldArrowDrawing | null {
  const id = useId();
  const project = useMemo(() => {
    if (!arrows) return null;
    const { origin, unit } = arrows.space;
    const { x, y } = pane([origin.x, origin.y]);
    const view = {
      origin: [x, y] as const,
      ex: [pane.ex.x * unit, pane.ex.y * unit] as const,
      ey: [pane.ey.x * unit, pane.ey.y * unit] as const,
    };
    const { arrow } = pane.pens;
    const pens = { ...pane.pens, arrow: { ...arrow, width: (arrow.width * pane.ink) / ARROW_INK } };
    return createOverlayProjector(view, ARROW_INK, pens, ARROW_MARKS);
  }, [arrows, pane]);
  // What of an arrow is under the paper is the same wherever the camera is, and not however near.
  const scale = project?.scale;
  const { edge, valley, mountain, arrow } = lines;
  const arrowWidth = pane.pens.arrow.width * pane.ink;
  const drawn = useMemo(() => {
    if (!arrows || !scale) return null;
    const seen = ({ width, color }: Pen) => ({ width: (width * PT_TO_CSS_PX) / scale, color });
    return arrows.drawnAt({
      ink: ARROW_INK / scale,
      ringRadius: (ARROW_MARKS.ringRadius * ARROW_INK) / scale,
      pens: {
        edge: seen(edge),
        valley: seen(valley),
        mountain: seen(mountain),
        arrow: { width: arrowWidth / scale, color: arrow.color },
      },
    });
  }, [arrows, scale, edge, valley, mountain, arrow.color, arrowWidth]);
  return useMemo(() => {
    if (!project || !drawn) return null;
    const context = createDiagramRenderContext(
      drawn.primitives,
      { width: 1, height: 1, centre: [0, 0] },
      project,
      { id: `fold-arrows-${id}`, back: false, inline }
    );
    const runs = drawn.arrows.flatMap((index) =>
      arrowRuns(drawn.primitives[index]!, project, context.marks)
    );
    return { ...drawn, context, runs };
  }, [project, drawn, id, inline]);
}
