import { useEffect, useState, useSyncExternalStore } from 'react';
import type { OristudioCpFoldedFigureEntry, OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { creaseFingerprint } from '../../lib/creaseFingerprint';
import type { Point } from '../../lib/geometry';
import { ringInterior } from '../../layer-order/panes/layerPaneFigure';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { getOristudioCpStartingFaceAt } from '../../store/workspaceStore/oristudioCpRuntime';
import { foldedFlatScenes, subscribeFoldedFlatScenes } from '../folded/foldedFlatScenes';
import { heldFaceLinesOf, type HeldFaceRow } from './heldFaceRow';
import {
  heldFaceFacesOf,
  heldFaceScene,
  heldFaceScenesVersion,
  requestHeldFaceScene,
  subscribeHeldFaceScenes,
} from './heldFaceScenes';

/**
 * Figure `figure`'s paper scene while `wanted` (the pick is armed for it, or
 * its dot needs it), asked for once and read again when it lands; null while
 * it is not here, or not wanted.
 */
export function useHeldFaceScene(
  figure: OristudioCpFoldedFigureEntry,
  wanted: boolean
): OristudioCpFoldedPaperScene | null {
  // Either table landing the scene is news: this module's, or the canvas's own.
  useSyncExternalStore(subscribeHeldFaceScenes, heldFaceScenesVersion);
  useSyncExternalStore(subscribeFoldedFlatScenes, foldedFlatScenes);
  const { handle, snapshot } = figure;
  useEffect(() => {
    if (wanted) requestHeldFaceScene(figure);
    // Asked again only for another fold or another picture of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, handle, snapshot]);
  return wanted ? (heldFaceScene(figure) ?? null) : null;
}

/**
 * Inside the face figure `figure` was folded from (`startingFaceId`, from 1;
 * the kernel's own when it has none), from its scene: where the dot sits for
 * a figure saved before held faces, which still holds that face. Null when
 * the scene names no ring for it.
 */
export function ownFaceDotAt(scene: OristudioCpFoldedPaperScene, figure: OristudioCpFoldedFigureEntry): Point | null {
  const face =
    figure.startingFaceId !== null && figure.startingFaceId > 0
      ? figure.startingFaceId - 1
      : (figure.snapshot?.wireframe?.starting_face ?? -1);
  const ring = heldFaceFacesOf(scene).rings[face];
  return ring && ring.length >= 3 ? ringInterior(ring) : null;
}

/**
 * Where the crease pattern dots the face figure `figure` holds still
 * (`implementation-plans/hold-still-face.md`, D4), in crease-pattern
 * coordinates; null while it is not known:
 *
 * - **Picked**: the sheet's spot, which is inside the face picked (a pick
 *   keeps the face's inside, never the click);
 * - **Middle of the paper**: inside the face under the middle of the paper
 *   the figure folds, as the kernel finds it (`starting_face_at` with no
 *   spot): the face a fold of those creases holds;
 * - **As saved**: inside the face it was folded from, from its `scene`.
 */
export function useHeldFaceDot(
  figure: OristudioCpFoldedFigureEntry,
  row: HeldFaceRow | null,
  scene: OristudioCpFoldedPaperScene | null
): Point | null {
  const middle = useMiddleOfThePaper(figure, row?.held === 'middle');
  switch (row?.held) {
    case 'picked':
      return row.spot;
    case 'middle':
      return middle;
    case 'own-face':
      return scene ? ownFaceDotAt(scene, figure) : null;
    case undefined:
      return null;
  }
}

/**
 * Inside the face under the middle of the paper figure `figure` folds, while
 * `wanted`: asked of the kernel once per crease geometry, not per document
 * snapshot, which a selection replaces; the last answer stands while the
 * next is asked, so the dot does not blink.
 */
function useMiddleOfThePaper(figure: OristudioCpFoldedFigureEntry, wanted: boolean): Point | null {
  const fingerprint = useWorkspaceStore((state) => {
    const document = state.oristudioCpDocument?.document;
    return document ? creaseFingerprint(document) : null;
  });
  const { sourceBounds, sourceLineIds } = figure;
  const [middle, setMiddle] = useState<Point | null>(null);
  useEffect(() => {
    const document = useWorkspaceStore.getState().oristudioCpDocument?.document;
    if (!wanted || !document) return;
    let live = true;
    getOristudioCpStartingFaceAt(heldFaceLinesOf(document, { sourceBounds, sourceLineIds }), null)
      .then((face) => {
        if (live) setMiddle(face ? { x: face.point.x, y: face.point.y } : null);
      })
      .catch(() => {
        // No kernel to ask (a document being replaced): no dot until one answers.
        if (live) setMiddle(null);
      });
    return () => {
      live = false;
    };
  }, [wanted, fingerprint, sourceBounds, sourceLineIds]);
  return wanted ? middle : null;
}
