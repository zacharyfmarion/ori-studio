/**
 * Edit's Hold still pick (`implementation-plans/hold-still-face.md`, D3):
 * armed for the selected flat figure by the Held face row's Pick, the
 * figure's Hold still verb or the Hold still command, it takes the crease
 * pattern canvas's primary clicks ahead of the active tool. Pointing at a
 * face of the figure's paper rings it on the crease pattern and lights it on
 * the figure (`CpHeldFaceMarks`); a click holds that face still, as one undo
 * entry ("Hold face still", `holdFoldedFigureFaceAsEntry`, which keeps the
 * inside of the face, never the click), and turns the pick off once it has.
 * A click off the paper is ignored and keeps it armed, as upstream's
 * `MouseHandlerChangeStandardFace` ignores a press on no face; any other
 * refusal says why, and does not turn it off. Pressing Pick again turns it
 * off; so does anything that ends its figure's selection or folds it
 * (`installHeldFacePickLifetime`). No Esc: undo is the way back.
 *
 * The armed state is the store's (`oristudioCpHeldFacePick`); the face under
 * the pointer is this module's, published only when it changes, so the canvas
 * asks per move without re-rendering anything but the marks.
 *
 * The Held face row's reset (`releaseHeldFace`) says why it was refused in
 * the same words.
 *
 * React-free: the canvas's pointer handlers and the verbs' bindings call it.
 */
import type { TFunction } from 'i18next';
import { toast } from 'sonner';
import i18n from '../../i18n';
import type { OristudioCpFoldedFigureEntry } from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { OristudioCpHoldOutcome } from '../../store/workspaceStore/types';
import { heldFacePickHint } from '../folded/foldedFigureActions';
import { isFolded3dFigure } from '../folded/foldedFigureCapabilities';
import { refoldHeldByLayerOrderReason } from '../folded/foldedFigureLayerOrderState';
import {
  holdFoldedFigureFaceAsEntry,
  releaseFoldedFigureFaceAsEntry,
} from '../folded/foldedFigureVerbs';
import {
  layerOrderOffline,
  layerOrderReloadAction,
} from '../../layer-order/engine/layerOrderLoadFailure';
import { ensureCpSheetIndex, peekCpSheetIndex } from '../sheets/cpSheetIndex';
import { heldFaceAt, heldFaceScene, requestHeldFaceScene } from './heldFaceScenes';
import { heldFaceNoSheetReason, heldFaceRowOf } from './heldFaceRow';
import type { CpCanvasFacePick } from '../CreasePatternWebglCanvas';
import {
  heldFacePickHover,
  setHeldFacePickHover,
  subscribeHeldFacePickHover,
} from './heldFacePickHover';

/** The figure the pick is armed for, while it is. */
function armedFigure(): OristudioCpFoldedFigureEntry | null {
  const state = useWorkspaceStore.getState();
  const pick = state.oristudioCpHeldFacePick;
  if (!pick) return null;
  return state.oristudioCpFoldedFigures.find((figure) => figure.id === pick.figureId) ?? null;
}

/** Whether the pick is armed, for any figure. */
export function heldFacePickArmed(): boolean {
  return useWorkspaceStore.getState().oristudioCpHeldFacePick !== null;
}

/**
 * Arm the pick for figure `figureId`, or turn it off while it is armed for
 * that figure: Pick and Hold still are one toggle. Asks for the figure's faces
 * as it arms, so the first pointer move can find one.
 */
export function toggleHeldFacePick(figureId: string): void {
  const state = useWorkspaceStore.getState();
  if (state.oristudioCpHeldFacePick?.figureId === figureId) {
    disarmHeldFacePick();
    return;
  }
  const figure = state.oristudioCpFoldedFigures.find((candidate) => candidate.id === figureId);
  if (figure) requestHeldFaceScene(figure);
  state.armOristudioCpHeldFacePick(figureId);
}

/** Turn the pick off; the store forgets the face under the pointer with it. */
export function disarmHeldFacePick(): void {
  useWorkspaceStore.getState().disarmOristudioCpHeldFacePick();
}

/** The face of the armed figure's paper under `point` (crease-pattern coordinates), or null. */
function faceUnder(figure: OristudioCpFoldedFigureEntry, point: Point | null): number | null {
  const scene = point ? heldFaceScene(figure) : null;
  return point && scene ? heldFaceAt(scene, point) : null;
}

