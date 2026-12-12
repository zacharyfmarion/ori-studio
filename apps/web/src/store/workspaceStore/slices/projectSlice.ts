import { foldedFiguresWithSpatialScenes } from '../../../cp-workspace/folded/settledSpatialFigures';
import { requestCpRegionFocus } from '../../../cp-workspace/regions/regionFocusRequest';
import {
  activeDesignTab,
  createDesignTab,
  initialDesignTabs,
  isDesignTouched,
  markDesignTabHydrated,
  patchBoxPleatDesign,
  resetDesignTabs,
  selectOristudioBpDocument,
  selectOristudioBpSymmetry,
  selectProject,
  withDesignPaneLayout,
  type DesignTab,
} from '../designTabs';
import {
  acquireDesignHandle,
  adoptDesign,
  forgetDesign,
  parkDesign,
  serializeDesign,
} from '../../../engines/designHandles';
import { flushPendingEdits } from '../../../lib/pendingEdits';
import { designPayloadFormat } from '../../../lib/nativeProjectDesigns';
import type { DesignKindId } from '../../../designKinds';

/** Narrow an unknown `viewState` entry before reading it. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
import type { NativeDesignDocumentV8 } from '../../../lib/nativeProjectDesigns';
import type {
  NativeCreasePatternDocumentV1 as NativeCreasePatternDocument,
  NativeProjectFile,
} from '../../../lib/nativeProjectFile';
import {
  installReferencesPlanCache,
  referencesPlanCacheForSave,
} from '../../../cp-workspace/references/referencesPlanCacheStore';
import { referencesReaderStateFor } from '../../../cp-workspace/references/referencesReaderState';
import { chosenSheet } from '../../../cp-workspace/references/referencesSheets';
import { referencesResultsSnapshot } from '../../../cp-workspace/references/referencesResults';
import { DEFAULT_REFERENCES_SETTINGS, restoredReferencesState } from './referencesSlice';
import { reportError } from '../../../monitoring';
import { ProjectFileFormatError } from '../../../lib/projectFileError';
import {
  createBoxPleatDesignState,
  createExploriDesignState,
  createTreemakerDesignState,
} from '../designContent';
import { parseExploriDocument } from '../../../explori/document';
import { BP_TREE_SYMMETRY_ANGLE, defaultBpDocumentSymmetry } from '../../../lib/bpTreeSymmetry';
import type { SerializedDockview } from 'dockview';
import type { BpDocumentSymmetry } from '../../../lib/bpTreeSymmetry';
import { getExampleProject } from '../../../examples/catalog';
import { APP_VERSION } from '../../../constants/release';
import {
  serializeCreasePatternSvg,
  renderCreasePatternPng,
  creaseExportGridSource,
  DEFAULT_CREASE_EXPORT_OPTIONS,
  EMPTY_CREASE_EXPORT_CAPTION,
  EMPTY_CREASE_EXPORT_CONTENT,
  type CreaseExportContent,
  type CreaseExportFoldedFigureSettings,
  type CreaseExportFormat,
  type CreaseExportOptions,
} from '../../../lib/creaseExport';
import {
  cpModelToFoldTransform,
  foldableLineIdsForSegment,
  foldSegmentForExport,
  foldSegmentInOrderForExport,
  IDENTITY_CP_MODEL_TO_FOLD,
  type CpModelToFoldTransform,
  type CreaseExportFoldResult,
  type CreaseExportLayerOrderHost,
  type CreaseExportOrderedFold,
} from '../../../lib/creaseExportFold';
import type { LayerOrderApplied } from '../../../lib/layerOrder/layerOrderRequest';
import { layerOrderRegionOfLines } from '../../../cp-workspace/regions/layerOrderRegion';
import { exportFoldHold } from '../../../cp-workspace/export/exportFoldHold';
import { hexToRgbColor } from '../../../lib/rgbColor';
import {
  bucketCount,
  COUNT_BUCKETS,
  creasePatternSpreadProperties,
  DESIGN_TAB_COUNT_BUCKETS,
  track,
  trackCountedUse,
  trackCreasePatternExported,
  type CreasePatternFoldedFigure,
  type DesignTabSource,
} from '../../../analytics';
import { creaseExportSpreadDrawn } from '../../../lib/creaseExportSpread';
import type { PaperExportStyleChoice } from '../../../lib/paperExportSettings';
import { paperPresetRows, paperStyleChoiceName } from '../../../lib/paperPresetRows';
import { useSettingsStore } from '../../settingsStore';
import { cpCommandByOperation } from '../../../lib/oristudioCpCommands';
import {
  DEFAULT_FOLDED_MODEL,
  foldedFigureModelFromOrieditaMetadata,
} from '../../../lib/orieditaNativeMetadata';
import type { OristudioCpFoldedFigureModel } from '../../../engine/oristudioCpTypes';
import { documentHasAuxLines } from '../../../cp-workspace/sheets/simulationLines';
import { foldTextStatingAuxLines } from '../../../lib/simulationAuxLines';
import { selectCpAuxLinesAreFacets } from '../cpSimulationAuxLines';
import {
  buildSegmentSubFold,
  isSegmentImageFormat,
  type SegmentExportFormat,
} from '../../../lib/creaseSegmentExport';
import {
  createCpShare,
  MIN_CARD_BYTES,
  rememberAuthor,
  uploadCpShareThumbnail,
} from '../../../cp-workspace/share/cpShareService';
import { ensureCpSheetArtifacts } from '../../../cp-workspace/sheets/cpSheetArtifacts';
import {
  importedCreasePatternFormat,
  isCreasePatternFilename,
  parseImportedCreasePattern,
  storedImportedCreasePattern,
  type ImportedCreasePatternResult,
  type ImportedCreasePatternSource,
} from '../../../lib/creasePatternImport';
import { openProjectDialog } from '../../../lib/fileFormats';
import {
  clampOrieditaGridAngle,
  DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
  DEFAULT_ORISTUDIO_CP_LINE_STYLE,
  DEFAULT_ORISTUDIO_CP_LINE_WIDTH,
  DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
  cpSelectionSize,
  emptyOristudioCpSelection,
  isValidOrieditaGridScale,
  normalizeOrieditaGridSize,
  normalizeOrieditaIntervalGridSize,
  ORIEDITA_GRID_SCALE_DEFAULTS,
  textCoordinate,
} from '../../../lib/creasePatternViewport';
import { importedCpLineage, markCpLineageEdited } from '../../../lib/oristudioCpLineage';
import { IMAGE_TOTAL_BYTES_WARN, totalCpImageBytes } from '../../../cp-workspace/images/cpImage';
import {
  foldedFoldDocument,
  foldedObj,
  foldedStl,
  type FoldedMesh,
} from '../../../lib/foldedExport';
import { peekSimulatorClient } from '../simulatorRuntime';
import { simulationFoldOf } from '../../../lib/creasePatternSegmentation';
import {
  flattenTextAnnotations,
  isImageAnnotation,
  isSuppressionRegionAnnotation,
  isTextAnnotation,
} from '../../../cp-workspace/annotations/annotation';
import {
  createTextAnnotation,
  textDocFromPlainText,
} from '../../../cp-workspace/annotations/textAnnotation';
import type { CanvasAnnotation } from '../../../cp-workspace/annotations/annotation';
import type { InlineSimulation } from '../../../cp-workspace/inlineSimulation/inlineSimulation';
import { noteInlineSimulationIds } from '../../../cp-workspace/inlineSimulation/inlineSimulationIds';
import {
  figureIdsInFoldedFigureLayerOrders,
  foldedFigureLayerOrdersAfterSave,
  linkFoldedFigureLayerOrders,
} from '../../../cp-workspace/folded/foldedFigureLayerOrders';
import {
  figureIdsInFoldedFigureSpreads,
  foldedFiguresWithLiveSpreadScenes,
  foldedFigureSpreadsAfterSave,
  linkFoldedFigureSpreads,
} from '../../../cp-workspace/folded/foldedFigureSpreads';
import { noteFoldedFigureIds } from '../../../cp-workspace/folded/foldedFigureIds';
import { linkHeldSpots } from '../../../cp-workspace/held/heldFacesFile';
import { reanchoredHeldSpots, type HeldSpotEntry } from '../../../cp-workspace/held/heldSpots';
import { ensureCpSheetIndex } from '../../../cp-workspace/sheets/cpSheetIndex';
import { discardCpDocumentState } from '../cpDocumentState';
import { cpHistoryDocumentOf, withCpHistoryEntry } from '../cpHistory';
import {
  documentStateAfterSelection,
  lineSelectionOf,
  SELECTION_ONLY_CP_OPERATIONS,
} from '../cpSelectedLines';
import {
  discardProjectDocuments,
  hasProjectDocument,
  pickProjectDocuments,
  projectDocumentDataBytes,
  projectDocumentFileValues,
  projectDocumentViewState,
  projectDocumentsChangedSince,
  readProjectDocuments,
  type ReadProjectDocument,
} from '../projectDocuments';
import { createCpFoldRuntime } from '../cpFoldRuntimeBindings';
import { normalizeOristudioCpCommandPayload } from '../../../lib/oristudioCpCommandPayloads';
import {
  createNativeCreasePatternProjectFile,
  createNativeProjectFile,
  isNativeProjectFilename,
  NATIVE_PROJECT_EXTENSION,
  parseNativeProjectFile,
  serializeNativeProjectFile,
} from '../../../lib/nativeProjectFile';
import { isProjectFileFormatError } from '../../../lib/projectFileError';
import { bpDocumentSymmetry } from '../../../lib/bpTreeSymmetry';
import {
  exportOristudioBpProjectAsBps,
  isBpProjectFilename,
  refreshOristudioBpProject,
} from '../oristudioBpRuntime';
import type {
  OristudioCpSelection,
  OristudioCpViewportOptions,
} from '../../../lib/creasePatternViewport';
import {
  resolveCpSegments,
  segmentFoldDocument,
  type CpSegment,
} from '../../../lib/creasePatternSegmentation';
import type { OristudioCpOperationId } from '../../../lib/oristudioCpCommands';
import { DEFAULT_CREASE_COLOR_MODE } from '../../../lib/sampleProject';
import { type WorkspaceCapabilityId } from '../../../lib/workspaceCapabilities';
import { selectWorkspaceCapabilities } from '../capabilities';
import { frameActiveCpDiagnostic } from '../cpDiagnosticFocus';
import { freshEditableCpState } from '../freshCreasePattern';
import { landingWorkspace } from '../landingWorkspace';
import type { WorkspaceId } from '../../../workspaces/workspaces';
import {
  ensureExtension,
  filesystemPathOrNull,
  getFileService,
  type FileService,
  type SaveFileResult,
} from '../../../platform/fileService';
import { exportFilename as defaultFilename } from '../../../platform/exportFilename';
import { getRuntimeSurface, isApplePlatform } from '../../../platform/runtime';
import i18n from '../../../i18n';
import { requestConfirmation, requestCreasePatternExportOptions } from '../../commandDialogStore';
import {
  blockingExportLoss,
  collectExportLossWarnings,
  exportFormatLabel,
  type ExportFormat,
} from '../../../lib/supersetFeatures';
import { describeExportLoss } from '../../../i18n/supersetFeatureLabels';
import { useLayoutStore } from '../../layoutStore';
import {
  emptyFoldArtifactResourceState,
  pickFoldArtifactResourceState,
  readyFoldArtifactResourceState,
  staleFoldArtifactResourceState,
} from '../foldArtifactResource';
import {
  createBlankTree,
  createStarterTree,
  engineError,
  ensureTreeHandle,
  getEngine,
  initializeBlankTree,
  loadTreeFromText,
  projectStateFromSnapshot,
  syncTreemakerProject,
  statusFromSnapshot,
} from '../engineRuntime';
import { FOLD_RUN_NONE } from '../../../lib/foldCancellation';
import {
  executeOristudioCpCommand as executeRuntimeOristudioCpCommand,
  executeOristudioCpSelectionCommand as executeRuntimeOristudioCpSelectionCommand,
  runOristudioCpCheckCommand,
  exportOristudioCpDocumentAsCp,
  exportOristudioCpDocumentAsFold,
  exportOristudioCpDocumentAsOri,
  exportOristudioCpDocumentAsOrh,
  exportFoldFrameAsFormat,
  shareFoldFrameAsLink,
  clearOristudioCpKernelTexts,
  createBlankOristudioCpDocument,
  getOristudioCpFoldedFigurePaperScene,
  getOristudioCpFoldedFigureSnapshot,
  getOristudioCpOperationDescriptors,
  loadOristudioCpDocumentFromText,
  importAddOristudioCpDocumentFromText,
  lastOristudioCpImportAddPlacement,
  insertOristudioCpLineSegments as insertRuntimeOristudioCpLineSegments,
  oristudioCpError,
  previewOristudioCpCommand as previewRuntimeOristudioCpCommand,
  releaseOristudioCpDocument,
  replaceOristudioCpLineSegments as replaceRuntimeOristudioCpLineSegments,
  restoreOristudioCpDocument,
  restoreOristudioCpDocumentInPlace,
  setOristudioCpDocumentSource,
} from '../oristudioCpRuntime';
import type {
  OristudioCpHistoryDocument,
  OristudioCpHistoryEntry,
  PendingSharedCp,
  ProjectSlice,
  WorkspaceSliceCreator,
  WorkspaceState,
} from '../types';
import { retainFoldedFigureHandles } from '../../../cp-workspace/folded/foldedFigureHandles';
import {
  foldedFiguresAtRest,
  foldedSelectionAtRest,
} from '../../../cp-workspace/folded/foldedFiguresAtRest';
import { folded3dExportHandles } from '../../../cp-workspace/folded/foldedFigureInterchange';
import type { FoldDocument } from '../../../engine/types';
import type {
  OristudioCpCommandResult,
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
  OristudioCpFoldedFigureEntry,
  OristudioCpGridMetadata,
} from '../../../engine/oristudioCpTypes';

/** The folded figure beside a crease pattern, as the analytics name it: its style, or none. */
function creasePatternFoldedFigureName(
  style: PaperExportStyleChoice | null
): CreasePatternFoldedFigure {
  if (style === null) return 'none';
  return paperStyleChoiceName(
    style,
    paperPresetRows(useSettingsStore.getState().paperStyle.presets)
  );
}

/**
 * A crease pattern saved as an image: remember the style and the spread its
 * folded figure took, for the next export and share (X12, decision 5), and
 * say which it was, and whose layer order it was drawn in.
 */
function recordCreasePatternImageExport(
  format: 'svg' | 'png',
  options: CreaseExportOptions,
  content: Pick<
    CreaseExportContent,
    'foldedFigure' | 'foldedFigureLayerOrder' | 'foldedFigureSpread'
  >
): void {
  const style = options.includeFoldedFigure ? options.foldedFigureStyle : null;
  if (style !== null) {
    useSettingsStore
      .getState()
      .rememberCreasePatternFoldedFigure({ style, spread: options.foldedFigure.spread ?? null });
  }
  const drawn = style !== null && content.foldedFigure !== null;
  trackCreasePatternExported({
    format,
    pngScale: options.pngScale,
    lineWidth: options.lineWidth,
    foldedFigure: creasePatternFoldedFigureName(style),
    layerOrder: foldedFigureLayerOrderName(drawn, content.foldedFigureLayerOrder),
    // What the file has, not what was asked: a spread that could not be made is none.
    spread: drawn ? creaseExportSpreadDrawn(content.foldedFigureSpread) : null,
  });
}

/** Whose layer order a drawn figure is in, as the analytics name it: `default` without a figure. */
function foldedFigureLayerOrderName(
  drawn: boolean,
  order: CreaseExportContent['foldedFigureLayerOrder']
): 'default' | 'chosen' {
  return drawn && order === 'chosen' ? 'chosen' : 'default';
}

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * An undo entry for a step taken from the state the store held. `document` is
 * what undo puts back (`cpHistoryDocumentOf`), and is left out for a step that
 * did not change the document.
 */
function cpHistoryEntry(
  document: OristudioCpHistoryDocument | undefined,
  label: string,
  selection: OristudioCpSelection,
  annotations: CanvasAnnotation[],
  foldedFigures: OristudioCpFoldedFigureEntry[],
  activeFoldedFigureId: string | null,
  inlineSimulations: InlineSimulation[],
  heldSpots: readonly HeldSpotEntry[]
): OristudioCpHistoryEntry {
  // As they were before any press still running: never a figure that waits on a
  // fold an undo will have taken from it (`foldedFiguresAtRest.ts`).
  const rested = foldedFiguresAtRest(foldedFigures);
  // The entry keeps these figures' wasm handles alive for as long as undo can
  // reach it — see cp-workspace/foldedFigureHandles.
  retainFoldedFigureHandles(rested);
  return {
    ...(document ? { document } : {}),
    selection,
    annotations,
    // Captured so undo restores the figures a crease edit was made alongside —
    // including their recorded source region, which is what decides whether they
    // read as out of date (see lib/foldedFigureStaleness.ts).
    foldedFigures: rested,
    activeFoldedFigureId: foldedSelectionAtRest(activeFoldedFigureId, foldedFigures),
    // Same reason as the figures above: undo restores the simulation windows the
    // crease edit was made alongside, with the provenance that decides whether
    // they read as out of date.
    inlineSimulations,
    // And the sheets' held spots, so each entry says what they were, as an
    // overlay entry does (`pushOverlayHistoryEntry`).
    heldSpots,
    label,
    timestamp: nowIso(),
  };
}

function importedSourceFromNativeSource(
  source: { format: string; filename: string; path: string | null } | null | undefined
): ImportedCreasePatternSource | null {
  if (
    !source ||
    (source.format !== 'cp' &&
      source.format !== 'fold' &&
      source.format !== 'ori' &&
      source.format !== 'orh')
  ) {
    return null;
  }
  return {
    format: source.format,
    filename: source.filename,
    path: source.path,
  };
}

// Deferred always-on CAMV recompute: a passive diagnostic overlay does not need to
// block the edit's critical path, so edits/undo/redo apply + render immediately and
// schedule this instead. The short debounce coalesces bursts (e.g. held cmd+z).
const CAMV_REFRESH_DEBOUNCE_MS = 120;
let camvRefreshTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Drop a refresh still waiting out its debounce. The timer is module-level, so
 * it outlives the document it was scheduled for: closing that document drops
 * it here, and a test's store reset must too, or a refresh one test scheduled
 * runs a check against the next test's document when its 120ms come round.
 */
export function cancelOristudioCamvRefresh(): void {
  if (camvRefreshTimer !== null) clearTimeout(camvRefreshTimer);
  camvRefreshTimer = null;
}

/**
 * Synchronous, eager CAMV refresh (runs CheckCamv + re-snapshots). Still used by the
 * document-load paths, which want the overlay populated as part of opening a document.
 * Interactive edits use the deferred `scheduleOristudioCamvRefresh` instead.
 */
