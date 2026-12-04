import { useEffect, useState, useSyncExternalStore } from 'react';
import type {
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedPaperScene,
  OristudioCpHeldFace,
} from '../../engine/oristudioCpTypes';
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
export function ownFaceDotAt(
  scene: OristudioCpFoldedPaperScene,
  figure: OristudioCpFoldedFigureEntry
): Point | null {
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
 * coordinates; null while it is not known. The middle of that face, never the
 * spot it is found by: a pick saves the middle of the face picked, but a
 * crease drawn later can run through it (the middle of a half-square triangle
 * lies on the square's other diagonal), and the fold then holds the face
 * beside it, which the dot must mark.
 *
 * - **Picked** and **Middle of the paper**: the middle of the face the kernel
 *   finds for the lines the figure folds as they are now (`starting_face_at`,
 *   with the sheet's spot or with none): the face a fold of them holds;
 * - **As saved**: inside the face it was folded from, from its `scene`.
 */
export function useHeldFaceDot(
  figure: OristudioCpFoldedFigureEntry,
  row: HeldFaceRow | null,
  scene: OristudioCpFoldedPaperScene | null
): Point | null {
  const found = useSheetHeldFace(
    figure,
    row?.held === 'picked' || row?.held === 'middle',
    row?.spot ?? null
  );
  switch (row?.held) {
    case 'picked':
    case 'middle':
      return found;
    case 'own-face':
      return scene ? ownFaceDotAt(scene, figure) : null;
    case undefined:
      return null;
  }
}

/**
 * The middle of a face the kernel found: inside its ring (`ringInterior`), or
 * the point it was found by when the ring names too few corners to have one.
 */
export function heldFaceMiddle(face: Pick<OristudioCpHeldFace, 'point' | 'ring'>): Point {
  const inside = face.ring.length >= 3 ? ringInterior(face.ring) : null;
  return inside ?? { x: face.point.x, y: face.point.y };
}

/**
 * The middle of the face a fold of figure `figure`'s lines holds by `spot`
 * (null: by the middle of the paper), while `wanted`: asked of the kernel
 * once per crease geometry and spot, not per document snapshot, which a
 * selection replaces; the last answer stands while the next is asked, so the
 * dot does not blink.
 */
function useSheetHeldFace(
  figure: OristudioCpFoldedFigureEntry,
  wanted: boolean,
  spot: Point | null
): Point | null {
  const fingerprint = useWorkspaceStore((state) => {
    const document = state.oristudioCpDocument?.document;
    return document ? creaseFingerprint(document) : null;
  });
  const { sourceBounds, sourceLineIds } = figure;
  const spotX = spot?.x ?? null;
  const spotY = spot?.y ?? null;
  const [middle, setMiddle] = useState<Point | null>(null);
  useEffect(() => {
    const document = useWorkspaceStore.getState().oristudioCpDocument?.document;
    if (!wanted || !document) return;
    let live = true;
    const asked = spotX === null || spotY === null ? null : { x: spotX, y: spotY };
    getOristudioCpStartingFaceAt(heldFaceLinesOf(document, { sourceBounds, sourceLineIds }), asked)
      .then((face) => {
        if (live) setMiddle(face ? heldFaceMiddle(face) : null);
      })
      .catch(() => {
        // No kernel to ask (a document being replaced): no dot until one answers.
        if (live) setMiddle(null);
      });
    return () => {
      live = false;
    };
  }, [wanted, fingerprint, sourceBounds, sourceLineIds, spotX, spotY]);
  return wanted ? middle : null;
}
