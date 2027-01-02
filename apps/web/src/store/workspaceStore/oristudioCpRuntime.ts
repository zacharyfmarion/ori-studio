import { extraVertexCleanupLineIds } from '../../lib/cpGraphCleanup';
import { connectEngine, isEngineConnected } from '../../engines/engineHost';
import { loadCpFile, titleFromFilename } from '../../engine/loadCpFile';
import { FOLD_RUN_NONE } from '../../lib/foldCancellation';
import type { Remote } from 'comlink';
import type { FlatText } from '../../cp-workspace/annotations/annotation';
import type {
  OristudioCpCommandPayload,
  OristudioCpCommandPreview,
  OristudioCpCommandResult,
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
  OristudioCpDocumentSummary,
  OristudioCpEstimationOrder,
  OristudioCpFold3dFoldResult,
  OristudioCpFold3dGivenOrder,
  OristudioCpFold3dStepResult,
  OristudioCpFoldedFigureBatchResult,
  OristudioCpFoldedFigureModel,
  OristudioCpFoldedFigureRenderOptions,
  OristudioCpFoldedFigureResult,
  OristudioCpFolded3dAuxLines,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldedRenderSnapshot,
  OristudioCpFoldedFigureSnapshot,
  OristudioCpFoldSource,
  OristudioCpFoldWithOrderResult,
  OristudioCpHeldFace,
  OristudioCpHeldSource,
  OristudioCpLineSegment,
  OristudioCpModel,
  OristudioCpOperationDescriptor,
  OristudioCpSelectedLines,
  OristudioCpSelectionCommandResult,
} from '../../engine/oristudioCpTypes';
import type { WasmErrorEnvelope } from '../../engine/types';
import type { Point } from '../../lib/geometry';
import type { CpGeometryTransport } from '../../engine/oristudioCpGeometry';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import {
  createCpDocumentBinding,
  fetchDocumentAndGeometry,
  NO_CP_DOCUMENT,
  oristudioCpError,
} from '../../cp-editor/cpDocumentBinding';
import type { ImportedCreasePatternFormat } from '../../lib/creasePatternImport';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import {
  createStarterBorderSegments,
  createStarterOristudioCpDocument,
} from '../../lib/oristudioCpStarterDocument';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorker';
import type { SendToEditCircle } from '../../designKinds/types';

export type OristudioCpClient = Remote<OristudioCpWorkerApi>;

export { oristudioCpError };

let shownDocument: () => OristudioCpDocumentState | null = () => null;

/** Install how to read the document Edit shows. Called once, from the store slice. */
export function setOristudioCpShownDocument(shown: () => OristudioCpDocumentState | null): void {
  shownDocument = shown;
}

/**
 * Edit's one open document. Most of this module is a call on it, by the name
 * the rest of the app knows; `cp-editor/cpDocumentBinding.ts` says what each does.
 */
const editDocument = createCpDocumentBinding({
  // Worker + comlink client are owned by `engines/engineHost`.
  client: getOristudioCpClient,
  isConnected: () => isEngineConnected('oristudio-cp'),
  shown: () => shownDocument(),
});

export function isCurrentOristudioCpDocumentState(state: OristudioCpDocumentState): boolean {
  return editDocument.isCurrent(state);
}

/**
 * `session::FOLD_CANCELLED_CODE`. Every fold error path in the kernel converts a
 * cancel to this code, and `EngineError` crosses both bridges verbatim, so it is
 * the same string on web and on desktop.
 */
const FOLD_CANCELLED = 'fold_cancelled';

/**
 * Whether a rejected fold was stopped by the user rather than failing.
 *
 * The mirror of `isOptimizerCancellation`, and the one place that spells the
 * code — every catch on the fold path asks this rather than matching the string
 * itself, so a stop cannot become an error toast in whichever branch forgot.
 */
export function isFoldCancellation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === FOLD_CANCELLED
  );
}

/** What a fold rejects with when its Stop ended its engine, so it reads as the kernel's own cancel does. */
export function foldCancelledError(): WasmErrorEnvelope {
  return { code: FOLD_CANCELLED, message: 'fold cancelled' };
}

export async function getOristudioCpClient(): Promise<OristudioCpClient> {
  return connectEngine('oristudio-cp');
}

export async function getOristudioCpOperationDescriptors(): Promise<
  OristudioCpOperationDescriptor[]
> {
  return editDocument.operationDescriptors();
}

/** Which document is open, and its handle. */
export interface OpenOristudioCpDocument {
  handle: number;
  loadSerial: number;
}

function openOristudioCpDocument(): OpenOristudioCpDocument | null {
  const { handle, loadSerial } = editDocument;
  return handle === null ? null : { handle, loadSerial };
}

/** The open document in the engine as it is now, opened there again after a crash. */
export async function reopenOristudioCpDocument(): Promise<OpenOristudioCpDocument | null> {
  await editDocument.engineWithDocument();
  return openOristudioCpDocument();
}

