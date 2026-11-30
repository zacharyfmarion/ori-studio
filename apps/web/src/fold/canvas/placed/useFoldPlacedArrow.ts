import { useMemo } from 'react';
import type { FoldPaperSide } from '../../document/foldSequenceDocument';
import type { FoldPickIndex } from '../foldPicking';
import { foldPlacedPlaneArrow, foldPosedPlace, type FoldPlacedArrowPicture, type FoldShownAction } from './foldPlacedArrow';
import { foldPlacedModelProjector } from './foldPlacedMap';
import type { FoldPosedPicture } from './useFoldPosedPreview';
import type { FoldPlacedSettled } from './useFoldPlacedPane';

/**
 * The fold's arrow while the folded pane draws a 3D picture
 * (`foldPlacedArrow.ts`): on the plane the fold happens in, placed on a 3D
 * state's picture by the plane's pick index, or on a posed result's through
 * that result's frame. `undefined` while the pane is flat, where the flat
 * layer draws the arrow in its frame; null on a 3D picture with no arrow to
 * draw: none located, the posed result's frame not yet on screen, or a flat
 * state kept 3D by a preview (`FoldPosedPicture.turned`), which shows the
 * flat picture turned and no frame the arrow can be placed in.
 */
export function useFoldPlacedArrow(input: {
  /** The folded pane draws a 3D picture (`FoldPosedPicture.view.placed`). */
  placed: boolean;
  posed: FoldPosedPicture;
  action: FoldShownAction | null;
  /** The index the tools read: on a 3D state the plane the first pick fixed, on a flat one the state's own. */
  index: FoldPickIndex | null;
  /** The frame on screen (`FoldPlacedPane.settled`): a posed result's arrow is placed at its camera. */
  settled: FoldPlacedSettled | null;
  /** The side of the picked paper the eye saw at the first pick. */
  seen: FoldPaperSide | null;
}): FoldPlacedArrowPicture | null | undefined {
  const { placed, posed, action, index, settled, seen } = input;
  const posedScene = posed.posed ? posed.view.placedScene ?? null : null;
  return useMemo(() => {
    if (!placed) return undefined;
    if (posed.turned || !action || !index) return null;
    if (!posed.posed) return foldPlacedPlaneArrow(action, index, seen);
    if (!settled || !posedScene || settled.scene !== posedScene) return null;
    return foldPlacedPlaneArrow(action, index, seen, foldPosedPlace(action, index, foldPlacedModelProjector(settled, settled.built)));
  }, [placed, posed.turned, posed.posed, action, index, seen, settled, posedScene]);
}
