import { useId, useMemo } from 'react';
import type { CpOverlayView } from '../../../cp-workspace/CreasePatternWebglCanvas';
import { referencesMarkupTokens } from '../../../cp-workspace/references/usePaperStyleTokens';
import type { FoldPaneCreaseLine } from '../../../fold/canvas/foldPaneScenes';
import { penSvgStroke } from '../../../lib/paper/penSvgStroke';
import type { FoldPreviewArrows } from '../../../fold/canvas/foldPreviewArrows';
import type { FoldLetteredReference } from '../../../fold/canvas/foldStepLetters';
import type { FoldPlacedArrowPicture } from '../../../fold/canvas/placed/foldPlacedArrow';
import { useFoldArrowDrawing } from '../../../fold/canvas/useFoldArrowDrawing';
import type { FoldActionGeometry } from '../../../fold/engine/foldEngineWire';
import { convexHull, type Point } from '../../../lib/geometry';
import { applyPaperStylePolicy, PAPER_STYLE_POLICIES } from '../../../lib/paper/paperStyleResolve';
import { PT_TO_CSS_PX, type PaperStyle } from '../../../lib/paper/paperStyle';
import {
  createDiagramRenderContext,
  diagramShapes,
} from '../../../lib/stepDiagram/DiagramPrimitives';
import { diagramInlineInk } from '../../../lib/stepDiagram/diagramColors';
import { DEFAULT_ORISTUDIO_CP_LINE_WIDTH } from '../../../lib/creasePatternViewport';
import {
  canvasDiagramInk,
  canvasDiagramPens,
  CP_CREASE_WIDTH_FACTOR,
  REFERENCES_VIEW_MARKS,
  type DiagramMarks,
} from '../../../lib/stepDiagram/diagramInk';
import {
  createOverlayProjector,
  type SheetPoint,
} from '../../../lib/stepDiagram/stepDiagramGeometry';
import type { StepDiagramPrimitive } from '../../../lib/stepDiagram/stepDiagramModel';
import { tiledOutline } from '../../../lib/tiledOutline';
import styles from './FoldCanvas.module.css';

const NO_LETTERS: readonly FoldLetteredReference[] = [];
/** How close two of the cells' corners are to be one, the sheet a unit across. */
const SAME_CORNER = 1e-7;

/**
 * The folded pane's letters, rings and arrowheads, at `ink` (the style's
 * edge pen): the References view's screen sizes, whatever the paper style's
 * pens. Using the print sizes leaves the marks too small beside the paper.
 */
export function foldActionMarks(ink: number): DiagramMarks {
  const scale = canvasDiagramInk(DEFAULT_ORISTUDIO_CP_LINE_WIDTH) / ink;
  return {
    ringRadius: REFERENCES_VIEW_MARKS.ringRadius * scale,
    labelSize: REFERENCES_VIEW_MARKS.labelSize * scale,
    arrowheadLength: REFERENCES_VIEW_MARKS.arrowheadLength * scale,
  };
}

/**
 * A previewed fold's arrows over the folded pane (plan D11): those a diagram
 * draws for the step (`arrows`, `useFoldPreviewArrows`), by the step diagram's
 * own primitives (`lib/stepDiagram`), in the paper style's arrow pen, through
 * the pane's camera. The fold line itself is painted with the paper
 * (`withFoldLine`); the renderer has no curve or arrowhead, so the arrows are
 * this one SVG over it, as References' marks are.
 *
 * On a 3D picture the arrows are instead placed on the fold's plane where the
 * picture draws them (`placed`, `useFoldPlacedArrow`): the fold's, and the push
 * or the pleat a compound fold's picture carries. This layer also draws the
 * visible crease segments supplied by a spatial squash, in its diagram pens.
 *
 * With it, the letters the step's sentence names its references by
 * (`useFoldStepLetters`), as References' cards letter theirs: a point ringed
 * and lettered, a line lettered on itself, each letter placed clear of the
 * others, and of the arrows, by the diagram's own label layout.
 */
