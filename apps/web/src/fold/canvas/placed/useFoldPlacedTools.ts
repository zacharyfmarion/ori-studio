import { useMemo, useState } from 'react';
import type { FoldSessionSurface } from '../../session/useFoldSession';
import { isFoldKind } from '../../tools/foldToolCatalog';
import {
  locatesLineAfterFirst,
  retakesLastPick,
  takenPlanePick,
  type FoldToolState,
} from '../../tools/foldToolState';
import type { FoldStateView } from '../useFoldStateView';
import type { FoldPlacedPicking } from './foldPlacedPicking';
import type { FoldPlacedSettled } from './useFoldPlacedPane';
import { useFoldPlacedPicking, type FoldPlacedPicks } from './useFoldPlacedPicking';
import type { FoldPlacedLineJudge } from './useFoldPlacedRefusedLines';

/** A 3D state's picks as the canvas's tools read them. */
export interface FoldPlacedTools {
  /** The 3D pane's `onSettled`: the frame its camera settled on, which the picks are read at. */
  onSettled: (frame: FoldPlacedSettled | null) => void;
  picks: FoldPlacedPicks;
  /**
   * The state view the tools read: on a 3D state, its index the first pick's
   * plane, as a flat state's tools read the state's, and its picture's map at
   * the settled frame, which they draw on its paper through.
   */
  toolView: FoldStateView;
  /** What the panes hit-test through on a 3D state; null on a flat one. */
  picking: FoldPlacedPicking | null;
}

/**
 * A 3D state's picks wired into the canvas's tools
 * (`implementation-plans/fold-3d-folds.md`, "Folding a 3D model", Picking the
 * line; "The 3D paper core", step 6): read at the frame the 3D pane's camera
 * settled on, with Existing crease mode's lines judged by the engine before
 * they light, and the view the tools build the step from. On a flat state the
 * view is the state's own and nothing is hit-tested here.
 */
export function useFoldPlacedTools(input: {
  session: FoldSessionSurface;
  view: FoldStateView;
  toolState: FoldToolState;
}): FoldPlacedTools {
  const { session, view, toolState } = input;
  const [settled, onSettled] = useState<FoldPlacedSettled | null>(null);
  const { tool, lineMode, seed, picks: toolPicks } = toolState;
  // A click in Existing crease mode takes its fold line as it is: those lines are judged.
  const judge = useMemo<FoldPlacedLineJudge | null>(
    () => (lineMode === 'crease' && isFoldKind(tool) ? { tool, seed } : null),
    [lineMode, tool, seed]
  );
  const opens = locatesLineAfterFirst(toolState);
  // Once the line is located, a refusal lets its last pick be made again: the planes it could have been made on stay asked.
  const retakes = retakesLastPick(toolState);
  const taken = takenPlanePick(toolState);
  const fixedPicks = useMemo(() => (taken ? [taken] : toolPicks), [taken, toolPicks]);
  const picks = useFoldPlacedPicking({
    session,
    view,
    settled,
    picks: fixedPicks,
    opens: !taken && opens,
    retakes: !taken && retakes,
    judge,
  });
  const placedMap = picks.picking?.map ?? null;
  const toolView = useMemo(
    () => (view.placed ? { ...view, index: picks.index, placedMap } : view),
    [view, picks.index, placedMap]
  );
  return { onSettled, picks, toolView, picking: view.placed ? picks.picking : null };
}
