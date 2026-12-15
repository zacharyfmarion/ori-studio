import { useMemo } from 'react';
import type { FoldOverlayDot, FoldOverlayRegions } from '../canvas/foldPaneOverlays';
import type { FoldPaneId } from '../canvas/foldPicking';
import type { FoldCanvasInks } from '../canvas/useFoldCanvasInks';
import { collapseHeldDots, collapseHoldRegions } from './creaseCollapseHold';
import type { FoldCreaseCollapseTool } from './useFoldCreaseCollapseTool';

/** What the panes show of the paper a Collapse holds still (`useFoldCreaseCollapseHold`). */
export interface FoldCreaseCollapseHoldMarks {
  /** While the Hold still pin is pressed: the pieces on each pane, the one held picked, the one under the pointer lit. */
  regions: Readonly<Record<FoldPaneId, FoldOverlayRegions>> | null;
  /** Once the Collapse lands, the pin not pressed: a dot in the middle of the face held still, on each pane. */
  dots: Readonly<Record<FoldPaneId, FoldOverlayDot>> | null;
}

/**
 * The paper a Collapse holds still, as the panes show it
 * (`implementation-plans/fold-collapse-hold-still.md`, `creaseCollapseHold`):
 * while the Hold still pin is pressed, the paper that moves as one lit piece
 * by piece on both panes — the piece under the pointer, whichever pane it is
 * over, and the piece held still as picked — in the face-pick ink, as a
 * rabbit ear's paper that stays is lit while it is picked; once it lands,
 * with the pin up, one dot in the middle of the face held, on both panes, as
 * Edit and the Layer order dialog mark the face they hold. Nothing while
 * another tool is in hand, or before the answer is read on the scene shown.
 */
export function useFoldCreaseCollapseHold(
  collapse: FoldCreaseCollapseTool | null | undefined,
  inks: FoldCanvasInks | null
): FoldCreaseCollapseHoldMarks {
  const pieces = collapse?.held ?? null;
  const pinning = collapse?.pinning ?? false;
  const landed = collapse?.view.status === 'landed';
  const fill = inks?.facePick ?? null;
  const stroke = inks?.overlay.outline ?? null;
  const regions = useMemo(
    () => (pinning && pieces && fill ? collapseHoldRegions(pieces, fill) : null),
    [pinning, pieces, fill]
  );
  const dots = useMemo(
    () =>
      !pinning && landed && pieces && fill && stroke
        ? collapseHeldDots(pieces, fill, stroke)
        : null,
    [pinning, landed, pieces, fill, stroke]
  );
  return useMemo(() => ({ regions, dots }), [regions, dots]);
}
