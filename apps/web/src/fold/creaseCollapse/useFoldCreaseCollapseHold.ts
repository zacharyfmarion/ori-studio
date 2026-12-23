import { useCallback, useMemo, useState } from 'react';
import type { FoldOverlayDot, FoldOverlayRegions } from '../canvas/foldPaneOverlays';
import type { FoldHit, FoldPaneId } from '../canvas/foldPicking';
import type { FoldPlacedRegionTint } from '../canvas/placed/foldPlacedOverlays';
import type { FoldCanvasInks } from '../canvas/useFoldCanvasInks';
import { collapseHeldDots, collapseHoldRegions } from './creaseCollapseHold';
import {
  collapseHeldDotsPlaced,
  collapseHoldRegionsPlaced,
  collapseHoldTintPlaced,
} from './creaseCollapsePlaced';
import type { FoldCreaseCollapseTool } from './useFoldCreaseCollapseTool';

/** What the panes show of the paper a Collapse holds still (`useFoldCreaseCollapseHold`). */
export interface FoldCreaseCollapseHoldMarks {
  /**
   * While the Hold still pin is pressed: the pieces on each pane drawn over
   * the paper, the one held picked, the one under the pointer lit. On a 3D
   * preview the crease pattern's alone: the model's are `placedRegions`.
   */
  regions: Readonly<Partial<Record<FoldPaneId, FoldOverlayRegions>>> | null;
  /** The same on a 3D preview's model, as the 3D pane's tool fills light faces; null on flat paper. */
  placedRegions: FoldPlacedRegionTint | null;
  /** Once the Collapse lands, the pin not pressed: a dot in the middle of the face held still, on each pane that shows it. */
  dots: Readonly<Partial<Record<FoldPaneId, FoldOverlayDot>>> | null;
  /** The folded pane's pointer: the piece under it, lit on a 3D preview's model, which no overlay draws over. */
  onFoldedHover: (hit: FoldHit | null) => void;
}

/**
 * The paper a Collapse holds still, as the panes show it
 * (`implementation-plans/fold-collapse-hold-still.md`, `creaseCollapseHold`):
 * while the Hold still pin is pressed, the paper that moves as one lit piece
 * by piece on both panes — the piece under the pointer, whichever pane it is
 * over, and the piece held still as picked — in the face-pick ink, as a
 * rabbit ear's paper that stays is lit while it is picked; once it lands,
 * with the pin up, one dot in the middle of the face held, on both panes, as
 * Edit and the Layer order dialog mark the face they hold. On a 3D preview
 * the model's pieces are lit as the 3D pane lights a tool's faces, on the
 * mesh (`creaseCollapsePlaced.ts`; `implementation-plans/fold-collapse-fold-angles.md`,
 * D7, D8). Nothing while another tool is in hand, or before the answer is
 * read on the scene shown.
 */
export function useFoldCreaseCollapseHold(
  collapse: FoldCreaseCollapseTool | null | undefined,
  inks: FoldCanvasInks | null
): FoldCreaseCollapseHoldMarks {
  const pieces = collapse?.held ?? null;
  const placed = collapse?.heldPlaced ?? null;
  const pinning = collapse?.pinning ?? false;
  const landed = collapse?.view.status === 'landed';
  const fill = inks?.facePick ?? null;
  const stroke = inks?.overlay.outline ?? null;
  // The piece under the pointer on the 3D pane: a flat pane lights it from its own hover.
  const [hovered, setHovered] = useState<number | null>(null);
  const onFoldedHover = useCallback((hit: FoldHit | null) => {
    const piece = hit?.collapseHold?.piece ?? null;
    setHovered((was) => (was === piece ? was : piece));
  }, []);
  const regions = useMemo(() => {
    if (!pinning || !fill) return null;
    if (pieces) return collapseHoldRegions(pieces, fill);
    return placed ? collapseHoldRegionsPlaced(placed, fill) : null;
  }, [pinning, pieces, placed, fill]);
  const placedRegions = useMemo(
    () => (pinning && placed && fill ? collapseHoldTintPlaced(placed, hovered, fill) : null),
    [pinning, placed, hovered, fill]
  );
  const dots = useMemo(() => {
    if (pinning || !landed || !fill || !stroke) return null;
    if (pieces) return collapseHeldDots(pieces, fill, stroke);
    return placed ? collapseHeldDotsPlaced(placed, fill, stroke) : null;
  }, [pinning, landed, pieces, placed, fill, stroke]);
  return useMemo(
    () => ({ regions, placedRegions, dots, onFoldedHover }),
    [regions, placedRegions, dots, onFoldedHover]
  );
}
