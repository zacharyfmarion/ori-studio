/**
 * A crease pattern held in a kernel by a handle of the caller's own, never
 * Edit's, and everything a capture of it asks: its sheets, its folds, and each
 * sheet's own faces. Captures bind to the handle the way the app's capture
 * sessions do (`createBoundCpCaptureRuntime`).
 */
import type { CpClient } from '../../engines/cpTaskSession';
import {
  decodeCpGeometryToSnapshot,
  type CpGeometryTransport,
} from '../../engine/oristudioCpGeometry';
import { NO_AUX_LINES_KEY, cpAuxLinesKey } from '../../cp-workspace/folded/foldedAuxSource';
import { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import type { FoldDocument } from '../../engine/types';
import { sheetArtifactsFromFold } from '../../cp-workspace/sheets/cpSheetArtifacts';
import type { CpSheetRegion } from '../../cp-workspace/sheets/cpSheetRegions';
import { resolveCpSegments } from '../../lib/creasePatternSegmentation';
import { FOLD_RUN_NONE } from '../../lib/foldCancellation';
import { createBoundCpCaptureRuntime } from '../../store/workspaceStore/cpFoldRuntimeBindings';
import type { CpCaptureRuntime, SheetPaper } from './captureFolded';

/** A crease pattern loaded into the kernel, as a capture sees it. */
export interface LoadedCpDocument {
  handle: number;
  document: OristudioCpDocumentSnapshot;
  sheets: CpSheetIndex;
  runtime: CpCaptureRuntime;
  /** The same calls bound to a fold run, by the id its kernel's Stop names. */
  runtimeFor: (runId: number) => CpCaptureRuntime;
  /** Lines of the document, by id, as a FOLD file's text. */
  exportLines: (lineIds: readonly number[]) => Promise<string>;
  /** A sheet's paper as `editPattern` builds it: the rims of the faces built for that sheet alone. */
  sheetPaper: SheetPaper;
  /** A sheet's own fold, by its place in the index, as `ensureCpSheetArtifacts` builds it. */
  sheetFold: (sheet: number) => Promise<FoldDocument>;
}

/**
 * The calls a Diagram capture makes, as `createCpCaptureRuntime` makes them:
 * the bound runtime's folds, but a figure's paper scene and source as they
 * were captured at its fold (no document handle), and a 3D figure's aux
 * lines asked for only when the document holds any (`auxHandle`).
 */
function captureRuntime(
  kernel: CpClient,
  handle: number,
  geometry: CpGeometryTransport,
  runId: number
): CpCaptureRuntime {
  const bound = createBoundCpCaptureRuntime(kernel, handle, runId);
  const auxHandle = cpAuxLinesKey(geometry) === NO_AUX_LINES_KEY ? null : handle;
  return {
    ...bound,
    paperScene: (figure) => kernel.foldedFigurePaperScene(figure),
    source: (figure) => kernel.foldedFigureSource(figure),
    aux3d: async (figure) =>
      auxHandle === null ? null : kernel.folded3dAuxLines(figure, auxHandle),
  };
}

/** The document a handle holds now, bound for captures; the caller frees the handle. */
export async function bindCpDocument(kernel: CpClient, handle: number): Promise<LoadedCpDocument> {
  // The snapshot as the store builds it (`fetchDocumentAndGeometry`).
  const geometry = await kernel.documentGeometry(handle);
  const document = decodeCpGeometryToSnapshot(geometry);
  const sheets = new CpSheetIndex(await kernel.sheetIndex(handle));
  const runtimeFor = (runId: number) => captureRuntime(kernel, handle, geometry, runId);
  const exportLines = (lineIds: readonly number[]) =>
    Promise.resolve(kernel.exportFoldLines(handle, [...lineIds]));
  const artifacts = async (sheet: number) =>
    sheetArtifactsFromFold(
      JSON.parse(await exportLines(sheets.lines(sheet))) as FoldDocument,
      sheet
    );
  return {
    handle,
    document,
    sheets,
    runtime: runtimeFor(FOLD_RUN_NONE),
    runtimeFor,
    exportLines,
    sheetPaper: async (sheet: CpSheetRegion) =>
      resolveCpSegments(await artifacts(sheet.id))[0]?.boundary ?? null,
    sheetFold: async (sheet) => (await artifacts(sheet)).fold,
  };
}

/** Load a document into the kernel and bind it: a handle of its own, for the caller to free. */
export async function loadCpDocument(
  kernel: CpClient,
  document: OristudioCpDocumentSnapshot
): Promise<LoadedCpDocument> {
  const handle = await kernel.loadDocument(document);
  try {
    return await bindCpDocument(kernel, handle);
  } catch (error) {
    // The caller never had the handle; what went wrong is what to say, even if the engine is gone.
    await Promise.resolve(kernel.freeDocument(handle)).catch(() => undefined);
    throw error;
  }
}