/** Open the document the store shows again, in place of one that was opened and is no use. */
export async function returnToShownOristudioCpDocument(): Promise<OpenOristudioCpDocument | null> {
  await editDocument.returnToShown();
  return openOristudioCpDocument();
}

export async function releaseOristudioCpDocument(): Promise<void> {
  return editDocument.release();
}

export async function loadOristudioCpDocumentFromText(
  text: string,
  source: {
    format: ImportedCreasePatternFormat;
    filename: string;
    path?: string | null;
    title?: string;
    acceptUnknownVersion?: boolean;
  }
): Promise<OristudioCpDocumentState> {
  return editDocument.load(
    (api) =>
      loadCpFile(api, source.format, text, {
        title: source.title ?? titleFromFilename(source.filename),
        acceptUnknownVersion: source.acceptUnknownVersion,
      }),
    { format: source.format, filename: source.filename, path: source.path ?? null }
  );
}

export async function createBlankOristudioCpDocument(
  title = 'Untitled CP',
  filename = 'Untitled.cp'
): Promise<OristudioCpDocumentState> {
  return editDocument.load((api) => api.loadDocument(createStarterOristudioCpDocument(title)), {
    format: 'cp',
    filename,
    path: null,
  });
}

/**
 * Open a share payload as the active document.
 *
 * Deliberately the same shape as {@link createBlankOristudioCpDocument} — take a
 * handle, build the document state, install it, free it on failure — because
 * from Edit's point of view opening a link and seeding a blank canvas are the
 * same act, and the two must not drift.
 *
 * The kernel validates the payload: a truncated or corrupt link, or one from a
 * newer Ori Studio, throws a typed error carrying `share_link_invalid` or
 * `share_link_too_new` rather than producing a partial document.
 */
export async function openSharedCpPayload(
  payload: string,
  filename = 'Shared.cp'
): Promise<OristudioCpDocumentState> {
  // The payload carries its own title when the sharer had one, so nothing is
  // invented here.
  return editDocument.load((api) => api.loadShareLink(payload), {
    format: 'cp',
    filename,
    path: null,
  });
}

export async function fetchOristudioCpSheetIndex(): Promise<CpSheetIndex | null> {
  return editDocument.sheetIndex();
}

export async function refreshOristudioCpDocument(
  lastCommandResult: OristudioCpCommandResult | null = null
): Promise<OristudioCpDocumentState | null> {
  return editDocument.refresh(lastCommandResult);
}

export async function restoreOristudioCpDocument(
  document: OristudioCpDocumentSnapshot,
  source: OristudioCpDocumentState['source'],
  lastCommandResult: OristudioCpCommandResult | null = null
): Promise<OristudioCpDocumentState> {
  return editDocument.load((api) => api.loadDocument(document), source, lastCommandResult);
}

export async function restoreOristudioCpDocumentInPlace(
  document: OristudioCpDocumentSnapshot,
  source?: OristudioCpDocumentState['source'],
  lastCommandResult: OristudioCpCommandResult | null = null
): Promise<OristudioCpDocumentState> {
  return editDocument.restoreDocument(document, source, lastCommandResult);
}

export async function restoreOristudioCpGeometryInPlace(
  geometry: CpGeometryTransport,
  source?: OristudioCpDocumentState['source'],
  lastCommandResult: OristudioCpCommandResult | null = null
): Promise<OristudioCpDocumentState> {
  return editDocument.restoreGeometry(geometry, source, lastCommandResult);
}

export async function executeOristudioCpCommand(
  operationId: OristudioCpOperationId,
  payload: OristudioCpCommandPayload = {}
): Promise<OristudioCpDocumentState> {
  return editDocument.execute(operationId, payload);
}

export async function runOristudioCpCheckCommand(
  operationId: OristudioCpOperationId,
  payload: OristudioCpCommandPayload = {}
): Promise<OristudioCpCommandResult> {
  return editDocument.runCheck(operationId, payload);
}

export async function previewOristudioCpCommand(
  operationId: OristudioCpOperationId,
  payload: OristudioCpCommandPayload = {}
): Promise<OristudioCpCommandPreview> {
  return editDocument.preview(operationId, payload);
}

export async function executeOristudioCpSelectionCommand(
  operationId: OristudioCpOperationId,
  payload: OristudioCpCommandPayload = {}
): Promise<OristudioCpSelectionCommandResult> {
  return editDocument.executeSelection(operationId, payload);
}

export async function setOristudioCpSelectedLines(
  lines: OristudioCpSelectedLines
): Promise<OristudioCpSelectedLines> {
  return editDocument.setSelectedLines(lines);
}

export async function insertOristudioCpLineSegments(
  segments: OristudioCpLineSegment[]
): Promise<OristudioCpDocumentState> {
  return editDocument.insertLineSegments(segments);
}

