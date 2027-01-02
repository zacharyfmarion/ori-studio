/**
 * The crease patterns the Diagram captures and poses its steps from
 * (`diagram/capture/patternSource.ts`), against the store. The one Diagram
 * module that reads Edit: what the rest of it needs of the open pattern, it
 * asks for here, or in a view, through `diagram/capture/useEditPattern.ts`.
 */
import { registerCanvasSessionEnder } from '../../cp-workspace/canvasObjects/canvasSessions';
import {
  foldedFigureHandleEpoch,
  releaseFoldedFigureHandle,
  retainFoldedFigureHandle,
} from '../../cp-workspace/folded/foldedFigureHandles';
import { cpAuxLinesKey, NO_AUX_LINES_KEY } from '../../cp-workspace/folded/foldedAuxSource';
import { NO_HELD_SPOTS } from '../../cp-workspace/held/heldSpots';
import {
  ensureCpSheetArtifacts,
  ensureCpSheetSimulationArtifacts,
  meshedSheetArtifacts,
  sheetArtifactsFromFold,
} from '../../cp-workspace/sheets/cpSheetArtifacts';
import { ensureCpSheetIndex, peekCpSheetIndex } from '../../cp-workspace/sheets/cpSheetIndex';
import type { CpSheetRegion } from '../../cp-workspace/sheets/cpSheetRegions';
import type { SheetPaper } from '../../diagram/capture/captureFolded';
import { figuresGivenOrder } from '../../diagram/capture/captureGivenOrder';
import { abandonOnEngineLoss, CaptureEngineLostError } from '../../diagram/capture/engineLoss';
import type { DiagramLinkContext } from '../../diagram/capture/linkStatus';
import {
  createPatternEngine,
  openOwnedPattern,
  rethrowLoss,
  type OwnedPatternSession,
  type PatternEngine,
} from '../../diagram/capture/ownedPatternSession';
import type { DiagramPattern } from '../../diagram/capture/patternSource';
import { SIMULATED_SAMPLES, simulatedPaperOf } from '../../diagram/capture/simulatedPoseCarry';
import { cpDocumentOf } from '../../diagram/document/cpDocumentAsset';
import { isCpDocumentAsset } from '../../diagram/document/diagramDocument';
import { SIMULATED_FOLD_EDGE_ANGLE } from '../../diagram/pictures/diagramPaperStyle';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import type { FoldArtifacts, FoldDocument } from '../../engine/types';
import { onEngineLost } from '../../engines/engineHost';
import { buildSegmentSimulationFold, resolveCpSegments } from '../../lib/creasePatternSegmentation';
import { DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS } from '../../lib/creasePatternViewport';
import { FOLD_RUN_NONE } from '../../lib/foldCancellation';
import type { PaperScene } from '../../lib/paper/paperScene';
import { createCpCaptureRuntime } from './cpFoldRuntimeBindings';
import { selectCpAuxLinesAreFacets } from './cpSimulationAuxLines';
import type { DiagramCaptureStore } from './diagramCapture';
import { withFoldInFlight, type FoldRunControls } from './foldRuns';
import { releaseSimulatorClient, retainSimulatorClient } from './simulatorRuntime';

/**
 * Edit's pattern as it stands; null with none open. Its document is the one
 * open now, for as long as this is held; its held spots, its figures' given
 * orders, its sheets' faces and its view are the store's when each is asked for.
 */
export function editPattern(store: DiagramCaptureStore): DiagramPattern | null {
  const cp = store.get().oristudioCpDocument;
  if (!cp) return null;
  const { document } = cp;
  const runtimeFor = (runId: number) =>
    // A 3D figure carries the document's aux lines; a document with none asks nothing.
    createCpCaptureRuntime(
      runId,
      cpAuxLinesKey(cp.geometry) === NO_AUX_LINES_KEY ? null : cp.handle
    );
  const simulationFold = (sheet: CpSheetRegion) => editSimulationFold(store, sheet);
  return {
    id: null,
    document,
    sheets: () => ensureCpSheetIndex(document),
    sheetsNow: () => peekCpSheetIndex(document),
    heldSpots: () => store.get().oristudioCpHeldSpots,
    givenOrder: () => figuresGivenOrder(document, store.get().oristudioCpFoldedFigures),
    sheetPaper: editSheetPaper(store),
    ...simulatedStillsFrom(simulationFold),
    simulationFold,
    runtime: () => runtimeFor(FOLD_RUN_NONE),
    runFold: (kind, work, options) =>
      abandonOnEngineLoss(
        withFoldInFlight(
          store,
          kind,
          (runId, stop, controls) => work(runtimeFor(runId), stop, controls, runId),
          options
        )
      ),
    whileAlive: abandonOnEngineLoss,
    handles: EDIT_FIGURE_HANDLES,
    layerOrderViewport: () => store.get().oristudioCpViewport,
    // Edit's to close.
    close: () => Promise.resolve(),
  };
}