/**
 * The pointer is at `point` (crease-pattern coordinates; null off the
 * canvas): the face under it, while the pick is armed. Published only when it
 * changes, so this is safe on every pointer move.
 */
export function hoverHeldFacePickAt(point: Point | null): void {
  const figure = armedFigure();
  const face = figure ? faceUnder(figure, point) : null;
  setHeldFacePickHover(figure && face !== null ? { figureId: figure.id, face } : null);
}

/** Forget the face under the pointer: it left the canvas, or the pick is not armed. */
export function clearHeldFacePickHover(): void {
  setHeldFacePickHover(null);
}

/**
 * Whether a primary press at `point` is the pick's: it is armed, and the
 * press lands on its figure's paper (or its faces are not known yet, when the
 * kernel decides). What lets a reference image above the crease pattern hand
 * the press over, as it hands over a press on a crease
 * (`picking/surfacePressClaim.ts`).
 */
export function heldFacePickClaimsAt(point: Point | null): boolean {
  const figure = armedFigure();
  if (!figure || !point) return false;
  return heldFaceScene(figure) ? faceUnder(figure, point) !== null : true;
}

/** The figure a click's hold is in flight for: a second click waits for its outcome, so a double click holds once. */
let holding: string | null = null;

/**
 * A click at `point` (crease-pattern coordinates) while the pick is armed:
 * off its figure's paper it is ignored and the pick stays armed; on it, the
 * face under the click is held still, as one entry, and the pick turns off
 * once it is (or was already). With the figure's faces not known (an older
 * scene, a scene still coming), the click goes to the kernel, which finds
 * the face, or finds the click off the paper: ignored the same. Any other
 * refusal says why, and leaves the pick to its lifetime (a fold of its
 * figure that started ends it).
 */
export async function pickHeldFaceAt(point: Point | null): Promise<void> {
  const figure = armedFigure();
  if (!figure || !point || holding !== null) return;
  if (heldFaceScene(figure) && faceUnder(figure, point) === null) return;
  holding = figure.id;
  const errorBefore = useWorkspaceStore.getState().error;
  let outcome: OristudioCpHoldOutcome | undefined;
  try {
    outcome = await holdFoldedFigureFaceAsEntry(figure.id, { x: point.x, y: point.y }, i18n.t);
  } finally {
    holding = null;
  }
  if (outcome?.status === 'held' || outcome?.status === 'unchanged') {
    if (useWorkspaceStore.getState().oristudioCpHeldFacePick?.figureId === figure.id)
      disarmHeldFacePick();
    return;
  }
  // A Stop, a figure that moved on or a busy layer says nothing; nor a click off the paper.
  if (outcome?.status !== 'refused' || outcome.reason === 'off-paper') return;
  // A fault the store reported has said why already, as an error.
  const error = useWorkspaceStore.getState().error;
  if (error && error !== errorBefore) return;
  sayHoldRefused(outcome, i18n.t);
}

/** The pick, as Edit's canvas asks it. No other screen hands its canvas one, or a click there would hold a face of Edit's figure. */
export const heldFacePick: CpCanvasFacePick = {
  armed: heldFacePickArmed,
  claimsAt: heldFacePickClaimsAt,
  pickAt: (point) => void pickHeldFaceAt(point),
  hoverAt: hoverHeldFacePickAt,
  clearHover: clearHeldFacePickHover,
  hovering: () => heldFacePickHover() !== null,
  subscribeHovering: subscribeHeldFacePickHover,
};

/**
 * The Held face row's reset: figure `figureId`'s sheet holds the middle of
 * its paper again, as one entry (`releaseFoldedFigureFaceAsEntry`). A
 * refusal says why, as a pick's does.
 */
export async function releaseHeldFace(figureId: string, t: TFunction): Promise<void> {
  const errorBefore = useWorkspaceStore.getState().error;
  const outcome = await releaseFoldedFigureFaceAsEntry(figureId, t);
  if (outcome?.status !== 'refused') return;
  const error = useWorkspaceStore.getState().error;
  if (error && error !== errorBefore) return;
  sayHoldRefused(outcome, t);
}