export async function deselectAllOristudioCp(): Promise<OristudioCpSelectedLines | null> {
  return editDocument.deselectAll();
}

/** An axis-aligned box in crease-pattern model (Oriedita 400-space) coordinates. */
export interface OristudioCpModelBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Where the last {@link importAddOristudioCpDocumentFromText} put its import. */
export interface OristudioCpImportAddPlacement {
  /**
   * Bounding box of the merged-in geometry, in the *merged document's*
   * coordinates. Null when the import carried no line segments.
   */
  bounds: OristudioCpModelBox | null;
  /**
   * True when the target held no geometry of its own and the import was centred
   * on the origin instead of gapped beside it — see the note on
   * {@link importAddOristudioCpDocumentFromText}.
   */
  centered: boolean;
  /**
   * How many of the merged document's lines were there before the import:
   * the import's lines are the ones after them, line ids `addedFrom + 1` on.
   * Zero when the target was blank, whose starter border the import replaced.
   */
  addedFrom: number;
}

let lastImportAddPlacement: OristudioCpImportAddPlacement | null = null;

/**
 * Where the most recent import (add) landed.
 *
 * Read straight after awaiting the merge. It exists because only the merge
 * knows where the import ended up — the kernel computes the shift itself, and
 * the centring path below moves everything again afterwards — while the caller
 * is the one that needs the box: CP detection anchors the rectified source
 * image and the check-suppression region to the *added* paper square, not to
 * the document's.
 */
export function lastOristudioCpImportAddPlacement(): OristudioCpImportAddPlacement | null {
  return lastImportAddPlacement;
}

/**
 * Oriedita import (add): parse `text` into a throwaway document, merge it into
 * the currently loaded crease pattern (shifted beside the existing pattern and
 * divided against it), then release the throwaway document. Mirrors Oriedita's
 * `ImportAddAction` → `setSave_for_reading_tuika` flow.
 *
 * **One deliberate departure from Oriedita, web-side only.** `import_add`
 * places by `max_x(existing) + 100 - min_x(added)`, and on a document with no
 * geometry those extents are `0.0` — so an import into a blank canvas lands in
 * the lower-right quadrant rather than on the paper, which is exactly the
 * "opened the app, imported a crease pattern" case. When the target holds
 * nothing of its own this drops that placement: it clears the untouched starter
 * border first (so the merge is a pure append with nothing to divide against,
 * and the import's own paper edge becomes the paper edge), then recentres the
 * result on the origin.
 *
 * The kernel is untouched and stays bit-identical to Oriedita —
 * `import_add_into_empty_pattern_gaps_by_one_hundred` still describes what the
 * kernel does. "Nothing of its own" is a tight test: zero line segments, or
 * exactly the four starter border segments at their original coordinates and
 * colour, and in both cases no circles, points, auxiliary lines or texts. One
 * crease drawn, one circle placed, or a resized sheet and Oriedita's placement
 * is used unchanged.
 */