async function refreshAlwaysOnCamvDiagnostics(documentState: OristudioCpDocumentState): Promise<{
  documentState: OristudioCpDocumentState;
  camvResult: OristudioCpCommandResult | null;
}> {
  try {
    const checkedDocument = await executeRuntimeOristudioCpCommand('CheckCamv');
    return {
      documentState: {
        ...checkedDocument,
        lastCommandResult: documentState.lastCommandResult,
      },
      camvResult:
        checkedDocument.lastCommandResult?.operation === 'CheckCamv'
          ? checkedDocument.lastCommandResult
          : null,
    };
  } catch {
    return { documentState, camvResult: null };
  }
}

const CLEAR_CP_SELECTION_AFTER_OPERATIONS = new Set<OristudioCpOperationId>([
  'LineSegmentDelete',
  'CreaseMakeAux',
  'CreaseMove',
  'CreaseCopy',
  'CreaseMove4p',
  'CreaseCopy4p',
  'CreaseDeleteOverlapping',
  'CreaseDeleteIntersecting',
  'DeletePoint',
  'FixInaccurate',
  'ReplaceLineTypeSelect',
  'DeleteLineTypeSelect',
  'VertexDeleteOnCrease',
  // A vertex drag re-inserts the creases it touched through the splitter, so
  // every line id above the removed ones shifts. A preserved selection would
  // name creases the user never picked.
  'VertexMove',
]);

// The store's line selection is rebuilt from the kernel's flags after these.
// The selection commands get theirs the same way, but from the selected lines the
// kernel answers with (`applyOristudioCpSelectionCommand`), not from a document.
const SYNC_CP_LINE_SELECTION_AFTER_OPERATIONS = new Set<OristudioCpOperationId>([
  // Not a selection tool, and here for the reason the sync exists: a split keeps
  // both halves' `selected` flag, but only the first half keeps the *id* the
  // store is holding — the second is appended at a new index the store has never
  // seen. Left to the id filter below, selecting a crease and inserting a vertex
  // on it would silently leave half of it selected, so a following Make Mountain
  // would recolour half a crease.
  'VertexInsertOnCreases',
]);

const NON_MUTATING_CP_OPERATIONS = new Set<OristudioCpOperationId>([
  'Check1',
  'Check2',
  'Check3',
  'Check4',
  'CheckCamv',
  'FlatFoldableCheck',
]);

function oristudioCpSelectionAfterCommand(
  operationId: OristudioCpOperationId,
  selection: OristudioCpSelection,
  document: OristudioCpDocumentSnapshot
): OristudioCpSelection {
  if (CLEAR_CP_SELECTION_AFTER_OPERATIONS.has(operationId)) {
    return emptyOristudioCpSelection();
  }

  if (SYNC_CP_LINE_SELECTION_AFTER_OPERATIONS.has(operationId)) {
    return {
      ...emptyOristudioCpSelection(),
      lines: document.crease_pattern.line_segments
        .map((line, index) => (line.selected === 0 ? null : index + 1))
        .filter((id): id is number => id !== null),
    };
  }

  return {
    lines: selection.lines.filter(
      (id) => id >= 1 && id <= document.crease_pattern.line_segments.length
    ),
    points: selection.points.filter((id) => id >= 1 && id <= document.crease_pattern.points.length),
    circles: selection.circles.filter(
      (id) => id >= 1 && id <= document.crease_pattern.circles.length
    ),
    texts: selection.texts.filter((id) => id >= 1 && id <= document.crease_pattern.texts.length),
    faces: selection.faces,
  };
}

// Applies a partial grid-metadata patch with the same validation Oriedita's
// GridMetadata setters enforce: size/interval floors, angle clamp, and the
// axis-scale validity check that resets an axis to `1 + 0*sqrt(1)` when the
// resolved length is degenerate. Grid X and grid Y are each validated as a
// group so an invalid trio resets that axis rather than partially applying.
function normalizeOristudioCpGridPatch(
  grid: OristudioCpGridMetadata,
  patch: Partial<OristudioCpGridMetadata>
): OristudioCpGridMetadata {
  const merged: OristudioCpGridMetadata = { ...grid, ...patch };

  const next: OristudioCpGridMetadata = {
    ...merged,
    grid_size: normalizeOrieditaGridSize(merged.grid_size),
    interval_grid_size: normalizeOrieditaIntervalGridSize(merged.interval_grid_size),
    grid_angle: clampOrieditaGridAngle(merged.grid_angle),
  };

  if (!isValidOrieditaGridScale(next.grid_xa, next.grid_xb, next.grid_xc)) {
    next.grid_xa = ORIEDITA_GRID_SCALE_DEFAULTS.a;
    next.grid_xb = ORIEDITA_GRID_SCALE_DEFAULTS.b;
    next.grid_xc = ORIEDITA_GRID_SCALE_DEFAULTS.c;
  }
  if (!isValidOrieditaGridScale(next.grid_ya, next.grid_yb, next.grid_yc)) {
    next.grid_ya = ORIEDITA_GRID_SCALE_DEFAULTS.a;
    next.grid_yb = ORIEDITA_GRID_SCALE_DEFAULTS.b;
    next.grid_yc = ORIEDITA_GRID_SCALE_DEFAULTS.c;
  }

  return next;
}

function oristudioCpGridEquals(a: OristudioCpGridMetadata, b: OristudioCpGridMetadata): boolean {
  return (
    a.grid_size === b.grid_size &&
    a.interval_grid_size === b.interval_grid_size &&
    a.grid_xa === b.grid_xa &&
    a.grid_xb === b.grid_xb &&
    a.grid_xc === b.grid_xc &&
    a.grid_ya === b.grid_ya &&
    a.grid_yb === b.grid_yb &&
    a.grid_yc === b.grid_yc &&
    a.grid_angle === b.grid_angle &&
    a.base_state === b.base_state &&
    a.vertical_scale_position === b.vertical_scale_position &&
    a.horizontal_scale_position === b.horizontal_scale_position &&
    a.draw_diagonal_gridlines === b.draw_diagonal_gridlines
  );
}

function selectedLineSelectionFromDocument(
  document: OristudioCpDocumentSnapshot
): OristudioCpSelection {
  return {
    ...emptyOristudioCpSelection(),
    lines: document.crease_pattern.line_segments
      .map((line, index) => (line.selected === 0 ? null : index + 1))
      .filter((id): id is number => id !== null),
  };
}

// A project source this large risks exhausting the desktop WebView's memory as
// it is parsed, loaded into the engine, and uploaded to WebGL. We can't stop the
// OS from killing an out-of-memory WebView, but when a load throws we can turn the
// opaque engine error into an actionable message. Measured against string length
// (a cheap UTF-16 proxy) to avoid allocating a byte view of a huge file.
//
// The number was established against WKWebView, the only engine the desktop app
// had ever run on. WebView2 and WebKitGTK have their own ceilings and neither has
// been measured, so this stays a "this file is large" heuristic on those rather
// than a claim about where it will fail.
const LARGE_PROJECT_WARN_CHARS = 25 * 1024 * 1024;

// Only for failures we cannot explain. A `ProjectFileFormatError` already names
// the whole reason the file was rejected (wrong format, unsupported schema
// version, malformed field), and size had nothing to do with it — appending a
// memory guess there sends the user to look for a problem that isn't theirs.
function annotateLargeSourceError(
  error: unknown,
  sourceLength: number
): ReturnType<typeof engineError> {
  const envelope = engineError(error);
  if (sourceLength < LARGE_PROJECT_WARN_CHARS) return envelope;
  if (isProjectFileFormatError(error)) return envelope;
  const mb = Math.round(sourceLength / (1024 * 1024));
  // "The web version has more headroom" is a WKWebView finding, not a general
  // one. WebView2 is Chromium — the same engine the browser build runs on — so
  // sending a Windows user to the web app would be advice we have no evidence
  // for, and possibly backwards. Offered only where it was measured.
  const headroomHint = isApplePlatform()
    ? ' Very large crease patterns can fail to open in the desktop app; the web version has more headroom.'
    : '';
  return {
    ...envelope,
    message: `${envelope.message} — this file is very large (~${mb} MB) and may have exceeded available memory.${headroomHint}`,
  };
}

function basenameWithoutProjectExtension(filename: string): string {
  return filename.replace(/\.(osf|tmd5?|tmd4|cp|fold|ori|orh)$/i, '') || 'Untitled';
}

function isOrieditaOriFilename(filename: string): boolean {
  return /\.ori$/i.test(filename);
}

function isOrieditaOrhFilename(filename: string): boolean {
  return /\.orh$/i.test(filename);
}

function defaultNativeFilename(title: string): string {
  return defaultFilename(title, NATIVE_PROJECT_EXTENSION);
}

/**
 * Ask before throwing away unsaved work. Reads `dirty` through a getter, after
 * committing pending drafts (`flushPendingEdits`): a value read by the caller
 * would predate the draft and say there was nothing to lose.
 */
async function confirmDiscardDirty(isDirty: () => boolean): Promise<boolean> {
  flushPendingEdits();
  if (!isDirty()) return true;
  return requestConfirmation({
    title: 'Discard unsaved changes?',
    message: 'Your current project has unsaved changes. Continue and discard them?',
    confirmLabel: 'Discard',
    tone: 'danger',
  });
}

/**
 * Fold one crease pattern for an export preview: the Export dialog's, a
 * sheet's export's and the Share card's. It holds still the face its sheet's
 * folds hold in Edit — the sheet's picked spot among `heldSpots`, read as it
 * folds, or the middle of its paper (`exportFoldHold`) — so the figure comes
 * out as Edit shows it.
 *
 * Ephemeral by design: the figure never becomes a canvas entry, so exporting
 * leaves no folded model, no history entry, and no dirty flag behind.
 */
async function foldExportSegment(
  documentState: OristudioCpDocumentState | null,
  heldSpots: readonly HeldSpotEntry[],
  fold: FoldDocument,
  segment: CpSegment | null,
  settings: CreaseExportFoldedFigureSettings,
  transform?: CpModelToFoldTransform
): Promise<CreaseExportFoldResult> {
  if (!documentState) throw new Error('No editable crease-pattern document is loaded');
  try {
    const { document } = documentState;
    const placed = transform ?? cpModelToFoldTransform(fold, document);
    return await foldSegmentForExport(
      // An export-preview fold is not something the user can see or point at,
      // so it is not addressable by a Stop aimed at the fold on the canvas.
      createCpFoldRuntime(FOLD_RUN_NONE),
      document,
      segment,
      await exportFoldHold(
        document,
        foldableLineIdsForSegment(document, segment, placed),
        heldSpots
      ),
      exportFoldedFigureModel(documentState, settings),
      settings.foldCase,
      placed
    );
  } catch (error) {
    // Kernel failures arrive as wasm error envelopes, not Errors; the dialog
    // shows this message verbatim, so normalize it here.
    throw new Error(oristudioCpError(error).message, { cause: error });
  }
}

/**
 * Fold an export preview's figure in a layer order chosen in the Layer order
 * dialog: as ephemeral as {@link foldExportSegment}, and never through
 * `prepareOristudioCpLayerOrderFold`, whose pre-fold confirmation would take
 * the command dialog's one slot from the open export.
 */
async function foldExportSegmentInOrder(
  documentState: OristudioCpDocumentState | null,
  fold: FoldDocument,
  settings: CreaseExportFoldedFigureSettings,
  order: LayerOrderApplied,
  transform?: CpModelToFoldTransform
): Promise<CreaseExportOrderedFold> {
  if (!documentState) throw new Error('No editable crease-pattern document is loaded');
  try {
    return await foldSegmentInOrderForExport(
      createCpFoldRuntime(FOLD_RUN_NONE),
      order,
      exportFoldedFigureModel(documentState, settings),
      transform ?? cpModelToFoldTransform(fold, documentState.document)
    );
  } catch (error) {
    throw new Error(oristudioCpError(error).message, { cause: error });
  }
}

/**
 * The Layer order dialog's host for an export of `fold` (`useExportLayerOrder`):
 * the figure folded in a chosen order, the sheet its creases lie on, and Edit's
 * view pen and document name, read as the export opens. `transform` places the
 * document's creases in `fold`, as the export's fold does; left out, it is
 * fitted from the two, as for a whole-document fold.
 */
function exportLayerOrderHost(
  state: Pick<WorkspaceState, 'oristudioCpDocument' | 'oristudioCpViewport' | 'workspaceTitle'>,
  current: () => OristudioCpDocumentState | null,
  fold: FoldDocument,
  transform?: CpModelToFoldTransform
): CreaseExportLayerOrderHost {
  return {
    foldInOrder: (_segment, settings, order) =>
      foldExportSegmentInOrder(current(), fold, settings, order, transform),
    region: async (segment) => {
      const document = current()?.document;
      if (!document) return null;
      const lineIds = foldableLineIdsForSegment(
        document,
        segment,
        transform ?? cpModelToFoldTransform(fold, document)
      );
      return layerOrderRegionOfLines(document, lineIds);
    },
    lineStyle: state.oristudioCpViewport.lineStyle ?? DEFAULT_ORISTUDIO_CP_LINE_STYLE,
    lineWidth: state.oristudioCpViewport.lineWidth ?? DEFAULT_ORISTUDIO_CP_LINE_WIDTH,
    foldAngleDisplay:
      state.oristudioCpViewport.foldAngleDisplay ?? DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
    documentName: state.workspaceTitle,
  };
}

/**
 * The kernel model an export fold runs with: the document's own folded-figure
 * metadata (so a reopened Oriedita file keeps its colours) with the dialog's
 * choices layered on top.
 */
function exportFoldedFigureModel(
  documentState: OristudioCpDocumentState,
  settings: CreaseExportFoldedFigureSettings
): OristudioCpFoldedFigureModel {
  const base =
    foldedFigureModelFromOrieditaMetadata(documentState.document.metadata) ?? DEFAULT_FOLDED_MODEL;
  return {
    ...base,
    state: settings.side,
    front_color: hexToRgbColor(settings.frontColor),
    back_color: hexToRgbColor(settings.backColor),
  };
}

function defaultCreaseExportOptions(viewport: OristudioCpViewportOptions): CreaseExportOptions {
  return {
    ...DEFAULT_CREASE_EXPORT_OPTIONS,
    lineStyle: viewport.lineStyle ?? DEFAULT_ORISTUDIO_CP_LINE_STYLE,
    // So an export opens showing what the editor was showing, rather than
    // offering the choice as if it had not already been made.
    foldAngleDisplay: viewport.foldAngleDisplay ?? DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
    lineWidth: viewport.lineWidth ?? DEFAULT_ORISTUDIO_CP_LINE_WIDTH,
    // The caption starts empty: a document is usually still called "Untitled"
    // when it is exported, and a placeholder title drawn into the image is
    // worse than none.
    caption: EMPTY_CREASE_EXPORT_CAPTION,
  };
}

/**
 * Hydrations currently reading a design's text back into the store, by design id.
 *
 * Module-level rather than store state because it is a fact about work in
 * flight, not about the document — and because a caller has to be able to *await*
 * it (see `ensureBoxPleatProject`, which must not seed a starter project over a
 * design that is still arriving).
 */
const hydrationInFlight = new Map<string, Promise<void>>();

