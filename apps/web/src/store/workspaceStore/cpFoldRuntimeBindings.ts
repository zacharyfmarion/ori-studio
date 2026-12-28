import type { CpCaptureRuntime } from '../../diagram/capture/captureFolded';
import type { CpFoldRuntime, FoldWithOrderOutcome } from '../../lib/creaseExportFold';
import type {
  OristudioCpFoldWithOrderResult,
  OristudioCpFoldedFigureSnapshot,
} from '../../engine/oristudioCpTypes';
import {
  fold3dOristudioCpDocument,
  fold3dOristudioCpFigureAnother,
  fold3dWithOrderOristudioCpDocument,
  foldOristudioCpDocument,
  foldOristudioCpFigureAnother,
  foldOristudioCpFigureToCase,
  foldOristudioCpWithOrder,
  freeOristudioCpFoldedFigure,
  getOristudioCpFolded3dAuxLines,
  getOristudioCpFoldedFigurePaperScene,
  getOristudioCpFoldedFigureRenderSnapshot,
  getOristudioCpFoldedFigureSource,
  getOristudioCpStartingFaceAt,
  holdOristudioCpFoldSourceAt,
  setOristudioCpFoldedFigureModel,
} from './oristudioCpRuntime';

/** What a fold left the figure in, from the kernel's snapshot. */
function stateOf(snapshot: OristudioCpFoldedFigureSnapshot) {
  return {
    discoveredCases: snapshot.discovered_fold_cases,
    displayStyle: snapshot.display_style,
    outcome: snapshot.outcome,
    // Absent from figures that predate backwards navigation, where the
    // discovered count is the case shown (`foldedFigureCycling`).
    currentCase: snapshot.current_fold_case ?? snapshot.discovered_fold_cases,
    hasNext: snapshot.find_another_overlap_valid,
  };
}

/** A fold with a given order, in the runtime's terms: the new figure's state, or the refusal. */
function outcomeOf(result: OristudioCpFoldWithOrderResult): FoldWithOrderOutcome {
  return result.status === 'folded'
    ? { status: 'folded', handle: result.handle, ...stateOf(result.snapshot) }
    : { status: 'refused', refusal: result.refusal };
}

/**
 * The kernel's fold calls for the loaded crease pattern, every one bound to
 * `runId`: the fold-run registry's id, which is what a Stop aims at.
 *
 * `FOLD_RUN_NONE` for a fold nobody can see or point at (an export preview):
 * it runs to completion or fails, and — unbound rather than `BACKGROUND` — the
 * kernel skips its rollback snapshot, which it takes on every step of a bound
 * run. A fold the user started and may stop (a Diagram capture) passes its
 * registered run id and pays that cost.
 */
export function createCpFoldRuntime(runId: number): CpFoldRuntime {
  return {
    fold: async (startingFaceId, order, model, lineIds) => {
      const result = await foldOristudioCpDocument(startingFaceId, order, model, lineIds, runId);
      return { handle: result.handle, ...stateOf(result.snapshot) };
    },
    // The face a fold holds still, read on the loaded document's lines, as Edit's folds read it.
    startingFaceAt: (lineIds, spot) => getOristudioCpStartingFaceAt(lineIds, spot),
    holdSourceAt: (source, spot) => holdOristudioCpFoldSourceAt(source, spot),
    foldToCase: async (handle, objective) => {
      const result = await foldOristudioCpFigureToCase(handle, objective, 'Order5', runId);
      return stateOf(result.snapshot);
    },
    setModel: async (handle, model) =>
      stateOf(await setOristudioCpFoldedFigureModel(handle, model)),
    foldAnother: async (handle) => stateOf(await foldOristudioCpFigureAnother(handle, runId)),
    // The aux lines captured at the fold, as `paperScene` draws them.
    source: (handle) => getOristudioCpFoldedFigureSource(handle),
    foldWithOrder: async (source, relations, model) =>
      outcomeOf(await foldOristudioCpWithOrder(source, relations, model, runId)),
    // Render at the style the estimate reached, exactly as the canvas does.
    renderSnapshot: (handle, displayStyle) =>
      getOristudioCpFoldedFigureRenderSnapshot(handle, displayStyle, {
        display_mark: false,
        selected: false,
      }),
    paperScene: (handle) => getOristudioCpFoldedFigurePaperScene(handle),
    free: (handle) => freeOristudioCpFoldedFigure(handle),
  };
}

/**
 * The calls a Diagram capture makes, bound to its fold run: the flat ones
 * above and the 3D fold. `auxDocumentHandle` is the document whose aux lines
 * a 3D figure carries, or null when it has none to carry, which asks nothing.
 */
export function createCpCaptureRuntime(
  runId: number,
  auxDocumentHandle: number | null
): CpCaptureRuntime {
  return {
    ...createCpFoldRuntime(runId),
    // From the face the capture holds still (`heldStartingFace`), searched
    // for or in the order Fold sent with the creases.
    fold3d: (lineIds, model, startingFace) =>
      fold3dOristudioCpDocument(lineIds, startingFace, model, runId),
    fold3dWithOrder: (lineIds, order, model, startingFace) =>
      fold3dWithOrderOristudioCpDocument(lineIds, startingFace, order, model, runId),
    fold3dAnother: (handle) => fold3dOristudioCpFigureAnother(handle, runId),
    aux3d: async (handle) =>
      auxDocumentHandle === null ? null : getOristudioCpFolded3dAuxLines(handle, auxDocumentHandle),
  };
}

/** The same capture operations bound to an explicit, privately owned document. */
export function createBoundCpCaptureRuntime(
  client: import('../../engines/cpTaskSession').CpClient,
  documentHandle: number,
  runId: number
): CpCaptureRuntime {
  return {
    fold: async (face, order, model, lines) => {
      const result = await client.foldFigure(documentHandle, face, order, model, lines, runId);
      return { handle: result.handle, ...stateOf(result.snapshot) };
    },
    startingFaceAt: (lines, spot) => client.startingFaceAt(documentHandle, lines, spot),
    holdSourceAt: (source, spot) => client.foldSourceHeldAt(source, spot),
    foldToCase: async (handle, objective) =>
      stateOf((await client.foldFigureToCase(handle, objective, 'Order5', runId)).snapshot),
    setModel: async (handle, model) => stateOf(await client.setFoldedFigureModel(handle, model)),
    foldAnother: async (handle) => stateOf(await client.foldFigureAnother(handle, runId)),
    source: (handle) => client.foldedFigureSource(handle, documentHandle),
    foldWithOrder: async (source, relations, model) =>
      outcomeOf(await client.foldFigureWithOrder(source, relations, model, runId)),
    renderSnapshot: (handle, style) =>
      client.foldedFigureRenderSnapshot(handle, style, { display_mark: false, selected: false }),
    paperScene: (handle) => client.foldedFigurePaperScene(handle, documentHandle),
    free: (handle) => client.freeFoldedFigure(handle),
    fold3d: (lines, model, startingFace) =>
      client.fold3d(documentHandle, lines, startingFace, model, runId),
    fold3dWithOrder: (lines, order, model, startingFace) =>
      client.fold3dWithOrder(documentHandle, lines, startingFace, order, model, runId),
    fold3dAnother: (handle) => client.fold3dAnother(handle, runId),
    aux3d: (handle) => client.folded3dAuxLines(handle, documentHandle),
  };
}