export async function importAddOristudioCpDocumentFromText(
  text: string,
  source: {
    format: ImportedCreasePatternFormat;
    filename: string;
    acceptUnknownVersion?: boolean;
    /**
     * Packing circles to bring along, in `text`'s own coordinate space with
     * `circleSourceBounds` describing that space. Placed on the *imported*
     * document, so the merge's shift carries them with the creases they
     * annotate rather than leaving them behind at the origin.
     */
    circles?: readonly SendToEditCircle[];
    circleSourceBounds?: readonly [number, number, number, number];
    /**
     * Run the extra-vertex sweep over the added creases, and only them, before
     * returning — so it lands in the same history entry as the add.
     */
    mergeExtraVertices?: boolean;
    /**
     * Recolour the added creases that arrived unassigned as auxiliary lines,
     * after the sweep and in the same history entry.
     */
    unassignedAsAuxiliary?: boolean;
  }
): Promise<OristudioCpDocumentState> {
  if (editDocument.handle === null) throw new Error(NO_CP_DOCUMENT);
  editDocument.countChange();
  const targetHandle = (await reopenOristudioCpDocument())?.handle;
  if (targetHandle === undefined) throw new Error(NO_CP_DOCUMENT);
  const api = await getOristudioCpClient();
  lastImportAddPlacement = null;

  const target = await readImportAddTarget(api, targetHandle);
  const importedHandle = await loadCpFile(api, source.format, text, {
    title: titleFromFilename(source.filename),
    acceptUnknownVersion: source.acceptUnknownVersion,
  });

  try {
    if (source.circles?.length && source.circleSourceBounds) {
      await api.placeCircles(importedHandle, source.circleSourceBounds, source.circles);
    }
    if (target.blank) {
      editDocument.countChange();
      await api.restoreDocument(targetHandle, clearedCreasePattern(target.blank));
    }
    try {
      editDocument.countChange();
      await api.importAdd(targetHandle, importedHandle);
    } catch (error) {
      // Put the sheet back. Clearing it is justified only by the merge that
      // replaces it, and a merge that threw leaves the user staring at a canvas
      // with no paper on it and no idea why.
      if (target.blank) {
        editDocument.countChange();
        await api.restoreDocument(targetHandle, target.blank).catch(() => undefined);
      }
      throw error;
    }
  } finally {
    await api.freeDocument(importedHandle).catch(() => undefined);
  }

  const merged = await editDocument.refreshAfterChange(api, null);

  if (!target.blank) {
    // The kernel appends the import and only divides added-against-existing, and
    // the 100-unit gap guarantees no added/existing pair intersects — so the
    // merged-in lines are exactly the ones past the pre-merge count.
    lastImportAddPlacement = {
      bounds: lineSegmentBounds(
        merged.document.crease_pattern.line_segments.slice(target.segmentCount)
      ),
      centered: false,
      addedFrom: target.segmentCount,
    };
    return finishAddedLines(api, targetHandle, merged, target.segmentCount, source);
  }

  // The target was cleared first, so every line in the merged document came
  // from the import and centring it is a translation of the whole model.
  const bounds = lineSegmentBounds(merged.document.crease_pattern.line_segments);
  if (!bounds) {
    lastImportAddPlacement = { bounds: null, centered: true, addedFrom: 0 };
    return merged;
  }
  const dx = -(bounds.minX + bounds.maxX) / 2;
  const dy = -(bounds.minY + bounds.maxY) / 2;
  const centered = await restoreOristudioCpDocumentInPlace(
    translateCreasePattern(merged.document, dx, dy),
    merged.source,
    null
  );
  lastImportAddPlacement = {
    bounds: {
      minX: bounds.minX + dx,
      minY: bounds.minY + dy,
      maxX: bounds.maxX + dx,
      maxY: bounds.maxY + dy,
    },
    centered: true,
    addedFrom: 0,
  };
  return finishAddedLines(api, targetHandle, centered, 0, source);
}

/**
 * What an import (add) does to the creases it appended — the ones past
 * `existingCount`, which is every crease when the target was blank — and to
 * none of the creases that were already there. Both steps run inside the add's
 * own history entry.
 *
 * The sweep goes first: two unassigned collinear pieces still merge as one
 * unassigned crease, and would not once recoloured, because the cleanup keeps
 * auxiliary lines out of the sweep. The sweep keeps the added creases past
 * `existingCount` — it removes only among them and appends what it merges —
 * so the same range names them for the recolour.
 */
async function finishAddedLines(
  api: OristudioCpClient,
  targetHandle: number,
  placed: OristudioCpDocumentState,
  existingCount: number,
  wanted: { mergeExtraVertices?: boolean; unassignedAsAuxiliary?: boolean }
): Promise<OristudioCpDocumentState> {
  let state = placed;
  if (wanted.mergeExtraVertices) {
    const lineIds = extraVertexCleanupLineIds(
      state.document.crease_pattern.line_segments,
      addedLineIds(state, existingCount)
    );
    if (lineIds.length > 0) {
      state = await runOnAddedLines(api, targetHandle, 'DeleteExtraVerticesAmong', {
        line_ids: lineIds,
      });
    }
  }
  if (wanted.unassignedAsAuxiliary) {
    const segments = state.document.crease_pattern.line_segments;
    const lineIds = addedLineIds(state, existingCount).filter(
      (id) => segments[id - 1]?.color === 'None'
    );
    if (lineIds.length > 0) {
      state = await runOnAddedLines(api, targetHandle, 'CreaseSetLineColor', {
        line_ids: lineIds,
        line_color: 'Cyan3',
      });
    }
  }
  return state;
}

/** One-based ids of the creases past `existingCount`, like every `line_ids` payload. */
function addedLineIds(state: OristudioCpDocumentState, existingCount: number): number[] {
  const total = state.document.crease_pattern.line_segments.length;
  if (total <= existingCount) return [];
  return Array.from({ length: total - existingCount }, (_, i) => existingCount + i + 1);
}

async function runOnAddedLines(
  api: OristudioCpClient,
  targetHandle: number,
  operationId: OristudioCpOperationId,
  payload: OristudioCpCommandPayload
): Promise<OristudioCpDocumentState> {
  editDocument.countChange();
  const result = await api.executeCommand(targetHandle, operationId, payload);
  return editDocument.refreshAfterChange(api, result);
}

interface ImportAddTarget {
  /** Line-segment count before the merge — the index the import starts at. */
  segmentCount: number;
  /**
   * The target snapshot when it holds no geometry of its own (so the merge can
   * clear it and centre the import), else null.
   */
  blank: OristudioCpDocumentSnapshot | null;
}

