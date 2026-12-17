import { useId, useMemo } from 'react';
import type { CpOverlayView } from '../../../cp-workspace/CreasePatternWebglCanvas';
import { referencesMarkupTokens } from '../../../cp-workspace/references/usePaperStyleTokens';
import type { FoldPaneCreaseLine } from '../../../fold/canvas/foldPaneScenes';
import { penSvgStroke } from '../../../lib/paper/penSvgStroke';
import type { FoldLetteredReference } from '../../../fold/canvas/foldStepLetters';
import type { FoldPlacedArrowPicture } from '../../../fold/canvas/placed/foldPlacedArrow';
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
  foldArrowArc,
  type SheetPoint,
} from '../../../lib/stepDiagram/stepDiagramGeometry';
import type { StepDiagramPrimitive } from '../../../lib/stepDiagram/stepDiagramModel';
import styles from './FoldCanvas.module.css';

const NO_LETTERS: readonly FoldLetteredReference[] = [];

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
 * A located fold's arrow over the folded pane (plan D11): from the grip on
 * the moving paper to where the fold puts it, drawn by the step diagram's own
 * primitives (`lib/stepDiagram`) — a valley's filled head or a mountain's
 * hollow one, and a precrease's out-and-back — in the paper style's arrow
 * pen, through the pane's camera. The fold line itself is painted with the
 * paper (`withFoldLine`); the renderer has no curve or arrowhead, so the
 * arrow is this one SVG over it, as References' marks are.
 *
 * A compound fold adds the arrows its picture carries: a push, a pleat.
 *
 * On a 3D picture the arrow is placed on the fold's plane where the picture
 * draws it (`placed`, `useFoldPlacedArrow`). This layer also draws the
 * visible crease segments supplied by a spatial squash, in its diagram pens.
 *
 * With it, the letters the step's sentence names its references by
 * (`useFoldStepLetters`), as References' cards letter theirs: a point ringed
 * and lettered, a line lettered on itself, each letter placed clear of the
 * others by the diagram's own label layout.
 */
export function FoldActionLayer({
  action,
  placed,
  creases,
  letters = NO_LETTERS,
  view,
  style,
  outline,
  ground,
}: {
  action: FoldActionGeometry | null;
  /**
   * On a 3D picture, the arrow as the picture draws it (`useFoldPlacedArrow`),
   * in place of the one this layer would draw in the flat frame: null for
   * none. Absent on a flat picture.
   */
  placed?: FoldPlacedArrowPicture | null;
  /** Visible squash creases projected onto the 3D paper, in the pane’s frame. */
  creases?: readonly FoldPaneCreaseLine[];
  /** The references the step's sentence names by letter, in the pane's frame. */
  letters?: readonly FoldLetteredReference[];
  /** The pane's camera: its frame → CSS px of the canvas box. */
  view: CpOverlayView;
  style: PaperStyle;
  /** The paper in the pane's frame: where the arrow takes the style's ink rather than the ground's. */
  outline: readonly Point[];
  /** The canvas's ground, as a CSS colour: what an arrow off the paper is inked against. */
  ground: string;
}) {
  const id = useId();
  const seen = useMemo(() => applyPaperStylePolicy(style, PAPER_STYLE_POLICIES.fold), [style]);
  const model = useMemo(() => {
    // On a 3D picture the arrow is the picture's own (projected from its working plane).
    const grip = placed === undefined ? (action?.grip ?? null) : null;
    const push = placed === undefined ? action?.push : placed?.push;
    const pleat = placed === undefined ? action?.pleat : placed?.pleat;
    if (!grip && !push && !pleat && !placed && letters.length === 0) return null;
    const hull = convexHull(placed ? placed.outline : outline);
    const centre: SheetPoint | null = hull.length
      ? [
          hull.reduce((sum, p) => sum + p.x, 0) / hull.length,
          hull.reduce((sum, p) => sum + p.y, 0) / hull.length,
        ]
      : grip
        ? [grip.at.x, grip.at.y]
        : placed
          ? (placed.out?.center ?? null)
          : null;
    if (!centre) return null;
    const primitives: StepDiagramPrimitive[] = [];
    const out = placed
      ? placed.out
      : grip
        ? foldArrowArc([grip.at.x, grip.at.y], [grip.image.x, grip.image.y], centre)
        : null;
    if (action && out) {
      const fold = placed ? placed.direction : action.direction;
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
  const context = useMemo(() => {
    if (!model) return null;
    return createDiagramRenderContext(model.primitives, model.sheet, project, {
      outline: model.hull.map((p): SheetPoint => [p.x, p.y]),
      id: `fold-action-${id}`,
      back: false,
      inline: diagramInlineInk({ ...referencesMarkupTokens(seen), '--bg-primary': ground }),
    });
  }, [model, project, seen, id, ground]);

  if (!context && !creases?.length) return null;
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
      {model && context && diagramShapes(model.primitives, context)}
    </svg>
  );
}