/**
 * A step's own pattern, the diagram's asset `id`; null when the file has none
 * by that name, or one that does not read.
 */
export function stepPattern(
  store: DiagramCaptureStore,
  id: string,
  engine?: PatternEngine
): OwnedDiagramPattern | null {
  const asset = store.get().diagram?.assets[id];
  const document = isCpDocumentAsset(asset) ? cpDocumentOf(asset) : null;
  return document && ownedDiagramPattern(store, { id, document }, engine);
}

export interface OwnedDiagramPattern extends DiagramPattern {
  /** A fold the app's "Folding…" does not show, for a caller that shows it and stops it itself. */
  readonly fold: OwnedPatternSession['fold'];
}

/**
 * The pattern a step owns, or is about to, as the asset `id` keeps it. It is
 * folded on an engine of its own, which `close` ends, or on `engine`, which
 * outlives it (Refresh all's). Edit's document, engine and settings have no
 * part in it.
 */
export function ownedDiagramPattern(
  store: DiagramCaptureStore,
  { id, document }: { id: string; document: OristudioCpDocumentSnapshot },
  engine?: PatternEngine
): OwnedDiagramPattern {
  const on = engine ?? createPatternEngine();
  const session = openOwnedPattern(document, on);
  let index: CpSheetIndex | null = null;
  const meshedFold = async (sheet: CpSheetRegion) => {
    const pattern = await session.loaded();
    const lines = pattern.sheets.lines(sheet.id);
    const artifacts = sheetArtifactsFromFold(
      JSON.parse(await pattern.exportLines(lines)) as FoldDocument,
      sheet.id
    );
    return sheetSimulationFold(
      await meshedSheetArtifacts(document, lines, artifacts, false, pattern.exportLines)
    );
  };
  const simulationFold = (sheet: CpSheetRegion) => facesOrNone(meshedFold(sheet));
  // Built once a sheet, as Edit's faces are: every pose of a step asks for its paper.
  const papers = new Map<number, ReturnType<SheetPaper>>();
  const sheetPaper: SheetPaper = (sheet) => {
    const built = papers.get(sheet.id);
    if (built) return built;
    const paper = facesOrNone(session.loaded().then((pattern) => pattern.sheetPaper(sheet)));
    papers.set(sheet.id, paper);
    paper.catch(() => papers.delete(sheet.id));
    return paper;
  };
  return {
    id,
    document,
    sheets: async () => (index = (await session.loaded()).sheets),
    sheetsNow: () => index,
    heldSpots: () => NO_HELD_SPOTS,
    givenOrder: () => undefined,
    sheetPaper,
    ...simulatedStillsFrom(simulationFold),
    simulationFold,
    runtime: () => session.runtime(),
    fold: session.fold,
    runFold: (kind, work, options) =>
      withFoldInFlight(
        store,
        kind,
        (runId, stop) =>
          session.fold((runtime) => work(runtime, stop, ALWAYS_STOPPABLE, runId), stop),
        { ...options, stoppable: true, ownEngine: true }
      ),
    // Every call on the engine settles when it goes, so work on it does too.
    whileAlive: (work) => work.catch(rethrowLoss),
    handles: on.handles,
    layerOrderViewport: () => DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
    close: () => (engine ? session.close() : on.close()),
  };
}

/** A Stop closes the engine, which ends the run whatever it is doing. */
const ALWAYS_STOPPABLE: FoldRunControls = { stoppable: () => undefined };

/** A sheet whose faces cannot be built has none, as Edit's has (`ensureCpSheetArtifacts`); a lost engine is not that. */
async function facesOrNone<T>(faces: Promise<T>): Promise<T | null> {
  try {
    return await faces.catch(rethrowLoss);
  } catch (error) {
    if (error instanceof CaptureEngineLostError) throw error;
    console.warn('A step’s sheet faces failed.', error);
    return null;
  }
}

/** What a link to Edit's pattern is told against right now, waiting for nothing; its document null with none open. */
export function editLinkContextNow(
  store: Pick<DiagramCaptureStore, 'get'>
): DiagramLinkContext['cp'] {
  const document = store.get().oristudioCpDocument?.document ?? null;
  return {
    document,
    sheets: peekCpSheetIndex(document),
    heldSpots: store.get().oristudioCpHeldSpots,
  };
}

/** The same, once its sheets have been read: null only where they cannot be. */
export async function editLinkContext(
  store: Pick<DiagramCaptureStore, 'get'>
): Promise<DiagramLinkContext['cp']> {
  const { document, heldSpots } = editLinkContextNow(store);
  const sheets = await abandonOnEngineLoss(ensureCpSheetIndex(document)).catch(() => null);
  return { document, sheets, heldSpots };
}

/** Who counts the figures folded from Edit's pattern: the registry Edit's own are in, whichever pattern is open. */
export const EDIT_FIGURE_HANDLES: DiagramPattern['handles'] = {
  retain: retainFoldedFigureHandle,
  release: releaseFoldedFigureHandle,
  epoch: foldedFigureHandleEpoch,
};