/**
 * Asks the cheap summary first: anything with more than the starter's four
 * segments, or with a circle / loose point / auxiliary line / text, is the
 * user's work and is answered without decoding a document at all.
 */
async function readImportAddTarget(
  api: OristudioCpClient,
  targetHandle: number
): Promise<ImportAddTarget> {
  const summary = await api.summary(targetHandle);
  if (
    summary.line_segments > STARTER_BORDER_SEGMENT_COUNT ||
    summary.circles > 0 ||
    summary.points > 0 ||
    summary.aux_line_segments > 0 ||
    summary.texts > 0
  ) {
    return { segmentCount: summary.line_segments, blank: null };
  }
  const { document } = await fetchDocumentAndGeometry(api, targetHandle);
  return {
    segmentCount: document.crease_pattern.line_segments.length,
    blank: creasePatternHoldsNothingOfItsOwn(document) ? document : null,
  };
}

const STARTER_BORDER_SEGMENT_COUNT = 4;

function clearedCreasePattern(document: OristudioCpDocumentSnapshot): OristudioCpDocumentSnapshot {
  return {
    ...document,
    crease_pattern: { ...document.crease_pattern, line_segments: [] },
  };
}

/**
 * Whether this document is a blank canvas: empty, or nothing but the untouched
 * starter border square. Endpoint pairs are compared unordered and the segments
 * in any order, because nothing promises the kernel round-trips either.
 */
export function creasePatternHoldsNothingOfItsOwn(document: OristudioCpDocumentSnapshot): boolean {
  const model = document.crease_pattern;
  if (
    model.circles.length > 0 ||
    model.points.length > 0 ||
    model.aux_line_segments.length > 0 ||
    model.texts.length > 0
  ) {
    return false;
  }
  if (model.line_segments.length === 0) return true;
  if (model.line_segments.length !== STARTER_BORDER_SEGMENT_COUNT) return false;
  const starter = createStarterBorderSegments().map(segmentKey);
  const present = model.line_segments.map(segmentKey);
  return starter.every((key) => present.includes(key));
}

function segmentKey(segment: OristudioCpLineSegment): string {
  const a = `${segment.a.x},${segment.a.y}`;
  const b = `${segment.b.x},${segment.b.y}`;
  const [first, second] = a <= b ? [a, b] : [b, a];
  return `${segment.color}|${first}|${second}`;
}

/**
 * Translate every placed element of a crease pattern. Used only on the centring
 * path above, where the whole model came from one import, so this deliberately
 * moves the model rather than a subset — the grid is a coordinate frame, not
 * content, and is left where it is.
 */
function translateCreasePattern(
  document: OristudioCpDocumentSnapshot,
  dx: number,
  dy: number
): OristudioCpDocumentSnapshot {
  const model = document.crease_pattern;
  return {
    ...document,
    crease_pattern: {
      ...model,
      line_segments: model.line_segments.map((segment) => ({
        ...segment,
        a: { x: segment.a.x + dx, y: segment.a.y + dy },
        b: { x: segment.b.x + dx, y: segment.b.y + dy },
      })),
      aux_line_segments: model.aux_line_segments.map((segment) => ({
        ...segment,
        a: { x: segment.a.x + dx, y: segment.a.y + dy },
        b: { x: segment.b.x + dx, y: segment.b.y + dy },
      })),
      circles: model.circles.map((circle) => ({
        ...circle,
        x: circle.x + dx,
        y: circle.y + dy,
      })),
      points: model.points.map((point) => ({ x: point.x + dx, y: point.y + dy })),
    },
  };
}

