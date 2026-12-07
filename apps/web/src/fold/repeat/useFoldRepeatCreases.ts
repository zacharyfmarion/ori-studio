import { useMemo } from 'react';
import type { FoldPendingCreases } from '../canvas/foldPaneScenes';
import type { FoldLandedPreview } from '../canvas/useFoldToolPreview';
import { flatSceneOf, isPlacedFoldScene } from '../engine/foldEngineWire';
import { foldPlacedSides } from '../sequence/foldSeenSides';
import { FOLD_SCENE_QUERY } from '../session/foldStateQueries';
import { useFoldCursor, useFoldStateQuery } from '../session/useFoldSession';
import { repeatPreviewCreases } from './repeatCanvas';

/**
 * The creases Repeat's preview adds, for the folded pane to draw in the
 * diagram pens while the result is on show (`repeatPreviewCreases`): lettered
 * as the step on screen shows the paper they are made on — a 3D step by the
 * side of each face its picture sees (`foldPlacedSides`), as its card shows
 * it. Null while no repeat's flat preview has landed (`landed`, null for
 * every other tool); a 3D landing's creases are its crease pattern's
 * instruction alone (`FoldToolPreview.landedPlaced`).
 */
export function useFoldRepeatCreases(landed: FoldLandedPreview | null): FoldPendingCreases | null {
  const cursor = useFoldCursor();
  const parent = useFoldStateQuery(landed ? cursor.state : null, FOLD_SCENE_QUERY);
  const before = flatSceneOf(parent);
  const placedParent = parent && isPlacedFoldScene(parent) ? parent : null;
  const sides = useMemo(
    () => (placedParent ? foldPlacedSides(placedParent) : null),
    [placedParent]
  );
  return useMemo(
    () => (landed ? repeatPreviewCreases(landed.scene, landed.added, before, sides) : null),
    [landed, before, sides]
  );
}