export const createProjectSlice: WorkspaceSliceCreator<ProjectSlice> = (set, get) => {
  // Reuse the single capability input builder (which is context/BP-aware) rather
  // than a divergent inline copy.
  const capabilities = () => selectWorkspaceCapabilities(get());

  const rejectDisabled = (id: WorkspaceCapabilityId) => {
    if (get().diagramImportBusy) return true;
    const capability = capabilities()[id];
    if (capability.enabled) return false;
    set({
      error: { code: 'invalid_operation', message: capability.reason },
      projectMessage: null,
    });
    return true;
  };

  const releaseEditableCreasePattern = async () => {
    await get().clearOristudioCpFoldedFigures();
    await releaseOristudioCpDocument();
  };

  /**
   * The simulator's current folded geometry, or null with a message when the
   * simulator has not produced any. Read from the shared worker client -- the same
   * one the panel drives -- because in GPU-render mode positions never cross to
   * the main thread on their own.
   */
  /**
   * The document's FOLD export saying what its aux lines are when the file
   * would otherwise imply the other (`foldTextStatingAuxLines`). A document
   * with none has nothing to say, and its export is left unparsed.
   */
  const statingAuxLines = (document: OristudioCpDocumentSnapshot, text: string): string =>
    documentHasAuxLines(document)
      ? foldTextStatingAuxLines(text, selectCpAuxLinesAreFacets(get()))
      : text;

  const readFoldedGeometry = async (): Promise<FoldedMesh | null> => {
    if (!get().foldArtifacts) {
      set({ projectMessage: 'Simulate a crease pattern before exporting its folded form' });
      return null;
    }
    // Reads the live session rather than starting one: there is nothing to
    // export from a simulator that was never opened, and spinning a worker up
    // just to ask would take one of the four WebGL2 contexts a worker gets.
    const client = peekSimulatorClient();
    if (!client) {
      set({ projectMessage: 'Open the Simulate workspace before exporting the folded form' });
      return null;
    }
    try {
      const snapshot = await client.exportGeometry();
      return {
        positions: new Float32Array(snapshot.positions),
        triangles: new Uint32Array(snapshot.triangles),
        foldPercent: snapshot.foldPercent,
        auxLines: new Float32Array(snapshot.auxLines),
      };
    } catch {
      // requireSession throws when the worker is running but holds no model.
      set({ projectMessage: 'Open the Simulate workspace before exporting the folded form' });
      return null;
    }
  };

  const resolveCreaseExport = async (
    format: CreaseExportFormat,
    options?: CreaseExportOptions
  ): Promise<{
    options: CreaseExportOptions;
    content: CreaseExportContent;
    fold: FoldDocument;
    segments: CpSegment[];
  } | null> => {
    const foldArtifacts = get().foldArtifacts ?? (await get().ensureFoldArtifacts());
    if (!foldArtifacts) return null;
    // Export the real (untriangulated) crease pattern, not the simulation mesh
    // (simulation_model.fold is triangulated, which adds spurious diagonals).
    const fold = foldArtifacts.fold;
    const segments = segmentFoldDocument(fold);
    const grid = creaseExportGridSource(fold, get().oristudioCpDocument?.document);
    if (options) {
      return { options, content: { ...EMPTY_CREASE_EXPORT_CONTENT, grid }, fold, segments };
    }
    const label = format.toUpperCase();
    const resolved = await requestCreasePatternExportOptions({
      title: `Export ${label}`,
      format,
      fold,
      segments,
      initialOptions: defaultCreaseExportOptions(get().oristudioCpViewport),
      grid,
      // Only an editable crease-pattern document can be folded; a TreeMaker
      // design has no kernel handle, so the dialog disables the option.
      foldSegment: get().oristudioCpDocument
        ? (segment, settings) =>
            foldExportSegment(
              get().oristudioCpDocument,
              get().oristudioCpHeldSpots,
              fold,
              segment,
              settings
            )
        : null,
      layerOrderHost: get().oristudioCpDocument
        ? exportLayerOrderHost(get(), () => get().oristudioCpDocument, fold)
        : null,
      confirmLabel: `Export ${label}`,
    });
    return resolved ? { ...resolved, fold, segments } : null;
  };

  const confirmLossyOrhWrite = () =>
    requestConfirmation({
      title: 'Export legacy ORH?',
      message:
        'ORH is a legacy Oriedita/Orihime format and cannot preserve Ori Studio workspace state, embedded FOLD frames, or all modern editor metadata.',
      confirmLabel: 'Export ORH',
      tone: 'danger',
    });

  const applyOristudioCpLineMutation = async (
    label: string,
    mutate: () => Promise<OristudioCpDocumentState>
  ): Promise<boolean> => {
    if (get().diagramImportBusy) return false;
    if (!get().oristudioCpDocument) {
      set({
        oristudioCpError: 'No editable crease-pattern document is loaded',
        error: {
          code: 'invalid_operation',
          message: 'No editable crease-pattern document is loaded',
        },
      });
      return false;
    }

    try {
      const previousState = get().oristudioCpDocument;
      const previousDocument = previousState ? cpHistoryDocumentOf(previousState) : null;
      const previousSelection = get().oristudioCpSelection;
      const commandDocument = await mutate();
      const nextRevision = get().oristudioCpRevision + 1;
      // Apply + render the edit immediately. The always-on CAMV overlay is a passive
      // read-only view of the new document, so it recomputes off the critical path
      // (below) rather than blocking here; the previous overlay stays until it lands.
      set({
        oristudioCpDocument: commandDocument,
        oristudioCpOperationDescriptors: commandDocument.operationDescriptors,
        oristudioCpError: null,
        oristudioCpActiveDiagnosticId: null,
        oristudioCpSelection: selectedLineSelectionFromDocument(commandDocument.document),
        oristudioCpRevision: nextRevision,
        oristudioCpHistoryPast: previousDocument
          ? withCpHistoryEntry(
              get().oristudioCpHistoryPast,
              cpHistoryEntry(
                previousDocument,
                label,
                previousSelection,
                get().oristudioCpAnnotations,
                get().oristudioCpFoldedFigures,
                get().oristudioCpActiveFoldedFigureId,
                get().oristudioCpInlineSimulations,
                get().oristudioCpHeldSpots
              )
            )
          : get().oristudioCpHistoryPast,
        oristudioCpHistoryFuture: [],
        ...staleFoldArtifactResourceState(get().foldArtifactRevision),
        error: null,
        dirty: true,
        projectMessage: label,
      });
      // The selection above came from the document, not from the setter, so the
      // canvas's one-selection rule has to be applied after the fact.
      get().claimCanvasForCreaseSelection();
      get().scheduleOristudioCamvRefresh();
      return true;
    } catch (error) {
      const normalized = oristudioCpError(error);
      set({
        oristudioCpError: normalized.message,
        error: normalized,
      });
      return false;
    }
  };

  /**
   * Run a selection command (`SELECTION_ONLY_CP_OPERATIONS`).
   *
   * The kernel answers with the selected lines before and after it, not with a
   * new document, so the store keeps its snapshot and geometry (mirrored, see
   * `mirrorSelectedLines`) and everything keyed on them: the canvas's memos,
   * the fingerprint and sheet caches, the fold artifacts. Nothing a CAMV check
   * reads has changed either, so it is not run again.
   *
   * It still records an undo step, as Oriedita does (`MouseHandlerCreaseSelect`
   * calls `d.record()`), but the step holds the selected lines it replaced
   * rather than the document. And it still marks the project dirty: an `.osf`
   * save writes the selection, and so does an `.ori` export.
   */
  const applyOristudioCpSelectionCommand = async (
    operationId: OristudioCpOperationId,
    payload: Parameters<typeof executeRuntimeOristudioCpSelectionCommand>[1]
  ): Promise<void> => {
    const started = get().oristudioCpDocument;
    if (!started) throw new Error('No editable crease-pattern document is loaded');
    const previousSelection = get().oristudioCpSelection;
    const change = await executeRuntimeOristudioCpSelectionCommand(operationId, payload);
    const documentState = await documentStateAfterSelection(
      started,
      get().oristudioCpDocument,
      change.before,
      change.after,
      change.result
    );
    set({
      oristudioCpDocument: documentState,
      oristudioCpError: null,
      oristudioCpActiveDiagnosticId: null,
      oristudioCpSelection: lineSelectionOf(change.after),
      oristudioCpHistoryPast: withCpHistoryEntry(get().oristudioCpHistoryPast, {
        ...cpHistoryEntry(
          undefined,
          String(operationId),
          previousSelection,
          get().oristudioCpAnnotations,
          get().oristudioCpFoldedFigures,
          get().oristudioCpActiveFoldedFigureId,
          get().oristudioCpInlineSimulations,
          get().oristudioCpHeldSpots
        ),
        selectedLines: change.before,
      }),
      oristudioCpHistoryFuture: [],
      error: null,
      dirty: true,
    });
    // As in `executeOristudioCpCommand`: the selection came from the kernel, not
    // from the setter, so the canvas's one-selection rule applies after the fact.
    get().claimCanvasForCreaseSelection();
  };

  const loadText = async (
    text: string,
    source: {
      title?: string;
      filename?: string;
      path?: string | null;
      dirty?: boolean;
      /**
       * Keep the Edit canvas rather than clearing it. Set by the `.osf` loader
       * when the bundle also carries a crease pattern to install right after, so
       * the load never publishes an empty canvas for the Edit surface to
       * self-provision into and then discard.
       */
      preserveEditCanvas?: boolean;
      /**
       * Whether this tree *is* the new project.
       *
       * True for a `.tmd5` opened on its own — it replaces the workspace, so every
       * other design goes with it. False when the `.osf` loader calls this to
       * install one design out of a set it has already published; resetting there
       * would throw away the very tabs it just built.
       */
      replacesProject?: boolean;
    } = {}
  ) => {
    set({ status: 'loading_engine', error: null, projectMessage: null });
    // Before the tree is installed, so the install lands on the tab that survives.
    // A tree opened on its own is a new project, so the project documents (the
    // diagram, the fold sequences) go too.
    if (source.replacesProject !== false)
      set({ ...discardAllDesigns(), ...discardProjectDocuments() });
    const api = await getEngine();
    const snapshot = await loadTreeFromText(api, text);
    // The open crease pattern goes once the tree has loaded, not before: Open
    // sends every file it does not recognise here, a picture included. Released
    // first, a file that failed left the canvas showing a pattern the kernel no
    // longer held, so nothing could edit or fold it or read its sheets.
    await releaseEditableCreasePattern();
    const filename = source.filename ?? defaultNativeFilename('Untitled');
    const title = source.title ?? basenameWithoutProjectExtension(filename);
    const editCanvasState = source.preserveEditCanvas
      ? pickFoldArtifactResourceState(get())
      : {
          ...discardCpDocumentState(),
          importedCreasePattern: null,
          oristudioCpDocument: null,
          oristudioCpLineage: null,
          oristudioCpError: null,
          oristudioCpCamvResult: null,
          oristudioCpHistoryPast: [],
          oristudioCpHistoryFuture: [],
          oristudioCpSelection: emptyOristudioCpSelection(),
          oristudioCpActiveDiagnosticId: null,
          oristudioCpRevision: 0,
          creaseColorMode: DEFAULT_CREASE_COLOR_MODE,
          oristudioCpCamera: null,
          ...emptyFoldArtifactResourceState(),
        };
    set({
      ...projectStateFromSnapshot(get(), snapshot, title),
      projectLoadId: get().projectLoadId + 1,
      workspaceTitle: title,
      currentFileName: filename,
      currentFilePath: source.path ?? null,
      projectMessage: `Loaded ${filename}`,
      status: statusFromSnapshot(snapshot),
      dirty: source.dirty ?? false,
      clipboardPasteCount: 0,
      // A tree claims the design the way its siblings do (`createNewProject`,
      // `setLoadedBpProject`): this file's tree *is* the design now, so a
      // box-pleat design left over from the previous file must not stay loaded
      // and must not keep naming the Design layout variant. The tree itself is
      // installed onto the tab by `projectStateFromSnapshot` above, which is what
      // claims the kind — setting it again here would be a second source of
      // truth, and installing a tree replaces the arm outright, so any box-pleat
      // document the tab held is gone by construction rather than by assignment.
      // Spread last so a preserved canvas wins over the resets above.
      ...editCanvasState,
    });
  };

  const loadCreasePattern = async (
    text: string,
    source: { filename: string; path?: string | null }
  ) => {
    set({
      status: 'loading_engine',
      error: null,
      projectMessage: null,
      oristudioCpCamvResult: null,
    });
    const filename = source.filename;
    const path = source.path ?? null;
    const format = importedCreasePatternFormat(filename);
    let parsed: ImportedCreasePatternResult;
    let oristudioCpDocument: Awaited<ReturnType<typeof loadOristudioCpDocumentFromText>> | null =
      null;
    let oristudioCpCamvResult: OristudioCpCommandResult | null = null;
    let oristudioCpRuntimeError: string | null = null;

    if (format === 'ori' || format === 'orh') {
      await releaseEditableCreasePattern();
      try {
        oristudioCpDocument = await loadOristudioCpDocumentFromText(text, {
          format,
          filename,
          path,
        });
        const checked = await refreshAlwaysOnCamvDiagnostics(oristudioCpDocument);
        oristudioCpDocument = checked.documentState;
        oristudioCpCamvResult = checked.camvResult;
        const foldProjection = await exportOristudioCpDocumentAsFold();
        const projectionTitle =
          oristudioCpDocument.summary.title || basenameWithoutProjectExtension(filename);
        const projected = parseImportedCreasePattern(foldProjection, {
          format: 'fold',
          filename: defaultFilename(projectionTitle, 'fold'),
          path: null,
        });
        parsed = {
          ...projected,
          project: {
            ...projected.project,
            title: projectionTitle,
          },
          document: {
            ...projected.document,
            source: { format, filename, path },
            title: projectionTitle,
          },
        };
      } catch (error) {
        await releaseEditableCreasePattern();
        throw error;
      }
    } else {
      parsed = parseImportedCreasePattern(text, {
        format,
        filename,
        path,
      });
      // Only a file that has been read replaces the open pattern (see `loadText`).
      await releaseEditableCreasePattern();
      try {
        oristudioCpDocument = await loadOristudioCpDocumentFromText(text, {
          format,
          filename,
          path,
          title: parsed.document.title,
        });
        const checked = await refreshAlwaysOnCamvDiagnostics(oristudioCpDocument);
        oristudioCpDocument = checked.documentState;
        oristudioCpCamvResult = checked.camvResult;
      } catch (error) {
        oristudioCpRuntimeError = oristudioCpError(error).message;
        // The file still loads read-only, so nothing throws and nothing else
        // records why the editable kernel refused it. Without this the user gets
        // "could not be opened for editing" and no way to find out more.
        console.error(
          `[cp-load] ${filename} loaded read-only: the editable kernel refused it`,
          {
            filename,
            format,
            // Desktop runs the native Rust CP engine over Tauri commands, web
            // runs the wasm worker (see `getOristudioCpClient`). They are
            // separate implementations of the same surface, so a file that
            // opens on one can fail on the other — always record which refused.
            engine: getRuntimeSurface() === 'desktop' ? 'native (tauri)' : 'wasm (worker)',
            characters: text.length,
            vertices: parsed.document.stats.vertices,
            edges: parsed.document.stats.edges,
            faces: parsed.document.stats.faces,
            unassigned: parsed.document.stats.unassigned,
            parseWarnings: parsed.document.diagnostics.warnings,
            parseErrors: parsed.document.diagnostics.errors,
            reason: oristudioCpRuntimeError,
          },
          error
        );
      }
    }
    // Simulation faces are inferred in JS by parseImportedCreasePattern (no
    // flat-folding), so imports with multiple crease patterns work.
    const result = parsed;
    // Inflate any Oriedita text elements the file carried into web-side rich-text
    // boxes (the kernel `texts` vec is only the interchange representation). The
    // kernel copy is then cleared so a later re-snapshot / `.osf` save doesn't
    // double-count them.
    const importedTextAnnotations = oristudioCpDocument
      ? oristudioCpDocument.document.crease_pattern.texts.map((element) =>
          createTextAnnotation({
            center: { x: textCoordinate(element.x), y: textCoordinate(element.y) },
            doc: textDocFromPlainText(element.text),
            plainText: element.text,
          })
        )
      : [];
    if (oristudioCpDocument && importedTextAnnotations.length > 0) {
      oristudioCpDocument = {
        ...oristudioCpDocument,
        document: {
          ...oristudioCpDocument.document,
          crease_pattern: { ...oristudioCpDocument.document.crease_pattern, texts: [] },
        },
      };
      // Keep the live kernel document free of the now-inflated texts so later
      // snapshots and `.osf` saves don't re-introduce them.
      await clearOristudioCpKernelTexts();
    }
    const artifactRevision = get().foldArtifactRevision + 1;
    // A kernel-backed document derives its own fold artifacts from the kernel
    // export, lazily via `ensureFoldArtifacts`. The importer's are in the
    // importer's space -- `normalizePoints` squashes every geometry into the
    // unit square -- so installing them here left the store believing the paper
    // was 1x1 while the document said Oriedita's 400-space. Everything keyed on
    // both then disagreed: region containment found nothing, and the recovery
    // that papered over it re-segmented into a *third* region list. Marking the
    // resource stale is what makes the first real request rebuild from the
    // kernel.
    const artifactState = oristudioCpDocument
      ? staleFoldArtifactResourceState(get().foldArtifactRevision)
      : readyFoldArtifactResourceState(result.foldArtifacts, artifactRevision);
    set({
      ...discardCpDocumentState(),
      // Which pane this load lands on is `applyLandingWorkspace`'s to say, once
      // it knows what the file turned out to hold.
      workspaceTitle: result.project.title,
      // A bare crease pattern establishes no design, so the Design workspace
      // should still offer the method chooser rather than an empty tree — and
      // the previous file's box-pleat design must not stay loaded behind it,
      // which would leave "no method chosen" sitting beside a live design. Same
      // claim `loadText` makes for a tree: an open replaces the project.
      ...discardAllDesigns(),
      ...discardProjectDocuments(),
      importedCreasePattern: result.document,
      oristudioCpDocument,
      oristudioCpLineage: importedCpLineage(),
      oristudioCpCamvResult,
      oristudioCpOperationDescriptors: oristudioCpDocument
        ? oristudioCpDocument.operationDescriptors
        : get().oristudioCpOperationDescriptors,
      oristudioCpError: oristudioCpRuntimeError,
      // The kernel refusing the file leaves no editable document, which the Edit
      // surface would otherwise read as "nothing opened yet" and quietly seed a
      // blank canvas over -- taking the error and the read-only import with it.
      // Recording *why* there is no document is what stops that.
      cpLoadFailure: oristudioCpRuntimeError
        ? { filename, reason: oristudioCpRuntimeError, readOnly: true }
        : null,
      oristudioCpHistoryPast: [],
      oristudioCpHistoryFuture: [],
      // A non-.osf crease pattern carries no images; its Oriedita text elements
      // are inflated into rich-text annotations above.
      oristudioCpAnnotations: importedTextAnnotations,
      oristudioCpDocumentExtensions: {},
      nativeProjectExtensions: {},
      nativeUnknownDesigns: [],
      projectLoadId: get().projectLoadId + 1,
      currentFileName: filename,
      currentFilePath: source.path ?? null,
      projectMessage: `Loaded ${filename}`,
      oristudioCpSelection: emptyOristudioCpSelection(),
      oristudioCpActiveDiagnosticId: null,
      oristudioCpRevision: 0,
      creaseColorMode: DEFAULT_CREASE_COLOR_MODE,
      oristudioCpCamera: null,
      ...artifactState,
      status: 'crease_pattern_ready',
      dirty: false,
      error: null,
      clipboardPasteCount: 0,
    });
  };

  const parseFoldProjection = (text: string): FoldDocument | null => {
    try {
      return JSON.parse(text) as FoldDocument;
    } catch {
      return null;
    }
  };

  const exportedEditableFoldProjection = async (): Promise<FoldDocument | null> => {
    try {
      return parseFoldProjection(await exportOristudioCpDocumentAsFold());
    } catch {
      return null;
    }
  };

  const sourceFoldWithCurrentProjection = (
    sourceFold: FoldDocument | null | undefined,
    foldProjection: FoldDocument | null
  ): FoldDocument | null => {
    if (!sourceFold) return null;
    if (!foldProjection) return sourceFold;
    return {
      ...sourceFold,
      ...foldProjection,
      file_title: sourceFold.file_title ?? foldProjection.file_title,
      file_frames: sourceFold.file_frames ?? [],
    };
  };

  /**
   * Every field that restores the Edit canvas from a crease-pattern document in a
   * saved `.osf`. The single source of truth shared by the CP-only load path and
   * the bundled-companion path, so the two cannot drift — the same discipline
   * `freshEditableCpState` applies to the blank-canvas paths.
   *
   * Divergence here is exactly what the companion path had lost: it restored the
   * document and its folded figures but not the saved `creaseColorMode`, viewport
   * (grid, snaps, line width), `toolMode`, or the `projectLoadId` bump. None of
   * those live in localStorage, so reopening a design bundled with an Edit crease
   * pattern silently reverted the crease colours and every grid setting, and left
   * the CP panel and undo stack without a fresh baseline.
   *
   * Scoped to the Edit canvas: it deliberately does NOT touch the design fields
   * (`project`, `pendingDesignChoice`, `status`, `activePanelId`) so it can install
   * a crease pattern alongside a design without unclaiming it.
   */
  const nativeCpEditorState = (
    nativeDocument: NativeCreasePatternDocument,
    documentState: OristudioCpDocumentState,
    camvResult: OristudioCpCommandResult | null,
    artifacts: NativeProjectFile['artifacts']
  ): Partial<WorkspaceState> => {
    // A file is the one place window ids arrive from outside this session, so it
    // is the one place the allocator has to be told about them. Without it the
    // next window created is handed an id a restored one already holds, and the
    // two share a fold. See `inlineSimulationIds`.
    //
    // Here rather than at each call site: it is inseparable from installing
    // `oristudioCpInlineSimulations` below, and this is the only place that does.
    noteInlineSimulationIds(nativeDocument.creasePattern.inlineSimulations);
    // The References plans saved with this crease pattern, for this load of it
    // alone: the side table answers to the load serial, so no other document
    // can be shown them. Here for the same reason as the line above.
    const planCache = artifacts.references;
    installReferencesPlanCache(
      planCache?.documentId === nativeDocument.id ? planCache.value : null,
      documentState.loadSerial
    );
    const restoredSelection = nativeDocument.viewState.selection ?? emptyOristudioCpSelection();
    // Folded figure ids, for the same reason: the file's, and every one its
    // layer order and spread bags name, so no figure folded this session takes
    // the id a record, a record a reload detached, or a spread was saved on.
    noteFoldedFigureIds([
      ...(nativeDocument.viewState.foldedFigures ?? []).map((figure) => figure.id),
      ...figureIdsInFoldedFigureLayerOrders(nativeDocument.extensions),
      ...figureIdsInFoldedFigureSpreads(nativeDocument.extensions),
    ]);
    // Each figure's saved layer order, attached when it is still that
    // figure's; the bag keeps the rest, written back as it came. Then each
    // figure's spread, and the scene a reopened figure draws it from, by the
    // same rule (`foldedFigureSpreads.ts`).
    const layerOrders = linkFoldedFigureLayerOrders(
      nativeDocument.extensions,
      nativeDocument.viewState.foldedFigures ?? []
    );
    const spreads = linkFoldedFigureSpreads(layerOrders.extensions, layerOrders.figures);
    // And the sheets' held spots, into the store, where history reaches them
    // (`heldFacesFile.ts`); the bag keeps the rest, written back as it came.
    const held = linkHeldSpots(spreads.extensions);
    const linked = { figures: spreads.figures, extensions: held.extensions };
    return {
      // Overridden field-by-field below; spread for the fold side table,
      // which hydration only refills for the incoming windows.
      ...discardCpDocumentState(),
      oristudioCpDocument: documentState,
      oristudioCpLineage: nativeDocument.creasePattern.lineage,
      // The file stores one array per annotation kind; the store holds one array
      // for all of them, because z-order and selection are shared across kinds.
      oristudioCpAnnotations: [
        ...nativeDocument.creasePattern.images,
        ...nativeDocument.creasePattern.textAnnotations,
        ...nativeDocument.creasePattern.suppressionRegions,
      ],
      oristudioCpSelectedAnnotationId: null,
      // Placement and provenance only. Each window's fold is rebuilt from the
      // loaded document by the caller's hydrate, and until then a window has no
      // mesh to draw.
      oristudioCpInlineSimulations: nativeDocument.creasePattern.inlineSimulations,
      oristudioCpFocusedInlineSimulationId: null,
      oristudioCpDocumentExtensions: linked.extensions,
      oristudioCpHeldSpots: held.heldSpots,
      oristudioCpCamvResult: camvResult,
      oristudioCpOperationDescriptors: documentState.operationDescriptors,
      oristudioCpError: null,
      cpLoadFailure: null,
      oristudioCpHistoryPast: [],
      oristudioCpHistoryFuture: [],
      oristudioCpSelection: restoredSelection,
      oristudioCpActiveDiagnosticId: null,
      oristudioCpRevision: 0,
      oristudioCpFoldedFigures: linked.figures,
      // One holder at the boundary, as `takeCanvasSelection` keeps it everywhere
      // else: a file that carries both a crease selection and an active figure
      // (hand-edited, or written before the rule) opens with the creases.
      oristudioCpActiveFoldedFigureId:
        cpSelectionSize(restoredSelection) > 0
          ? null
          : (nativeDocument.viewState.activeFoldedFigureId ?? null),
      creaseColorMode: nativeDocument.viewState.creaseColorMode ?? DEFAULT_CREASE_COLOR_MODE,
      oristudioCpViewport: {
        ...DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
        ...nativeDocument.viewState.viewport,
      },
      // Null (pre-v7 file, or a malformed camera) leaves the canvas to auto-fit.
      oristudioCpCamera: nativeDocument.viewState.camera ?? null,
      // No `toolMode` reset here either: this helper is documented as Edit-canvas
      // fields only, and the tree editor's tool belongs to the design. See the note
      // in freshCreasePattern.ts.
      // Re-baselines the CP panel and the undo stack against the document just
      // installed (see freshCreasePattern.ts).
      projectLoadId: get().projectLoadId + 1,
      // This document becomes the simulator's source, so whatever the previous
      // load left behind must not be simulated in its place.
      ...staleFoldArtifactResourceState(get().foldArtifactRevision),
      // References as the reader left it, when the file says how.
      ...restoredReferencesState(
        nativeDocument.viewState.references,
        documentState.loadSerial,
        get().referencesSettings
      ),
    };
  };

  const loadNativeCreasePattern = async (
    nativeDocument: NativeCreasePatternDocument,
    source: { filename: string; path?: string | null },
    artifacts: NativeProjectFile['artifacts']
  ) => {
    set({
      status: 'loading_engine',
      error: null,
      projectMessage: null,
      oristudioCpCamvResult: null,
    });
    const nativeSource = {
      format: 'osf' as const,
      filename: source.filename,
      path: source.path ?? null,
    };
    const creasePattern = nativeDocument.creasePattern;
    const restoredDocument = await restoreOristudioCpDocument(creasePattern.document, nativeSource);
    // The engine now owns the crease-pattern snapshot; drop this (potentially large)
    // parsed copy so it can be reclaimed before the canvas uploads to WebGL below,
    // keeping peak memory lower.
    (creasePattern as { document: unknown }).document = undefined;
    const checked = await refreshAlwaysOnCamvDiagnostics(restoredDocument);
    const documentState = checked.documentState;
    const fold =
      creasePattern.sourceFold ??
      creasePattern.foldProjection ??
      (await exportedEditableFoldProjection());
    if (!fold) throw new Error('Native crease-pattern project does not contain a FOLD projection');

    // A record of what the file says, not a re-import: the document is already in
    // the kernel, and whatever needs faces or a mesh builds them when it is used.
    const stored = storedImportedCreasePattern(fold, {
      format: 'fold',
      filename: `${nativeDocument.title || source.filename}.fold`,
      path: null,
    });
    const originalSource = importedSourceFromNativeSource(nativeDocument.creasePattern.source);
    const importedDocument = {
      ...stored,
      ...(originalSource ? { source: originalSource } : {}),
      // The FOLD this crease pattern was imported from, which only a project
      // that kept one has. The projection is this document exported: kept as
      // `sourceFold`, every save wrote it a second time.
      sourceFold: creasePattern.sourceFold ?? null,
    };
    set({
      ...nativeCpEditorState(nativeDocument, documentState, checked.camvResult, artifacts),
      // Everything below is the "this crease pattern is the whole project" part,
      // which the companion path must not apply — it would unclaim the design.
      workspaceTitle: nativeDocument.title || stored.title,
      // A CP-only project establishes no design; keep the Design chooser.
      ...discardAllDesigns(),
      importedCreasePattern: importedDocument,
      currentFileName: source.filename,
      currentFilePath: source.path ?? null,
      projectMessage: `Loaded ${source.filename}`,
      status: 'crease_pattern_ready',
      dirty: false,
      error: null,
      clipboardPasteCount: 0,
    });
    // After the document is in place: each restored window needs a fold
    // rebuilt from the creases just loaded, and the artifacts that produces
    // are shared. Not awaited — a window draws nothing until its fold arrives,
    // and blocking the open on twenty of them would freeze it for no benefit.
    void get().hydrateOristudioCpInlineSimulations();
  };

  const restoreNativeCreasePatternCompanion = async (
    nativeDocument: NativeCreasePatternDocument,
    source: { filename: string; path?: string | null },
    artifacts: NativeProjectFile['artifacts']
  ) => {
    const nativeSource = {
      format: 'osf' as const,
      filename: source.filename,
      path: source.path ?? null,
    };
    const restoredDocument = await restoreOristudioCpDocument(
      nativeDocument.creasePattern.document,
      nativeSource
    );
    const checked = await refreshAlwaysOnCamvDiagnostics(restoredDocument);
    // Only the Edit-canvas fields: the design has already claimed `project`,
    // the design tab's kind, and `status`.
    set(nativeCpEditorState(nativeDocument, checked.documentState, checked.camvResult, artifacts));
    void get().hydrateOristudioCpInlineSimulations();
  };

  const loadNativeProject = async (
    text: string,
    source: { filename: string; path?: string | null }
  ) => {
    const nativeProject = parseNativeProjectFile(text);
    const documents = readProjectDocuments(nativeProject.workspace);

    // What the open clears up front, kept so a failure can give it back.
    const kept = {
      nativeProjectExtensions: get().nativeProjectExtensions,
      nativeUnknownDesigns: get().nativeUnknownDesigns,
      ...pickProjectDocuments(get()),
    };
    const identity = { name: get().currentFileName, path: get().currentFilePath };

    // Retained for a lossless save round-trip: the file-level extension bag, and
    // any design whose kind this build could not read. The previous project's
    // documents (its diagram, its fold sequences) go too; the file's own are
    // installed last, once nothing else can reset them.
    set({
      nativeProjectExtensions: nativeProject.extensions,
      nativeUnknownDesigns: nativeProject.workspace.unknownDesigns,
      ...discardProjectDocuments(),
    });

    try {
      await installNativeProject(nativeProject, documents, source);
    } catch (error) {
      // Which project is current decides what a save after the failure writes.
      // A load that failed before the new file took over leaves the old project
      // standing — its crease pattern and its file path — so it gets back what
      // was cleared for the new one; without that, the next save rewrites the
      // old file without its diagram. One that failed after leaves the new file
      // current, so it gets the new file's diagram rather than none.
      const replaced =
        get().currentFileName !== identity.name || get().currentFilePath !== identity.path;
      if (replaced) documents.install(get);
      else set(kept);
      throw error;
    }
    documents.install(get);
  };

  /** Everything {@link loadNativeProject} installs besides the project documents (the diagram, the fold sequences). */
  const installNativeProject = async (
    nativeProject: ReturnType<typeof parseNativeProjectFile>,
    documents: ReadProjectDocument,
    source: { filename: string; path?: string | null }
  ) => {
    const { designs, creasePattern, activeDocumentId } = nativeProject.workspace;

    // A bundle that carries a crease pattern must not publish an empty Edit
    // canvas on the way to installing it — the Edit surface self-provisions into
    // any gap it sees, and each gap cost a blank document built and thrown away.
    const preserveEditCanvas = creasePattern !== null;

    // Opening a file replaces the whole workspace, so every design the previous
    // project held is forgotten before the new ones are adopted. Without this the
    // registry would keep their handles — and, worse, a reopened project reusing
    // an id would silently inherit the old design's parked text.
    await Promise.all(get().designTabs.map((tab) => forgetDesign(tab.id)));

    const tabs: DesignTab[] = designs.map((design) => {
      // Adopted, not hydrated: the design's engine handle is built on first
      // activation, so opening a twenty-design project costs one hydrate.
      adoptDesign(design.id, design.payload.text);
      return createDesignTabFromFile(design);
    });

    if (tabs.length === 0) {
      if (creasePattern) {
        // A crease-pattern-only project establishes no design; the Design
        // workspace keeps offering its chooser.
        await loadNativeCreasePattern(creasePattern, source, nativeProject.artifacts);
      } else if (documents.present) {
        await loadProjectDocumentsOnlyProject(nativeProject.workspace.title, source);
      } else {
        throw new ProjectFileFormatError(
          'project_file_damaged',
          'Ori Studio project contains neither a design, a crease pattern, a diagram nor a fold sequence'
        );
      }
      return;
    }

    const active = tabs.find((tab) => tab.id === activeDocumentId) ?? tabs[0];
    await installLoadedDesignTabs(tabs, active, nativeProject, source, preserveEditCanvas);

    if (creasePattern) {
      await restoreNativeCreasePatternCompanion(creasePattern, source, nativeProject.artifacts);
    }
  };

  /**
   * Open a project that holds only project documents — a diagram of pictures
   * uploaded by hand, no crease pattern and no design. The documents
   * themselves are installed by the caller, last.
   *
   * Every replacing effect of a crease-pattern open lives inside
   * `loadNativeCreasePattern`, and none of them would run here, so this does
   * them itself: the previous project's crease pattern, designs, title and file
   * path all go. Without that the next save would write the old crease pattern
   * beside the new diagram, over the old file.
   */
  const loadProjectDocumentsOnlyProject = async (
    title: string,
    source: { filename: string; path?: string | null }
  ) => {
    await get().clearOristudioCpDocument();
    set({
      ...discardAllDesigns(),
      importedCreasePattern: null,
      cpLoadFailure: null,
      projectLoadId: get().projectLoadId + 1,
      workspaceTitle: title,
      currentFileName: source.filename,
      currentFilePath: source.path ?? null,
      projectMessage: `Loaded ${source.filename}`,
      status: 'ready',
      dirty: false,
      error: null,
      clipboardPasteCount: 0,
    });
  };

  /**
   * Turn a file's design document into a tab.
   *
   * The kind was validated against the registry at parse time, so an unknown one
   * never reaches here — it stayed in `unknownDesigns`.
   */
  const createDesignTabFromFile = (design: NativeDesignDocumentV8): DesignTab => {
    const identity = {
      id: design.id,
      title: design.title,
      // Dropped rather than repaired when malformed, like the crease pattern's
      // `viewport` and `camera`: a corrupt layout opens with the kind's default,
      // it never fails the file. The dock also re-checks the shape before
      // restoring, so a layout written for a different set of panes is ignored.
      paneLayout: isRecord(design.viewState.paneLayout)
        ? (design.viewState.paneLayout as unknown as SerializedDockview)
        : null,
      // Only the active design is installed into the store on open; the rest are
      // registry text until visited. Without this they rendered as empty designs.
      pendingHydration: true,
    };
    if (design.payload.kind === 'box-pleat') {
      const symmetry = isRecord(design.viewState.symmetry)
        ? (design.viewState.symmetry as unknown as BpDocumentSymmetry)
        : undefined;
      return {
        ...identity,
        kind: 'box-pleat',
        boxPleat: createBoxPleatDesignState({
          symmetry: symmetry
            ? {
                ...defaultBpDocumentSymmetry(),
                ...symmetry,
                angle: BP_TREE_SYMMETRY_ANGLE,
                loc: { x: 0, y: 0 },
              }
            : undefined,
        }),
      };
    }
    if (design.payload.kind === 'explori') {
      // The tree and the query settings live in the payload text, so the tab
      // starts empty and the registry hydrates it. The chosen *result* is the
      // exception: it is saved whole, deliberately, so a reopened design still
      // has one without the network — but nothing read it back, because the
      // results pane derives its detail from `results[detailIndex]` and a fresh
      // state has neither. Seeding the list with the saved result is what makes
      // that persistence reachable.
      const selected = parseExploriDocument(design.payload.text).selected;
      return {
        ...identity,
        kind: 'explori',
        explori: createExploriDesignState(selected ? { results: [selected], detailIndex: 0 } : {}),
      };
    }
    return { ...identity, kind: 'treemaker', treemaker: createTreemakerDesignState() };
  };

  /**
   * Publish the loaded tabs, then materialize the active one.
   *
   * Only the active design is hydrated: the rest sit as parked text until the
   * user visits them, which is what keeps opening a many-design project cheap.
   */
  const installLoadedDesignTabs = async (
    tabs: DesignTab[],
    active: DesignTab,
    nativeProject: ReturnType<typeof parseNativeProjectFile>,
    source: { filename: string; path?: string | null },
    preserveEditCanvas: boolean
  ) => {
    set({
      // The active design is installed below, so it is not pending.
      designTabs: tabs.map((tab) =>
        tab.id === active.id ? { ...tab, pendingHydration: false } : tab
      ),
      activeDesignId: active.id,
      workspaceTitle: nativeProject.workspace.title,
      currentFileName: source.filename,
      currentFilePath: source.path ?? null,
      projectMessage: `Loaded ${source.filename}`,
      dirty: false,
      error: null,
      projectEstablished: true,
    });

    if (active.kind === 'treemaker') {
      const text = await serializeDesign(active.id, 'treemaker');
      if (text !== null) {
        await loadText(text, {
          title: active.title,
          filename: source.filename,
          path: source.path ?? null,
          preserveEditCanvas,
          replacesProject: false,
        });
        // `loadText` installs a fresh tab for the tree it loaded; put the file's
        // own tab set back, with the loaded design in place.
        set({
          designTabs: tabs.map((tab) => (tab.id === active.id ? activeDesignTab(get()) : tab)),
        });
        set({
          designTabs: get().designTabs.map((tab, index) => ({
            ...tab,
            id: tabs[index].id,
            title: tabs[index].title,
          })),
        });
      }
      return;
    }
    if (active.kind === 'box-pleat') {
      const text = await serializeDesign(active.id, 'box-pleat');
      if (text !== null) {
        await get().loadOristudioBpProjectFromFile(
          text,
          { filename: source.filename, path: source.path ?? null },
          {
            symmetry: isRecord(active.boxPleat.symmetry) ? active.boxPleat.symmetry : undefined,
            preserveEditCanvas,
          }
        );
        set({ designTabs: get().designTabs.length === tabs.length ? get().designTabs : tabs });
      }
    }
  };

  const currentTreeTmd5Text = async () => {
    const { api, treeHandle, initializedSnapshot } = await ensureTreeHandle();
    if (initializedSnapshot) {
      set(syncTreemakerProject(get(), initializedSnapshot, selectProject(get()).title));
    }
    return api.saveTmd5(treeHandle);
  };

  const nativeSaveTarget = () => {
    const canOverwriteNative = isNativeProjectFilename(get().currentFileName);
    const suggestedName = canOverwriteNative
      ? get().currentFileName
      : defaultNativeFilename(get().workspaceTitle);
    return {
      suggestedName,
      path: canOverwriteNative ? get().currentFilePath : null,
    };
  };

  /**
   * Where this document came from, as recorded *inside* the file being written.
   *
   * The same field the app saves to is not always something to write down: in the
   * browser it is a save-target token, meaningful only to the page that minted
   * it. Read it through here at every serialization site, so a `.osf` never
   * carries a reference that resolves nowhere.
   */
  const nativeSourcePath = () => filesystemPathOrNull(get().currentFilePath);

  /** The same guard, for a source object being written into a file. */
  const sourceWithoutSaveTarget = <T extends { path: string | null } | null | undefined>(
    source: T
  ): T => (source ? ({ ...source, path: filesystemPathOrNull(source.path) } as T) : source);

  /**
   * How much picture data the file being written embeds: the Edit canvas's
   * images and the diagram's pictures. Read before the save dialog opens, so the
   * notice describes what was written rather than what changed while it was up.
   */
  const embeddedPictureBytes = () =>
    totalCpImageBytes(get().oristudioCpAnnotations.filter(isImageAnnotation)) +
    projectDocumentDataBytes(get());

  /** "Saved …", with a soft, non-blocking notice when the file embeds a lot. */
  const savedMessageFor = (name: string, embeddedBytes: number) =>
    embeddedBytes > IMAGE_TOTAL_BYTES_WARN
      ? `Saved ${name} — embeds ~${Math.round(
          embeddedBytes / (1024 * 1024)
        )} MB of images and may be slow to open or sync.`
      : `Saved ${name}`;

  /**
   * Serialize every design tab into one `.osf`, plus the Edit crease pattern
   * and the diagram. Also the writer for a project that holds only a diagram:
   * with no design and no crease pattern it writes just that.
   *
   * Every design goes through its kind's codec — the same `serialize` that
   * eviction and undo already use — so a design that is currently parked (its
   * engine handle evicted) saves from its parked text without being rehydrated
   * first. A tab that has chosen no method contributes nothing; it is a chooser,
   * not a design.
   */
  const saveNativeWorkspaceProject = async (
    fileService: FileService,
    forceSaveAs: boolean
  ): Promise<SaveFileResult | null> => {
    const tabs = get().designTabs;
    const activeId = get().activeDesignId;

    /**
     * Serialize the design the user is looking at, straight from the live engine.
     *
     * The registry only knows a design it created, adopted, or hydrated, and the
     * current create paths still build their handle through the engine runtime
     * directly — so the active design is routinely one the registry has never
     * seen. Until those paths acquire through the registry (the rest of 2d), the
     * live export is the source of truth for the active tab, and the registry is
     * for every other one.
     */
    const serializeActiveDesign = async (kind: DesignKindId): Promise<string | null> => {
      if (kind === 'treemaker') {
        return selectProject(get()).nodes.length > 0 ? currentTreeTmd5Text() : null;
      }
      return selectOristudioBpDocument(get()) ? exportOristudioBpProjectAsBps() : null;
    };

    const designs = (
      await Promise.all(
        tabs.map(async (tab) => {
          if (tab.kind === null) return null;
          const text =
            (await serializeDesign(tab.id, tab.kind)) ??
            (tab.id === activeId ? await serializeActiveDesign(tab.kind) : null);
          if (text === null) return null;
          return {
            id: tab.id,
            title: tab.title,
            kind: tab.kind,
            text,
            format: designPayloadFormat(tab.kind),
            viewState: {
              // How this design was being looked at. Per design rather than per
              // workspace, so reopening a project restores each tab's own pane
              // arrangement — including one whose kind lays out differently.
              ...(tab.paneLayout ? { paneLayout: tab.paneLayout } : {}),
              ...(tab.kind === 'box-pleat'
                ? { symmetry: bpDocumentSymmetry(tab.boxPleat.symmetry) }
                : {}),
            },
          };
        })
      )
    ).filter((design): design is NonNullable<typeof design> => design !== null);

    const creasePatternCompanion = get().oristudioCpDocument
      ? await currentEditableCreasePatternProjectInput(get().currentFileName, nativeSourcePath())
      : null;
    const embeddedBytes = embeddedPictureBytes();
    // The project documents as written, so an edit made while the dialog is up leaves the project unsaved.
    const written = get();

    const contents = serializeNativeProjectFile(
      createNativeProjectFile({
        workspaceTitle: get().workspaceTitle,
        filename: get().currentFileName,
        path: nativeSourcePath(),
        designs,
        // Only a design the file holds: an active chooser tab, or none at all in
        // a diagram-only project, would name a document that is not there.
        activeDesignId: designs.some((design) => design.id === activeId) ? activeId : undefined,
        unknownDesigns: get().nativeUnknownDesigns,
        creasePattern: creasePatternCompanion,
        ...projectDocumentFileValues(get()),
        workspaceViewState: projectDocumentViewState(get()),
        extensions: get().nativeProjectExtensions,
        appVersion: APP_VERSION,
      })
    );
    const target = nativeSaveTarget();
    const result = await fileService.saveTextFile({
      title: forceSaveAs ? 'Save Ori Studio Project As' : 'Save Ori Studio Project',
      contents,
      suggestedName: target.suggestedName,
      path: forceSaveAs ? null : target.path,
      extensions: [NATIVE_PROJECT_EXTENSION],
      reusableTarget: true,
    });
    if (!result) return null;
    // `activeId`, captured before any of this: saving goes through a file dialog
    // the user can leave open, and stamping the saved filename onto whichever
    // design is in front when it returns would mark a *different* design clean
    // under a name it was never saved as.
    const document = selectOristudioBpDocument(get(), activeId);
    set({
      currentFileName: result.name,
      currentFilePath: result.path,
      dirty: projectDocumentsChangedSince(written, get()),
      projectMessage: savedMessageFor(result.name, embeddedBytes),
      ...layerOrdersAfterSave(creasePatternCompanion),
      ...(document
        ? {
            ...patchBoxPleatDesign(
              get(),
              {
                document: {
                  ...document,
                  dirty: false,
                  source: {
                    ...document.source,
                    filename: result.name,
                    path: filesystemPathOrNull(result.path),
                  },
                },
              },
              activeId
            ),
          }
        : {}),
    });
    return result;
  };

  /**
   * The References workspace as the file keeps it: the reader's state and the
   * plan cache. Neither is ever worth a failed save — it is where the reader
   * was and what was planned, not the design — so anything that goes wrong
   * here is reported and the file is written without them.
   */
  const referencesForSave = async (documentState: OristudioCpDocumentState) => {
    try {
      const side = referencesResultsSnapshot();
      return {
        referencesReaderState: referencesReaderStateFor({
          settings: get().referencesSettings,
          defaults: DEFAULT_REFERENCES_SETTINGS,
          view: get().referencesView,
          selectedSheet: chosenSheet(side.frames?.analysis ?? null, get().referencesSelectedSheet),
          target: get().referencesTarget,
          restore: get().referencesRestore,
          loadSerial: documentState.loadSerial,
          frames: side.frames,
          plan: side.plan,
        }),
        referencesPlanCache: await referencesPlanCacheForSave(
          documentState.loadSerial,
          documentState.geometry
        ),
      };
    } catch (error) {
      reportError(error, { surface: 'references:save' });
      return { referencesReaderState: null, referencesPlanCache: null };
    }
  };

  /**
   * The layer order and spread bags the session holds once `input` is saved:
   * what the save wrote (`foldedFigureLayerOrdersAfterSave`,
   * `foldedFigureSpreadsAfterSave`), so an entry it dropped stays dropped.
   * Nothing when the bag was replaced meanwhile, by another document opened
   * while the save dialog was up.
   */
  const layerOrdersAfterSave = (
    input: {
      extensions?: Record<string, unknown>;
      foldedFigures: OristudioCpFoldedFigureEntry[];
    } | null
  ): Partial<WorkspaceState> =>
    input?.extensions && input.extensions === get().oristudioCpDocumentExtensions
      ? {
          oristudioCpDocumentExtensions: foldedFigureSpreadsAfterSave(
            foldedFigureLayerOrdersAfterSave(input.extensions, input.foldedFigures),
            input.foldedFigures
          ),
        }
      : {};

  /**
   * The figures as the save writes them: a spread figure's live fold read
   * for the paper scene its spread is drawn from once reopened
   * (`foldedFiguresWithLiveSpreadScenes`), through the runtime, never the
   * canvas's side table. With the document's aux lines as they stand, as the
   * canvas draws them, and only from a handle that shows the figure's own
   * layer order (an undo of Another solution leaves it on the later one).
   */
  const foldedFiguresForSave = (): Promise<OristudioCpFoldedFigureEntry[]> => {
    const documentHandle = get().oristudioCpDocument?.handle ?? null;
    return foldedFiguresWithLiveSpreadScenes(
      get().oristudioCpFoldedFigures,
      (handle) => getOristudioCpFoldedFigurePaperScene(handle, documentHandle),
      (error) => reportError(error, { surface: 'folded-figure-spread:save' }),
      getOristudioCpFoldedFigureSnapshot
    ).then(foldedFiguresWithSpatialScenes);
  };

  const currentEditableCreasePatternProjectInput = async (
    filename: string,
    path: string | null
  ) => {
    const documentState = get().oristudioCpDocument;
    if (!documentState) return null;
    const foldProjection = await exportedEditableFoldProjection();
    const sourceFold = sourceFoldWithCurrentProjection(
      get().importedCreasePattern?.sourceFold,
      foldProjection
    );
    return {
      title:
        documentState.summary.title || get().importedCreasePattern?.title || get().workspaceTitle,
      filename,
      path,
      document: documentState.document,
      // The document's own recorded origin, which is written into the file and
      // read back — so it holds a real path or nothing. Opening now mints a save
      // target too, so this is where a browser token would otherwise reach disk.
      source: sourceWithoutSaveTarget(get().importedCreasePattern?.source ?? documentState.source),
      foldProjection,
      sourceFold,
      foldArtifacts: get().foldArtifacts,
      creaseColorMode: get().creaseColorMode,
      selection: get().oristudioCpSelection,
      viewport: get().oristudioCpViewport,
      camera: get().oristudioCpCamera,
      foldedFigures: await foldedFiguresForSave(),
      activeFoldedFigureId: get().oristudioCpActiveFoldedFigureId,
      ...(await referencesForSave(documentState)),
      lineage: get().oristudioCpLineage ?? importedCpLineage(),
      images: get().oristudioCpAnnotations.filter(isImageAnnotation),
      textAnnotations: get().oristudioCpAnnotations.filter(isTextAnnotation),
      suppressionRegions: get().oristudioCpAnnotations.filter(isSuppressionRegionAnnotation),
      inlineSimulations: get().oristudioCpInlineSimulations,
      // Carried through for the same reason the design writer carries them: a
      // project written by a newer build may hold designs this one has no
      // descriptor for, and saving over the file must not delete them.
      unknownDesigns: get().nativeUnknownDesigns,
      fileExtensions: get().nativeProjectExtensions,
      extensions: get().oristudioCpDocumentExtensions,
      heldSpots: await heldSpotsForSave(documentState),
      ...projectDocumentFileValues(get()),
      workspaceViewState: projectDocumentViewState(get()),
      appVersion: APP_VERSION,
    };
  };

  /**
   * The sheets' held spots as the save writes them: each keyed again to its
   * sheet as it is now (`reanchoredHeldSpots`), so a sheet edited in place
   * and then moved is found again after the reload. The file's alone: the
   * session keeps its own, and an unresolved spot or a newer build's goes as
   * it came. With no spot there is nothing to ask the kernel for.
   */
  const heldSpotsForSave = async (
    documentState: OristudioCpDocumentState
  ): Promise<readonly HeldSpotEntry[]> => {
    const live = get().oristudioCpHeldSpots;
    if (live.length === 0) return live;
    const index = await ensureCpSheetIndex(documentState.document);
    return index ? reanchoredHeldSpots(documentState.document, index, live) : live;
  };

  // Superset-feature guard: warn before an Oriedita-compatible export drops data
  // it cannot store (images, and future superset features). `.osf` save is
  // lossless and never calls this. Returns `true` *synchronously* when there is
  // nothing to lose, so a lossless export keeps whatever confirm timing it had;
  // otherwise returns a Promise resolving to the user's choice. Callers use the
  // `gate !== true && !(await gate)` idiom so the no-loss path never awaits.
  const guardExportLoss = (format: ExportFormat): true | Promise<boolean> => {
    const warnings = collectExportLossWarnings(format, {
      images: get().oristudioCpAnnotations.filter(isImageAnnotation),
      richText: get().oristudioCpAnnotations.filter(isTextAnnotation),
      suppressionRegions: get().oristudioCpAnnotations.filter(isSuppressionRegionAnnotation),
      inlineSimulations: get().oristudioCpInlineSimulations,
      lineSegments: get().oristudioCpDocument?.document.crease_pattern.line_segments ?? [],
      foldedFigures: get().oristudioCpFoldedFigures,
      bpSymmetry: selectOristudioBpSymmetry(get()),
    });
    if (warnings.length === 0) return true;

    // Some losses are refused rather than confirmed. Dropping an image still
    // leaves a crease pattern that means what it meant; dropping a fold angle
    // changes what the pattern *is*, and the re-imported file gives no hint that
    // anything was lost. So there is no "export anyway" for those.
    const blocking = blockingExportLoss(warnings);
    if (blocking.length > 0) {
      // A dead-end "OK" would leave the user where they started, so the
      // affirmative button does the thing the message recommends: FOLD is the
      // one interchange format that carries a fold angle. Re-entering the guard
      // for `fold` is safe -- it is not in the blocking list, so this cannot
      // recurse.
      return requestConfirmation({
        title: i18n.t('dialogs:exportLoss.blockedTitle', 'Can’t export to {{format}}', {
          format: exportFormatLabel(format),
        }),
        message: i18n.t(
          'dialogs:exportLoss.blockedMessage',
          'The {{format}} format can’t store {{features}}, and re-importing would silently read every crease as a full fold. FOLD stores them, and .osf keeps everything.',
          { format: exportFormatLabel(format), features: describeExportLoss(i18n.t, blocking) }
        ),
        confirmLabel: i18n.t('dialogs:exportLoss.blockedConfirm', 'Export FOLD instead'),
        cancelLabel: i18n.t('dialogs:common.cancel', 'Cancel'),
      }).then(async (useFold) => {
        if (useFold) await get().exportFold();
        // Either way the requested format is not written.
        return false;
      });
    }

    return requestConfirmation({
      title: i18n.t('dialogs:exportLoss.title', 'Some features can’t be exported'),
      message: i18n.t(
        'dialogs:exportLoss.message',
        'This project uses features the {{format}} format can’t store. They’ll be omitted from the export: {{features}}.',
        { format: exportFormatLabel(format), features: describeExportLoss(i18n.t, warnings) }
      ),
      confirmLabel: i18n.t('dialogs:exportLoss.confirm', 'Export anyway'),
      cancelLabel: i18n.t('dialogs:common.cancel', 'Cancel'),
    });
  };

  const saveEditableCreasePatternAsOri = async (
    fileService: FileService
  ): Promise<SaveFileResult | null> => {
    const documentState = get().oristudioCpDocument;
    if (!documentState) return null;
    const contents = await exportOristudioCpDocumentAsOri(
      flattenTextAnnotations(get().oristudioCpAnnotations)
    );
    const importedCreasePattern = get().importedCreasePattern;
    const result = await fileService.saveTextFile({
      title: 'Save Oriedita ORI Document',
      contents,
      suggestedName: ensureExtension(get().currentFileName, 'ori'),
      path: get().currentFilePath,
      extensions: ['ori'],
      reusableTarget: true,
    });
    if (!result) return null;

    const source = {
      format: 'ori' as const,
      filename: result.name,
      // A document's source is written into files and read back, so it records a
      // real path or nothing — never the browser's save-target token, which
      // `currentFilePath` keeps for the next save.
      path: filesystemPathOrNull(result.path),
    };
    setOristudioCpDocumentSource(source);
    set({
      currentFileName: result.name,
      currentFilePath: result.path,
      dirty: false,
      projectMessage: `Saved ${result.name}`,
      importedCreasePattern: importedCreasePattern
        ? {
            ...importedCreasePattern,
            source,
          }
        : null,
      oristudioCpDocument: {
        ...documentState,
        source,
      },
    });
    return result;
  };

  const saveEditableCreasePatternAsOrh = async (
    fileService: FileService
  ): Promise<SaveFileResult | null> => {
    const documentState = get().oristudioCpDocument;
    if (!documentState) return null;
    if (!(await confirmLossyOrhWrite())) return null;
    const contents = await exportOristudioCpDocumentAsOrh(
      flattenTextAnnotations(get().oristudioCpAnnotations)
    );
    const importedCreasePattern = get().importedCreasePattern;
    const result = await fileService.saveTextFile({
      title: 'Save Oriedita ORH Document',
      contents,
      suggestedName: ensureExtension(get().currentFileName, 'orh'),
      path: get().currentFilePath,
      extensions: ['orh'],
      reusableTarget: true,
    });
    if (!result) return null;

    const source = {
      format: 'orh' as const,
      filename: result.name,
      path: filesystemPathOrNull(result.path),
    };
    setOristudioCpDocumentSource(source);
    set({
      currentFileName: result.name,
      currentFilePath: result.path,
      dirty: false,
      projectMessage: `Saved ${result.name}`,
      importedCreasePattern: importedCreasePattern
        ? {
            ...importedCreasePattern,
            source,
          }
        : null,
      oristudioCpDocument: {
        ...documentState,
        source,
      },
    });
    return result;
  };

  const saveEditableCreasePattern = async (
    fileService: FileService,
    forceSaveAs: boolean
  ): Promise<SaveFileResult | null> => {
    const documentState = get().oristudioCpDocument;
    if (!documentState) {
      set({
        error: {
          code: 'invalid_operation',
          message: 'No editable crease-pattern document is loaded',
        },
        projectMessage: null,
      });
      return null;
    }
    // An Oriedita file has nowhere to put a project document (a diagram, a fold
    // sequence), so a project that has one is saved as `.osf` instead — through a dialog,
    // because the target is not a native file (`nativeSaveTarget`), never over
    // the `.ori` it came from.
    const keepsOriedita = !forceSaveAs && !hasProjectDocument(get());
    if (keepsOriedita && isOrieditaOriFilename(get().currentFileName)) {
      return saveEditableCreasePatternAsOri(fileService);
    }
    if (keepsOriedita && isOrieditaOrhFilename(get().currentFileName)) {
      return saveEditableCreasePatternAsOrh(fileService);
    }

    const input = await currentEditableCreasePatternProjectInput(
      get().currentFileName,
      nativeSourcePath()
    );
    if (!input) return null;
    const embeddedBytes = embeddedPictureBytes();
    const written = get();
    const contents = serializeNativeProjectFile(createNativeCreasePatternProjectFile(input));
    const target = nativeSaveTarget();
    const result = await fileService.saveTextFile({
      title: forceSaveAs ? 'Save Ori Studio Project As' : 'Save Ori Studio Project',
      contents,
      suggestedName: target.suggestedName,
      path: forceSaveAs ? null : target.path,
      extensions: [NATIVE_PROJECT_EXTENSION],
      reusableTarget: true,
    });
    if (!result) return null;

    const source = {
      format: 'osf' as const,
      filename: result.name,
      path: filesystemPathOrNull(result.path),
    };
    setOristudioCpDocumentSource(source);
    set({
      currentFileName: result.name,
      currentFilePath: result.path,
      dirty: projectDocumentsChangedSince(written, get()),
      projectMessage: savedMessageFor(result.name, embeddedBytes),
      ...layerOrdersAfterSave(input),
      oristudioCpDocument: {
        ...documentState,
        source,
      },
    });
    return result;
  };

  // Land every successful open in the same workspace, whatever the file format.
  // Each format's loader activates a workspace of its own as it installs state,
  // so without this the landing was whichever loader happened to run last: an
  // `.osf` holding a design plus an Edit crease pattern dispatches on its design
  // document and always opened on Design, even when the crease pattern was the
  // surface being worked on. Applied here so File › Open, the start screen, the
  // drop handler, and the desktop open-with handler cannot disagree — the latter
  // three navigate to `currentWorkspacePath()`, which follows this decision
  // rather than making a second one.
  // The landing settles the pane as well as the workspace, because
  // `activateWorkspace` reconciles on every path.
  //
  // Each loader used to write `activePanelId` for itself as it installed state —
  // a guess made before the landing was known. When the guess disagreed with the
  // landing, nothing corrected it, and an `.osf` carrying a design plus a crease
  // pattern opened while Edit was already on screen left the pane reading
  // `design` over the CP canvas: the toolbar offered the BP verbs and every Edit
  // shortcut resolved to nothing.
  //
  // A caller may name the landing (`openProject`'s `landing`) when it knows the
  // surface the file is for: the Diagram's example opens on its diagram, though
  // it holds a crease pattern. Named here, not activated after the open, so the
  // open makes one transition rather than passing through Edit on the way.
  const applyLandingWorkspace = (landing?: WorkspaceId) => {
    if (get().status === 'error') return;
    useLayoutStore.getState().activateWorkspace(landing ?? landingWorkspace(get()));
  };

  // Route a native save/save-as by the documents that exist, NOT by the pane in
  // focus. The Edit crease-pattern canvas is always focusable, so keying off the
  // active view would drop the design whenever the user saved from Edit. If any
  // design is present (a TreeMaker tree and/or a Box-Pleat design), save a native
  // `.osf` bundling every design plus the Edit crease pattern as a companion; a
  // bare crease pattern (no design) saves as a CP project, preserving its
  // Oriedita-sourced `.ori`/`.orh` save-as special cases.
  /**
   * Discard every open design — registry entries and tabs together.
   *
   * What "this file / this action establishes no design" means once a workspace
   * can hold several. Each of these sites used to spread
   * `clearActiveDesignContent`, which clears **one** tab: identical while one
   * design could be open, and silently wrong afterwards. Opening a
   * crease-pattern-only project left the previous project's other designs in the
   * strip — pointing at engine documents the load had already forgotten — and the
   * next save wrote them into the new file.
   */
  const discardAllDesigns = () => {
    const state = get();
    void Promise.all(state.designTabs.map((tab) => forgetDesign(tab.id)));
    return resetDesignTabs(state);
  };

  /**
   * Whether the save left the user nothing to see.
   *
   * A download hands the file to the browser, which announces it in its own
   * download UI. The File System Access API writes the file directly, with
   * nothing at all to show for it — which is the point of it, and also why the
   * toast is the only confirmation there is. A null path is the download
   * fallback: nothing to write to a second time, nothing to confirm.
   *
   * Desktop saves silently too. It is deliberately not included: it has always
   * behaved this way, and this is scoped to the browser change.
   */
  const savedWithoutTrace = (fileService: FileService, result: SaveFileResult) =>
    fileService.surface === 'web' && result.path !== null;

  const saveActiveProject = async (fileService: FileService, forceSaveAs: boolean) => {
    // "Is there a design" is a question about the **tabs**, not about the active
    // one's content. It used to ask whether the active design had nodes or a BP
    // document, which with tabs means saving from an empty-but-real design tab —
    // one just created, or one whose engine is still loading — would write a
    // crease-pattern project and drop every other design in the workspace. A tab
    // that has chosen a kind *is* a design; only a lone untouched chooser is not.
    const hasDesign = get().designTabs.some((tab) => tab.kind !== null);
    // A project document (a diagram, a fold sequence) with no crease pattern beside it has no
    // Edit document to save through, so it takes the workspace writer, which
    // writes whatever exists. A read-only imported pattern (one the editor
    // could not take) is not among what it writes — nothing in the `.osf`
    // holds one — so it stays in its own file, which this never overwrites:
    // the target is always a `.osf` (`nativeSaveTarget`). Nothing the user made
    // is left out; the diagram is.
    const documentsOnly = get().oristudioCpDocument === null && hasProjectDocument(get());
    const result =
      hasDesign || documentsOnly
        ? await saveNativeWorkspaceProject(fileService, forceSaveAs)
        : await saveEditableCreasePattern(fileService, forceSaveAs);
    // Both branches write the native .osf; a null result means the user
    // cancelled the save dialog. `file exported` deliberately skips osf.
    if (!result) return false;
    track('project saved', { format: 'osf' });
    if (savedWithoutTrace(fileService, result)) set({ savedNotice: result.name });
    return true;
  };

  /**
   * Report a design tab's lifecycle.
   *
   * The tab's **name is never sent** — it is user-authored text, which the
   * privacy contract puts in the same class as a filename. What is worth knowing
   * is whether anyone opens more than one design and how many, so the count goes
   * out bucketed and nothing else does.
   */
  const trackDesignTabOpened = (source: DesignTabSource, openCount: number) => {
    track('design tab opened', {
      source,
      open_count_bucket: bucketCount(openCount, DESIGN_TAB_COUNT_BUCKETS),
    });
  };

  return {
    // Nothing has been authored yet, so no method has been chosen — `/design`
    // and the workspace rail both offer the chooser until one is. (The pair this
    // replaced started at `pendingDesignChoice: false` + `workflowTarget:
    // 'treemaker'`, which claimed Circle-packed for a project that did not exist;
    // bare `/design` only showed the chooser because the route overwrote the
    // claim on arrival.)
    ...initialDesignTabs(),
    workspaceTitle: 'Untitled',
    historyBusy: false,
    oristudioCpHistoryBusy: false,
    oristudioBpHistoryBusy: false,
    projectEstablished: false,
    activePanelId: null,
    activeEditingContext: 'treemaker-tree',
    importedCreasePattern: null,
    oristudioCpDocument: null,
    oristudioCpLineage: null,
    oristudioCpOperationDescriptors: [],
    oristudioCpError: null,
    cpLoadFailure: null,
    oristudioCpCamvResult: null,
    oristudioCpHistoryPast: [],
    oristudioCpHistoryFuture: [],
    nativeProjectExtensions: {},
    nativeUnknownDesigns: [],
    oristudioCpDocumentExtensions: {},
    projectLoadId: 0,
    currentFilePath: null,
    currentFileName: defaultNativeFilename('Untitled'),
    projectMessage: null,
    savedNotice: null,
    oristudioCpShareDraft: null,
    pendingSharedCp: null,
    openingSharedCp: false,
    status: 'loading_engine',
    dirty: false,
    engineReady: false,
    error: null,
    ...emptyFoldArtifactResourceState(),

    initEngine: async () => {
      set({ status: 'loading_engine', error: null });
      try {
        const operationDescriptors = await getOristudioCpOperationDescriptors().catch(() => []);
        const api = await getEngine();
        const snapshot = await initializeBlankTree(api);
        // A document may already have been established while the engine was
        // loading — an imported CP, or an editable CP the Edit surface
        // provisioned for itself on a cold `/edit`. Mark the engine ready but do
        // not run the blank-tree reset below, which would clobber that document
        // (and cause the Edit canvas to re-provision with a visible flash).
        if (get().importedCreasePattern || get().oristudioCpDocument) {
          set({ engineReady: true, oristudioCpOperationDescriptors: operationDescriptors });
          return;
        }
        await releaseEditableCreasePattern();
        set({
          ...discardCpDocumentState(),
          // `syncTreemakerProject`, not an install: booting the engine seeds a
          // *handle*, it does not choose a design method. Installing here would
          // claim `kind: 'treemaker'` on the chooser tab that `initialDesignTabs`
          // deliberately left empty, so a cold start would land on the tree
          // editor instead of the "Start a new design" chooser.
          ...syncTreemakerProject(get(), snapshot, selectProject(get()).title),
          status: statusFromSnapshot(snapshot),
          ...emptyFoldArtifactResourceState(),
          importedCreasePattern: null,
          oristudioCpDocument: null,
          oristudioCpLineage: null,
          oristudioCpOperationDescriptors: operationDescriptors,
          oristudioCpError: null,
          oristudioCpCamvResult: null,
          oristudioCpHistoryPast: [],
          oristudioCpHistoryFuture: [],
          projectLoadId: get().projectLoadId + 1,
          oristudioCpSelection: emptyOristudioCpSelection(),
          oristudioCpActiveDiagnosticId: null,
          oristudioCpRevision: 0,
          // A project document is not the engine's to reset: on a cold
          // `/diagram` the author can write a step before the engine is up, and
          // that edit is still unsaved.
          dirty: hasProjectDocument(get()) && get().dirty,
          ...emptyFoldArtifactResourceState(),
        });
      } catch (error) {
        set({ status: 'error', error: engineError(error), engineReady: false });
      }
    },

    createNewProject: async (options = {}) => {
      const preserveEditCanvas = options.preserveEditCanvas ?? false;
      // Reports whether a project now exists, for the same reason the box-pleat
      // and ExplOri creators do: `chooseDesignMethod` cannot tell a refused
      // discard or a dead engine from a success otherwise, and the chooser it
      // answers to would spin forever. Callers that ignore it are unaffected.
      if (rejectDisabled('file.new')) return false;
      // When preserving the Edit canvas (design-method chooser) there is nothing
      // to discard and the CP handle must stay alive, so skip the prompt + release.
      if (!preserveEditCanvas && !(await confirmDiscardDirty(() => get().dirty))) return false;
      set({ status: 'loading_engine', error: null, projectMessage: null });
      try {
        if (!preserveEditCanvas) await releaseEditableCreasePattern();
        const api = await getEngine();
        const snapshot = await createBlankTree(api);
        // File>New clears the Edit canvas back to blank. The design-method chooser
        // instead preserves the always-live canvas (its CP wasm handle is never
        // released), so it omits every CP reset and keeps the live document's fold
        // artifacts — spread last so they win over projectStateFromSnapshot's empty
        // fold state. Grouping the resets under one conditional means a newly added
        // oristudioCp* field is preserved automatically, with no capture list to
        // keep in sync.
        const editCanvasState = preserveEditCanvas
          ? pickFoldArtifactResourceState(get())
          : {
              ...discardCpDocumentState(),
              importedCreasePattern: null,
              oristudioCpDocument: null,
              oristudioCpLineage: null,
              oristudioCpError: null,
              oristudioCpCamvResult: null,
              oristudioCpHistoryPast: [],
              oristudioCpHistoryFuture: [],
              oristudioCpSelection: emptyOristudioCpSelection(),
              oristudioCpActiveDiagnosticId: null,
              oristudioCpRevision: 0,
              oristudioCpDocumentExtensions: {},
              creaseColorMode: DEFAULT_CREASE_COLOR_MODE,
              oristudioCpCamera: null,
              ...emptyFoldArtifactResourceState(),
              ...discardProjectDocuments(),
            };
        set({
          // Installing a tree replaces the tab's arm outright, so any box-pleat
          // document it held is gone by construction.
          ...projectStateFromSnapshot(get(), snapshot, 'Untitled'),
          workspaceTitle: 'Untitled',
          nativeProjectExtensions: {},
          projectLoadId: get().projectLoadId + 1,
          currentFileName: defaultNativeFilename('Untitled'),
          currentFilePath: null,
          projectMessage: null,
          // The chooser adds a design to the project it is in; work already
          // unsaved there — a crease pattern, a diagram — is still unsaved.
          dirty: preserveEditCanvas && get().dirty,
          clipboardPasteCount: 0,
          ...editCanvasState,
        });
        const layout = useLayoutStore.getState();
        layout.activateWorkspace('design');
        // Rebuild the Design layout if switching variant (e.g. NUX or box-pleat
        // -> circle-packed) so the TreeMaker side panes are correct and no BP
        // Editor pane lingers.
        // Only real File > New is a "project opened"; the design-method chooser
        // (preserveEditCanvas) is recorded as `design method chosen` instead.
        if (!preserveEditCanvas) track('project opened', { source: 'new' });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    loadStarterProject: async () => {
      if (!(await confirmDiscardDirty(() => get().dirty))) return;
      set({ status: 'loading_engine', error: null, projectMessage: null });
      try {
        await releaseEditableCreasePattern();
        const api = await getEngine();
        const snapshot = await createStarterTree(api);
        set({
          ...discardCpDocumentState(),
          ...projectStateFromSnapshot(get(), snapshot, 'Three terminal flaps'),
          workspaceTitle: 'Three terminal flaps',
          importedCreasePattern: null,
          oristudioCpDocument: null,
          oristudioCpLineage: null,
          oristudioCpError: null,
          oristudioCpCamvResult: null,
          oristudioCpHistoryPast: [],
          oristudioCpHistoryFuture: [],
          projectLoadId: get().projectLoadId + 1,
          currentFileName: defaultNativeFilename('three-terminal-flaps'),
          currentFilePath: null,
          projectMessage: 'Loaded starter project',
          oristudioCpSelection: emptyOristudioCpSelection(),
          oristudioCpActiveDiagnosticId: null,
          oristudioCpRevision: 0,
          creaseColorMode: DEFAULT_CREASE_COLOR_MODE,
          oristudioCpCamera: null,
          ...emptyFoldArtifactResourceState(),
          ...discardProjectDocuments(),
          dirty: false,
          clipboardPasteCount: 0,
        });
        useLayoutStore.getState().activateWorkspace('design');
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
      }
    },

    createNewCreasePattern: async () => {
      if (rejectDisabled('file.new')) return;
      if (!(await confirmDiscardDirty(() => get().dirty))) return;
      set({ status: 'loading_engine', error: null, projectMessage: null });
      try {
        await releaseEditableCreasePattern();
        const documentState = await createBlankOristudioCpDocument();
        set({
          // Shared "fresh blank CP" editor state (activePanelId, history reset,
          // projectLoadId bump, fold-artifact invalidation, …) — the same bundle
          // the Edit self-provision uses.
          ...freshEditableCpState(documentState, get()),
          workspaceTitle: documentState.summary.title ?? 'Untitled CP',
          // Creating a bare CP establishes no design, so the Design workspace
          // keeps offering the method chooser (Circle-packed vs Box-pleated).
          ...discardAllDesigns(),
          ...discardProjectDocuments(),
          importedCreasePattern: null,
          currentFileName: defaultNativeFilename(documentState.summary.title ?? 'Untitled CP'),
          currentFilePath: null,
          projectMessage: null,
          nativeProjectExtensions: {},
          // `status: 'crease_pattern_ready'` comes from `freshEditableCpState`.
          dirty: false,
          clipboardPasteCount: 0,
        });
        useLayoutStore.getState().activateWorkspace('edit');
      } catch (error) {
        set({ status: 'error', error: oristudioCpError(error) });
      }
    },

    loadProjectText: async (text, source) => {
      try {
        await loadText(text, source);
        applyLandingWorkspace();
      } catch (error) {
        set({ status: 'error', error: engineError(error), projectMessage: null });
      }
    },

    loadCreasePatternText: async (text, source) => {
      try {
        await loadCreasePattern(text, source);
        applyLandingWorkspace();
      } catch (error) {
        // Nothing parsed at all, so there is no read-only fallback either --
        // but the Edit surface still has to be told this is a failure rather
        // than a fresh start, or it seeds a blank canvas over the error.
        const message = engineError(error);
        set({
          status: 'error',
          error: message,
          projectMessage: null,
          cpLoadFailure: {
            filename: source.filename,
            reason: message.message,
            readOnly: false,
          },
        });
      }
    },

    executeOristudioCpCommand: async (operationId, payload = {}) => {
      if (get().diagramImportBusy) return false;
      if (!get().oristudioCpDocument) {
        set({
          oristudioCpError: 'No editable crease-pattern document is loaded',
          error: {
            code: 'invalid_operation',
            message: 'No editable crease-pattern document is loaded',
          },
        });
        return false;
      }
      try {
        const previousState = get().oristudioCpDocument;
        const previousDocument = previousState ? cpHistoryDocumentOf(previousState) : null;
        const previousSelection = get().oristudioCpSelection;
        const mutatesDocument = !NON_MUTATING_CP_OPERATIONS.has(operationId);
        const editsCreasePattern =
          mutatesDocument && !SYNC_CP_LINE_SELECTION_AFTER_OPERATIONS.has(operationId);
        const validation = normalizeOristudioCpCommandPayload(payload);
        if (!validation.ok) {
          set({
            oristudioCpError: validation.error,
            error: {
              code: 'invalid_operation',
              message: validation.error,
            },
          });
          return false;
        }
        // The CP editor's own dispatch seam — invisible to handleMenuAction, so
        // instrumented here. The resolved operation id already encodes merged-tool
        // variants (e.g. LengthenCrease vs LengthenCreaseSameColor), so no separate
        // mode property is needed. Counted per window rather than sent per edit
        // (`analytics/countedUses.ts`). No-op when analytics is disabled/absent.
        trackCountedUse('cp tool used', {
          operation: operationId,
          group: cpCommandByOperation(operationId)?.group ?? 'other',
        });
        if (SELECTION_ONLY_CP_OPERATIONS.has(operationId)) {
          await applyOristudioCpSelectionCommand(operationId, validation.payload);
          return true;
        }
        const commandDocument = await executeRuntimeOristudioCpCommand(
          operationId,
          validation.payload
        );
        if (!commandDocument) throw new Error('Crease-pattern command did not return a document');
        // The always-on CAMV overlay is a passive read-only view of the new document,
        // so a mutating edit applies + renders immediately and recomputes CAMV deferred,
        // off the critical path (below) — mirroring `applyOristudioCpLineMutation`. Awaiting
        // the full-document CheckCamv here is what made edits feel laggy on dense patterns
        // (~200ms before the edit rendered). The previous overlay stays until the new one lands.
        const nextDocument = commandDocument;
        const nextCamvResult = mutatesDocument
          ? get().oristudioCpCamvResult
          : operationId === 'CheckCamv' &&
              commandDocument.lastCommandResult?.operation === 'CheckCamv'
            ? commandDocument.lastCommandResult
            : get().oristudioCpCamvResult;
        const diagnosticEntries = nextDocument.lastCommandResult?.diagnostic_entries ?? [];
        const nextRevision = editsCreasePattern
          ? get().oristudioCpRevision + 1
          : get().oristudioCpRevision;
        set({
          oristudioCpDocument: nextDocument,
          oristudioCpLineage: editsCreasePattern
            ? markCpLineageEdited(get().oristudioCpLineage)
            : get().oristudioCpLineage,
          oristudioCpCamvResult: nextCamvResult,
          oristudioCpOperationDescriptors: nextDocument.operationDescriptors,
          oristudioCpError: null,
          // A check adopts its first issue; an edit has no issue to be looking at.
          oristudioCpActiveDiagnosticId: mutatesDocument
            ? null
            : (diagnosticEntries[0]?.id ?? null),
          oristudioCpSelection: oristudioCpSelectionAfterCommand(
            operationId,
            previousSelection,
            nextDocument.document
          ),
          oristudioCpRevision: nextRevision,
          oristudioCpHistoryPast: previousDocument
            ? mutatesDocument
              ? withCpHistoryEntry(
                  get().oristudioCpHistoryPast,
                  cpHistoryEntry(
                    previousDocument,
                    String(operationId),
                    previousSelection,
                    get().oristudioCpAnnotations,
                    get().oristudioCpFoldedFigures,
                    get().oristudioCpActiveFoldedFigureId,
                    get().oristudioCpInlineSimulations,
                    get().oristudioCpHeldSpots
                  )
                )
              : get().oristudioCpHistoryPast
            : get().oristudioCpHistoryPast,
          oristudioCpHistoryFuture: mutatesDocument ? [] : get().oristudioCpHistoryFuture,
          ...(mutatesDocument
            ? staleFoldArtifactResourceState(get().foldArtifactRevision)
            : {
                foldArtifacts: get().foldArtifacts,
                foldArtifactError: get().foldArtifactError,
                foldArtifactStatus: get().foldArtifactStatus,
                foldArtifactRevision: get().foldArtifactRevision,
                foldArtifactResolvedRevision: get().foldArtifactResolvedRevision,
              }),
          error: null,
          dirty: mutatesDocument ? true : get().dirty,
        });
        // A check that adopted an issue above jumps the canvas to it. After the
        // `set`, so it reads the result that just landed rather than the previous
        // one — and here rather than at any caller, because the menu and the
        // CP-detect import run checks without going through the CP panel at all.
        frameActiveCpDiagnostic(get());
        // The selection above came from the document, not from the setter, so the
        // canvas's one-selection rule has to be applied after the fact. This is
        // the path a select tool takes, which is how a focused simulation window
        // and a crease selection could both be live after the invariant landed.
        get().claimCanvasForCreaseSelection();
        // Recompute the passive CAMV overlay off the critical path (debounced),
        // now that the edit has already rendered.
        if (mutatesDocument) get().scheduleOristudioCamvRefresh();
        return true;
      } catch (error) {
        const normalized = oristudioCpError(error);
        set({
          oristudioCpError: normalized.message,
          error: normalized,
        });
        return false;
      }
    },

    insertOristudioCpLineSegments: async (segments, label = 'Paste CP lines') => {
      if (segments.length === 0) return false;
      return applyOristudioCpLineMutation(label, () =>
        insertRuntimeOristudioCpLineSegments(segments)
      );
    },

    importAddCreasePattern: async (fileService = getFileService()) => {
      if (rejectDisabled('file.importAdd')) return false;
      const file = await fileService.openTextFile({
        title: 'Import Into Crease Pattern',
        extensions: ['fold', 'cp', 'ori', 'orh'],
      });
      if (!file) return false;
      if (!isCreasePatternFilename(file.name)) {
        set({
          error: {
            code: 'invalid_operation',
            message: 'Import (add) supports FOLD, CP, ORI, and ORH crease patterns',
          },
          projectMessage: null,
        });
        return false;
      }
      const format = importedCreasePatternFormat(file.name);
      return applyOristudioCpLineMutation('Import (add)', () =>
        importAddOristudioCpDocumentFromText(file.text, { format, filename: file.name })
      );
    },

    importAddOristudioCpText: async (payload) => {
      // In-memory Import(Add): merge a design's crease pattern into the
      // always-live Edit canvas. Used by "Send to Edit".
      const merged = await applyOristudioCpLineMutation(payload.label, () =>
        importAddOristudioCpDocumentFromText(payload.text, {
          format: payload.format,
          filename: payload.filename,
          circles: payload.circles,
          circleSourceBounds: payload.circleSourceBounds,
          mergeExtraVertices: payload.mergeExtraVertices,
          unassignedAsAuxiliary: payload.unassignedAsAuxiliary,
        })
      );
      // The merge lands the pattern beside what was already there, usually off
      // screen, so every Send to Edit fits the view to what it added. Latched
      // rather than applied: the Edit canvas may not be mounted yet, and takes
      // the request on its first frame with a viewport (`regionFocusRequest.ts`).
      const added = merged ? (lastOristudioCpImportAddPlacement()?.bounds ?? null) : null;
      if (added) requestCpRegionFocus(added, { fit: true });
      return merged;
    },

    replaceOristudioCpLineSegments: async (lineIds, segments, label = 'Transform CP selection') => {
      if (lineIds.length === 0 || segments.length === 0) return false;
      return applyOristudioCpLineMutation(label, () =>
        replaceRuntimeOristudioCpLineSegments(lineIds, segments)
      );
    },

    setOristudioCpGridSize: async (gridSize) => {
      const normalizedGridSize = normalizeOrieditaGridSize(gridSize);
      return get().updateOristudioCpGrid(
        { grid_size: normalizedGridSize },
        `Set grid size to ${normalizedGridSize}`
      );
    },

    updateOristudioCpGrid: async (patch, label = 'Update grid') => {
      const currentDocumentState = get().oristudioCpDocument;
      if (!currentDocumentState) {
        set({
          oristudioCpError: 'No editable crease-pattern document is loaded',
          error: {
            code: 'invalid_operation',
            message: 'No editable crease-pattern document is loaded',
          },
        });
        return false;
      }

      const previousDocument = currentDocumentState.document;
      const nextGrid = normalizeOristudioCpGridPatch(previousDocument.crease_pattern.grid, patch);
      if (oristudioCpGridEquals(previousDocument.crease_pattern.grid, nextGrid)) return true;

      const previousSelection = get().oristudioCpSelection;
      const nextSnapshot: OristudioCpDocumentSnapshot = {
        ...previousDocument,
        crease_pattern: {
          ...previousDocument.crease_pattern,
          grid: nextGrid,
        },
      };

      try {
        const nextDocument = await restoreOristudioCpDocumentInPlace(
          nextSnapshot,
          currentDocumentState.source,
          currentDocumentState.lastCommandResult
        );
        set({
          oristudioCpDocument: nextDocument,
          oristudioCpLineage: markCpLineageEdited(get().oristudioCpLineage),
          oristudioCpOperationDescriptors: nextDocument.operationDescriptors,
          oristudioCpError: null,
          oristudioCpHistoryPast: withCpHistoryEntry(
            get().oristudioCpHistoryPast,
            cpHistoryEntry(
              cpHistoryDocumentOf(currentDocumentState),
              label,
              previousSelection,
              get().oristudioCpAnnotations,
              get().oristudioCpFoldedFigures,
              get().oristudioCpActiveFoldedFigureId,
              get().oristudioCpInlineSimulations,
              get().oristudioCpHeldSpots
            )
          ),
          oristudioCpHistoryFuture: [],
          error: null,
          dirty: true,
          projectMessage: label,
        });
        return true;
      } catch (error) {
        const normalized = oristudioCpError(error);
        set({
          oristudioCpError: normalized.message,
          error: normalized,
        });
        return false;
      }
    },

    previewOristudioCpCommand: async (operationId, payload = {}) => {
      if (!get().oristudioCpDocument) return null;
      try {
        const validation = normalizeOristudioCpCommandPayload(payload);
        if (!validation.ok) {
          set({ oristudioCpError: validation.error });
          return null;
        }
        const preview = await previewRuntimeOristudioCpCommand(operationId, validation.payload);
        set({ oristudioCpError: null });
        return preview;
      } catch (error) {
        const normalized = oristudioCpError(error);
        set({ oristudioCpError: normalized.message });
        return null;
      }
    },

    clearOristudioCpDocument: async () => {
      // Its pending check has no document left to check.
      cancelOristudioCamvRefresh();
      await releaseEditableCreasePattern();
      set({
        // Nothing to override: closing the document keeps none of its state.
        ...discardCpDocumentState(),
        // The document the artifacts were derived from is gone with it.
        ...staleFoldArtifactResourceState(get().foldArtifactRevision),
      });
    },

    scheduleOristudioCamvRefresh: () => {
      if (camvRefreshTimer !== null) clearTimeout(camvRefreshTimer);
      camvRefreshTimer = setTimeout(() => {
        camvRefreshTimer = null;
        // Snapshot the document we're checking; the result is discarded if any edit,
        // undo/redo, or load replaces it (reference change) before the check lands.
        // A selection keeps the snapshot, so it does not discard the check.
        const pending = get().oristudioCpDocument?.document;
        if (!pending) return;
        void runOristudioCpCheckCommand('CheckCamv')
          .then((result) => {
            if (get().oristudioCpDocument?.document !== pending) return;
            set({
              oristudioCpCamvResult: result.operation === 'CheckCamv' ? result : null,
            });
          })
          .catch(() => {
            // Leave the existing overlay in place on failure.
          });
      }, CAMV_REFRESH_DEBOUNCE_MS);
    },

    openProject: async (fileService = getFileService(), options = {}) => {
      if (rejectDisabled('file.open')) return false;
      // Same opt-out `createOristudioBpProject` carries: skipped only by a caller
      // whose own prompt already covered the discard.
      if (options.confirmDiscard !== false && !(await confirmDiscardDirty(() => get().dirty))) {
        return false;
      }
      let openedSourceLength = 0;
      try {
        const file = await fileService.openTextFile(openProjectDialog(i18n.t));
        if (!file) return false;
        openedSourceLength = file.text.length;
        if (isNativeProjectFilename(file.name)) {
          await loadNativeProject(file.text, { filename: file.name, path: file.path });
        } else if (isBpProjectFilename(file.name)) {
          await get().loadOristudioBpProjectFromFile(file.text, {
            filename: file.name,
            path: file.path,
          });
        } else if (isCreasePatternFilename(file.name)) {
          await loadCreasePattern(file.text, { filename: file.name, path: file.path });
        } else {
          await loadText(file.text, { filename: file.name, path: file.path });
        }
        applyLandingWorkspace(options.landing);
        track('project opened', { source: options.source ?? 'file' });
        return true;
      } catch (error) {
        set({ status: 'error', error: annotateLargeSourceError(error, openedSourceLength) });
        return false;
      }
    },

    saveProject: async (fileService = getFileService()) => {
      try {
        // Before the capability check: a draft may be what makes there something to save.
        flushPendingEdits();
        if (rejectDisabled('file.save')) return false;
        return await saveActiveProject(fileService, false);
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    saveProjectAs: async (fileService = getFileService()) => {
      try {
        flushPendingEdits();
        if (rejectDisabled('file.saveAs')) return false;
        return await saveActiveProject(fileService, true);
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportV5: async (fileService = getFileService()) => {
      try {
        if (rejectDisabled('file.exportV5')) return false;
        const contents = await currentTreeTmd5Text();
        const result = await fileService.saveTextFile({
          title: 'Export TreeMaker 5 Project',
          contents,
          suggestedName: defaultFilename(get().workspaceTitle, 'tmd5'),
          path: null,
          extensions: ['tmd5'],
        });
        if (!result) return false;
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportV4: async (fileService = getFileService()) => {
      try {
        if (rejectDisabled('file.exportV4')) return false;
        const { api, treeHandle } = await ensureTreeHandle();
        const contents = await api.exportV4(treeHandle);
        const result = await fileService.saveTextFile({
          title: 'Export TreeMaker 4 Project',
          contents,
          suggestedName: defaultFilename(get().workspaceTitle, 'tmd4'),
          path: null,
          extensions: ['tmd4'],
        });
        if (!result) return false;
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportCp: async (fileService = getFileService()) => {
      try {
        if (rejectDisabled('file.exportCp')) return false;
        const cpLoss = guardExportLoss('cp');
        if (cpLoss !== true && !(await cpLoss)) return false;
        const contents = await exportOristudioCpDocumentAsCp();
        const result = await fileService.saveTextFile({
          title: 'Export CP Document',
          contents,
          suggestedName: defaultFilename(
            get().oristudioCpDocument?.summary.title || get().workspaceTitle,
            'cp'
          ),
          path: null,
          extensions: ['cp'],
        });
        if (!result) return false;
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportBps: async (fileService = getFileService()) => {
      try {
        if (rejectDisabled('file.exportBps')) return false;
        // Box Pleating Studio has no symmetry concept, and its writer rebuilds
        // the project from its own model — so this is where mirror-draw state
        // stops, whatever we did or did not put in the file.
        // Before the confirm dialog and the export round trip: the suggested
        // filename should name the design being exported, not whichever one the
        // user switched to while the confirm was up.
        const designId = get().activeDesignId;
        const symmetryLoss = guardExportLoss('bps');
        if (symmetryLoss !== true && !(await symmetryLoss)) return false;
        const contents = await exportOristudioBpProjectAsBps();
        const result = await fileService.saveTextFile({
          title: 'Export Box Pleating Studio Project',
          contents,
          suggestedName: defaultFilename(
            selectOristudioBpDocument(get(), designId)?.snapshot?.summary?.title ||
              get().workspaceTitle,
            'bps'
          ),
          path: null,
          extensions: ['bps'],
        });
        if (!result) return false;
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportFold: async (fileService = getFileService()) => {
      try {
        if (rejectDisabled('file.exportFold')) return false;
        const foldLoss = guardExportLoss('fold');
        if (foldLoss !== true && !(await foldLoss)) return false;
        const cp = get().oristudioCpDocument;
        const contents = cp
          ? statingAuxLines(
              cp.document,
              await exportOristudioCpDocumentAsFold(
                flattenTextAnnotations(get().oristudioCpAnnotations),
                // Every 3D figure that still holds a kernel session rides along
                // as a `foldedForm` frame. One reopened from an `.osf` has no
                // session to describe it, and `guardExportLoss` above has
                // already said so.
                folded3dExportHandles(get().oristudioCpFoldedFigures)
              )
            )
          : get().importedCreasePattern
            ? JSON.stringify(get().importedCreasePattern?.fold, null, 2)
            : await (async () => {
                const { api, treeHandle } = await ensureTreeHandle();
                return api.exportFold(treeHandle);
              })();
        const result = await fileService.saveTextFile({
          title: 'Export FOLD Document',
          contents,
          suggestedName: defaultFilename(get().workspaceTitle, 'fold'),
          path: null,
          extensions: ['fold'],
        });
        if (!result) return false;
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportOri: async (fileService = getFileService()) => {
      try {
        if (rejectDisabled('file.exportOri')) return false;
        const oriLoss = guardExportLoss('ori');
        if (oriLoss !== true && !(await oriLoss)) return false;
        const contents = await exportOristudioCpDocumentAsOri(
          flattenTextAnnotations(get().oristudioCpAnnotations)
        );
        const result = await fileService.saveTextFile({
          title: 'Export Oriedita ORI Document',
          contents,
          suggestedName: defaultFilename(
            get().oristudioCpDocument?.summary.title || get().workspaceTitle,
            'ori'
          ),
          path: null,
          extensions: ['ori'],
        });
        if (!result) return false;
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportOrh: async (fileService = getFileService()) => {
      try {
        if (rejectDisabled('file.exportOrh')) return false;
        const orhLoss = guardExportLoss('orh');
        if (orhLoss !== true && !(await orhLoss)) return false;
        if (!(await confirmLossyOrhWrite())) return false;
        const contents = await exportOristudioCpDocumentAsOrh(
          flattenTextAnnotations(get().oristudioCpAnnotations)
        );
        const result = await fileService.saveTextFile({
          title: 'Export Oriedita ORH Document',
          contents,
          suggestedName: defaultFilename(
            get().oristudioCpDocument?.summary.title || get().workspaceTitle,
            'orh'
          ),
          path: null,
          extensions: ['orh'],
        });
        if (!result) return false;
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportSvg: async (fileService = getFileService(), options) => {
      try {
        if (rejectDisabled('file.exportSvg')) return false;
        const svgLoss = guardExportLoss('svg');
        if (svgLoss !== true && !(await svgLoss)) return false;
        const resolved = await resolveCreaseExport('svg', options);
        if (!resolved) return false;
        const contents = serializeCreasePatternSvg(
          resolved.fold,
          resolved.segments,
          resolved.options,
          resolved.content
        );
        const result = await fileService.saveTextFile({
          title: 'Export Crease Pattern SVG',
          contents,
          suggestedName: defaultFilename(get().workspaceTitle, 'svg'),
          path: null,
          extensions: ['svg'],
        });
        if (!result) return false;
        recordCreasePatternImageExport('svg', resolved.options, resolved.content);
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportPng: async (fileService = getFileService(), options) => {
      try {
        if (rejectDisabled('file.exportPng')) return false;
        const pngLoss = guardExportLoss('png');
        if (pngLoss !== true && !(await pngLoss)) return false;
        const resolved = await resolveCreaseExport('png', options);
        if (!resolved) return false;
        const bytes = await renderCreasePatternPng(
          resolved.fold,
          resolved.segments,
          resolved.options,
          resolved.content
        );
        const result = await fileService.saveBinaryFile({
          title: 'Export Crease Pattern PNG',
          bytes,
          suggestedName: defaultFilename(get().workspaceTitle, 'png'),
          path: null,
          extensions: ['png'],
          mimeType: 'image/png',
        });
        if (!result) return false;
        recordCreasePatternImageExport('png', resolved.options, resolved.content);
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportFoldedFold: async (fileService = getFileService()) => {
      try {
        if (rejectDisabled('file.exportFoldedFold')) return false;
        const geometry = await readFoldedGeometry();
        if (!geometry) return false;
        const source = simulationFoldOf(get().foldArtifacts!);
        const contents = JSON.stringify(foldedFoldDocument(source, geometry), null, 2);
        const result = await fileService.saveTextFile({
          title: 'Export Folded FOLD',
          contents,
          suggestedName: defaultFilename(`${get().workspaceTitle} folded`, 'fold'),
          path: null,
          extensions: ['fold'],
        });
        if (!result) return false;
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportObj: async (fileService = getFileService()) => {
      try {
        if (rejectDisabled('file.exportObj')) return false;
        const geometry = await readFoldedGeometry();
        if (!geometry) return false;
        const result = await fileService.saveTextFile({
          title: 'Export Folded OBJ',
          contents: foldedObj(geometry, get().workspaceTitle || 'folded'),
          suggestedName: defaultFilename(`${get().workspaceTitle} folded`, 'obj'),
          path: null,
          extensions: ['obj'],
        });
        if (!result) return false;
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    exportStl: async (fileService = getFileService()) => {
      try {
        if (rejectDisabled('file.exportStl')) return false;
        const geometry = await readFoldedGeometry();
        if (!geometry) return false;
        const result = await fileService.saveBinaryFile({
          title: 'Export Folded STL',
          bytes: foldedStl(geometry),
          suggestedName: defaultFilename(`${get().workspaceTitle} folded`, 'stl'),
          path: null,
          extensions: ['stl'],
          mimeType: 'model/stl',
        });
        if (!result) return false;
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    shareOristudioCpSheet: async (sheet: number) => {
      try {
        // Same artifacts and same sub-fold extraction the sibling Export verb
        // uses, so a shared sheet is byte-for-byte the pattern that Export would
        // have written -- border creases included, since a sheet is by
        // construction the region inside them.
        const foldArtifacts = await ensureCpSheetArtifacts(
          get().oristudioCpDocument?.document,
          sheet
        );
        if (!foldArtifacts) return false;
        const subFold = buildSegmentSubFold(foldArtifacts, sheet);
        if (!subFold) return false;

        // Encode now rather than at publish time: the payload is what decides
        // whether the pattern *can* be shared, and finding out after the user has
        // composed a preview card would be the wrong moment to fail.
        const payload = await shareFoldFrameAsLink(JSON.stringify(subFold));
        set({
          oristudioCpShareDraft: {
            segmentId: sheet,
            payload,
            fold: foldArtifacts.fold,
            segments: resolveCpSegments(foldArtifacts),
            // A sheet's fold is the kernel's export of the document's own lines,
            // so it already sits in model space: the extent fit, which assumes a
            // whole-document fold, would only move it.
            grid: creaseExportGridSource(
              foldArtifacts.fold,
              get().oristudioCpDocument?.document,
              IDENTITY_CP_MODEL_TO_FOLD
            ),
            url: null,
          },
        });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    /**
     * Publish the drafted share, then upload its preview card.
     *
     * The card is deliberately *after* the link and deliberately not awaited for
     * success: a share link works without an image, so a failed render or upload
     * must degrade to the generic card rather than to a failed share. The Worker
     * serves a default when R2 has nothing, so there is no broken-image state.
     */
    publishOristudioCpShare: async ({
      title,
      author,
      renderCard,
      foldedFigureStyle = null,
      foldedFigureSpread = null,
      foldedFigureSpreadDrawn = null,
      foldedFigureLayerOrder = 'default',
    }) => {
      const draft = get().oristudioCpShareDraft;
      if (!draft) return false;
      try {
        const created = await createCpShare({ payload: draft.payload, title, author });
        // Only the draft we started on gets the URL. `createCpShare` is a round trip,
        // and Escape or the close button can land while it is in flight -- spreading
        // the *current* draft back in resurrected a dismissed one as `{url}`, which is
        // truthy, so the modal reopened with no `fold` and no `segments` to render and
        // threw on the first `draft.segments.find` (ORI-STUDIO-9). The share itself
        // succeeded either way; a dismissed dialog just does not come back.
        if (get().oristudioCpShareDraft === draft) {
          set({ oristudioCpShareDraft: { ...draft, url: created.url } });
        }
        if (author) rememberAuthor(author);
        if (foldedFigureStyle !== null) {
          useSettingsStore.getState().rememberCreasePatternFoldedFigure({
            style: foldedFigureStyle,
            spread: foldedFigureSpread,
          });
        }
        // The published link and its geometry are never sent — only that a share
        // was created, a bucketed size, whether it was titled/attributed, and
        // which style its folded figure took, if it had one, in whose layer
        // order, and how its layers were spread in the card.
        track('crease pattern shared', {
          crease_count_bucket: bucketCount(draft.fold.edges_vertices?.length ?? 0, COUNT_BUCKETS),
          had_title: Boolean(title),
          had_author: Boolean(author),
          folded_figure: creasePatternFoldedFigureName(foldedFigureStyle),
          folded_figure_layer_order: foldedFigureLayerOrderName(
            foldedFigureStyle !== null,
            foldedFigureLayerOrder
          ),
          ...creasePatternSpreadProperties(
            foldedFigureStyle !== null ? foldedFigureSpreadDrawn : null
          ),
        });

        void (async () => {
          try {
            const png = await renderCard();
            if (!png) return;
            // Upload is write-once, so a blank card would be permanent. Better to fall back
            // to the generic one, which the Worker serves whenever R2 has nothing.
            if (png.byteLength < MIN_CARD_BYTES) {
              console.warn('[share] preview card looks blank, keeping the default', {
                bytes: png.byteLength,
              });
              return;
            }
            await uploadCpShareThumbnail(
              created.id,
              new Blob([png as BlobPart], { type: 'image/png' }),
              created.thumbnailUploadToken
            );
          } catch (error) {
            console.warn('[share] preview card upload failed:', error);
          }
        })();
        return true;
      } catch (error) {
        // `CpShareError` already carries the Worker's own `code` and message, and
        // `engineError` passes any {code, message} through unchanged — so the toast
        // layer sees `rate_limited` / `storage_quota` and can say the right thing.
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    foldOristudioCpShareFigure: async (settings) => {
      const draft = get().oristudioCpShareDraft;
      if (!draft) throw new Error('No share in progress');
      const segment = draft.segments.find((entry) => entry.id === draft.segmentId) ?? null;
      // The draft's fold is one sheet's, in model space (see `shareOristudioCpSheet`).
      return foldExportSegment(
        get().oristudioCpDocument,
        get().oristudioCpHeldSpots,
        draft.fold,
        segment,
        settings,
        IDENTITY_CP_MODEL_TO_FOLD
      );
    },

    oristudioCpShareLayerOrderHost: () => {
      const draft = get().oristudioCpShareDraft;
      if (!draft || !get().oristudioCpDocument) return null;
      // The draft's fold is one sheet's, in model space, as its figure's fold is.
      return exportLayerOrderHost(
        get(),
        () => get().oristudioCpDocument,
        draft.fold,
        IDENTITY_CP_MODEL_TO_FOLD
      );
    },

    dismissOristudioCpShare: () => set({ oristudioCpShareDraft: null }),

    // Written only by the `/s` route, read only by `ensureEditCreasePattern`.
    // Raw and unresolved on purpose: the route captures intent, the Edit surface
    // provisions from it.
    setPendingSharedCp: (pending: PendingSharedCp) => set({ pendingSharedCp: pending }),

    exportOristudioCpSheet: async (
      format: SegmentExportFormat,
      sheet: number,
      fileService = getFileService()
    ) => {
      try {
        // This sheet's faces alone (no simulation mesh), built from its own
        // lines; captured once so a concurrent edit cannot move them mid-export.
        const foldArtifacts = await ensureCpSheetArtifacts(
          get().oristudioCpDocument?.document,
          sheet
        );
        if (!foldArtifacts) return false;
        const patternTitle = `${get().workspaceTitle} pattern ${sheet + 1}`;

        if (isSegmentImageFormat(format)) {
          // Open the export-image modal on this sheet. It is the only pattern the
          // dialog is given, so it offers no picker: the toolbar chose the sheet.
          const fold = foldArtifacts.fold;
          const segments = resolveCpSegments(foldArtifacts);
          const label = format.toUpperCase();
          const resolved = await requestCreasePatternExportOptions({
            title: `Export ${label}`,
            format,
            fold,
            segments,
            initialOptions: {
              ...defaultCreaseExportOptions(get().oristudioCpViewport),
              segmentId: sheet,
            },
            // The sheet's fold is in model space already (see `shareOristudioCpSheet`).
            grid: creaseExportGridSource(
              fold,
              get().oristudioCpDocument?.document,
              IDENTITY_CP_MODEL_TO_FOLD
            ),
            // Mirrors resolveCreaseExport: only an editable crease pattern has a
            // kernel handle to fold with, so a TreeMaker design disables it.
            foldSegment: get().oristudioCpDocument
              ? (segment, settings) =>
                  foldExportSegment(
                    get().oristudioCpDocument,
                    get().oristudioCpHeldSpots,
                    fold,
                    segment,
                    settings,
                    IDENTITY_CP_MODEL_TO_FOLD
                  )
              : null,
            layerOrderHost: get().oristudioCpDocument
              ? exportLayerOrderHost(
                  get(),
                  () => get().oristudioCpDocument,
                  fold,
                  IDENTITY_CP_MODEL_TO_FOLD
                )
              : null,
            confirmLabel: `Export ${label}`,
          });
          if (!resolved) return false;
          if (format === 'svg') {
            const result = await fileService.saveTextFile({
              title: 'Export Crease Pattern SVG',
              contents: serializeCreasePatternSvg(
                fold,
                segments,
                resolved.options,
                resolved.content
              ),
              suggestedName: defaultFilename(patternTitle, 'svg'),
              path: null,
              extensions: ['svg'],
            });
            if (!result) return false;
            recordCreasePatternImageExport('svg', resolved.options, resolved.content);
            set({ projectMessage: `Exported ${result.name}` });
            return true;
          }
          const bytes = await renderCreasePatternPng(
            fold,
            segments,
            resolved.options,
            resolved.content
          );
          const result = await fileService.saveBinaryFile({
            title: 'Export Crease Pattern PNG',
            bytes,
            suggestedName: defaultFilename(patternTitle, 'png'),
            path: null,
            extensions: ['png'],
            mimeType: 'image/png',
          });
          if (!result) return false;
          recordCreasePatternImageExport('png', resolved.options, resolved.content);
          set({ projectMessage: `Exported ${result.name}` });
          return true;
        }

        // File formats: extract the sub-fold and serialize it through the kernel.
        const subFold = buildSegmentSubFold(foldArtifacts, sheet);
        if (!subFold) return false;
        const contents = await exportFoldFrameAsFormat(JSON.stringify(subFold), format);
        const result = await fileService.saveTextFile({
          title: `Export ${format.toUpperCase()}`,
          contents,
          suggestedName: defaultFilename(patternTitle, format),
          path: null,
          extensions: [format],
        });
        if (!result) return false;
        set({ projectMessage: `Exported ${result.name}` });
        return true;
      } catch (error) {
        set({ status: 'error', error: engineError(error) });
        return false;
      }
    },

    loadExampleProject: async (id) => {
      if (!(await confirmDiscardDirty(() => get().dirty))) return false;
      const example = getExampleProject(id);
      if (!example) return false;
      await get().loadProjectText(example.text, {
        title: example.title,
        filename: example.filename,
      });
      // The example's id/title is not sent — only that an example was opened.
      track('project opened', { source: 'example' });
      // `loadProjectText` turns a failed load into `status: 'error'` rather than
      // throwing, so the status is what says whether this landed anywhere. The
      // caller needs that answer to decide whether to show the workspace.
      return get().status !== 'error';
    },

    clearProjectMessage: () => set({ projectMessage: null }),
    clearSavedNotice: () => set({ savedNotice: null }),
    setActivePanelId: (id) => set({ activePanelId: id }),

    addDesignTab: () => {
      const tabs = get().designTabs;
      const tab = createDesignTab(tabs);
      set({ designTabs: [...tabs, tab], activeDesignId: tab.id });
      useLayoutStore.getState().activateWorkspace('design');
      trackDesignTabOpened('strip', tabs.length + 1);
    },

    activateDesignTab: (designId) => {
      const { activeDesignId, designTabs } = get();
      if (designId === activeDesignId) return;
      if (!designTabs.some((tab) => tab.id === designId)) return;
      // Give the outgoing design's engine handle back before switching. Its text
      // is kept, so returning to the tab rehydrates it; a pinned design (one with
      // engine work in flight) is left alone by the registry.
      void parkDesign(activeDesignId);
      set({ activeDesignId: designId });
      // A tab opened from a file holds only its serialized text until now. The
      // canvas renders the *store*, so without this the design shows up blank.
      void get().hydrateDesignTab(designId);
      track('design tab activated', {
        open_count_bucket: bucketCount(designTabs.length, DESIGN_TAB_COUNT_BUCKETS),
      });
    },

    closeDesignTab: (designId) => {
      const { designTabs, activeDesignId } = get();
      const index = designTabs.findIndex((tab) => tab.id === designId);
      if (index === -1) return;
      track('design tab closed', {
        kind: designTabs[index].kind ?? 'none',
        touched: isDesignTouched(designTabs[index]),
        open_count_bucket: bucketCount(designTabs.length, DESIGN_TAB_COUNT_BUCKETS),
      });
      void forgetDesign(designId);
      const remaining = designTabs.filter((tab) => tab.id !== designId);
      if (remaining.length === 0) {
        // Never zero tabs: closing the last one leaves a fresh chooser in its
        // place, which is what keeps `activeDesignId` a plain string everywhere.
        //
        // Seeded with the tabs being replaced, not `[]`, so the new tab cannot
        // reuse the id just forgotten. Ids are registry keys and `.osf` document
        // ids — a late write addressed to the closed design would otherwise land
        // on the one that took its place.
        const replacement = createDesignTab(designTabs);
        set({ designTabs: [replacement], activeDesignId: replacement.id });
        trackDesignTabOpened('replace-last', 1);
        return;
      }
      const nextActive =
        designId === activeDesignId
          ? (remaining[index] ?? remaining[remaining.length - 1]).id
          : activeDesignId;
      if (nextActive !== activeDesignId) void parkDesign(activeDesignId);
      set({ designTabs: remaining, activeDesignId: nextActive });
    },

    requestCloseDesignTab: async (designId) => {
      const tab = get().designTabs.find((candidate) => candidate.id === designId);
      if (!tab) return;
      // Anything holding a design asks. This used to ask only when the design had
      // undo history, which measures "edited *this session*" — and a design
      // opened from a file starts with an empty stack, so every tab in a freshly
      // opened project closed silently. Work the user had saved and reopened is
      // exactly the work most worth a prompt.
      //
      // The one exception is a tab that has chosen no kind: it contains nothing,
      // and a dialog asking whether you are sure about discarding nothing is a
      // dialog about nothing.
      if (tab.kind !== null) {
        const confirmed = await requestConfirmation({
          title: i18n.t('dialogs:closeDesign.title', 'Close “{{name}}”?', { name: tab.title }),
          message: i18n.t(
            'dialogs:closeDesign.message',
            'It is removed from the project, and closing cannot be undone. To keep it, cancel and save the project first.'
          ),
          confirmLabel: i18n.t('dialogs:closeDesign.confirm', 'Close design'),
          tone: 'danger',
        });
        if (!confirmed) return;
      }
      get().closeDesignTab(designId);
    },

    hydrateDesignTab: async (designId) => {
      // Returning the in-flight promise, rather than just skipping, is what lets
      // a caller *wait* for the design to arrive. `ensureBoxPleatProject` needs
      // that: it seeds a starter project when a box-pleat tab has no document,
      // and an unread tab has no document either — without the wait it would
      // replace the design the user opened with a blank sample.
      const running = hydrationInFlight.get(designId);
      if (running) return running;

      const tab = get().designTabs.find((candidate) => candidate.id === designId);
      if (!tab || !tab.pendingHydration || tab.kind === null) return;
      // Cleared before the read, not after: hydration is asynchronous, and a
      // second activation while it is in flight would otherwise start again and
      // race two installs onto one tab.
      set(markDesignTabHydrated(get(), designId));
      const work = (async () => {
        if (tab.kind === 'treemaker') {
          // Through the registry, which already knows how to turn this design's
          // parked text back into a live handle — rather than loading the text a
          // second time and displacing the handle it just built.
          const handle = await acquireDesignHandle(designId, 'treemaker');
          if (handle === null) return;
          const api = await getEngine();
          const snapshot = await api.snapshot(handle);
          set(projectStateFromSnapshot(get(), snapshot, tab.title, {}, designId));
          return;
        }
        const document = await refreshOristudioBpProject();
        // `patch`, not `install`: the tab already claimed box-pleat when the file
        // was read, and it is holding the mirror-draw state that file restored.
        // Installing would rebuild the content from defaults and drop it — the
        // design would come back with its pairs and fold silently reset.
        if (document) set(patchBoxPleatDesign(get(), { document }, designId));
      })().catch((error: unknown) => {
        // The design is still on disk and still in the registry; leaving the tab
        // empty with an error beats leaving it empty silently.
        set({ error: engineError(error) });
      });
      hydrationInFlight.set(designId, work);
      try {
        await work;
      } finally {
        hydrationInFlight.delete(designId);
      }
    },

    setDesignPaneLayout: (designId, paneLayout) => {
      const state = get();
      if (!state.designTabs.some((tab) => tab.id === designId)) return;
      set(withDesignPaneLayout(state, designId, paneLayout));
      // Deliberately **not** `dirty`. How the panes are sized is a view
      // preference that rides along in the file; marking a project unsaved
      // because someone dragged a splitter would train people to ignore the
      // indicator.
    },

    renameDesignTab: (designId, title) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      set({
        designTabs: get().designTabs.map((tab) =>
          tab.id === designId ? { ...tab, title: trimmed } : tab
        ),
      });
      set({ dirty: true });
      // Deliberately no properties: the new name is exactly the user-authored
      // text the privacy contract keeps out of analytics.
      track('design tab renamed', {});
    },

    reorderDesignTab: (designId, toIndex) => {
      const tabs = get().designTabs;
      const from = tabs.findIndex((tab) => tab.id === designId);
      if (from === -1) return;
      const to = Math.max(0, Math.min(toIndex, tabs.length - 1));
      if (from === to) return;
      const next = [...tabs];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      set({ designTabs: next, dirty: true });
      track('design tab reordered', {
        open_count_bucket: bucketCount(next.length, DESIGN_TAB_COUNT_BUCKETS),
      });
    },

    duplicateDesignTab: async (designId) => {
      const tabs = get().designTabs;
      const index = tabs.findIndex((tab) => tab.id === designId);
      const source = tabs[index];
      if (!source || source.kind === null) return;
      // Through the codec, which is the same serialize/hydrate pair that saves a
      // file and that eviction uses — so a duplicate is exactly a round trip.
      const text = await serializeDesign(source.id, source.kind);
      if (text === null) return;
      const copy = createDesignTab(tabs, {
        kind: source.kind,
        title: `${source.title} copy`,
        // The copy exists as *text* — the arm `createDesignTab` gives it is empty,
        // exactly like a design read from a file. Without this a duplicated
        // box-pleat design showed the starter project instead of the copy, because
        // `ensureBoxPleatProject` saw a box-pleat tab with no document and seeded
        // one.
        pendingHydration: true,
      });
      adoptDesign(copy.id, text);
      const next = [...tabs];
      next.splice(index + 1, 0, copy);
      // History is deliberately not carried: undoing a copy into states it never
      // had would be nonsense. `editCount` starts fresh for the same reason.
      void parkDesign(get().activeDesignId);
      set({ designTabs: next, activeDesignId: copy.id, dirty: true });
      void get().hydrateDesignTab(copy.id);
      trackDesignTabOpened('duplicate', next.length);
    },

    startNewDesign: () => {
      // Enter the Design workspace on the method chooser; no document is created
      // until the user picks Circle-packed or Box-pleated. The one caller that
      // legitimately clears the method — everything else only ever sets a real
      // one, so no route or loader can put the chooser over a live design.
      set({ ...discardAllDesigns(), error: null, projectMessage: null });
      useLayoutStore.getState().activateWorkspace('design');
    },

    chooseDesignMethod: async (target) => {
      // Choosing a design method establishes a design surface but must not touch
      // the always-live Edit canvas. The creators run in preserveEditCanvas mode,
      // where they keep the CP wasm handle alive and omit every Edit-canvas field
      // from their set() — so no snapshot/restore is needed here. The only thing
      // to carry across is dirtiness: establishing a design must not silently mark
      // a previously-dirty document clean.
      // Establish the project up front (synchronously, before the async creation
      // and before the chooser navigates to the sub-route) so the route guard
      // doesn't bounce a freshly-chosen design — a blank TreeMaker tree has no
      // document content for the presence subscription to detect.
      set({ projectEstablished: true });
      track('design method chosen', { method: target });
      const wasDirty = get().dirty;
      // Every creator catches its own error and reports it as a return value, so
      // this resolves either way and the boolean is the *only* signal that the
      // design was not created. It used to be discarded, and the chooser cleared
      // its spinner in a `.catch()` that therefore never ran: a box-pleat design
      // created offline set an error, returned false, and left every card
      // disabled with one of them spinning forever. Reproduced by relaunching an
      // installed PWA in airplane mode, where the BP kernel is not in the cache.
      const created =
        target === 'box-pleat'
          ? await get().createOristudioBpProject({
              confirmDiscard: false,
              preserveEditCanvas: true,
            })
          : target === 'explori'
            ? await get().createExploriDesign()
            : await get().createNewProject({ preserveEditCanvas: true });
      if (get().dirty !== wasDirty) set({ dirty: get().dirty || wasDirty });
      // The tab has no kind when creation failed, so the chooser is still what
      // the workspace shows — and claiming a project is established over it
      // would let a route guard treat an empty workspace as a live design.
      if (!created) set({ projectEstablished: false });
      return created;
    },
  };
};