function lineSegmentBounds(
  segments: readonly OristudioCpLineSegment[]
): OristudioCpModelBox | null {
  if (segments.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const segment of segments) {
    for (const point of [segment.a, segment.b]) {
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

export async function replaceOristudioCpLineSegments(
  lineIds: number[],
  segments: OristudioCpLineSegment[]
): Promise<OristudioCpDocumentState> {
  return editDocument.replaceLineSegments(lineIds, segments);
}

/**
 * Every wrapper below that runs a layer-ordering search takes a `runId` — the id
 * a Stop would name (see `lib/foldCancellation.ts`). It defaults to
 * {@link FOLD_RUN_NONE}, which is inert in the kernel and is what an
 * unattributed call has always meant. The duplicate wrappers take none: they
 * copy a figure rather than fold one.
 */
export async function foldOristudioCpDocument(
  startingFaceId = 1,
  order: OristudioCpEstimationOrder = 'Order5',
  model?: OristudioCpFoldedFigureModel,
  selectedLineIds: number[] = [],
  runId: number = FOLD_RUN_NONE
): Promise<OristudioCpFoldedFigureResult> {
  return editDocument.ask((api, handle) =>
    api.foldFigure(handle, startingFaceId, order, model, selectedLineIds, runId)
  );
}

export async function getOristudioCpFoldedFigureSnapshot(
  foldedFigureHandle: number
): Promise<OristudioCpFoldedFigureSnapshot> {
  const api = await getOristudioCpClient();
  return api.foldedFigureSnapshot(foldedFigureHandle);
}

export async function getOristudioCpFoldedFigureRenderSnapshot(
  foldedFigureHandle: number,
  displayStyle?: OristudioCpFoldedFigureSnapshot['display_style'],
  options?: OristudioCpFoldedFigureRenderOptions
): Promise<OristudioCpFoldedRenderSnapshot | null> {
  const api = await getOristudioCpClient();
  return api.foldedFigureRenderSnapshot(foldedFigureHandle, displayStyle, options);
}

/**
 * The flat figure's paper scene for its current model — the export painter's
 * input (`folded_figure_paper_scene`). `null` when the fold has nothing to
 * draw, like the render snapshot. Its aux lines are `documentHandle`'s as they
 * stand now — an aux line needs no refold to show — or, without one, the ones
 * the document held at the fold.
 */
export async function getOristudioCpFoldedFigurePaperScene(
  foldedFigureHandle: number,
  documentHandle?: number | null
): Promise<OristudioCpFoldedPaperScene | null> {
  const api = await getOristudioCpClient();
  return api.foldedFigurePaperScene(foldedFigureHandle, documentHandle);
}

/**
 * The document's aux lines as they stand now, carried onto a 3D figure
 * (`folded_figure_3d_aux_lines`).
 */
export async function getOristudioCpFolded3dAuxLines(
  foldedFigureHandle: number,
  documentHandle: number
): Promise<OristudioCpFolded3dAuxLines> {
  const api = await getOristudioCpClient();
  return api.folded3dAuxLines(foldedFigureHandle, documentHandle);
}

export async function setOristudioCpFoldedFigureModel(
  foldedFigureHandle: number,
  model: OristudioCpFoldedFigureModel
): Promise<OristudioCpFoldedFigureSnapshot> {
  const api = await getOristudioCpClient();
  return api.setFoldedFigureModel(foldedFigureHandle, model);
}

export async function duplicateOristudioCpFoldedFigure(
  foldedFigureHandle: number
): Promise<OristudioCpFoldedFigureResult> {
  const api = await getOristudioCpClient();
  return api.duplicateFoldedFigure(foldedFigureHandle);
}

export async function foldOristudioCpFigureAnother(
  foldedFigureHandle: number,
  runId: number = FOLD_RUN_NONE
): Promise<OristudioCpFoldedFigureSnapshot> {
  const api = await getOristudioCpClient();
  return api.foldFigureAnother(foldedFigureHandle, runId);
}

export async function foldOristudioCpFigureToCase(
  foldedFigureHandle: number,
  objective: number,
  initialOrder: OristudioCpEstimationOrder = 'Order5',
  runId: number = FOLD_RUN_NONE
): Promise<OristudioCpFoldedFigureBatchResult> {
  const api = await getOristudioCpClient();
  return api.foldFigureToCase(foldedFigureHandle, objective, initialOrder, runId);
}

/**
 * What a flat figure was folded from, for the Layer order dialog
 * (`folded_figure_source`): its creases, starting face, aux lines and face
 * digest. The aux lines are `documentHandle`'s as they stand now, or, without
 * one, the ones captured at the fold, as for the paper scene.
 */
export async function getOristudioCpFoldedFigureSource(
  foldedFigureHandle: number,
  documentHandle?: number | null
): Promise<OristudioCpFoldSource> {
  const api = await getOristudioCpClient();
  return api.foldedFigureSource(foldedFigureHandle, documentHandle);
}

/**
 * What folding these lines of the loaded crease pattern would fold, as a
 * source, before any figure exists (`fold_source_of_selection`). It builds the
 * fold graph and does not fold.
 */
export async function getOristudioCpSelectionFoldSource(
  selectedLineIds: number[],
  startingFaceId = 1
): Promise<OristudioCpFoldSource> {
  return editDocument.ask((api, handle) =>
    api.foldSourceOfSelection(handle, selectedLineIds, startingFaceId)
  );
}

/**
 * Which face folding these lines of the loaded crease pattern holds still
 * (`starting_face_at`): the face under `spot`, in crease-pattern coordinates,
 * or under the middle of the paper being folded when there is none or it is
 * not on that paper. The lines are read as the flat fold reads them, so
 * `starting_face_id` is the face to fold from. Null when they trace no
 * faces. It builds the fold graph and does not fold.
 */
export async function getOristudioCpStartingFaceAt(
  selectedLineIds: number[],
  spot?: Point | null
): Promise<OristudioCpHeldFace | null> {
  return editDocument.ask((api, handle) => api.startingFaceAt(handle, selectedLineIds, spot));
}

/**
 * `source` held still by the face under `spot` instead of its own starting
 * face (`fold_source_held_at`): the same creases from that face, with their
 * digest (which hashes the starting face, so a source is never re-held by
 * editing `starting_face_id`), and whether the face lies across the paper
 * from the old one. Rejects with `fold_source_digest_mismatch` for a source
 * whose digest is not its creases'. Null when they trace no faces.
 */
export async function holdOristudioCpFoldSourceAt(
  source: OristudioCpFoldSource,
  spot?: Point | null
): Promise<OristudioCpHeldSource | null> {
  const api = await getOristudioCpClient();
  return api.foldSourceHeldAt(source, spot);
}

/**
 * Fold `source` again with `relations` given (flat `[upper, lower]` face
 * pairs), into a **new** handle (`folded_figure_fold_with_order`). A refusal
 * resolves, and leaves no handle; a Stop rejects with `fold_cancelled`.
 */
export async function foldOristudioCpWithOrder(
  source: OristudioCpFoldSource,
  relations: Uint32Array,
  model?: OristudioCpFoldedFigureModel,
  runId: number = FOLD_RUN_NONE
): Promise<OristudioCpFoldWithOrderResult> {
  const api = await getOristudioCpClient();
  return api.foldFigureWithOrder(source, relations, model, runId);
}

/** The digest of a flat figure's faces, as its source carries it. */
export async function getOristudioCpFoldedFigureDigest(
  foldedFigureHandle: number
): Promise<string> {
  const api = await getOristudioCpClient();
  return api.foldedFigureDigest(foldedFigureHandle);
}

/**
 * Fold the selected creases in 3D.
 *
 * Shaped exactly like {@link foldOristudioCpDocument} so the slice layer stays
 * symmetric, with one deliberate difference: the selection is **required**. The
 * flat command widens an empty selection to the whole document; the 3D one has
 * a whole-document fold as its blast radius and may refuse for reasons the user
 * cannot connect to what they selected, so an empty selection is a caller error
 * there.
 *
 * Resolves — never rejects — when the crease pattern has no 3D folded state;
 * see {@link OristudioCpFold3dFoldResult}.
 */
export async function fold3dOristudioCpDocument(
  selectedLineIds: number[],
  startingFaceId = 1,
  model?: OristudioCpFoldedFigureModel,
  runId: number = FOLD_RUN_NONE
): Promise<OristudioCpFold3dFoldResult> {
  return editDocument.ask((api, handle) =>
    api.fold3d(handle, selectedLineIds, startingFaceId, model, runId)
  );
}

/**
 * {@link fold3dOristudioCpDocument} with the layer order the creases came
 * with, drawn rather than searched for: a 3D Send to Edit from Fold, and
 * such a figure folded again when its file is reopened. `order`'s witnesses
 * are in the document's coordinates. Rejects with `fold_3d_given_order` when
 * the order does not fit the creases, and `fold_3d_given_order_too_large`
 * when it is too large for the figure to keep.
 */
export async function fold3dWithOrderOristudioCpDocument(
  selectedLineIds: number[],
  startingFaceId: number,
  order: OristudioCpFold3dGivenOrder,
  model?: OristudioCpFoldedFigureModel,
  runId: number = FOLD_RUN_NONE
): Promise<OristudioCpFold3dFoldResult> {
  return editDocument.ask((api, handle) =>
    api.fold3dWithOrder(handle, selectedLineIds, startingFaceId, order, model, runId)
  );
}

export async function fold3dOristudioCpFigureAnother(
  foldedFigureHandle: number,
  runId: number = FOLD_RUN_NONE
): Promise<OristudioCpFold3dStepResult> {
  const api = await getOristudioCpClient();
  return api.fold3dAnother(foldedFigureHandle, runId);
}

export async function duplicateOristudioCp3dFoldedFigure(
  foldedFigureHandle: number
): Promise<OristudioCpFold3dFoldResult> {
  const api = await getOristudioCpClient();
  return api.duplicateFolded3dFigure(foldedFigureHandle);
}

export async function freeOristudioCpFoldedFigure(foldedFigureHandle: number): Promise<void> {
  const api = await getOristudioCpClient();
  await api.freeFoldedFigure(foldedFigureHandle);
}

export async function exportOristudioCpDocumentAsCp(): Promise<string> {
  return editDocument.ask((api, handle) => api.exportCp(handle));
}

/**
 * `foldedHandles` names the 3D folded figures to write as `foldedForm` frames.
 * Empty is the ordinary case and means "the pattern only" — see
 * `cp-workspace/folded/foldedFigureInterchange.ts` for which figures qualify.
 */
/**
 * Some of the open document's lines — one sheet's — as a FOLD document. Faces
 * come with it only when those lines meet nowhere but at their ends; otherwise
 * the caller infers them, as it does for a whole document the kernel refuses.
 */
export async function exportOristudioCpLinesAsFold(lineIds: readonly number[]): Promise<string> {
  return editDocument.ask((api, handle) => api.exportFoldLines(handle, lineIds));
}

export async function exportOristudioCpDocumentAsFold(
  texts: FlatText[] = [],
  foldedHandles: readonly number[] = []
): Promise<string> {
  return editDocument.ask((api, handle) => api.exportFoldFile(handle, texts, [...foldedHandles]));
}

export async function exportOristudioCpDocumentAsOri(texts: FlatText[] = []): Promise<string> {
  return editDocument.ask((api, handle) => api.exportOri(handle, texts));
}

export async function exportOristudioCpDocumentAsOrh(texts: FlatText[] = []): Promise<string> {
  return editDocument.ask((api, handle) => api.exportOrh(handle, texts));
}

/**
 * Serialize a standalone FOLD frame (e.g. one extracted crease-pattern segment)
 * to a kernel-owned text format, reusing the same serializers as the active
 * document. The frame is loaded into a scratch kernel handle that is independent
 * of the active document's handle — so this never disturbs the editor — and freed
 * in `finally` on every path, including serializer failure.
 */
export async function exportFoldFrameAsFormat(
  foldJson: string,
  format: 'cp' | 'fold' | 'ori' | 'orh'
): Promise<string> {
  const api = await getOristudioCpClient();
  const scratch = await api.loadFold(foldJson);
  try {
    switch (format) {
      case 'cp':
        return await api.exportCp(scratch);
      case 'fold':
        return await api.exportFoldFile(scratch);
      case 'ori':
        return await api.exportOri(scratch);
      case 'orh':
        return await api.exportOrh(scratch);
    }
  } finally {
    await api.freeDocument(scratch).catch(() => undefined);
  }
}

/**
 * Export **just these creases** as FOLD, through a scratch kernel handle.
 *
 * The kernel is what planarizes: it splits crossings, merges coincident
 * endpoints and assigns `B`/`M`/`V`/`F` from line colour, which is exactly the
 * graph the exact solver's adapter needs and none of which this side should
 * reimplement. So the creases go in as a document and come out as topology.
 *
 * A *subset* rather than the whole document, because the caller is a region:
 * detection places its pattern beside whatever the user was already working on,
 * and a second pattern's paper edge in the same FOLD would give the boundary
 * trace two loops to choose between. The subset is the region's own contents.
 *
 * The caller chooses the lines: the exact solver passes foldable lines; Fold
 * imports also pass cyan precreases. Separate auxiliary annotations, circles,
 * points and texts are dropped. The grid is kept because it is metadata the
 * exporter expects, not geometry.
 */
export async function exportOristudioCpCreasesAsFold(
  creasePattern: OristudioCpModel,
  segments: readonly OristudioCpLineSegment[]
): Promise<string> {
  const api = await getOristudioCpClient();
  const scratch = await api.loadDocument({
    crease_pattern: {
      ...creasePattern,
      line_segments: [...segments],
      aux_line_segments: [],
      circles: [],
      points: [],
      texts: [],
    },
    metadata: {},
  });
  try {
    return await api.exportFold(scratch);
  } finally {
    await api.freeDocument(scratch).catch(() => undefined);
  }
}

/**
 * Encode a standalone FOLD frame (one extracted crease-pattern segment) as a
 * base64url share payload, using a scratch kernel handle so the active document
 * is never disturbed. Freed in `finally` on every path.
 *
 * The kernel verifies its own output before returning — it decodes the payload
 * with the shipped decoder and compares the creases and foldability diagnostics
 * — so a string from here always reloads to the same crease pattern.
 */
export async function shareFoldFrameAsLink(foldJson: string): Promise<string> {
  const api = await getOristudioCpClient();
  const scratch = await api.loadFold(foldJson);
  try {
    return await api.exportShareLink(scratch);
  } finally {
    await api.freeDocument(scratch).catch(() => undefined);
  }
}

/**
 * Empty the kernel document's text elements. Rich text lives web-side, so after
 * a loaded file's kernel texts are inflated into annotations the kernel copy is
 * cleared — otherwise a later re-snapshot would carry them back and they would
 * be double-counted on `.osf` save (once as kernel texts, once as annotations).
 *
 * Not counted as a change to the document (`countChange`): texts name
 * no line and carry no selection, and this runs inside a load, on a state the
 * load patches to match before the store sees it.
 */
export async function clearOristudioCpKernelTexts(): Promise<void> {
  if (editDocument.handle === null) return;
  await editDocument.ask((api, handle) => api.setTexts(handle, []));
}

export function setOristudioCpDocumentSource(source: OristudioCpDocumentState['source']): void {
  editDocument.setSource(source);
}

export type { OristudioCpDocumentSnapshot, OristudioCpDocumentSummary };