/** Why no face was held still, plainly: what the figure is, or what became of it. A click off the paper says nothing. */
function sayHoldRefused(
  outcome: Extract<OristudioCpHoldOutcome, { status: 'refused' }>,
  t: TFunction
): void {
  switch (outcome.reason) {
    case 'off-paper':
      return;
    case 'order-not-kept':
      // Held by the new face, the order it shows would have no record, and its next fold would show another.
      toast.error(
        t(
          'panels:foldedFigureActions.holdStillOrderNotKept',
          'This model’s layer order couldn’t be kept with another face held still, so nothing changed.'
        )
      );
      return;
    case 'layer-order-lost':
      sayHoldLayerOrderLost(outcome.offline, t);
      return;
    case 'no-figure':
      toast.message(
        t(
          'panels:foldedFigureActions.holdStillGone',
          'That folded model is gone, so no face was held still.'
        )
      );
      return;
    case 'not-flat':
      toast.message(
        t(
          'panels:foldedFigureActions.holdStillNotFlat',
          'This folded model doesn’t fold flat now, so no face can be held still.'
        )
      );
      return;
    case 'not-ready':
      toast.message(
        t(
          'panels:foldedFigureActions.holdStillNotReady',
          'This folded model isn’t ready, so no face was held still.'
        )
      );
      return;
    case 'blocked':
      toast.message(refoldHeldByLayerOrderReason(t));
      return;
    case 'no-sheet':
      toast.message(heldFaceNoSheetReason(t));
      return;
    case 'not-drawn':
      toast.error(
        t(
          'panels:foldedFigureActions.holdStillNotDrawn',
          'The model couldn’t be folded holding that face still, so nothing changed.'
        )
      );
      return;
  }
}

/**
 * The layer order engine was not there to record the order a figure shows,
 * so nothing changed. `loadFailed`: the browser did not load it, which only
 * a reload retries (`layerOrderReloadAction`; offline, after reconnecting);
 * otherwise it stopped or did not start, said neutrally.
 */
function sayHoldLayerOrderLost(loadFailed: boolean, t: TFunction): void {
  if (!loadFailed) {
    toast.error(
      t(
        'panels:foldedFigureActions.holdStillLost',
        'Layer order stopped unexpectedly, so nothing changed.'
      )
    );
    return;
  }
  toast.error(
    layerOrderOffline()
      ? t(
          'panels:foldedFigureActions.holdStillLostLoadOffline',
          'Layer order couldn’t load while offline, so nothing changed. Reconnect, then reload Ori Studio to try again.'
        )
      : t(
          'panels:foldedFigureActions.holdStillLostLoadReload',
          'Layer order couldn’t load, so nothing changed. Reload Ori Studio to try again.'
        ),
    { action: layerOrderReloadAction(t) }
  );
}

/**
 * The Hold still command (`ChangeStandardFace`, upstream's Change standard
 * face): the same toggle as the figure's Hold still, for the selected flat
 * figure; with none, or one whose face cannot be picked now, it says why and
 * arms nothing.
 */
export async function holdStillSelectedFigure(t: TFunction): Promise<void> {
  const state = useWorkspaceStore.getState();
  const figure = state.oristudioCpFoldedFigures.find(
    (candidate) => candidate.id === state.oristudioCpActiveFoldedFigureId
  );
  const document = state.oristudioCpDocument?.document;
  if (!figure || !document || isFolded3dFigure(figure)) {
    toast.message(
      t(
        'panels:foldedFigureActions.holdStillNoFigure',
        'Select a flat folded model to pick the face that holds still'
      )
    );
    return;
  }
  if (state.oristudioCpHeldFacePick?.figureId === figure.id) {
    disarmHeldFacePick();
    return;
  }
  if (!peekCpSheetIndex(document)) await ensureCpSheetIndex(document);
  // Read again: the selection may have moved on while the sheets were found.
  const now = useWorkspaceStore.getState();
  const current = now.oristudioCpFoldedFigures.find(
    (candidate) => candidate.id === now.oristudioCpActiveFoldedFigureId
  );
  const currentDocument = now.oristudioCpDocument?.document;
  if (!current || current.id !== figure.id || !currentDocument) return;
  const row = heldFaceRowOf(
    currentDocument,
    peekCpSheetIndex(currentDocument),
    now.oristudioCpHeldSpots,
    current
  );
  if (row && !row.canPick) {
    toast.message(heldFacePickHint(row, current, t));
    return;
  }
  toggleHeldFacePick(current.id);
}
