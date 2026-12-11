import { useMemo } from 'react';
import type { Rgba } from '../../cp-workspace/renderer/types';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { FoldOverlayMarks, FoldOverlayStroke } from '../canvas/foldPaneOverlays';
import type { FoldPendingCreases } from '../canvas/foldPaneScenes';
import { sheetToScene } from '../canvas/foldPicking';
import type { FoldInstructionLine } from '../canvas/foldCreasePatternLines';
import type { FoldCanvasInks } from '../canvas/useFoldCanvasInks';
import { foldFoldedInstructionWidthMul } from '../canvas/useFoldCreasePatternStrokes';
import type { FoldLetter, FoldScene } from '../engine/foldEngineWire';
import { toPoint } from '../canvas/foldCanvasGeometry';
import { piecesOfPick } from './creaseCollapsePicks';
import type { FoldCreaseCollapseTool } from './useFoldCreaseCollapseTool';

const OTHER: Readonly<Record<FoldLetter, FoldLetter>> = { mountain: 'valley', valley: 'mountain' };

/** CSS px: the dot on a point where the creases set do not fold. */
const MARKED_RADIUS = 6;

/** A crease set behind paper the viewer sees: its ink this much as strong, and this much as wide. */
const HIDDEN_ALPHA = 0.4;
const HIDDEN_WIDTH = 0.6;

export interface FoldCreaseCollapseMarks {
  /** The creases set on the crease pattern, as its instruction in Edit's colours. */
  pending: FoldPendingCreases | null;
  /** The creases set on the folded pane, in Edit's colours, and on each pane where they do not fold. */
  folded: FoldOverlayMarks | null;
  creasePattern: FoldOverlayMarks | null;
}

const NONE: FoldCreaseCollapseMarks = { pending: null, folded: null, creasePattern: null };

const faint = ([r, g, b, a]: Rgba): Rgba => [r, g, b, a * HIDDEN_ALPHA];

/**
 * What Collapse draws while it is in hand (`implementation-plans/fold-collapse-existing-creases.md`,
 * `implementation-plans/fold-collapse-lines-and-letters.md`):
 *
 * - **each crease set** as Edit draws a crease, on both panes alike: in
 *   Edit's crease colour for its letter, an open one in Edit's auxiliary
 *   colour, as wide as the crease pattern's instruction. On the crease
 *   pattern by its letter from the front; on the folded pane through every
 *   face of the paper shown it lies on — the step, or the Collapse it
 *   previews — by the letter the viewer sees (the other where the face shows
 *   its back), behind paper faint and narrower;
 * - **a point the creases do not fold at**, a dot in the refusal ink on
 *   both panes.
 */
export function useFoldCreaseCollapseMarks(
  collapse: FoldCreaseCollapseTool | null | undefined,
  shown: FoldScene | null,
  inks: FoldCanvasInks | null
): FoldCreaseCollapseMarks {
  const picks = collapse?.picks ?? null;
  const index = collapse?.index ?? null;
  const marked = collapse?.marked ?? null;
  const lineWidth = useWorkspaceStore((state) => state.oristudioCpViewport.lineWidth ?? 1);
  return useMemo(() => {
    if (!picks || !index) return NONE;
    const creasePattern: FoldInstructionLine[] = [];
    // Behind paper first, then open under the folds, a mountain over a valley where they cross.
    const strokes: { stroke: FoldOverlayStroke; rank: number }[] = [];
    const width = foldFoldedInstructionWidthMul(lineWidth);
    for (const pick of picks) {
      // A pick covers the pieces it was set on; once neighbours merge, several.
      const covered = piecesOfPick(index.pieces, pick);
      if (covered.length === 0) continue;
      const open = pick.to === 'open';
      const letter: FoldLetter = pick.to === 'open' ? pick.letter : pick.to;
      creasePattern.push({
        a: toPoint(pick.a),
        b: toPoint(pick.b),
        letter,
        ...(open ? { open: true as const } : {}),
      });
      if (!inks) continue;
      for (const n of covered.flatMap((piece) => index.imagesOf[piece] ?? [])) {
        const image = index.images[n];
        if (!image) continue;
        const seen = image.frontUp ? letter : OTHER[letter];
        const ink = open ? inks.creases.open : inks.creases[seen];
        strokes.push({
          stroke: {
            a: image.scene[0],
            b: image.scene[1],
            color: image.visible ? ink : faint(ink),
            widthMul: image.visible ? width : width * HIDDEN_WIDTH,
          },
          rank: (image.visible ? 3 : 0) + (open ? 0 : seen === 'valley' ? 1 : 2),
        });
      }
    }
    const lines = strokes.sort((p, q) => p.rank - q.rank).map(({ stroke }) => stroke);
    const dots = (place: (p: readonly [number, number]) => { x: number; y: number } | null) =>
      !inks || !marked
        ? []
        : marked.flatMap((p) => {
            const at = place(p);
            return at
              ? [{ at, radius: MARKED_RADIUS, fill: inks.danger, stroke: inks.overlay.outline }]
              : [];
          });
    const foldedDots = dots((p) => (shown ? sheetToScene(shown, p) : null));
    const creasePatternDots = dots((p) => toPoint(p));
    return {
      pending: picks.length > 0 ? { folded: [], creasePattern, overLanded: true as const } : null,
      folded:
        lines.length > 0 || foldedDots.length > 0 ? { dots: foldedDots, strokes: lines } : null,
      creasePattern: creasePatternDots.length > 0 ? { dots: creasePatternDots, strokes: [] } : null,
    };
  }, [picks, index, marked, shown, inks, lineWidth]);
}