export function FoldActionLayer({
  action,
  arrows = null,
  placed,
  creases,
  letters = NO_LETTERS,
  view,
  style,
  cells,
  ground,
}: {
  action: FoldActionGeometry | null;
  /** On a flat picture, the arrows of the step previewed. */
  arrows?: FoldPreviewArrows | null;
  /**
   * On a 3D picture, the arrow as the picture draws it (`useFoldPlacedArrow`):
   * null for none. Absent on a flat picture.
   */
  placed?: FoldPlacedArrowPicture | null;
  /** Visible squash creases projected onto the 3D paper, in the pane’s frame. */
  creases?: readonly FoldPaneCreaseLine[];
  /** The references the step's sentence names by letter, in the pane's frame. */
  letters?: readonly FoldLetteredReference[];
  /** The pane's camera: its frame → CSS px of the canvas box. */
  view: CpOverlayView;
  style: PaperStyle;
  /** The paper on screen, a flat state's cells in the pane's frame: a mark on it takes the style's ink, not the ground's. */
  cells: readonly { polygon: readonly Point[] }[];
  /** The canvas's ground, as a CSS colour: what an arrow off the paper is inked against. */
  ground: string;
}) {
  const id = useId();
  const outline = useMemo(
    () =>
      tiledOutline(
        cells.map(({ polygon }) => polygon),
        SAME_CORNER
      ),
    [cells]
  );
  const seen = useMemo(() => applyPaperStylePolicy(style, PAPER_STYLE_POLICIES.fold), [style]);
  const model = useMemo(() => {
    if (!placed && letters.length === 0) return null;
    const hull = convexHull(placed ? placed.outline : outline.flat());
    const centre: SheetPoint | null = hull.length
      ? [
          hull.reduce((sum, p) => sum + p.x, 0) / hull.length,
          hull.reduce((sum, p) => sum + p.y, 0) / hull.length,
        ]
      : (placed?.out?.center ?? null);
    if (!centre) return null;
    const primitives: StepDiagramPrimitive[] = [];
    if (action && placed?.out) {
      const { out, direction: fold } = placed;
      primitives.push(
        action.kind === 'precrease'
          ? { kind: 'fold-arrow', out }
          : { kind: 'one-way-arrow', out, fold }
      );
    }
    // A compound fold's push — a sink's, a reverse fold's or a squash's:
    // Lang's fishtail, its tip where the engine's push lands, coming the way
    // the engine's comes, a glyph its own size beside the arrow's head
    // however far the camera zooms — and its pleat, the lightning bolt across
    // a crimp's or a pleat's lines: whichever its engine fills.
    const { push, pleat } = placed ?? {};
    if (push)
      primitives.push({
        kind: 'push-arrow',
        from: [push.at.x, push.at.y],
        to: [push.toward.x, push.toward.y],
        look: 'fishtail',
      });
    if (pleat) {
      primitives.push({
        kind: 'pleat-arrow',
        from: [pleat.from.x, pleat.from.y],
        to: [pleat.to.x, pleat.to.y],
        kinks: pleat.kinks,
        mirrored: false,
      });
    }
    for (const { kind, at, letter } of letters) {
      if (kind === 'point')
        primitives.push({ kind: 'point', at: [at.x, at.y], style: 'highlight' });
      primitives.push({ kind: 'label', at: [at.x, at.y], text: letter, style: 'highlight' });
    }
    if (primitives.length === 0) return null;
    const xs = hull.map((p) => p.x);
    const ys = hull.map((p) => p.y);
    const width = xs.length ? Math.max(...xs) - Math.min(...xs) : 1;
    const height = ys.length ? Math.max(...ys) - Math.min(...ys) : 1;
    return { primitives, sheet: { width, height, centre }, hull };
  }, [action, placed, letters, outline]);

  const project = useMemo(() => {
    const lineWidth = (seen.edges.width * PT_TO_CSS_PX) / CP_CREASE_WIDTH_FACTOR;
    const ink = canvasDiagramInk(lineWidth);
    return createOverlayProjector(
      view,
      ink,
      canvasDiagramPens(lineWidth, seen.arrows.width * PT_TO_CSS_PX),
      foldActionMarks(ink)
    );
  }, [view, seen]);
  const inline = useMemo(
    () => diagramInlineInk({ ...referencesMarkupTokens(seen), '--bg-primary': ground }),
    [seen, ground]
  );
  const drawing = useFoldArrowDrawing(arrows, project, inline, {
    edge: seen.edges.width * PT_TO_CSS_PX,
    valley: seen.valleyDiagramCreases.width * PT_TO_CSS_PX,
    mountain: seen.mountainDiagramCreases.width * PT_TO_CSS_PX,
  });
  const keepOff = drawing?.runs;
  const context = useMemo(() => {
    if (!model) return null;
    return createDiagramRenderContext(model.primitives, model.sheet, project, {
      layout: { keepOff },
      outline: model.hull.map((p): SheetPoint => [p.x, p.y]),
      id: `fold-action-${id}`,
      back: false,
      inline,
    });
  }, [model, keepOff, project, id, inline]);

  if (!context && !drawing && !creases?.length) return null;
  return (
    // Over the canvas, under anything that takes a press.
    <svg className={styles.layer} aria-hidden="true" data-fold-action="">
      {creases?.map(({ line: [a, b], letter }, i) => {
        const from = project([a.x, a.y]);
        const to = project([b.x, b.y]);
        const pen = letter === 'valley' ? seen.valleyDiagramCreases : seen.mountainDiagramCreases;
        return (
          <line
            key={i}
            data-fold-preview-crease={letter}
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
            {...penSvgStroke(pen)}
          />
        );
      })}
      {drawing &&
        diagramShapes(drawing.primitives, drawing.context, {
          indices: drawing.arrows,
          // The paper as it is seen, notches and all: off it an arrow is in the ground's ink.
          rings: outline.map((ring) => ring.map(({ x, y }) => project([x, y]))),
        })}
      {model && context && diagramShapes(model.primitives, context)}
    </svg>
  );
}
