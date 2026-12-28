import { useMemo } from 'react';
import type { FoldPendingCreases } from '../canvas/foldPaneScenes';
import type { FoldLandedPreview } from '../canvas/useFoldToolPreview';
import { foldStepLandsAtTurnView } from '../document/foldSequenceDocument';
import { flatSceneOf, isPlacedFoldScene } from '../engine/foldEngineWire';
import { foldCardEye, foldPlacedSides } from '../sequence/foldSeenSides';
import { FOLD_SCENE_QUERY } from '../session/foldStateQueries';
import type { FoldSessionSnapshot } from '../session/foldSessionState';
import { useFoldCursor, useFoldSessionState, useFoldStateQuery } from '../session/useFoldSession';
import { repeatPreviewCreases } from './repeatCanvas';

/** A 3D turn landed the step on screen: its card is drawn at the turn view (L28). */
const cursorLandsAtTurnView = (snapshot: FoldSessionSnapshot) =>
  foldStepLandsAtTurnView(snapshot.sequence?.steps.find((step) => step.id === snapshot.cursor));

/**
 * The creases Repeat's preview adds, for the folded pane to draw in the
 * diagram pens while the result is on show (`repeatPreviewCreases`): lettered
 * as the step on screen shows the paper they are made on — a 3D step by the
 * side of each face its picture sees (`foldPlacedSides`), as its card shows
 * it, at the turn view where a 3D turn landed it (`foldCardEye`). Null while
 * no repeat's flat preview has landed (`landed`, null for every other tool);
 * a 3D landing's creases are its crease pattern's instruction alone
 * (`FoldToolPreview.landedPlaced`).
 */
export function useFoldRepeatCreases(landed: FoldLandedPreview | null): FoldPendingCreases | null {
  const cursor = useFoldCursor();
  const atTurnView = useFoldSessionState(cursorLandsAtTurnView);
  const parent = useFoldStateQuery(landed ? cursor.state : null, FOLD_SCENE_QUERY);
  const before = flatSceneOf(parent);
  const placedParent = parent && isPlacedFoldScene(parent) ? parent : null;
  const sides = useMemo(
    () => (placedParent ? foldPlacedSides(placedParent, foldCardEye(atTurnView)) : null),
    [placedParent, atTurnView]
  );
  return useMemo(
    () => (landed ? repeatPreviewCreases(landed.scene, landed.added, before, sides) : null),
    [landed, before, sides]
  );
}