/** What work on Edit's pattern hears from Edit. */
export interface EditPatternWatcher {
  /** An undo or redo is about to run. */
  historyMoved?: () => void;
  /** Another pattern, or none, took its place. */
  documentReplaced?: () => void;
  /** Its engine went, and every handle with it. */
  engineLost?: () => void;
}

/** Tell `watcher` what happens to Edit's pattern under it, until the call this returns. */
export function watchEditPattern(watcher: EditPatternWatcher): () => void {
  const unregister = registerCanvasSessionEnder((reason) =>
    reason === 'history' ? watcher.historyMoved?.() : watcher.documentReplaced?.()
  );
  const unlisten = onEngineLost(({ engine }) => {
    if (engine === 'oristudio-cp') watcher.engineLost?.();
  });
  return () => {
    unregister();
    unlisten();
  };
}

/**
 * The square a simulated picture is framed in, CSS px: a size, not a scale (it
 * carries no paper scale). Pose's captures use it too, so a step framed at 0%
 * headless and in Pose is one picture.
 */
export const SIMULATED_FRAME_PX = 512;

/**
 * The simulator's model of a sheet with nothing folded (D19), bound to its
 * pattern: pictures of the sheet flat and in the positions a step keeps, and
 * where its paper is in either. Of the sheet's own triangulated mesh, as an
 * inline simulation's is, by the simulator's worker, held only for the call.
 * Its pictures draw the folds as Pose draws them (`SIMULATED_FOLD_EDGE_ANGLE`).
 * Null when the sheet has no faces in that mesh.
 */
export function simulatedStillsFrom(
  simulationFold: DiagramPattern['simulationFold']
): Pick<DiagramPattern, 'simulateFlat' | 'simulateShape' | 'simulatePaper'> {
  const still = async <T>(
    sheet: CpSheetRegion,
    read: (client: ReturnType<typeof retainSimulatorClient>, fold: FoldDocument) => Promise<T>
  ): Promise<T | null> => {
    const fold = await simulationFold(sheet);
    if (!fold) return null;
    const client = retainSimulatorClient();
    try {
      return await read(client, fold);
    } finally {
      releaseSimulatorClient();
    }
  };
  const framed = {
    size: SIMULATED_FRAME_PX,
    markHidden: true,
    foldEdgeAngle: SIMULATED_FOLD_EDGE_ANGLE,
  };
  return {
    simulateFlat: (sheet, view, style) =>
      still<PaperScene | null>(sheet, (client, fold) =>
        client.flatScene(fold, { view, style, ...framed })
      ),
    simulateShape: (sheet, shape, view, style, foldedOrder) =>
      still<PaperScene | 'mismatch' | null>(sheet, (client, fold) =>
        client.shapeScene(fold, shape, { view, style, foldedOrder, ...framed })
      ),
    simulatePaper: (sheet, shape) =>
      still(sheet, async (client, fold) => {
        const positions = await client.shapeSamples(fold, shape, SIMULATED_SAMPLES);
        return positions === 'mismatch' ? positions : simulatedPaperOf(fold, positions);
      }),
  };
}

/**
 * A sheet's paper, from the faces built for it alone (`ensureCpSheetArtifacts`):
 * the rim of every face, so a hole the kernel left out is left out of the
 * paper a crease-pattern picture fills, as it was when the paper came from
 * the whole canvas's faces.
 */
function editSheetPaper(store: DiagramCaptureStore): SheetPaper {
  return async (sheet) => {
    const artifacts = await ensureCpSheetArtifacts(
      store.get().oristudioCpDocument?.document,
      sheet.id
    );
    return resolveCpSegments(artifacts)[0]?.boundary ?? null;
  };
}

/**
 * The model the simulator folds for a sheet, as an inline simulation builds
 * it: the sheet's own mesh (`ensureCpSheetSimulationArtifacts`), what a 0%
 * picture is drawn from and what Pose's live simulator loads (D19), so the
 * two are one model. Null when the mesh cannot be built or has no faces.
 */
async function editSimulationFold(
  store: DiagramCaptureStore,
  sheet: CpSheetRegion
): Promise<FoldDocument | null> {
  const artifacts = await ensureCpSheetSimulationArtifacts(
    store.get().oristudioCpDocument?.document,
    sheet.id,
    selectCpAuxLinesAreFacets(store.get())
  );
  return sheetSimulationFold(artifacts);
}

/** A sheet's simulation mesh as the simulator loads it; null for none, or one with no faces. */
function sheetSimulationFold(artifacts: FoldArtifacts | null): FoldDocument | null {
  const [segment] = resolveCpSegments(artifacts);
  if (!artifacts || !segment) return null;
  const fold = buildSegmentSimulationFold(artifacts, segment);
  return (fold.faces_vertices?.length ?? 0) === 0 ? null : fold;
}
