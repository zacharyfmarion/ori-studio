import type { StateCreator } from 'zustand';
import type { PaperExportMarks, PaperExportStyleChoice } from '../../lib/paperExportSettings';
import type {
  ConditionKind,
  FoldArtifacts,
  FoldDocument,
  TreeEdit,
  WasmErrorEnvelope,
} from '../../engine/types';
import type { Point } from '../../lib/geometry';
import type { CpScreenSurface } from '../../cp-editor/cpEditorVerbs';
import type { CpUndoEntry } from '../../cp-editor/cpUndo';
import type { RegionReference } from '../../cp-workspace/regions/regionReference';
import type { PaperLight, PaperStyleField, PaperStyleValue } from '../../lib/paper/paperStyle';
import type { DocumentPaperStyle } from '../../lib/paper/documentPaperStyle';
import type { CpVertexPin } from '../../cp-workspace/pins/vertexPins';
import type { HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import type { LayerSpreadOptions } from '../../cp-workspace/folded/foldedLayerSpread';
import type { CreasePatternSpreadDrawn } from '../../analytics/trackCreasePatternExport';
import type { PinSet } from '../../simulator/tools/pinSet';
import type {
  SimulatorToolId,
  SimulatorToolOptionId,
  SimulatorToolOptions,
} from '../../simulator/tools/types';
import type { SerializedDockview } from 'dockview';
import type { DesignTab } from './designTabs';
import type { EditingContext } from '../../workspaces/editingContext';
import type { WorkspaceId } from '../../workspaces/workspaces';
import type { SendToEditPayload } from '../../designKinds/types';
import type {
  AppStatus,
  CreaseColorMode,
  Selection,
  ToolMode,
  WorkflowTarget,
} from '../../lib/sampleProject';
import type {
  OristudioCpSelection,
  OristudioCpViewportOptionKey,
  OristudioCpViewportOptions,
} from '../../lib/creasePatternViewport';
import type { SelectablePartKind } from '../../lib/selection';
import type { ListPress, ListSelectionDirection } from '../../lib/listSelection';
import type { ExploriSendSource, HeldFaceVia } from '../../analytics/events';
import type { ExploriDbConfig, ExploriResult } from '../../explori/types';
import type { TreeSelectionTarget, TreeVertexUpdate } from '../../tree-editor/model';
import type { SimulatorSettings, SimulatorSettingKey } from '../../lib/simulatorSettings';
import type { BpDocumentSymmetry } from '../../lib/bpTreeSymmetry';
import type { BpFlapFootprint } from '../../lib/bpFlapReshape';
import type { FileService } from '../../platform/fileService';
import type { ImportedCreasePatternDocument } from '../../lib/creasePatternImport';
import type {
  CreaseExportFoldedFigureSettings,
  CreaseExportGridSource,
  CreaseExportOptions,
} from '../../lib/creaseExport';
import type { CpSegment } from '../../lib/creasePatternSegmentation';
import type {
  CreaseExportFoldResult,
  CreaseExportLayerOrderHost,
} from '../../lib/creaseExportFold';
import type { SegmentExportFormat } from '../../lib/creaseSegmentExport';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import type { KeptCamera } from '../../hooks/useViewportSurface';
import type { FoldArtifactStatus } from './foldArtifactResource';
import type { SnapshotEntry, SnapshotHistory } from './snapshotHistory';
import type {
  CapturedLink,
  DiagramAddAnchor,
  DiagramCpSource,
  DiagramPullAnchor,
  DiagramTurnKind,
  DiagramStepDiagramPicture,
  LiftedCard,
  PulledMarks,
  SentDiagramEntry,
  SentReferencesEntry,
  DiagramDocument,
  DiagramHanStyle,
  DiagramPageArrangement,
  DiagramPageSetup,
  DiagramStepNumbersSetup,
  DiagramTitleBlockContentPatch,
  KnownDiagramAnnotation,
  DiagramStyle,
  DiagramCreasePatternAsset,
  DiagramPictureAsset,
  DiagramStep,
  KnownDiagramAsset,
  UploadPose,
  DiagramPlaceReset,
} from '../../diagram/document/diagramDocument';
import type { ReadDiagram } from '../../diagram/document/diagramFile';
import type { LinkedText, StepLink } from '../../diagram/stepLinks/stepLinkText';
import type { DiagramStepPlacePatch } from '../../diagram/document/stepPlace';
import type { AnnotateTool } from '../../diagram/annotate/annotateTools';
import type { SanitizeNotice } from '../../diagram/upload/svgSanitize';
import type {
  CaptureRunStart,
  DiagramCaptureOutcome,
  DiagramCaptureRequest,
  DiagramCaptureRun,
  DiagramStepsRun,
  SpreadFailure,
} from './diagramCapture';
import type { DiagramFoldCaptureOutcome, DiagramFoldCaptureRequest } from './diagramFoldCapture';
import type {
  DiagramPatternTarget,
  PatternLanding,
  PatternLandingOutcome,
} from './diagramPatternStep';
import type { CapturedPicture } from '../../diagram/capture/captureFolded';
import type { FoldReaderState } from '../../fold/document/foldReaderState';
import type {
  FoldMarkEntry,
  FoldPaperShape,
  FoldSpreadSetting,
  FoldStartSide,
} from '../../fold/document/foldSequenceDocument';
import type {
  FoldInsertDraft,
  FoldInsertLater,
  FoldStepDraft,
} from '../../fold/document/foldSequenceEdits';
import type { FoldHistory, FoldSequences } from './foldState';
import type {
  OristudioCpCommandPayload,
  OristudioCpCommandPreview,
  OristudioCpCommandResult,
  OristudioCpDocumentState,
  OristudioCpEstimationOrder,
  OristudioCpFold3dGivenOrder,
  FoldedFigurePlacement,
  OristudioCpFoldedFigureDisplayStyle,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureModel,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldSource,
  OristudioCpGridMetadata,
  OristudioCpLineSegment,
  OristudioCpOperationDescriptor,
} from '../../engine/oristudioCpTypes';
import type { LayerOrderApplied, LayerOrderSource } from '../../lib/layerOrder/layerOrderRequest';
import type { LayerOrderRecord } from '../../lib/layerOrder/layerOrderRecord';
import type { PaperStyleOverrides } from '../../lib/paper/paperStyle';
import type { FoldPress } from '../../cp-workspace/folded/foldPress';
import type { LayerOrderSolutionPress } from '../../layer-order/host/solutionCursorTable';
import type { FoldedFigureLayerOrderRefold } from '../../cp-workspace/folded/foldedFigureLayerOrderState';
import type { FoldedFigureSpread } from '../../cp-workspace/folded/foldedFigureSpread';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import type { OristudioCpActionId } from '../../lib/oristudioCpActions';
import type {
  CpLineClipboardPayload,
  CpSelectionTransform,
} from '../../lib/creasePatternClipboard';
import type { DiagramAnnotationClipboardPayload } from '../../diagram/annotate/annotationClipboard';
import type { OristudioCpLineage } from '../../lib/oristudioCpLineage';
import type { CanvasAnnotation, AnnotationUpdate } from '../../cp-workspace/annotations/annotation';
import type { UserCamera } from '../../cp-workspace/renderer/camera';
import type {
  ReferencesCardLocator,
  ReferencesRestore,
  ReferencesStepCard,
} from '../../cp-workspace/references/referencesReaderState';
import type {
  AddInlineSimulationResult,
  InlineSimulation,
  InlineSimulationRegion,
} from '../../cp-workspace/inlineSimulation/inlineSimulation';
import type {
  OristudioBpEditingSurface,
  OristudioBpSelection,
  OristudioBpOptimizerOutcome,
  OristudioBpOptimizerProgress,
  OristudioBpOptimizerRunOptions,
  OristudioBpSheetKind,
} from '../../engine/oristudioBpTypes';

/**
 * One step of Edit's undo stack: the pattern's part ({@link CpUndoEntry}), and
 * what else is on the canvas. An overlay entry (`overlayOnly`) holds no pattern,
 * as a selection's holds none, since keeping the store's geometry there would
 * keep it alive after an edit replaced it.
 */
export interface OristudioCpHistoryEntry extends CpUndoEntry {
  /** Annotation layer (images + text boxes) at the captured moment. */
  annotations: CanvasAnnotation[];
  /**
   * Folded figures at the captured moment. Entries carry their own
   * `renderSnapshot`, which is all that is needed to draw them, so restoring is
   * a plain assignment — no re-fold and no kernel replay. (The wasm handle is
   * only needed to run *further* kernel operations on a figure; a reopened
   * `.osf` draws its figures with `handle: null` for exactly this reason.)
   *
   * Entries are immutable and the slice `.map()`s, so an unchanged figure's
   * `renderSnapshot` is the *same object* across every history entry. That
   * structural sharing is what keeps history memory bounded — the retained
   * count is the number of rendering-changing actions, not the history depth.
   */
  foldedFigures: OristudioCpFoldedFigureEntry[];
  activeFoldedFigureId: string | null;
  /**
   * Inline simulation windows at the captured moment.
   *
   * Only the descriptors — plain JSON, and the same objects across entries that
   * did not change one, so the structural sharing that bounds folded-figure
   * memory applies here too. The fold each window's solver runs is *not* here and
   * must not be: it is 240KB-2.9MB, and history would keep one alive per
   * undoable deletion. It is rebuilt on restore instead — see
   * `restoreOristudioCpInlineSimulationSources`.
   */
  inlineSimulations?: InlineSimulation[];
  /**
   * The sheets' held spots at the captured moment
   * (`cp-workspace/held/heldSpots.ts`), which an undo or a redo puts back
   * with the figures re-held from them: a pick is one entry. Absent on an
   * entry written before spots existed, which leaves the live list alone.
   */
  heldSpots?: readonly HeldSpotEntry[];
  /**
   * True when the entry captures an *overlay-layer-only* change: annotations
   * (add/move/resize/rotate/crop/edit/delete) and/or folded figures (place,
   * recolour, refold, duplicate, delete). Folding never mutates the CP document,
   * so every folded action qualifies. Undo/redo then swaps the overlay layers
   * without reloading the (unchanged) wasm document, keeping edits cheap.
   */
  overlayOnly?: boolean;
}

export interface OristudioCpActionRequest {
  id: number;
  operationId: OristudioCpOperationId;
}

/**
 * Something the mounted crease-pattern panel must do that is *not* a kernel
 * operation, and so has no {@link OristudioCpOperationId} to ask for.
 *
 * Both current members are UI the panel owns and nothing else can reach: the
 * image picker closes over the viewport rect and overlay view it places an
 * image against, and the crease-angle popover anchors to a control on the
 * panel's own toolbar. One channel with a `kind` rather than one store field per
 * errand, because a second near-identical request/clear/id-bump trio is the
 * shape that drifts.
 */
export interface OristudioCpSurfaceRequest {
  /**
   * Bumped per request, and the reason this is not a boolean: asking twice in a
   * row has to fire twice. "Insert image, cancel the picker, insert image" is
   * an ordinary thing to do, and an idempotent flag would ignore the second ask.
   */
  id: number;
  kind: CpScreenSurface;
}

/**
 * What the share modal is working on: one crease pattern, resolved to a codec payload
 * and ready to publish. Held in the store rather than in the toolbar that started it,
 * because every selection-toolbar action clears the selection as it runs and would
 * unmount anything the toolbar owned.
 */
export interface OristudioCpShareDraft {
  /** Segment being shared, so the preview can re-render it under new options. */
  segmentId: number;
  /** Codec output, already encoded — the Worker stores this verbatim. */
  payload: string;
  /**
   * Document fold and its segments — the same pair the export dialog takes, so the
   * card preview runs through `buildCreaseExportArtwork` unchanged rather than needing
   * its own extraction path.
   */
  fold: FoldDocument;
  segments: CpSegment[];
  /** The grid the card's "Show grid lines" option draws, when there is one. */
  grid: CreaseExportGridSource | null;
  /** The published link, once created. */
  url: string | null;
}

/**
 * A share waiting to be opened on the Edit surface.
 *
 * Two shapes because a link can arrive two ways. `payload` is the common case: the
 * server inlines the crease pattern into the page it serves for `/s/<id>`, so opening a
 * link needs no request at all. `id` is the fallback — a hand-typed URL, or a link
 * opened inside the ~60s KV takes to propagate globally — and is the only case that
 * fetches.
 */
export type PendingSharedCp =
  { kind: 'payload'; payload: string } | { kind: 'id'; shareId: string };

/**
 * A file the editable kernel would not open, kept so the Edit surface can say so
 * instead of silently showing a blank canvas in its place.
 *
 * `readOnly` records whether the JS importer still managed to parse it. When it
 * did, the document is genuinely on screen — just not editable — and that is
 * worth telling the user rather than presenting the same dead end either way.
 */
export interface CpLoadFailure {
  filename: string;
  reason: string;
  readOnly: boolean;
}

export interface ProjectSliceState {
  /**
   * The designs open in the Design workspace, in tab order.
   *
   * **Never empty**, and {@link activeDesignId} always names one of them. Closing
   * the last tab re-provisions a fresh chooser tab rather than leaving none, which
   * is what keeps `activeDesignId` a plain `string` and removes "no design open"
   * as a representable state.
   *
   * Replaces the single `designMethod` scalar: the authoring method belongs to the
   * design, not to the workspace, and a workspace-level field cannot say which of
   * several open designs it describes. Read the active design's method with
   * `selectDesignMethod`.
   */
  designTabs: DesignTab[];
  /** The tab being authored. Always the id of a member of {@link designTabs}. */
  activeDesignId: string;
  /**
   * The project's name — one project, one title, however many designs it holds.
   *
   * Split out of `project.title` in phase 2b. That field was doing double duty:
   * the *tree's* name and the *project's* name. Fine while a workspace was one
   * tree; incoherent once a project can hold a box-pleat design and no tree at
   * all, or several designs with different names. The tree keeps its own title;
   * this is what names the file, the save dialog, and the export defaults.
   */
  workspaceTitle: string;
  /**
   * True once the user has created, opened, or chosen a project this session.
   * A fresh page load starts false, so deep-linked workspace routes redirect to
   * `/welcome` instead of showing an empty editor. Set by the create/open/choose
   * actions and by a document-presence subscription.
   */
  projectEstablished: boolean;
  /**
   * The id of the Dockview panel the user last focused. Source of truth for the
   * active editing context (below); updated from `onDidActivePanelChange`.
   */
  activePanelId: string | null;
  /**
   * Derived from `activePanelId` + design state (see `resolveEditingContext`).
   * Kept in sync by a store subscription; the single value the shell reads for
   * menus, capabilities, history, and shortcut routing.
   */
  activeEditingContext: EditingContext;
  importedCreasePattern: ImportedCreasePatternDocument | null;
  oristudioCpDocument: OristudioCpDocumentState | null;
  oristudioCpLineage: OristudioCpLineage | null;
  oristudioCpOperationDescriptors: OristudioCpOperationDescriptor[];
  oristudioCpError: string | null;
  /**
   * Why the Edit workspace has no editable document, when the reason is that a
   * file was *refused* rather than that nothing has been opened yet.
   *
   * Deliberately separate from `oristudioCpError`, which 50-odd sites use for
   * any CP failure (a command that would not run, "no document is loaded", a
   * dead kernel). Gating provisioning on that would let a stale command error
   * block the blank canvas forever; this field means one specific thing and is
   * cleared the moment a document exists again.
   *
   * Set by the load path, read by `ensureEditCreasePattern` so self-provisioning
   * cannot paper over a failure, and by the UI so the user is told which file
   * failed and why.
   */
  cpLoadFailure: CpLoadFailure | null;
  oristudioCpCamvResult: OristudioCpCommandResult | null;
  oristudioCpHistoryPast: OristudioCpHistoryEntry[];
  oristudioCpHistoryFuture: OristudioCpHistoryEntry[];
  /**
   * Extension bags carried forward from a loaded `.osf` and re-emitted on save,
   * so forward-compat data written by a newer app version survives a round-trip
   * through this one (see `nativeProjectFile` extensions notes). File-level and
   * crease-pattern-document-level respectively; `{}` when none.
   */
  nativeProjectExtensions: Record<string, unknown>;
  /**
   * Design documents from the loaded `.osf` whose kind this build does not
   * recognize, kept verbatim and re-emitted on save.
   *
   * A project written by a build with a design kind this one lacks opens, shows
   * the tabs it understands, and does not destroy the rest the next time the
   * user presses Save.
   */
  nativeUnknownDesigns: unknown[];
  oristudioCpDocumentExtensions: Record<string, unknown>;
  projectLoadId: number;
  currentFilePath: string | null;
  currentFileName: string;
  projectMessage: string | null;
  /**
   * The filename of a save the user has no other way of noticing, waiting to be
   * shown once and cleared.
   *
   * Set only where the save wrote the file with nothing to show for it — the
   * browser's File System Access path, where there is no download to announce
   * it, and Save a Copy on desktop, which leaves the title bar as it was. A
   * download is left alone: the browser reports that itself.
   */
  savedNotice: string | null;
  /**
   * The generated share link, while the share modal is open.
   *
   * Held in the store rather than in the toolbar because every toolbar action
   * clears the selection as it runs (`runAndDismiss`), which unmounts the
   * toolbar — the modal has to outlive that, exactly as the export modal does.
   */
  oristudioCpShareDraft: OristudioCpShareDraft | null;
  /**
   * A share captured by `/s`, waiting for the Edit surface to provision from it
   * instead of creating a blank document. Raw and unresolved: the route captures
   * intent, `ensureEditCreasePattern` does the work.
   */
  pendingSharedCp: PendingSharedCp | null;
  /**
   * True while a shared crease pattern is being fetched by id. Only the `id` shape of
   * `pendingSharedCp` is asynchronous -- the common case arrives inlined in the page -- and
   * without this the Edit surface would show an ordinary blank canvas for up to a minute
   * while the eventual-consistency retry runs.
   */
  openingSharedCp: boolean;
  status: AppStatus;
  dirty: boolean;
  engineReady: boolean;
  error: WasmErrorEnvelope | null;
}

export interface ProjectSliceActions {
  initEngine: () => Promise<void>;
  /** Whether a project now exists — false if the engine failed or a discard was refused. */
  createNewProject: (options?: { preserveEditCanvas?: boolean }) => Promise<boolean>;
  createNewCreasePattern: () => Promise<void>;
  loadStarterProject: () => Promise<void>;
  loadProjectText: (
    text: string,
    source?: { title?: string; filename?: string; path?: string | null; dirty?: boolean }
  ) => Promise<void>;
  loadCreasePatternText: (
    text: string,
    source: { filename: string; path?: string | null }
  ) => Promise<void>;
  executeOristudioCpCommand: (
    operationId: OristudioCpOperationId,
    payload?: OristudioCpCommandPayload
  ) => Promise<boolean>;
  insertOristudioCpLineSegments: (
    segments: OristudioCpLineSegment[],
    label?: string
  ) => Promise<boolean>;
  replaceOristudioCpLineSegments: (
    lineIds: number[],
    segments: OristudioCpLineSegment[],
    label?: string
  ) => Promise<boolean>;
  setOristudioCpGridSize: (gridSize: number) => Promise<boolean>;
  updateOristudioCpGrid: (
    patch: Partial<OristudioCpGridMetadata>,
    label?: string
  ) => Promise<boolean>;
  previewOristudioCpCommand: (
    operationId: OristudioCpOperationId,
    payload?: OristudioCpCommandPayload
  ) => Promise<OristudioCpCommandPreview | null>;
  clearOristudioCpDocument: () => Promise<void>;
  /**
   * Recompute the always-on CAMV diagnostics off the edit critical path: debounced,
   * runs `CheckCamv` for its result only (no full-document snapshot), and updates
   * `oristudioCpCamvResult` when it lands — dropped if the document changed meanwhile.
   */
  scheduleOristudioCamvRefresh: () => void;
  /**
   * Open a document, replacing the current one. Prompts before discarding
   * unsaved changes unless `confirmDiscard` is false — which only a caller that
   * has already asked in its own prompt may pass.
   *
   * `landing` is for a caller that knows which surface the file is for — the
   * Diagram's example — and lands it there rather than where
   * `landingWorkspace` would. `source` is what `project opened` reports:
   * `file` unless the caller is opening one of the app's own examples.
   */
  openProject: (
    fileService?: FileService,
    options?: { confirmDiscard?: boolean; landing?: WorkspaceId; source?: 'file' | 'example' }
  ) => Promise<boolean>;
  importAddCreasePattern: (fileService?: FileService) => Promise<boolean>;
  /**
   * Merge a design's crease pattern into the Edit canvas (in-memory Import(Add)).
   *
   * Takes the descriptor's payload whole rather than spreading it: every caller
   * has one, and the fields travel together — circles are meaningless without
   * the bounds that place them.
   */
  importAddOristudioCpText: (payload: SendToEditPayload) => Promise<boolean>;
  saveProject: (fileService?: FileService) => Promise<boolean>;
  saveProjectAs: (fileService?: FileService) => Promise<boolean>;
  /**
   * Write the project to another file and stay on this one: its file, its name
   * and whether it has unsaved changes are all left as they were.
   */
  saveProjectCopy: (fileService?: FileService) => Promise<boolean>;
  exportV5: (fileService?: FileService) => Promise<boolean>;
  exportV4: (fileService?: FileService) => Promise<boolean>;
  exportCp: (fileService?: FileService) => Promise<boolean>;
  exportFold: (fileService?: FileService) => Promise<boolean>;
  exportBps: (fileService?: FileService) => Promise<boolean>;
  exportOri: (fileService?: FileService) => Promise<boolean>;
  exportOrh: (fileService?: FileService) => Promise<boolean>;
  exportSvg: (fileService?: FileService, options?: CreaseExportOptions) => Promise<boolean>;
  exportPng: (fileService?: FileService, options?: CreaseExportOptions) => Promise<boolean>;
  /** Export the simulator's current folded geometry. */
  exportFoldedFold: (fileService?: FileService) => Promise<boolean>;
  exportObj: (fileService?: FileService) => Promise<boolean>;
  exportStl: (fileService?: FileService) => Promise<boolean>;
  /**
   * Export one sheet of the crease pattern, by its position in the sheet index.
   * File formats (cp/fold/ori/orh) download directly; image formats (svg/png)
   * open the export-image modal on that sheet.
   */
  exportOristudioCpSheet: (
    format: SegmentExportFormat,
    sheet: number,
    fileService?: FileService
  ) => Promise<boolean>;
  /**
   * Encode one sheet of the crease pattern as a share link and open the share
   * modal.
   *
   * Scoped to a sheet rather than the whole document: a sheet is the region
   * inside one closed border, which is exactly "one crease pattern" and is the
   * same unit the sibling Fold / Export / Simulate verbs operate on.
   */
  shareOristudioCpSheet: (sheet: number) => Promise<boolean>;
  publishOristudioCpShare: (args: {
    title: string;
    author: string | null;
    renderCard: () => Promise<Uint8Array | null>;
    /**
     * The style the card's folded figure is drawn in, remembered for the next
     * share and crease-pattern export; null when the card shows no figure.
     */
    foldedFigureStyle?: PaperExportStyleChoice | null;
    /**
     * The card's figure's layer spread setting, remembered with its style for
     * the next share and crease-pattern export; null for none.
     */
    foldedFigureSpread?: LayerSpreadOptions | null;
    /**
     * How the card's figure's layers are spread in the card, for analytics: its
     * kind and whether vector or a bitmap; null for none, or no figure.
     */
    foldedFigureSpreadDrawn?: CreasePatternSpreadDrawn | null;
    /** Whose layer order the card's figure is drawn in: one chosen in the Layer order dialog, or the kernel's. */
    foldedFigureLayerOrder?: 'default' | 'chosen';
  }) => Promise<boolean>;
  /**
   * Fold the drafted share's pattern for its card preview. Injected through the store
   * rather than imported so the modal stays free of the kernel runtime, exactly as the
   * export dialog's `foldSegment` is.
   */
  foldOristudioCpShareFigure: (
    settings: CreaseExportFoldedFigureSettings
  ) => Promise<CreaseExportFoldResult>;
  /**
   * The Layer order dialog's host for the drafted share's figure (`useExportLayerOrder`),
   * as the export dialog's `layerOrderHost` is: null with no draft, or no editable
   * crease pattern to fold.
   */
  oristudioCpShareLayerOrderHost: () => CreaseExportLayerOrderHost | null;
  /** Close the share modal and drop the generated link. */
  dismissOristudioCpShare: () => void;
  /** Record a share payload for the Edit surface to open. Set by `/s` only. */
  setPendingSharedCp: (pending: PendingSharedCp) => void;
  /**
   * Load a bundled example. False when nothing was established — an unknown id, a
   * declined discard prompt, or a load that failed — so the caller can tell an
   * opened project from a no-op, the way {@link openProject} does.
   */
  loadExampleProject: (id: string) => Promise<boolean>;
  clearProjectMessage: () => void;
  clearSavedNotice: () => void;
  setActivePanelId: (id: string | null) => void;
  /** Enter the Design workspace on the method chooser without creating a document. */
  startNewDesign: () => void;
  /**
   * Open a new design tab, on the method chooser, and make it active.
   *
   * Every tab starts the same way — see the "Startup" row of the design-pane-tabs
   * plan — so this is also what the tab strip's `+` does.
   */
  addDesignTab: () => void;
  /** Make a tab active, parking the outgoing design's engine handle. */
  activateDesignTab: (designId: string) => void;
  /**
   * Close a tab.
   *
   * Closing the last one re-provisions a fresh chooser tab rather than leaving
   * none, so `designTabs` is never empty and `activeDesignId` never dangles.
   */
  closeDesignTab: (designId: string) => void;
  /**
   * Close a tab, confirming first when the design has been worked on.
   *
   * The entry point every user-facing close goes through — the tab strip's ×, its
   * context menu, and any future shortcut — so the prompt cannot depend on which
   * one was used. {@link closeDesignTab} stays the unconditional primitive, for
   * the paths that have already asked (File ▸ New Project) or must not ask at all
   * (loading a file replaces every tab).
   */
  requestCloseDesignTab: (designId: string) => Promise<void>;
  renameDesignTab: (designId: string, title: string) => void;
  /**
   * Record how a design's panes are arranged. Written by the design's dock as the
   * user drags a splitter, and persisted with the design in the `.osf`.
   */
  setDesignPaneLayout: (designId: string, paneLayout: SerializedDockview | null) => void;
  /**
   * Read a design's content back from its serialized text, once.
   *
   * Opening a file installs only the active design into the store; the rest are
   * registry text until visited. The canvas renders the store, so a background
   * tab has to be filled in before it can be looked at.
   */
  hydrateDesignTab: (designId: string) => Promise<void>;
  /** Move a tab to a new index, for drag-reorder. */
  reorderDesignTab: (designId: string, toIndex: number) => void;
  /** Copy a design into a new tab beside it. Fresh history; nothing inherited. */
  duplicateDesignTab: (designId: string) => Promise<void>;
  /** Resolve the Design pane NUX chooser into a concrete design method. */
  /**
   * Establish a design of this kind on the active tab.
   *
   * Resolves to whether one was created. Every creator catches its own error, so
   * this never rejects and the boolean is the only failure signal a caller gets.
   */
  chooseDesignMethod: (target: WorkflowTarget) => Promise<boolean>;
}

export type ProjectSlice = ProjectSliceState & ProjectSliceActions;

/**
 * A tree's state captured before an edit, and the design it belongs to.
 *
 * The design id rides along because the two halves are separated by the engine
 * round trip the edit itself makes: capture, edit, commit. A commit that resolved
 * "the active design" would push the *other* design's undo entry onto whichever
 * tab the user had switched to — and, because the close prompt keys off undo
 * depth, would arm it on the wrong design too.
 */
export interface TreeHistoryCheckpoint {
  text: string;
  designId: string;
}

export interface HistoryEntry {
  text: string;
  label: string;
  timestamp: string;
}

/**
 * Tree undo/redo *stacks* moved onto the active design tab in phase 2b
 * (`TreemakerDesignState.historyPast` / `historyFuture`), so each design owns its
 * own history and undo cannot reach across tabs. Read them with
 * `selectHistoryPast` / `selectHistoryFuture`.
 *
 * `historyBusy` deliberately did **not** move. It is a re-entrancy guard shared
 * by all three history subsystems — tree, crease pattern, and box-pleat — and
 * scoping it to the TreeMaker design would have left the other two ungated
 * whenever a design of another kind was active.
 */
export interface HistorySliceState {
  /**
   * Re-entrancy guard for **tree** undo/redo.
   *
   * One guard per surface, not one shared by all three. Phase 2b briefly moved a
   * single `historyBusy` onto the TreeMaker design arm, which broke both
   * directions at once: with a design of another kind active the crease-pattern
   * and box-pleat guards read a frozen `false` and stopped gating at all, and
   * with a TreeMaker design active a crease-pattern undo took the *tree's* guard
   * and blocked tree undo. Three independent histories need three flags.
   *
   * Still flat rather than on the design arm. Harmless today — undo only ever
   * runs against the active design, so a per-workspace flag can only over-block,
   * never under-block. Phase 2d should move it onto the arm along with addressed
   * writes, at which point two designs can have undo in flight independently.
   */
  historyBusy: boolean;
  /** Re-entrancy guard for crease-pattern undo/redo. See {@link historyBusy}. */
  oristudioCpHistoryBusy: boolean;
  /** Re-entrancy guard for box-pleat undo/redo. See {@link historyBusy}. */
  oristudioBpHistoryBusy: boolean;
}

export interface HistorySliceActions {
  beginHistoryCheckpoint: () => Promise<TreeHistoryCheckpoint | null>;
  commitHistoryCheckpoint: (checkpoint: TreeHistoryCheckpoint | null, label?: string) => void;
  clearHistory: () => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

export type HistorySlice = HistorySliceState & HistorySliceActions;

// Tree selection and authoring mode moved onto the active design tab in phase 2b
// (`TreemakerDesignState`). Read them with `selectSelection` / `selectToolMode` /
// `selectSymmetryAuthoringPairs`. The slice is now actions only.

export interface EditingSliceActions {
  addNodeAt: (loc: Point, connectTo?: number) => Promise<void>;
  addNodeWithSymmetry: (loc: Point, connectTo?: number) => Promise<void>;
  moveNode: (id: number, loc: Point) => Promise<void>;
  moveNodeWithSymmetry: (id: number, loc: Point) => Promise<void>;
  addEdge: (node1: number, node2: number) => Promise<void>;
  updateNodeLabel: (id: number, label: string) => Promise<void>;
  updateEdge: (
    id: number,
    update: { label?: string; length?: number; strain?: number; stiffness?: number }
  ) => Promise<void>;
  makeSelectedNodeRoot: () => Promise<void>;
  splitSelectedEdge: (distance: number) => Promise<void>;
  setSelectedEdgeLengths: (length: number) => Promise<void>;
  scaleSelectedEdgeLengths: (factor: number) => Promise<void>;
  renormalizeToSelectedEdge: () => Promise<void>;
  renormalizeToUnitScale: () => Promise<void>;
  absorbSelectedNodes: () => Promise<void>;
  absorbRedundantNodes: () => Promise<void>;
  absorbSelectedEdges: () => Promise<void>;
  perturbSelectedNodes: () => Promise<void>;
  perturbAllNodes: () => Promise<void>;
  removeSelectionStrain: () => Promise<void>;
  removeAllStrain: () => Promise<void>;
  relieveSelectionStrain: () => Promise<void>;
  relieveAllStrain: () => Promise<void>;
  addLargestStubForSelectedNodes: () => Promise<void>;
  addLargestStubForSelectedPoly: () => Promise<void>;
  triangulateTree: () => Promise<void>;
  deleteSelection: () => Promise<void>;
  select: (selection: Selection) => void;
  selectAll: () => void;
  selectNone: () => void;
  selectByIndex: (kind: SelectablePartKind, id: number) => void;
  selectMovableParts: () => void;
  selectCorridorFacets: () => void;
  selectPathBetweenSelectedNodes: () => void;
  setToolMode: (toolMode: ToolMode) => void;
}

export type EditingSlice = EditingSliceActions;

export interface ConditionSliceActions {
  updatePaper: (update: { width?: number; height?: number }) => Promise<void>;
  setSymmetry: (update: {
    hasSymmetry?: boolean;
    symLoc?: Point;
    symAngle?: number;
  }) => Promise<void>;
  addCondition: (kind: ConditionKind) => Promise<void>;
  updateCondition: (id: number, kind: ConditionKind) => Promise<void>;
  deleteCondition: (id: number) => Promise<void>;
  deleteConditionsForSelectedNodes: () => Promise<void>;
  deleteConditionsForSelectedEdges: () => Promise<void>;
  deleteConditionsForSelectedPaths: () => Promise<void>;
  clearConditions: () => Promise<void>;
}

export type ConditionSlice = ConditionSliceActions;

export interface ClipboardNode {
  sourceId: number;
  label: string;
  loc: Point;
}

export interface ClipboardEdge {
  sourceId: number;
  sourceNodes: [number, number];
  label: string;
  length: number;
  strain: number;
  stiffness: number;
}

export interface TreeClipboardPayload {
  kind: 'tree';
  nodes: ClipboardNode[];
  edges: ClipboardEdge[];
}

export type WorkspaceClipboardPayload =
  TreeClipboardPayload | CpLineClipboardPayload | DiagramAnnotationClipboardPayload;

export interface ClipboardSliceState {
  clipboard: WorkspaceClipboardPayload | null;
  clipboardPasteCount: number;
}

export interface ClipboardSliceActions {
  copySelection: () => void;
  cutSelection: () => Promise<void>;
  /**
   * Paste the clipboard.
   *
   * `at` places the pasted bounding box's **top-left** there, for a caller that
   * has a point — the canvas context menu. Omitted keeps the cascading offset,
   * which is the only thing a keyboard paste can do.
   */
  pasteClipboard: (at?: Point) => Promise<void>;
}

export type ClipboardSlice = ClipboardSliceState & ClipboardSliceActions;

/** See `updateOristudioCpFoldedFigureModel`. */
export interface FoldedModelWriteOptions {
  /** The write mirrors the figure's effective paper style: no selection, no dirty. */
  mirror?: boolean;
}

/**
 * Which verb started a fold. One value per wrapped call site, so the indicator
 * and the analytics can tell a first fold from a refold without carrying
 * anything about the document itself.
 */
export type OristudioCpFoldRunKind =
  | 'fold'
  | 'fold-3d'
  | 'another'
  | 'another-3d'
  | 'to-case'
  | 'refold'
  | 'refold-3d'
  // Edit's Layer order: a reopened figure folded again to open the dialog on,
  // and an Apply's fold with the chosen order.
  | 'layer-order'
  // A Diagram step captured in Pose, or linked; and one refreshed.
  | 'diagram-capture'
  | 'diagram-refresh';

/** One layer-ordering search the user can point at. */
export interface OristudioCpFoldRun {
  /** The id a Stop writes. Never 0 and never `RunId::BACKGROUND`. */
  runId: number;
  kind: OristudioCpFoldRunKind;
  /** `Date.now()` at dispatch — what the elapsed-time bucket is measured from. */
  startedAt: number;
  /**
   * Whether this run could actually be stopped, decided when it started because
   * that is when the transport binding was made. False in a browser without
   * cross-origin isolation, where there is no shared memory to write into — and
   * the affordance must then be absent rather than dead.
   */
  cancellable: boolean;
  /** A Stop has been written for this run; the kernel unwinds at its next checkpoint. */
  stopping: boolean;
  /** It runs on an engine of its own, so it goes on when Edit's is lost. */
  ownEngine?: true;
}

/**
 * What the Layer order dialog opens on, for an Edit folded figure (row H3):
 * the fold the figure shows, as its kernel answers it, or why there is none.
 */
export type OristudioCpFigureLayerOrderOpening =
  | {
      status: 'ready';
      /** What the fold folded (`folded_figure_source`): what the dialog analyses and Apply folds again. */
      source: OristudioCpFoldSource;
      /**
       * The fold's paper scene: the order the figure shows, which the dialog
       * opens on (D19). Null when no fold could show it — a reopened figure
       * whose record did not fold again whole: the dialog then restores the
       * record itself, and says why in its own frames.
       */
      shown: OristudioCpFoldedPaperScene | null;
      /** The model the figure folds with. */
      model: OristudioCpFoldedFigureModel;
      /**
       * Let go of a fold made only to open the dialog on (a figure with no
       * layer order of its own, reopened from a file or showing another case
       * than its kernel after an undo); nothing for the figure's own. Once the
       * dialog has closed.
       */
      release: () => Promise<void>;
      /**
       * Set for a figure whose creases changed since it was folded (D12):
       * `source` is its creases as they are now, so the dialog says that
       * Apply also refolds it, and the Apply hands this back
       * (`applyOristudioCpFigureLayerOrder`'s `refold`).
       */
      refold?: OristudioCpFigureLayerOrderRefold;
    }
  /**
   * - `blocked`: "Layer order…" cannot open on it now (`foldedFigureLayerOrderBlock`);
   * - `failed`: the kernel failed, and said so through `oristudioCpError`;
   * - `unavailable`: the Layer order engine could not be loaded at all;
   * - `cancelled`: stopped while it folded, or the figure went meanwhile;
   * - `spatial`: its creases changed since it was folded, and fold in 3D now (D13).
   */
  | {
      status: 'unavailable';
      reason: 'blocked' | 'failed' | 'unavailable' | 'cancelled' | 'spatial';
    };

/**
 * A stale figure's creases as the dialog opened on them (D12): which reselect
 * of its region they were, by fingerprint, so an Apply that refolds it
 * re-baselines it only onto creases that are still those.
 */
export interface OristudioCpFigureLayerOrderRefold {
  sourceFingerprint: string | null;
  /**
   * The spot the source was held still by, as a Refold resolves it
   * (`implementation-plans/hold-still-face.md`, build decision 5): the
   * sheet's picked spot, null for the middle of the paper, absent for a
   * figure saved before held faces, which keeps its face. The Apply that
   * refolds writes it on the figure with the source's face.
   */
  heldAt?: Point | null;
}

/**
 * How a press of Another solution or ‹ on a constrained Edit figure ended
 * (row H6), as every host's press ends (`LayerOrderSolutionPress`): only
 * `moved` changed the figure, as one undo entry. Edit's `not-drawn` is the
 * kernel refusing the order, said through `oristudioCpError`; `blocked`, a
 * figure that can't step now (`foldedFigureLayerOrderBlock`, or its
 * constraints need review).
 */
export type OristudioCpFigureSolutionStep = LayerOrderSolutionPress;

/**
 * What "Fold with layer order…" opens the Layer order dialog on, for an Edit
 * selection (row H5): the creases folded on a fold of the dialog's own, which
 * no figure holds, or why there is none.
 */
export type OristudioCpSelectionLayerOrderOpening =
  | {
      status: 'ready';
      /** What the fold folded (`fold_source_of_selection`): what the dialog analyses and Apply folds again. */
      source: OristudioCpFoldSource;
      /** The order Fold would show on these creases, which the dialog opens on (D19); null when no picture was read. */
      shown: OristudioCpFoldedPaperScene | null;
      /** The model the fold was made with, as the new figure folds with it. */
      model: OristudioCpFoldedFigureModel;
      /** The creases the press scoped the fold to, which the new figure is folded from. */
      lineIds: number[];
      /** The press, which Apply checks again before it writes (`foldPress.ts`). */
      press: FoldPress;
      /** The new figure as the press found it: its source's provenance and its pins. */
      figure: OristudioCpPressedFigure;
      /**
       * The spot `source` is held still by: the picked spot of the sheet the
       * creases lie on, in crease-pattern coordinates, or null for the middle
       * of the paper (`implementation-plans/hold-still-face.md`, build
       * decisions 4–6). The dialog's pin starts here, and the new figure
       * records it (`OristudioCpFoldWithChosenOrder.heldAt`).
       */
      heldAt: Point | null;
      /**
       * Let go of the dialog's fold, once the dialog has closed and Apply has
       * folded, and with it the press: until then a second press is refused.
       * Once only.
       */
      release: () => Promise<void>;
    }
  /**
   * - `blocked`: nothing foldable is selected, or no crease pattern is open;
   * - `spatial`: these creases fold in 3D, and a layer order is a flat fold's;
   * - `busy`: another press is still folding, or its dialog is still open;
   * - `declined`: the pre-fold check found errors and the user chose not to fold;
   * - `undetermined`: Fold finds no layer order on these creases (D3);
   * - `moved`: the crease pattern changed or went while it folded (`foldPress.ts`);
   * - `failed`: the kernel failed, and said so through `oristudioCpError`;
   * - `cancelled`: stopped while it folded.
   *
   * `blocked` and `failed` have said why, as an error; `spatial`,
   * `undetermined` and `moved` are no fault and say nothing here, for the
   * press says them as a message (`layerOrderPressToasts.ts`); the rest need
   * say nothing.
   */
  | {
      status: 'unavailable';
      reason:
        | 'blocked'
        | 'spatial'
        | 'busy'
        | 'declined'
        | 'undetermined'
        | 'moved'
        | 'failed'
        | 'cancelled';
    };

/**
 * The figure a Fold with layer order… press would make, as the crease pattern
 * stood at the press: Apply lands it with these, never with what is open by
 * then, so a figure whose creases changed after the press reads stale.
 */
export interface OristudioCpPressedFigure {
  /** `oristudioCpRevision` at the press. */
  sourceCpRevision: number;
  /** Where its creases were and what they were (`foldedSourceProvenance`). */
  provenance: Pick<
    OristudioCpFoldedFigureEntry,
    'sourceBounds' | 'sourceFingerprint' | 'sourceLineIds' | 'sourceScopedLineIds'
  >;
  /** The pins a new figure from this document gets: an Oriedita file's saved colours. */
  appearance: PaperStyleOverrides | undefined;
}

/**
 * A new figure's fold with the order the Layer order dialog chose (row H5):
 * the source the dialog analysed, folded again as it is with `relations`
 * given, and the record it saves. No relations fold it with Oriedita's own
 * search, the order the dialog opened on, and save no record.
 */
export interface OristudioCpFoldWithChosenOrder {
  source: LayerOrderSource;
  /** Flat `[upper, lower]` pairs of the source's faces; empty for Oriedita's own order. */
  relations: Uint32Array;
  /** The record to save on the new figure, its points in the crease pattern's coordinates; null for none. */
  record: LayerOrderRecord | null;
  /** The press: when it moved, nothing is folded (`foldPress.ts`). */
  press: FoldPress;
  /** The new figure as the press found it. */
  figure: OristudioCpPressedFigure;
  /**
   * The spot `source` was held still by (the opening's `heldAt`), which the
   * new figure records; left out, the middle of the paper.
   */
  heldAt?: Point | null;
  /**
   * The dialog's pin moved (`implementation-plans/hold-still-face.md`, build
   * decision 8): the figure folds from the face picked instead, with the
   * order on screen, and its sheet takes the spot, in the same entry.
   */
  held?: OristudioCpHeldLanding;
}

/**
 * An Apply after the Layer order dialog's pin moved, as a host lands it
 * (`implementation-plans/hold-still-face.md`, build decision 8): the dialog's
 * held answer with its turn. The fold is held again by the face under `spot`,
 * through the kernel (`holdOristudioCpFoldSourceAt`), whose answer wins over
 * `startingFaceId` and `sideChanged` should they ever disagree; the order on
 * screen is kept (D6); the pose starts over (D5): Front, at `turnDeg`.
 */
export interface OristudioCpHeldLanding {
  /** The new spot, crease-pattern coordinates: a point inside the face picked. */
  spot: Point;
  /** The face under it, from 1, on the applied source's faces. */
  startingFaceId: number;
  /** It lies across the paper from the applied source's starting face. */
  sideChanged: boolean;
  /**
   * The order on screen, as `LayerOrderApplied.relations`: upper nearer a
   * viewer of the applied source's starting face's front.
   */
  relations: Uint32Array;
  /**
   * The dialog's turn in the re-held fold's terms (clockwise on screen, from
   * its front), as `turnFoldedFigureTo` takes it; left out, Rotation 0.
   */
  turnDeg?: number;
}

/**
 * Edit's armed Hold still pick (`oristudioCpHeldFacePick`): the flat figure it
 * holds a face of, and the kernel handle that figure had when it was armed,
 * since a figure folded again since (a Refold, an undo) is not the one it was
 * armed on.
 */
export interface OristudioCpHeldFacePick {
  figureId: string;
  handle: number | null;
}

/**
 * How a change to a sheet's held face ended
 * (`holdOristudioCpSheetFace`, `releaseOristudioCpSheetFace`):
 *
 * - `held`: the sheet's spot changed, and the figure picked on was held by
 *   the new face (`sideChanged`: across the paper from its old one); `left`
 *   counts the sheet's other figures that could not be held again now (3D,
 *   out of date, or refused), which take the spot at their next fold;
 * - `unchanged`: the sheet already held that face (a reset with no spot, or
 *   a pick of the face the figure holds, at Rotation 0 and Front already),
 *   and nothing was written;
 * - `refused`: nothing changed, and why — no such figure, a 3D one, one not
 *   ready, one a newer build's layer order holds, lines on no one sheet, a
 *   spot not on its paper, a fold the kernel could not draw, or an order
 *   the figure shows with no record of it, which the layer order engine
 *   could not make (`order-not-kept`: it showed another order, or the record
 *   is past what a figure saves; `layer-order-lost`: it was not there,
 *   `offline` when the browser failed to load it);
 * - `stopped`: the user stopped the fold, or the figure moved on meanwhile,
 *   or an undo (or another document) put back what it changed while the
 *   sheet's other figures were held again, which then stay as they are.
 */
export type OristudioCpHoldOutcome =
  | { status: 'held'; sideChanged: boolean; left: number }
  | { status: 'unchanged' }
  | {
      status: 'refused';
      reason:
        | 'no-figure'
        | 'not-flat'
        | 'not-ready'
        | 'blocked'
        | 'no-sheet'
        | 'off-paper'
        | 'not-drawn'
        | 'order-not-kept';
    }
  | { status: 'refused'; reason: 'layer-order-lost'; offline: boolean }
  | { status: 'stopped' };

export interface CreasePatternSliceState {
  creaseColorMode: CreaseColorMode;
  oristudioCpSelection: OristudioCpSelection;
  oristudioCpActionRequest: OristudioCpActionRequest | null;
  oristudioCpSurfaceRequest: OristudioCpSurfaceRequest | null;
  /**
   * The crease-pattern tool the user last selected, persisted so it survives
   * panel remounts (e.g. switching to the Simulate workspace and back).
   */
  oristudioCpActiveToolId: OristudioCpActionId | null;
  oristudioCpActiveDiagnosticId: string | null;
  oristudioCpRevision: number;
  oristudioCpFoldedFigures: OristudioCpFoldedFigureEntry[];
  /**
   * The face each sheet's folds hold still, where one was picked
   * (`implementation-plans/hold-still-face.md`, D7): a spot per sheet, keyed
   * to it as a Diagram link is (`cp-workspace/held/heldSpots.ts`); a sheet
   * with none holds the middle of its paper. Document state: saved in the
   * crease pattern's extensions bag (`heldFacesFile.ts`), in every CP history
   * entry, and replaced with the document.
   */
  oristudioCpHeldSpots: readonly HeldSpotEntry[];
  /**
   * Edit's Hold still pick, while it is armed (`cp-workspace/held/heldFacePick.ts`,
   * D3): a click on the crease pattern holds the face under it still for this
   * flat figure, as one undo entry, and turns the pick off. Null while no pick
   * is armed. Not document state: in no history entry and never saved; it ends
   * when its figure is deselected, deleted, folded again or replaced
   * (`installHeldFacePickLifetime`), and with the document.
   */
  oristudioCpHeldFacePick: OristudioCpHeldFacePick | null;
  /**
   * The layer-ordering searches currently running, keyed by the run id a Stop
   * names (see `lib/foldCancellation.ts`).
   *
   * This used to be a count, which was enough to drive an indicator and not
   * enough to offer a way out of one: a number cannot say *which* run to stop,
   * nor how long it has been going. A single record could say both and could not
   * represent the overlap the count was written for — seven call sites can fold
   * at once, and a refold triggered by a stale figure can start while the user
   * is folding something else.
   *
   * Background work (the 3D rehydrate, the export-dialog fold) is deliberately
   * absent: it runs unbound (`FOLD_RUN_NONE`), raises no indicator, and must not
   * be reachable by a Stop meant for the fold the user can see.
   */
  oristudioCpFoldRuns: Record<number, OristudioCpFoldRun>;
  oristudioCpActiveFoldedFigureId: string | null;
  oristudioCpViewport: OristudioCpViewportOptions;
  /**
   * The Edit canvas camera — centre, zoom, rotation — as document state, so a
   * save/reopen round-trip returns the canvas the user left. Null means "no
   * saved view", i.e. auto-fit.
   *
   * Written on *settle* by the canvas (not per frame) and read at save time.
   * Moving the camera deliberately does not mark the document dirty: panning
   * around while reading a pattern is not an edit.
   */
  oristudioCpCamera: UserCamera | null;
  /**
   * Superset feature: annotations (reference images, rich-text boxes) placed on
   * the crease-pattern canvas. Web-side layer, never in the kernel; the full
   * model persists only in `.osf`. A single array so z-order and selection are
   * shared across kinds. See `apps/web/docs/superset-features.md`.
   */
  oristudioCpAnnotations: CanvasAnnotation[];
  oristudioCpSelectedAnnotationId: string | null;
  /**
   * Superset feature: live simulations of individual crease-pattern regions,
   * placed on the Edit canvas. Session-only — deliberately not persisted, since
   * a window is a scratch tool rather than document content. The heavy half (the
   * captured fold) lives outside the store, in `inlineSimulationRuntime`.
   */
  oristudioCpInlineSimulations: InlineSimulation[];
  /**
   * Vertices the user has pinned: held exactly where they are by the exact
   * solver and by every transform. See `cp-workspace/pins/vertexPins.ts` for why
   * a pin is a *position* rather than an id, and why it is session state —
   * a pin says what should happen to the pattern next, not what the pattern is,
   * so it is deliberately absent from `.osf`, from share links and from history
   * entries.
   */
  oristudioCpPinnedVertices: readonly CpVertexPin[];
  /**
   * The window that currently owns the solver. At most one runs at a time: the
   * rest hold their last rendered frame, which costs nothing, and keeps the
   * worker to a single live session.
   */
  oristudioCpFocusedInlineSimulationId: string | null;
  /**
   * The sheet the Simulate workspace shows, by its outline (`RegionReference`),
   * so an edit that renumbers the sheet index does not move it to another;
   * null, or an outline no sheet has any more, is the first sheet. Session
   * state, like the Simulate workspace's other choices.
   */
  oristudioCpSimulateSheet: RegionReference | null;
  /**
   * The 3D folded figure whose body is taking canvas drags as **orbit** rather
   * than as a move.
   *
   * Selection and focus are two different presses, exactly as they are for an
   * inline simulation: the first selects (so the figure can still be nudged,
   * which is what someone who only wanted to reposition it expects), and the
   * second focuses. Only a focused figure goes inert to the canvas-object
   * overlay.
   *
   * Never holds a **flat** figure. A flat folded form has no third dimension to
   * turn, so focusing one would be a state the user can reach and find inert —
   * `focusOristudioCpFoldedFigure` refuses it rather than admitting it.
   */
  oristudioCpFocusedFoldedFigureId: string | null;
  foldArtifacts: FoldArtifacts | null;
  foldArtifactError: string | null;
  foldArtifactStatus: FoldArtifactStatus;
  foldArtifactRevision: number;
  foldArtifactResolvedRevision: number | null;
  selectedSegmentId: number | null;
}

export interface CreasePatternSliceActions {
  optimizeScale: () => Promise<void>;
  optimizeEdges: () => Promise<void>;
  optimizeStrain: () => Promise<void>;
  /** Seed a blank editable CP when the Edit workspace is entered with none loaded. */
  ensureEditCreasePattern: () => Promise<void>;
  buildCreasePattern: () => Promise<void>;
  /**
   * Generate the tree's crease pattern and merge it into the always-live Edit
   * canvas via Import(Add), rather than replacing the Edit surface. This is the
   * TreeMaker analogue of {@link sendOristudioBpToEdit}, backing the toolbar's
   * "Send to Edit" action.
   *
   * With `includeCircles`, the leaf circles come too, as Oriedita circle
   * annotations on the merged pattern.
   */
  sendTreeCreasePatternToEdit: (includeCircles?: boolean) => Promise<boolean>;
  markFoldSourceChanged: () => void;
  ensureFoldArtifacts: () => Promise<FoldArtifacts | null>;
  refreshFoldArtifacts: () => Promise<FoldArtifacts | null>;
  /**
   * Whether the open crease pattern's aux lines are built into the simulated
   * paper as facets, rather than drawn on it — saved with the document, and
   * every simulation of it rebuilt (`selectCpAuxLinesAreFacets`).
   */
  setCpAuxLinesAreFacets: (auxLinesAreFacets: boolean) => void;
  setCreaseColorMode: (mode: CreaseColorMode) => void;
  setSelectedSegment: (id: number | null) => void;
  /** Show this sheet in the Simulate workspace (see {@link CreasePatternSliceState.oristudioCpSimulateSheet}). */
  setOristudioCpSimulateSheet: (sheet: RegionReference | null) => void;
  /**
   * Scope the simulator to one sheet of the crease pattern, by its position in
   * the sheet index, and switch to the Simulate workspace, which builds that
   * sheet's mesh alone. Resolves false when the index has no such sheet.
   */
  simulateOristudioCpSheet: (sheet: number) => Promise<boolean>;
  /**
   * Open a simulation of one crease-pattern region as a window on the Edit
   * canvas.
   *
   * Reports why rather than resolving a boolean: hitting the window cap is a
   * normal outcome worth telling the user about, and the caller is where a
   * translated message can be produced.
   */
  addOristudioCpInlineSimulation: (
    region: InlineSimulationRegion
  ) => Promise<AddInlineSimulationResult>;
  updateOristudioCpInlineSimulation: (
    id: string,
    // No fold percentage: that is per-frame transport and lives in
    // `inlineSimulationRuntime`, not in document-shaped store state.
    patch: Partial<Pick<InlineSimulation, 'box' | 'view' | 'z'>>
  ) => void;
  removeOristudioCpInlineSimulation: (id: string) => void;
  /**
   * Pin one paper-style field on a window, or clear it with `undefined` so the
   * window follows the app style again. A document edit — sets `dirty` — with
   * no history push of its own, like {@link updateOristudioCpInlineSimulation}:
   * the undo entry is the caller's bracket, one per discrete edit or per drag
   * (`cp-workspace/paper/objectPaperStyle.ts`). `false` when there is no such
   * window.
   */
  setOristudioCpInlineSimulationAppearance: <F extends PaperStyleField>(
    id: string,
    field: F,
    value: PaperStyleValue<F> | undefined
  ) => boolean;
  /** Hand the solver to a window, or to none. */
  focusOristudioCpInlineSimulation: (id: string | null) => void;
  /**
   * Give canvas drags over a 3D folded figure to its camera, or take them back.
   *
   * A no-op on a figure that is not 3D, so a caller does not have to ask first
   * — see {@link WorkspaceState.oristudioCpFocusedFoldedFigureId}.
   */
  focusOristudioCpFoldedFigure: (id: string | null) => void;
  /** Rebuild a stale window's fold from the current creases, keeping its placement. */
  refreshOristudioCpInlineSimulation: (id: string) => Promise<boolean>;
  /**
   * Give every window restored from a file the fold it draws.
   *
   * Distinct from calling refresh per window, in the two ways that matter: fold
   * artifacts are computed once for the document rather than per window, and the
   * *saved* provenance is left alone. Recomputing it would make every loaded
   * window read as up to date forever, however far the creases had moved since.
   *
   * Resolves the number of windows that found their region.
   */
  hydrateOristudioCpInlineSimulations: () => Promise<number>;
  /**
   * Give back the fold of any window that has none — the shape undo needs after
   * restoring a window whose fold was dropped when it was deleted.
   *
   * Rebuilds rather than having the history stacks hold folds alive: a
   * triangulated segment fold measures 240KB at 500 vertices and 2.9MB at 8,000,
   * so a hundred undoable deletions would retain tens to hundreds of MB for
   * windows the user threw away. Uses cached fold artifacts, which deleting a
   * window does not invalidate, so the common delete-then-undo path recomputes
   * nothing.
   *
   * Like hydrate and unlike refresh, it leaves saved provenance alone: a
   * restored window that was out of date is still out of date.
   *
   * Resolves the number of windows that got a fold back.
   */
  restoreOristudioCpInlineSimulationSources: () => Promise<number>;
  /**
   * Record the settled Edit-canvas camera so a save persists the view. Does not
   * touch `dirty` — see {@link WorkspaceState.oristudioCpCamera}.
   */
  setOristudioCpCamera: (camera: UserCamera | null) => void;
  setOristudioCpViewportOption: <K extends OristudioCpViewportOptionKey>(
    key: K,
    value: OristudioCpViewportOptions[K]
  ) => void;
  setOristudioCpSelection: (selection: OristudioCpSelection) => void;
  /**
   * Hand the canvas to the creases after a selection made by the kernel.
   *
   * Executing a CP operation writes `oristudioCpSelection` straight from the
   * document it returns, so that path cannot go through the usual setter. Call
   * this immediately after; it is a no-op unless a canvas object is holding the
   * selection the creases have just taken.
   */
  claimCanvasForCreaseSelection: () => void;
  requestOristudioCpAction: (operationId: OristudioCpOperationId) => void;
  requestOristudioCpSurface: (kind: CpScreenSurface) => void;
  setOristudioCpActiveToolId: (id: OristudioCpActionId | null) => void;
  /** Pin the vertex at `point`, or unpin the one already there. */
  toggleOristudioCpVertexPin: (point: { x: number; y: number }) => void;
  /**
   * Drop every pin inside `box` — what accepting or deleting a solve region
   * does. Scoped rather than a clear-all, so pins outside it survive.
   */
  clearOristudioCpVertexPinsIn: (box: {
    contains: (point: { x: number; y: number }) => boolean;
  }) => void;
  clearOristudioCpActionRequest: (id: number) => void;
  clearOristudioCpSurfaceRequest: (id: number) => void;
  setOristudioCpActiveDiagnostic: (id: string | null) => void;
  foldOristudioCpDocument: (options?: {
    /**
     * The face to hold still, from 1, for a caller that knows it. Left out —
     * every fold Edit makes — the fold holds the face under its sheet's
     * picked spot, or under the middle of the paper it folds
     * (`implementation-plans/hold-still-face.md`, build decisions 4–6), and
     * the figure records how (`heldAt`). Ignored with `withOrder`, which
     * folds its source's own.
     */
    startingFaceId?: number;
    order?: OristudioCpEstimationOrder;
    model?: OristudioCpFoldedFigureModel;
    lineIds?: number[];
    /**
     * Fold the new figure with the order the Layer order dialog chose (row
     * H5), from the source it analysed rather than these lines, keeping its
     * record. The press asked the pre-fold check already, so it is not asked
     * again; `fold attempted` and `fold completed` say `via: 'layer_order'`.
     */
    withOrder?: OristudioCpFoldWithChosenOrder;
    /**
     * Fold these creases in 3D with the layer order they came with rather
     * than searching for one: a 3D Send to Edit from Fold
     * (`cp-workspace/folded/openSentFoldedFigure.ts`), its witnesses in the
     * document's coordinates. No pre-fold check (the creases are a state
     * Fold's gate admitted); `fold attempted` and `fold completed` say
     * `via: 'fold_send'`. The figure's snapshot keeps the order, so a
     * reopened file folds it with the order again.
     */
    givenOrder?: OristudioCpFold3dGivenOrder;
  }) => Promise<boolean>;
  /**
   * The fold "Fold with layer order…" opens the dialog on (row H5): the
   * selection's creases, after the pre-fold check Fold asks, folded on a fold
   * of the dialog's own that no figure holds, which the opening's `release`
   * lets go. No figure, no undo entry, no `dirty`: Apply makes the figure,
   * through {@link foldOristudioCpDocument} with `withOrder`.
   */
  prepareOristudioCpLayerOrderFold: (
    lineIds: readonly number[]
  ) => Promise<OristudioCpSelectionLayerOrderOpening>;
  /**
   * Stop every fold the user can address, and say whether there was one.
   *
   * Synchronous: the stop is a write into memory the running kernel already
   * reads, so nothing is awaited and nothing can queue behind the fold it is
   * meant to stop. The folds themselves end on their own — each rejects with
   * `fold_cancelled` at its next checkpoint, which is what unwinds the draft
   * figure and clears the run from {@link CreasePatternSliceState.oristudioCpFoldRuns}.
   *
   * `false` when nothing stoppable is running, which is how Escape knows to fall
   * through to the rest of its ladder.
   */
  stopOristudioCpFolds: () => boolean;
  foldAnotherOristudioCpFigure: (id?: string) => Promise<boolean>;
  foldOristudioCpFigureToCase: (id: string, objective: number) => Promise<boolean>;
  setOristudioCpFoldedFigureDisplayStyle: (
    id: string,
    displayStyle: OristudioCpFoldedFigureDisplayStyle
  ) => Promise<boolean>;
  /**
   * Move a 3D figure's eye and re-project it.
   *
   * Synchronous work behind an async signature, like its display-style sibling:
   * a 3D figure's picture is made in the frontend from the render model beside
   * its handle, so nothing is asked of the kernel. A figure reopened from a file
   * has no render model and keeps the picture it was saved with — the camera is
   * still recorded, so a refold shows the chosen view.
   *
   * Rejects a flat figure: there is no viewpoint to move.
   */
  setOristudioCpFolded3dCamera: (id: string, camera: FoldedFigureCamera) => Promise<boolean>;
  /**
   * Write part of a figure's kernel model. A document edit with no history
   * push of its own: the undo entry is the caller's bracket. Selects the
   * figure and marks the project dirty — unless `mirror` is set, which is the
   * store carrying a figure's *effective paper style* into the model it
   * already draws with (`foldedFigurePaperMirror`): derived state, not a user
   * edit, so it selects nothing and dirties nothing.
   */
  updateOristudioCpFoldedFigureModel: (
    id: string,
    update: Partial<OristudioCpFoldedFigureModel>,
    options?: FoldedModelWriteOptions
  ) => Promise<boolean>;
  /**
   * Make every in-flight live model write stale, for an undo taken mid-drag.
   *
   * A stale write lands in the kernel and nowhere else, so the figure is
   * reconciled against the store once its last write has landed — the reconcile
   * the undo itself schedules runs while the write is still counted and stands
   * down. Without this the tick that lands after the undo would carry the
   * dragged colour into the kernel with the store showing the restored one.
   */
  supersedeOristudioCpFoldedFigureModelWrites: () => void;
  duplicateOristudioCpFoldedFigure: (id?: string) => Promise<boolean>;
  /**
   * Re-fold a figure from its recorded source region, in place — same id,
   * placement, style and model, fresh geometry. See
   * `lib/foldedFigureStaleness.ts` for how that region is recorded and how a
   * figure is judged out of date.
   *
   * A flat figure with a chosen layer order (row H4) is refolded in it: the
   * record restored onto the creases as they are now through the host
   * engine, then folded with the relations it rebuilds (`fold_with_order`).
   * When they clash, the check runs out of time or the engine or the kernel
   * refuses, the figure keeps its picture and its record is flagged (D10);
   * when the engine is not there, nothing is written. A figure whose creases
   * now fold in 3D keeps its record, flagged as waiting (D13). What it came
   * to is handed to `onLayerOrder`, for the verb to say. With no record,
   * every kernel call is the one it always was.
   */
  refoldOristudioCpFoldedFigure: (
    id: string,
    options?: { onLayerOrder?: (outcome: FoldedFigureLayerOrderRefold) => void }
  ) => Promise<boolean>;
  /**
   * Give a 3D figure reopened from a file its geometry back, so it can be turned
   * again — without changing what it draws.
   *
   * The render model a 3D figure is re-projected from is deliberately not
   * persisted, so a reopened figure draws its stored picture and nothing more.
   * This refolds from the same source region and adopts the result **only if it
   * reproduces that picture**: same solution index, same frame. It records no
   * undo entry, sets no `dirty`, takes no selection and raises no error, because
   * from the user's side nothing happened except that the figure became live.
   *
   * A **stale** figure is refused outright: refolding one would replace what is
   * on screen with a different fold, which is what the explicit **Refold** verb
   * is for. See `folded/folded3dRehydrate.ts` for the full set of conditions.
   *
   * `pending` shows the ordinary `loading` status while it runs — for the
   * on-demand case, where someone pressed the figure and is waiting. The
   * background pass leaves the status alone.
   *
   * Resolves `true` only when the figure was adopted.
   */
  rehydrateOristudioCpFolded3dFigure: (
    id: string,
    options?: { pending?: boolean }
  ) => Promise<boolean>;
  /**
   * The fold "Layer order…" opens the dialog on (row H3), on a press and
   * never before: a figure's own live fold, when its kernel shows the order
   * the figure does; or, for a flat figure reopened from a file, its creases
   * folded again to the order it shows. A figure with a saved layer order is
   * folded with it — the record restored through the host engine, then
   * `fold_with_order` — and keeps that fold, as a rehydrate does: no undo
   * entry, no `dirty`. One with none (or whose handle shows another case
   * after an undo) is folded to the case it shows on a fold of its own, which
   * the opening's `release` lets go, so the figure stays as it was. When the
   * fold fails, the opening has the source alone. Never in the idle
   * rehydrate queue.
   */
  prepareOristudioCpFigureLayerOrder: (id: string) => Promise<OristudioCpFigureLayerOrderOpening>;
  /**
   * Commit the Layer order dialog's Apply on figure `id` (row H3): fold
   * `applied.source` again with `applied.relations` into a **new** handle,
   * check its faces are still the ones the dialog analysed (the digest), and
   * put it in place with `applied.record`, which the project saves in the
   * crease pattern's extensions bag. The old handle stays with history, so an
   * undo shows the order before. A refusal, a failure or a Stop leaves the
   * figure as it was; a record the figure already holds writes nothing (D16).
   * Callers bracket it as one undo entry (`applyFoldedFigureLayerOrder`,
   * `openFoldedFigureLayerOrder.ts`); the bracket holds the fold it replaces
   * until the entry has taken it. When the crease pattern changed or was
   * replaced since `press` (`foldPress.ts`), it writes nothing, and its
   * caller says so as a message (`layerOrderPressToasts.ts`): figure `id` may
   * then be another document's.
   *
   * With `refold` (the opening's, D12), the dialog was opened on the
   * figure's creases as they are now: the Apply is its refold too, and the
   * figure is re-baselined on them — while they are still the ones it opened
   * on — so it reads as up to date.
   */
  applyOristudioCpFigureLayerOrder: (
    id: string,
    applied: LayerOrderApplied,
    press: FoldPress,
    options?: {
      refold?: OristudioCpFigureLayerOrderRefold;
      /**
       * The dialog's pin moved (build decision 8 of
       * `implementation-plans/hold-still-face.md`): the figure is held by the
       * face picked, with the order on screen, its pose started over (Front,
       * at `held.turnDeg`, its box's centre where it was), and its sheet takes
       * the spot, its other figures held again where their pictures are. All
       * in the caller's one entry. An Apply with a moved pin always writes,
       * whatever its record.
       */
      held?: OristudioCpHeldLanding;
    }
  ) => Promise<boolean>;
  /**
   * Another solution, or back one, on a constrained flat figure (row H6, D9):
   * step through the solutions that fit its record on the host engine's
   * cursor (`foldedSolutionCursor.ts`, made on the first press), then fold
   * the step's order into a **new** handle, as an Apply does, with the
   * step's record. The old handle stays with history. Every outcome but
   * `moved` leaves the figure as it was. Callers bracket it as one undo
   * entry (`foldedFigureVerbs.ts`). `tries` counts the user's Keep trying
   * after running out of time: each gives the engine longer.
   */
  stepOristudioCpFigureLayerOrder: (
    id: string,
    direction: 'next' | 'previous',
    options?: { tries?: number }
  ) => Promise<OristudioCpFigureSolutionStep>;
  /**
   * Let a record a reload detached go (Dismiss, beside its Review…): the
   * figure stops showing it, and the save drops its entry from the bag's
   * `detached` list. False, writing nothing, when the figure shows none.
   * Callers bracket it as one undo entry, so an undo brings it back
   * (`dismissFoldedFigureDetachedLayerOrder`).
   */
  dismissOristudioCpFigureDetachedLayerOrder: (id: string) => boolean;
  /**
   * Replace the sheets' held spots. A document edit with no history push of
   * its own: the undo entry is the caller's bracket, whose snapshot holds the
   * spots (`foldedFigureGesture.ts`).
   */
  setOristudioCpHeldSpots: (next: readonly HeldSpotEntry[]) => void;
  /**
   * Arm Edit's Hold still pick for flat figure `figureId`, in place of any
   * other (`oristudioCpHeldFacePick`). Records nothing: the pick it waits for
   * is the entry.
   */
  armOristudioCpHeldFacePick: (figureId: string) => void;
  /** Turn Edit's Hold still pick off; nothing when none is armed. */
  disarmOristudioCpHeldFacePick: () => void;
  /**
   * Hold flat figure `figureId`'s sheet still by the face under `spot`
   * (crease-pattern coordinates: a click, or a point inside a face), as
   * `implementation-plans/hold-still-face.md` build decision 7 has it:
   *
   * - the sheet's spot becomes the inside of that face (`ringInterior` of
   *   its ring, decision 3), never the click, so it never sits on a crease;
   * - the figure is held by that face and starts its pose over (D5: Rotation
   *   0, Front, its box's centre where it was);
   * - every other figure of the sheet that can be is held again too, its
   *   placement re-based so its picture does not move; a figure saved before
   *   held faces joins the spot; 3D and out-of-date figures take it at their
   *   next fold;
   * - every one of those folds keeps the order it shows (D6): it folds again
   *   seeded with it, through `holdOristudioCpFoldSourceAt`, its pairs swapped
   *   when the new face lies across the paper. A saved record stays; a
   *   figure with none whose fold has more than one order gets one of no
   *   constraints, of the order shown, when the layer order engine can make
   *   it.
   *
   * Nothing is written unless the figure picked on was held; the spot is set
   * only then. No history of its own: callers bracket it as one entry
   * (`holdFoldedFigureFaceAsEntry`), which the snapshot's spots make one
   * undo step with every figure it held. Sends `held face changed` with `via`
   * once it lands.
   */
  holdOristudioCpSheetFace: (
    figureId: string,
    spot: Point,
    options: { via: HeldFaceVia }
  ) => Promise<OristudioCpHoldOutcome>;
  /**
   * Put flat figure `figureId`'s sheet back to holding the middle of its
   * paper: its spot goes, and its figures are held by the middle, as
   * {@link holdOristudioCpSheetFace} holds them. `unchanged` when the sheet
   * held no spot. One entry under the caller's bracket
   * (`releaseFoldedFigureFaceAsEntry`).
   */
  releaseOristudioCpSheetFace: (
    figureId: string,
    options: { via: 'edit_reset' }
  ) => Promise<OristudioCpHoldOutcome>;
  deleteOristudioCpFoldedFigure: (id: string) => Promise<void>;
  setOristudioCpActiveFoldedFigure: (id: string | null) => void;
  /**
   * Patch a folded figure's display placement (move / scale / rotate). Purely
   * web-side and synchronous, so it is safe to call on every frame of a drag —
   * see {@link FoldedFigurePlacement} for why placement does not go through the
   * kernel model.
   */
  setOristudioCpFoldedFigurePlacement: (id: string, patch: Partial<FoldedFigurePlacement>) => void;
  /**
   * Pin one paper-style field on a figure, or clear it with `undefined` so the
   * figure follows the app style again. Selects the figure, as editing its
   * model does. A document edit with no history push of its own, on the same
   * terms as {@link setOristudioCpFoldedFigurePlacement}: the undo entry is
   * the caller's bracket (`cp-workspace/paper/objectPaperStyle.ts`). `false`
   * when there is no such figure.
   */
  setOristudioCpFoldedFigureAppearance: <F extends PaperStyleField>(
    id: string,
    field: F,
    value: PaperStyleValue<F> | undefined
  ) => boolean;
  /**
   * Set a figure's layer spread, or clear it with `null`. Selects the figure,
   * as editing its appearance does. A document edit with no history push of
   * its own, on the same terms as {@link setOristudioCpFoldedFigureAppearance}:
   * the undo entry is the caller's bracket. A spread equal to the one held
   * leaves the figure entry as it is. `false` when there is no such figure.
   */
  setOristudioCpFoldedFigureSpread: (id: string, spread: FoldedFigureSpread | null) => boolean;
  /**
   * Rebuild every 3D figure's stored picture at the style it now follows.
   *
   * For the fields the picture *bakes* — the light, which every face carries as
   * a `shade`, and the widest pen, which the hidden test measures with — where
   * re-inking the scene that is there cannot show the change
   * (`folded3dSceneStyleKey`). Derived state and not a user edit, like the
   * colour mirror it is installed beside: it selects nothing, dirties nothing,
   * and a figure with no kernel to rebuild from keeps the picture it has.
   */
  refreshOristudioCpFolded3dScenes: () => void;
  /**
   * Open an inline simulation of the region these creases enclose, falling back
   * to the Simulate panel when they are not one whole region.
   *
   * The store-level door onto the same helper the refused 3D fold uses, so a
   * verdict that offers "simulate instead" reaches exactly the path a refusal
   * does — including its region constraint and its fallback.
   */
  simulateOristudioCpCreaseRegion: (lineIds: readonly number[]) => Promise<void>;
  clearOristudioCpFoldedFigures: () => Promise<void>;
  clearOristudioCpSelection: () => void;
  toggleOristudioCpLineSelection: (id: number, additive?: boolean) => void;
  /**
   * Take one crease out of the selection, leaving one that is not in it alone —
   * the deselect tools' click, which no toggle can express.
   */
  unselectOristudioCpLine: (id: number) => void;
  toggleOristudioCpPointSelection: (id: number, additive?: boolean) => void;
  toggleOristudioCpCircleSelection: (id: number, additive?: boolean) => void;
  toggleOristudioCpTextSelection: (id: number, additive?: boolean) => void;
  transformOristudioCpSelection: (transform: CpSelectionTransform) => Promise<boolean>;
  /** Append an annotation to the layer and select it. */
  addAnnotation: (annotation: CanvasAnnotation) => void;
  /** Patch an existing annotation (transform, opacity, lock/hide, z, payload). */
  updateAnnotation: (id: string, patch: AnnotationUpdate) => void;
  /** Remove an annotation; clears the selection if it was selected. */
  removeAnnotation: (id: string) => void;
  /** Select an annotation (or clear with `null`). */
  setSelectedAnnotation: (id: string | null) => void;
  /**
   * Update a text box's measured auto-height without dirtying the project or
   * recording history — a pure layout sync driven by content reflow, so the
   * selection handles match the rendered box.
   */
  syncAnnotationHeight: (id: string, height: number) => void;
  /** Replace the whole annotation layer (used by load and snapshot restore). */
  setAnnotations: (annotations: CanvasAnnotation[]) => void;
  /**
   * Record an annotation-layer edit into the CP undo history. `previous` is the
   * layer state *before* the gesture (the store already holds the post-gesture
   * state). Pushes an `annotationsOnly` history entry and clears the redo stack.
   */
  recordAnnotationHistory: (previous: CanvasAnnotation[], label: string) => void;
  /**
   * Record a folded-figure change into the CP undo history. `previous` is the
   * figure list *before* the action (the store already holds the result).
   * Pushes an `overlayOnly` entry and clears the redo stack — the counterpart of
   * {@link recordAnnotationHistory} for the other overlay layer.
   */
  /**
   * Re-push each figure's stored model into its kernel handle. Fire-and-forget;
   * safe to call repeatedly, since redundant reconciles are skipped.
   */
  reconcileFoldedFigureModels: (ids: readonly string[]) => void;
  /**
   * `previousHeldSpots`, the sheets' held spots before the action, when it
   * may have changed them (a pick, a fold that re-keyed one); left out, the
   * live list, as an action that never touches them leaves it.
   */
  recordFoldedFigureHistory: (
    previous: OristudioCpFoldedFigureEntry[],
    label: string,
    previousActiveId?: string | null,
    previousHeldSpots?: readonly HeldSpotEntry[]
  ) => void;
  /**
   * Record a simulation-window change into the CP undo history. `previous` is the
   * window list *before* the action; the store already holds the result. The
   * third overlay layer's counterpart to {@link recordAnnotationHistory}.
   *
   * Windows never mutate the wasm document — the fold runs entirely web-side — so
   * like the other two this is always an `overlayOnly` entry, which is the branch
   * of undo that swaps state without reloading the kernel.
   */
  recordInlineSimulationHistory: (previous: InlineSimulation[], label: string) => void;
}

export type CreasePatternSlice = CreasePatternSliceState & CreasePatternSliceActions;

/**
 * A BP undo/redo snapshot: the serialized project (bps text), the selection to
 * restore, and the mirror-draw state that went with them. BP history is
 * snapshot-based (restore a whole previous state) rather than engine
 * command-replay — see `snapshotHistory`.
 *
 * `bps` is null for a step that changed only the symmetry, which is how a
 * symmetry edit records an undo entry without a worker round-trip to serialize a
 * design it did not touch. Restoring such a step leaves the document alone.
 */
export interface BpHistorySnapshot {
  bps: string | null;
  selection: OristudioBpSelection;
  symmetry: BpDocumentSymmetry;
}

/**
 * BP-tree symmetry authoring state: the mirror-draw axis and what is paired
 * across it.
 *
 * Split in two. {@link BpDocumentSymmetry} — `enabled`, `fold`, `pairs` — is part
 * of the design and is saved into `.osf`; no Box Pleating Studio format can
 * carry it, so every BP export drops it (see `lib/supersetFeatures.ts`).
 * `angle`/`loc` describe the axis in tree coordinates and are *derived*: the
 * angle is always {@link BP_TREE_SYMMETRY_ANGLE}, because a tree is not drawn on
 * the paper and so has nothing to orient a mirror against, and `loc` is the
 * centre of whatever sheet is loaded. Which fold of the *paper* the mirror
 * becomes is `fold`, and that does travel with the design.
 */
export interface OristudioBpSymmetryState extends BpDocumentSymmetry {
  angle: number;
  loc: Point;
}

/**
 * What is left of the Box-Pleat slice's state after phase 2c.
 *
 * The document, its selection, its undo stacks, its symmetry and its viewport-fit
 * counter all moved onto the active design tab (`BoxPleatDesignState`) — read
 * them with `selectOristudioBpDocument` and friends. What stays here is genuinely
 * workspace-scoped:
 *
 * - `oristudioBpError` and `oristudioBpBusy` mirror the singleton BP worker.
 *   Per-design would be more precise, but the optimizer is a single worker with a
 *   single cancel token (see R2b in the design-pane-tabs plan), so a per-workspace
 *   flag matches what is actually true of the engine. Over-blocking, never under.
 *
 * `oristudioBpWorkspace` is gone: it was only ever assigned `null`, and the `.bpz`
 * multi-project loader it was built for had no callers.
 */
export interface OristudioBpSliceState {
  oristudioBpError: string | null;
  oristudioBpBusy: boolean;
}

export interface OristudioBpSliceActions {
  /** Create a fresh Box Pleating project and hold it in the store. */
  createOristudioBpProject: (options?: {
    confirmDiscard?: boolean;
    preserveEditCanvas?: boolean;
    /**
     * The design to seed, when the caller captured it before an await of its own.
     * Defaults to the active design, which is right for a user-initiated "new
     * project" and wrong for a self-provision that had to hydrate first.
     */
    designId?: string;
  }) => Promise<boolean>;
  /**
   * Seed a starter box-pleat project when the Design/box-pleat surface is entered
   * without one (self-provision), so `/design/bp` is reachable directly. Idempotent
   * and deduped against concurrent callers; a no-op when a BP document exists.
   */
  ensureBoxPleatProject: () => Promise<void>;
  /** Load a bundled Box Pleating example project. */
  loadOristudioBpExample: (id: string, options?: { confirmDiscard?: boolean }) => Promise<boolean>;
  /**
   * Load a Box Pleating Studio `.bps` project from file text into the workspace,
   * mirroring {@link loadOristudioBpExample} but for user-supplied content.
   */
  loadOristudioBpProjectFromFile: (
    text: string,
    source: { filename: string; path?: string | null },
    /**
     * Mirror-draw state to restore alongside the design. Only an `.osf` has any
     * — a bare `.bps` cannot carry symmetry — so this is absent for plain
     * Box Pleating Studio files and the design opens with the default.
     */
    options?: {
      symmetry?: BpDocumentSymmetry | null;
      /**
       * Keep the Edit canvas rather than clearing it. Set by the `.osf` loader
       * when the bundle also carries a crease pattern to install right after, so
       * the load never publishes an empty canvas for the Edit surface to
       * self-provision into and then discard.
       */
      preserveEditCanvas?: boolean;
    }
  ) => Promise<boolean>;
  /** Replace the active BP selection. */
  selectOristudioBp: (selection: OristudioBpSelection) => void;
  /** Select nothing. The one way for a surface to clear the BP selection. */
  clearOristudioBpSelection: () => void;
  /** Switch the BP editing surface intent (tree vs packing) and focus its pane. */
  setOristudioBpActiveSurface: (surface: OristudioBpEditingSurface) => void;
  /** Move a BP tree vertex; `dragging` coalesces intermediate drag updates. */
  moveOristudioBpTreeVertex: (id: number, loc: Point, dragging?: boolean) => Promise<boolean>;
  /** Move several BP tree vertices at once (e.g. a rigidly-rotated subtree). */
  moveOristudioBpTreeVertices: (
    updates: { id: number; loc: Point }[],
    dragging?: boolean
  ) => Promise<boolean>;
  /** Add a unit-length leaf to a parent vertex, optionally at a target location. */
  addOristudioBpTreeLeaf: (parentId: number, loc?: Point) => Promise<boolean>;
  /** Patch the ephemeral BP-tree symmetry authoring state (mirror-draw). */
  setOristudioBpSymmetry: (update: Partial<OristudioBpSymmetryState>) => void;
  /**
   * Add a leaf and, when mirror-draw is on and the parent has a mirror, also add the
   * reflected leaf on the other side — recording the new pair. One undo entry. A leaf
   * whose tip lands within `axisTolerance` (tree units) of the axis snaps onto it as a
   * single centred leaf instead of mirroring; the panel sizes this to the visible
   * axis band so a click anywhere inside the line makes one centred leaf.
   */
  addOristudioBpTreeLeafWithSymmetry: (
    parentId: number,
    loc?: Point,
    axisTolerance?: number
  ) => Promise<boolean>;
  /**
   * Move vertices and, when mirror-draw is on, also move their paired counterparts to
   * the reflected positions (partial mirror). One undo entry / coalesced drag.
   */
  moveOristudioBpTreeVerticesWithSymmetry: (
    updates: { id: number; loc: Point }[],
    dragging?: boolean
  ) => Promise<boolean>;
  /** Delete a tree node (leaf-cascade; the engine refuses below the minimum size). */
  deleteOristudioBpTreeNode: (id: number) => Promise<boolean>;
  /**
   * Send the BP design's crease pattern to the Edit canvas (Import(Add) merge).
   *
   * With `includeCircles`, the flap circles come too — but only for flaps that
   * *are* circles; one with a width or a height has no honest representation
   * there. See `boxPleatPackingCircles`.
   */
  sendOristudioBpToEdit: (includeCircles?: boolean) => Promise<boolean>;
  /**
   * Set the length of the tree edge between two vertices (min 1). `subtreeUpdates`
   * repositions the child subtree so the rendered edge stays length-faithful;
   * doing it here keeps the length edit + reposition as one undo entry.
   */
  setOristudioBpTreeEdgeLength: (
    vertices: [number, number],
    length: number,
    subtreeUpdates?: { id: number; loc: Point }[]
  ) => Promise<boolean>;
  /**
   * Rename a BP tree vertex by id. A flap has no name of its own — its name is
   * the name of its dual leaf vertex — so this serves both the tree (vertex)
   * and packing (flap) surfaces; pass the flap's `vertexId` from the packing
   * side. Empty and duplicate names are allowed, matching Box Pleating Studio.
   * Recorded as a single undo entry.
   */
  renameOristudioBpVertex: (id: number, name: string) => Promise<boolean>;
  /** Move a single BP flap in the packing. */
  moveOristudioBpLayoutFlap: (id: number, loc: Point, dragging?: boolean) => Promise<boolean>;
  /**
   * Resize a BP flap's rectangular footprint (width/height, both >= 0). The
   * engine re-packs and rejects a size that would push more than one flap
   * corner off the sheet. Recorded as a single undo entry.
   */
  resizeOristudioBpLayoutFlap: (id: number, width: number, height: number) => Promise<boolean>;
  /**
   * Set a BP flap's whole footprint — anchor, box and radius — in one edit.
   *
   * What a resize *handle* commits, as opposed to the typed fields above: a flap
   * draws as its box grown by its radius, so dragging one of its edges generally
   * moves all three. The kernel applies them as one solve, and the symmetry
   * partner carries the whole footprint (its anchor mirrored from this flap's new
   * box, its dimensions swapped on a diagonal fold).
   *
   * `dragging` coalesces a gesture's steps into one undo entry, as the flap-move
   * actions do; the release must repeat the final footprint with it false.
   */
  reshapeOristudioBpFlap: (
    id: number,
    footprint: BpFlapFootprint,
    dragging?: boolean
  ) => Promise<boolean>;
  /** Move a group of BP flaps in the packing. */
  moveOristudioBpLayoutFlaps: (ids: number[], loc: Point, dragging?: boolean) => Promise<boolean>;
  /**
   * Move a BP flap, carrying its mirror partner to the reflected position.
   *
   * The two sides of a symmetric design are one shape, so a move that left the
   * partner behind would break the symmetry the user drew — the same reasoning
   * that already makes a resize and a delete apply to both. Delegates to
   * {@link moveOristudioBpLayoutFlap} when mirror draw is off.
   */
  moveOristudioBpLayoutFlapWithSymmetry: (
    id: number,
    loc: Point,
    dragging?: boolean
  ) => Promise<boolean>;
  /** {@link moveOristudioBpLayoutFlapWithSymmetry} for a whole selection. */
  moveOristudioBpLayoutFlapsWithSymmetry: (
    ids: number[],
    loc: Point,
    dragging?: boolean
  ) => Promise<boolean>;
  /** Move a BP device handle in the packing. */
  moveOristudioBpDevice: (
    id: string,
    index: number,
    loc: Point,
    dragging?: boolean
  ) => Promise<boolean>;
  /** Cycle a stretch's GOPS configuration (delta ±1) to pick a valid crease pattern. */
  switchOristudioBpStretchConfig: (id: string, delta: number) => Promise<boolean>;
  /** Cycle a stretch's pattern within the current configuration (delta ±1). */
  switchOristudioBpStretchPattern: (id: string, delta: number) => Promise<boolean>;
  /** Compute a stretch's configurations/patterns (BP Studio completes on select). */
  completeOristudioBpStretch: (id: string) => Promise<boolean>;
  /** Subdivide the BP sheet grid. */
  subdivideOristudioBpLayoutSheet: () => Promise<boolean>;
  /** Un-subdivide (halve) the BP sheet grid. No-ops if it can't halve cleanly. */
  unsubdivideOristudioBpLayoutSheet: () => Promise<boolean>;
  /** Rotate the BP sheet clockwise/counter-clockwise. */
  rotateOristudioBpLayoutSheet: (clockwise: boolean) => Promise<boolean>;
  /** Flip the BP sheet horizontally/vertically. */
  flipOristudioBpLayoutSheet: (horizontal: boolean) => Promise<boolean>;
  /**
   * Set the BP sheet grid type and dimensions (flaps re-map to stay in range).
   *
   * A `null` dimension keeps whatever the engine's sheet has when the call
   * lands. Pass `null` for every dimension the caller is not editing: a caller
   * that restates the other dimension restates the one it rendered with, and
   * two edits issued back to back then undo each other.
   */
  setOristudioBpLayoutSheet: (
    gridType: OristudioBpSheetKind,
    width: number | null,
    height: number | null
  ) => Promise<boolean>;
  /**
   * Forget that this vertex mirrors another. The two stay where they are; they
   * simply stop being each other's mirror, everywhere — the tree drag, the flap
   * drag, resize, delete and the optimizer all read the pairing and nothing
   * else, so where the two happen to sit no longer pairs them.
   */
  unpairOristudioBpTreeSymmetry: (vertexId: number) => void;
  /**
   * Pair this vertex with the unpaired vertex sitting at its reflection, if
   * there is exactly one (`inferBpTreeSymmetryPartner`). A no-op, recording
   * nothing, when there is none. One of the three verbs that create a pair; the
   * others are mirror-add and {@link pairAllOristudioBpTreeSymmetry}.
   */
  pairOristudioBpTreeSymmetry: (vertexId: number) => void;
  /**
   * Pair every unpaired vertex that has an unpaired reflection, at once. How a
   * hand-drawn or imported symmetric tree becomes a paired one. A no-op,
   * recording nothing, when nothing new pairs.
   */
  pairAllOristudioBpTreeSymmetry: () => void;
  /**
   * Run the BP layout optimizer and apply its result as one undoable step.
   * Cancelling leaves the document and history untouched.
   */
  optimizeOristudioBpLayout: (
    options: OristudioBpOptimizerRunOptions,
    onProgress?: (progress: OristudioBpOptimizerProgress) => void
  ) => Promise<OristudioBpOptimizerOutcome>;
}

export type OristudioBpSlice = OristudioBpSliceState & OristudioBpSliceActions;

/**
 * Pinned faces per simulated source, for one fold revision.
 *
 * Keyed by the panel's `simulationSourceKey`, so switching segments and back
 * keeps each segment's pins. Scoped to a revision because a new fold may not
 * have the same faces: pins written against another revision replace the lot.
 */
export interface SimulatorPinsState {
  revision: number | null;
  bySource: Readonly<Record<string, PinSet>>;
}

export interface SimulatorSliceState {
  /**
   * Render, material, and solver settings for the Simulate workspace. Shared
   * store state rather than panel-local because the simulator canvas and its
   * options pane are sibling panels; persisted so choices survive a reload.
   */
  simulatorSettings: SimulatorSettings;
  /**
   * The tool in hand on the Simulate canvas. Here rather than in the panel so a
   * workspace switch keeps it, as Edit's tool survives one.
   */
  simulatorActiveToolId: SimulatorToolId;
  /**
   * What the user has pinned. Memory-only: not in the file, not in undo, and
   * gone on reload. The worker's own copy is what holds the paper; this is the
   * set the panel keeps it in step with.
   */
  simulatorPins: SimulatorPinsState;
  /** The tools' options, persisted. */
  simulatorToolOptions: SimulatorToolOptions;
}

export interface SimulatorSliceActions {
  /** Set one setting, clamped to its range for numeric keys. */
  setSimulatorSetting: <K extends SimulatorSettingKey>(key: K, value: SimulatorSettings[K]) => void;
  /** Restore the paper's material properties (stiffness, damping) to defaults. */
  resetSimulatorMaterial: () => void;
  setSimulatorActiveTool: (id: SimulatorToolId) => void;
  /** Replace one source's pins; a different revision drops every other source's. */
  setSimulatorPins: (revision: number, sourceKey: string, faces: PinSet) => void;
  setSimulatorToolOption: (id: SimulatorToolOptionId, value: boolean) => void;
}

export type SimulatorSlice = SimulatorSliceState & SimulatorSliceActions;

/** What the References workspace is being asked about. */
export type ReferencesTarget =
  | { kind: 'whole'; component: number }
  | { kind: 'crease'; component: number; lineId: number }
  | { kind: 'vertex'; component: number; point: Point };

/**
 * A ranked ReferenceFinder answer for a picked vertex or crease, as the sidebar
 * cards summarise it. The construction itself — steps, diagrams, model-space
 * geometry — lives in the References result side table
 * (`cp-workspace/references/referencesResults.ts`), keyed on the document
 * revision; this is only what a card and the transport readout print.
 */
export interface ReferencesCandidate {
  rank: number;
  /** Line steps plus the free diagonals the construction relies on. */
  foldCount: number;
  stepCount: number;
  err: number;
  /** `err <= 1e-9`: the construction lands on the target, not near it. */
  exact: boolean;
}

/** The toolbar popover's settings. Transient like the rest of the slice. */
export interface ReferencesSettings {
  /** How many ranked solutions ReferenceFinder is asked for (`count`). */
  candidateCount: number;
  /**
   * Accept approximate constructions: `goodEnoughError` 0.005 (upstream's
   * default) instead of the exact-only 1e-9. Off by default, because at 0.005 a
   * rank-3 approximation sorts above an exact rank-4 solution.
   */
  includeApproximate: boolean;
  /**
   * Open a box- or hex-pleated design with its grid pleated before anything is
   * sighted. On by default: it is how every folder precreases such a design.
   * Unlike `landmarksFirst` this changes the plan itself, so toggling it
   * re-plans (`implementation-plans/precrease-grid-first.md`).
   */
  precreaseGrid: boolean;
  /**
   * Make the grid only where the pattern needs it — the lines it uses, at the
   * resolution each part of the sheet needs — rather than every line of the
   * finest grid edge to edge. On by default; changes the plan, so toggling it
   * re-plans (`implementation-plans/precrease-grid-where-needed.md`).
   */
  gridWhereNeeded: boolean;
  /**
   * Let a crease end on blank paper at one end. On by default: a crease is
   * anchored at a reference — the sheet's edge or a crease already made — at
   * one end and carried to a second only when that adds no more crease than
   * the crease itself, so a short crease may dangle at one end. Off, every
   * crease runs from reference to reference, whatever extra crease that
   * takes. Changes the plan, so toggling it re-plans
   * (`implementation-plans/precrease-reach-references.md`).
   */
  allowDanglingFolds: boolean;
  /**
   * Two folds that are each other's mirror image — line and witness alike,
   * both sightable before either is made — are shown as one card, as a
   * diagram folds them. On by default.
   */
  mergeSymmetricSteps: boolean;
}

/** How the exactness policy classified the component being planned (D8). */
export type ReferencesExactnessClass = 'exact' | 'snappable' | 'off_lattice';

/**
 * What the summary strip and the staleness guard need from a breakdown. The
 * plan itself — steps, groups, witnesses, model geometry — lives in the
 * References result side table for the same reason
 * {@link ReferencesCandidate}'s construction does: it is large, it changes
 * wholesale, and no field inside it should re-render anything.
 *
 * `computedAtRevision` is the revision string the guard compares against the
 * live one; a mismatch means stale, never "recompute automatically".
 */
export interface ReferencesPlanSummary {
  computedAtRevision: string;
  component: number;
  /** The crate's own status for the plan. */
  status:
    'complete' | 'partial_unsolved' | 'partial_off_lattice' | 'refused_sheet' | 'invalid_input';
  /** Why the orchestrator's loop ended. */
  stopReason: string;
  /** The plan does not cover every line of the component. */
  partial: boolean;
  /** `"best_found_to_depth_<d>"` or `"heuristic"` — never a claimed minimum. */
  certification: string;
  folds: number;
  cpLines: number;
  aux: number;
  visibleAux: number;
  /** Distinct CP lines off the outline: the flat-sheet model's lower bound. */
  lowerBound: number;
  freeLines: number;
  unsolved: number;
  stepCount: number;
  findingCount: number;
  approximateCount: number;
  /**
   * Steps that are not exact: folded by the closest construction there was, or
   * sighted from one. Every one of them says so on its card.
   */
  inexactSteps: number;
  /** How many times the folder turns the paper over to make these folds. */
  turnOvers: number;
  /** Steps whose line is creased both ways in the pattern (plan D21). */
  mixedSteps: number;
  /** The grid the plan opens with, or null when the design is not pleated on one. */
  gridKind: 'box' | 'hex' | null;
  /** Cells across the grid's anchored side; 0 without a grid. */
  gridN: number;
  /** Lines pleated over every grid family, the pattern's and the grid's own alike. */
  gridLines: number;
  /**
   * Of `gridLines`, the lines the pattern contains. The rest are in `folds`
   * but not in `cpLines`, which is why `folds = cpLines + aux` stops holding
   * once a grid is pleated.
   */
  gridCpLines: number;
  /** Grid steps: the pleats and the band steps; 0 without a grid. */
  gridSteps: number;
  /**
   * Crease the grid put on lines where the pattern has none, in sheet
   * units — what a grid made only where it is needed exists to lower.
   */
  gridUnwantedLength: number;
  /**
   * Crease the steps made past the pattern's own to be made from reference
   * to reference, in sheet units — the cost of the "Crease to references"
   * setting.
   */
  reachLength: number;
  exactnessClass: ReferencesExactnessClass | null;
  /** Snappable only: the largest distance a line moved, in model units. */
  maxDisplacementModel: number;
  durationMs: number;
}

/** The CP-wide analysis's counts, for the summary strip. */
export interface ReferencesAnalysisSummaryState {
  computedAtRevision: string;
  component: number;
  lines: number;
  closure: number;
  exact: number;
  approximate: number;
  unsolved: number;
  free: number;
  /** A Stop landed or the budget ran out; the list is what was reached. */
  partial: boolean;
  durationMs: number;
}

/** What a long run is doing, for the panel-body overlay. */
export interface ReferencesProgress {
  phase: 'closing' | 'searching' | 'querying' | 'approximating' | 'done';
  /** Steps folded, or lines queried, depending on the phase. */
  done: number;
  total: number;
}

/**
 * Which of the workspace's two jobs the reader is doing: asking how to get one
 * picked point or crease from a blank sheet, or reading the planner's whole
 * precrease order. See `cp-workspace/references/referencesMode.ts`.
 */
export type ReferencesMode = 'find' | 'sequence';

export interface ReferencesView {
  /**
   * Where the reader is, like the active step: Find on arrival and on a new
   * document, Sequence once they ask for the order. A view choice rather than
   * a setting — it says nothing about how either answer is computed.
   */
  mode: ReferencesMode;
  /**
   * Which step the view frames: an index into the active candidate's steps in
   * target mode, and into the breakdown's steps in whole-pattern mode.
   */
  activeStep: number;
  activeCandidate: number;
  /**
   * Hoist every auxiliary fold to a phase 0. Valid by monotonicity only for
   * the landmarks that certify from the bare sheet; the crate decides which,
   * so the toggle re-reads `sequence(landmarksFirst)` rather than reordering.
   */
  landmarksFirst: boolean;
  /** The analysis finding the view frames; null for none. */
  activeFinding: number | null;
  /**
   * The other ways the reader chose to fold the plan's cards
   * (`cp-workspace/references/referencesWays.ts`): a construction's signature
   * per card, keyed by sheet and line. Only what differs from the planner's
   * picks; every new plan starts from those.
   */
  planWays: Readonly<Record<string, string>>;
}

export type ReferencesRun =
  | { status: 'idle' }
  | { status: 'running'; startedAt: number }
  | { status: 'stopping'; startedAt: number }
  | { status: 'stale' }
  | { status: 'error'; message: string };

export interface ReferencesSliceState {
  /** The picked vertex or crease, or the whole pattern; null before any pick. */
  referencesTarget: ReferencesTarget | null;
  /** The planner's breakdown for the whole pattern, once computed. */
  referencesPlan: ReferencesPlanSummary | null;
  /** The CP-wide analysis's counts, once computed. */
  referencesAnalysis: ReferencesAnalysisSummaryState | null;
  /** What a run in flight is doing; null when nothing is running. */
  referencesProgress: ReferencesProgress | null;
  /** ReferenceFinder's ranked solutions for a vertex or crease target. */
  referencesCandidates: readonly ReferencesCandidate[] | null;
  /**
   * Which sheet the workspace is working on: its outline, with the id it had
   * when it was chosen as a hint (`chosenSheet` reads it against the sheets
   * listed now).
   *
   * The References workspace answers for one crease pattern at a time: a
   * document holding several disjoint sheets is several separate folding
   * problems, and nobody folds them at once. By the outline because sheets
   * are numbered in reading order, top left first, so an edit that adds one
   * above or to the left of this one renumbers it. Null until a sheet is
   * chosen; the panel falls back to the first plannable sheet meanwhile.
   */
  referencesSelectedSheet: ReferencesSheetChoice | null;
  /** Which step and candidate the view frames, and the landmarks-first toggle. */
  referencesView: ReferencesView;
  /** Whether a computation is in flight, stale, or failed. */
  referencesRun: ReferencesRun;
  referencesSettings: ReferencesSettings;
  /**
   * What an open of a saved project restored and the workspace has not placed
   * yet — the sheet, by its bounds, until the frames analysis can name it; the
   * open card, by its line, until a plan lands. Kept for the rest of that
   * document's life (`loadSerial`), so a restored mode is not mistaken for a
   * new document's. Null for a document opened without References state.
   */
  referencesRestore: ReferencesRestore | null;
  /**
   * Bumped by `cp.analyzeReferences`. A counter rather than a boolean because
   * the panel is not mounted when the menu action runs — switching workspaces
   * rebuilds the dock — so the request has to survive until something can act
   * on it, and asking twice has to be two runs.
   */
  referencesAnalysisRequest: number;
  /**
   * A sheet to open on, asked for from outside — a diagram step's Open in
   * References — and taken by the panel once its sheets are known. Latched
   * for the same reason as {@link referencesAnalysisRequest}.
   */
  referencesSheetRequest: ReferencesSheetRequest | null;
  /**
   * The card a sheet request asked for, once its sheet is open: taken when
   * that sheet's plan is on screen — as it lands, or at once if it is there
   * already. A switch to another sheet drops it.
   */
  referencesCardRequest: { sheet: number; card: ReferencesStepCard } | null;
}

/** A sheet, by its outline; the id it had when chosen is a hint, never trusted alone. */
export type ReferencesSheetChoice = Pick<RegionReference, 'boundary' | 'segmentIdHint'>;

/** Open References on the sheet with this rim, in this mode. */
export interface ReferencesSheetRequest {
  boundary: Point[][];
  mode: ReferencesMode;
  /** The card of the sequence to open on: a sequence step's own. Absent in Find. */
  card?: ReferencesStepCard;
}

export interface ReferencesSliceActions {
  setReferencesTarget: (target: ReferencesTarget | null) => void;
  setReferencesPlan: (plan: ReferencesPlanSummary | null) => void;
  setReferencesAnalysis: (analysis: ReferencesAnalysisSummaryState | null) => void;
  setReferencesProgress: (progress: ReferencesProgress | null) => void;
  setReferencesCandidates: (candidates: readonly ReferencesCandidate[] | null) => void;
  /**
   * Work on a different sheet. Everything keyed on the old one is dropped —
   * the plan, the pick and the step index all name geometry that belongs to a
   * sheet, so carrying any of them across would describe the wrong pattern.
   */
  setReferencesSelectedSheet: (sheet: ReferencesSheetChoice | null) => void;
  setReferencesView: (view: Partial<ReferencesView>) => void;
  /**
   * The restored sheet has been looked for in the frames analysis: select it,
   * or, when it is not there any more, leave the selection to the fallback.
   * Unlike {@link setReferencesSelectedSheet} this resets nothing — the mode,
   * the toggle and the card waiting for the plan are what was restored with it.
   */
  commitReferencesRestoredSheet: (sheet: ReferencesSheetChoice | null) => void;
  /**
   * The restored card still waiting for a plan, taken — only by the document
   * it was restored for (`loadSerial`): null when there is none for it. A card
   * saved with one file must never place the reader in another's plan, whose
   * folds can share its line.
   */
  takeReferencesRestoredCard: (loadSerial: number) => ReferencesCardLocator | null;
  setReferencesRun: (run: ReferencesRun) => void;
  setReferencesSettings: (settings: Partial<ReferencesSettings>) => void;
  /** Hoist every auxiliary fold to a phase 0 (`references.toggleLandmarksFirst`). */
  toggleReferencesLandmarksFirst: () => void;
  /** Ask the References workspace for a CP-wide analysis (`cp.analyzeReferences`). */
  requestReferencesAnalysis: () => void;
  /**
   * Take the pending analysis request, if there is one. The panel consumes it
   * rather than remembering what it has seen: it is unmounted and remounted on
   * every workspace switch, and a request it merely *remembered* would either
   * be lost on the switch that delivers it or replayed on the next one.
   */
  consumeReferencesAnalysisRequest: () => boolean;
  /**
   * Switch to the References workspace on the whole pattern. Nothing carries
   * over from the caller — no crease target, no selection — so the entry from
   * the rail, the View menu and the selection toolbar all land in one place.
   * With a sheet, it opens on that sheet and mode once the panel has found it
   * (a diagram step's Open in References).
   */
  openReferencesWorkspace: (sheet?: ReferencesSheetRequest) => void;
  /** Take the pending sheet request, if there is one: see {@link consumeReferencesAnalysisRequest}. */
  takeReferencesSheetRequest: () => ReferencesSheetRequest | null;
  /** Open `sheet`'s plan on `card` once it is on screen (see {@link ReferencesSliceState.referencesCardRequest}). */
  requestReferencesCard: (sheet: number, card: ReferencesStepCard) => void;
  /** Take the card asked for on `sheet`, if there is one. */
  takeReferencesCardRequest: (sheet: number) => ReferencesStepCard | null;
}

/**
 * The References workspace's state. The reader's part of it — the settings,
 * the mode, the sheet, Landmarks first, the open card — is saved with the
 * crease pattern and restored on open (`referencesReaderState.ts`); the plan
 * is saved beside it as a cache keyed on everything it depends on
 * (`referencesPlanCache.ts`), so a plan stale against a changed document is
 * thrown away rather than shown. The rest is recomputed on demand.
 */
export type ReferencesSlice = ReferencesSliceState & ReferencesSliceActions;

/**
 * The ExplOri design's actions.
 *
 * Every one is addressed and asynchronous — even the ones that only touch local
 * JSON — because they all acquire the design's handle first, and that acquire
 * can hydrate a parked document.
 */
export interface ExploriSlice {
  createExploriDesign: () => Promise<boolean>;
  ensureExploriDocument: () => Promise<boolean>;
  setExploriTreeSelection: (selection: TreeSelectionTarget | null) => void;
  addExploriLeaf: (parentId: number, loc: Point, axisTolerance: number) => Promise<boolean>;
  moveExploriNodes: (updates: readonly TreeVertexUpdate[]) => Promise<boolean>;
  deleteExploriNode: (nodeId: number) => Promise<boolean>;
  renameExploriNode: (nodeId: number, name: string) => Promise<boolean>;
  setExploriEdgeLength: (
    edgeId: number,
    length: number,
    updates: readonly TreeVertexUpdate[]
  ) => Promise<boolean>;
  toggleExploriSymmetry: () => Promise<boolean>;
  /** Break this node's mirror pairing. False when it had none. */
  unpairExploriNode: (nodeId: number) => Promise<boolean>;
  /**
   * Pair this node with the unpaired node at its reflection, if there is
   * exactly one (`inferExploriPartner`). False, recording nothing, when there
   * is none.
   */
  pairExploriNode: (nodeId: number) => Promise<boolean>;
  /** Pair every unpaired node that has an unpaired reflection. False when nothing new pairs. */
  pairAllExploriNodes: () => Promise<boolean>;
  setExploriDbConfigs: (dbConfigs: ExploriDbConfig[]) => Promise<boolean>;
  setExploriResultLimit: (resultLimit: number) => Promise<boolean>;
  selectExploriResult: (
    result: ExploriResult | null,
    detailIndex: number | null
  ) => Promise<boolean>;
  runExploriQuery: () => Promise<boolean>;
  sendExploriToEdit: (source?: ExploriSendSource) => Promise<boolean>;
  undoExplori: () => Promise<boolean>;
  redoExplori: () => Promise<boolean>;
  resetExploriDesign: () => Promise<boolean>;
}

/** Which of the Diagram workspace's two views is showing. */
export type DiagramViewMode = 'steps' | 'pages';
/** What the step detail is doing with the selected step: posing its picture, or annotating it. */
export type DiagramDetailMode = 'pose' | 'annotate';

/**
 * A node Edit Path selected (`diagramSelectedPathNode`): its arrow, its
 * number along the path, and how many nodes the arrow showed then.
 */
export interface DiagramPathNodeSelection {
  annotationId: string;
  node: number;
  nodes: number;
}

export interface DiagramSliceState {
  /**
   * The project's diagram (implementation-plans/diagram-workspace.md, D1).
   * `null` until the first edit creates one; a project-level document beside
   * the crease pattern and the design tabs, saved in `.osf`.
   */
  diagram: DiagramDocument | null;
  /** Whole-diagram snapshots, its own stack under the `diagram` context. */
  diagramHistory: SnapshotHistory<DiagramDocument | null>;
  /** Bumped on every replacement; see `nextDiagramLoadId`. */
  diagramLoadId: number;
  /**
   * The diagram came from a newer build's file. It is shown, never edited, and
   * {@link diagramRaw} is what is saved.
   */
  diagramReadOnly: boolean;
  /** The diagram as read, kept for writing a read-only one back unchanged. */
  diagramRaw: Record<string, unknown> | null;
  /**
   * The project's other diagrams, after the one shown, as a file stored them:
   * written back after it, unchanged. This build shows one diagram per
   * project; a later one may keep several, and a save here keeps the rest.
   */
  diagramOthers: readonly Record<string, unknown>[];
  /** View state: not history, never dirty, but scoped to this diagram. */
  diagramView: DiagramViewMode;
  /**
   * The primary of the selected steps and turns: the one a verb about one
   * step acts on, the detail opens on, and Shift extends from with the keys.
   */
  diagramSelectedStepId: string | null;
  /**
   * Every selected step and turn, in the diagram's order
   * (`implementation-plans/diagram-batch-step-actions.md`): none without a
   * primary, and otherwise one holding it, `[primary]` for one. Several only
   * in the Steps grid; the detail, Annotate, Pose and the Pages view each
   * collapse it to the primary.
   */
  diagramSelectedStepIds: readonly string[];
  /** Where a Shift-click's or Shift-arrow's range starts: the last step pressed alone or with Cmd. */
  diagramSelectionAnchorId: string | null;
  diagramPagesPart: 'frame' | 'number' | 'picture' | 'text' | null;
  /**
   * The step detail, open on the selected step, or null for the list. Never
   * open without a selection: whatever clears the selection closes it.
   */
  diagramDetail: DiagramDetailMode | null;
  /**
   * What Annotate draws with the next drag or click: a kind, Edit Path
   * (which shapes the selected fold arrow), or null for Select. Kept across
   * steps, and across a visit to another workspace (D14).
   */
  diagramAnnotateTool: AnnotateTool;
  /**
   * Turn Model, in Pose's 3D view: the rings on the model and the Step pane's
   * three angles. Off when a step opens from the list, and kept while walking
   * the steps, as Annotate's tool is.
   */
  diagramPoseTurnModel: boolean;
  /**
   * The simulator's tool in hand on a Simulated step in Pose: Orbit, Pin or
   * Pull. Orbit when a step opens from the list, and kept while walking the
   * steps, as Turn Model is; Simulate keeps its own (`simulatorActiveToolId`).
   */
  diagramPoseSimulatorTool: SimulatorToolId;
  /**
   * The annotation selected on the selected step, or the primary of several:
   * the last one pressed, which Edit Path keeps when it is taken up. What an
   * anchor's pick and Edit Path act on. Cleared with the step's selection.
   */
  diagramSelectedAnnotationId: string | null;
  /**
   * Every selected annotation, in the step's order
   * (`implementation-plans/diagram-annotate-multi-select.md`): none without a
   * primary, and otherwise one holding it, `[primary]` for one. What Delete,
   * Cut, Copy, the flips, a drag and the Layers pane's rows act on. An
   * enlarged step's frame (`ZOOM_FRAME_ID`) is only ever selected alone.
   */
  diagramSelectedAnnotationIds: readonly string[];
  /** Where a Shift-click's range in the Layers list starts: the last annotation pressed alone or with Cmd. */
  diagramAnnotationAnchorId: string | null;
  /**
   * Nothing is selected because what was went from under the reader's hand in
   * Layers — deleted, cut, or let go in its list — so the pane stays in front
   * rather than give its tab back (`useDiagramPaneReveal`). Until anything is
   * selected, or let go on the canvas or by Escape.
   */
  diagramKeepsLayers: boolean;
  /**
   * The node of the selected arrow Edit Path has selected: what Delete, the
   * arrow keys and the Step pane's node verbs act on. Stored with the arrow
   * and its node count when it was selected, and read through
   * `selectedDiagramPathNode`, which takes it for none once either has
   * changed (an undo, Reset, another arrow) instead of each edit clearing it.
   */
  diagramSelectedPathNode: DiagramPathNodeSelection | null;
  /**
   * What sanitizing changed in the look of each upload this session, by asset:
   * the Step pane says so under the picture. Not saved, and gone with the
   * diagram, since only the upload itself knows what it lost.
   */
  diagramPictureNotices: Record<string, readonly SanitizeNotice[]>;
  /** Captures in flight, by step: what a card shows progress and a Stop for. Not saved. */
  diagramCaptures: Record<string, DiagramCaptureRun>;
  /**
   * The step whose pattern is being chosen: the Step pane shows the pattern
   * picker for it while it is the selected step.
   */
  diagramPatternPicker: string | null;
  /** The run over several steps' pictures that is going, a Refresh or a view given to them, and how far it is; one at a time. */
  diagramStepsRun: DiagramStepsRun | null;
  /**
   * The References browser, while it is open in the Diagram's centre (D20):
   * where what it adds goes, which list it shows, and which pattern.
   */
  diagramReferencesBrowser: DiagramReferencesBrowserState | null;
  /**
   * The Fold browser, while it is open in the Diagram's centre
   * (fold-workspace plan D17): where the steps it pulls from the shown Fold
   * sequence go. Never open beside the References browser.
   */
  diagramFoldBrowser: DiagramFoldBrowserState | null;
  /**
   * An anchor being picked on the Annotate canvas (Revision 2, the Anchor
   * row's Pick): the step, and the enlarge area's id there or the step's own
   * frame (`ZOOM_FRAME_ID`). Read through `activeAnchorPick`, which takes it
   * for none once the step is not open in Annotate or the area or frame is
   * not selected. Not saved.
   */
  diagramAnchorPick: DiagramAnchorPick | null;
  /**
   * The steps whose faces on the paper are being fetched
   * (`giveDiagramStepPaperFaces`), by id: an x-ray laid or pasted on a flat
   * step captured before they were kept waits for them, its Depth held and
   * saying nothing until they land (Revision 3). Not saved.
   */
  diagramPaperFacesFetching: Readonly<Record<string, true>>;
  /**
   * The newest time frames moved by hand were sent home: by an edit
   * (`settlePlaces`, inside that edit's undo step), or as a flow page packed
   * afresh was adopted, where its steps changed place (`adoptPacking`). How
   * many the edit sent home in all (`count`: an adoption after the edit that
   * re-packed its page adds to the edit's), and how many this time
   * (`added`); a `nonce` that is new each time, so what tells the user — a
   * toast with Undo — shows once each time, never for one already shown;
   * and the undo `entry` the edit landed in (null when the history kept none,
   * as for a diagram opened with a page to pack), so that Undo undoes only
   * while that entry is still the newest — never another edit made since, or
   * a duplicate a failed capture already took back. Undo and redo leave it as
   * it is. Not saved.
   */
  diagramPlacesSettled: {
    count: number;
    added: number;
    nonce: number;
    entry: SnapshotEntry<DiagramDocument | null> | null;
  } | null;
  /**
   * The step whose fold lines its author is asked about, by id: the first an
   * edit would have drawn lines on, had they said they want them
   * (`diagram/foldLines/`). Null when nothing is asked. Not saved.
   */
  diagramFoldLineQuestion: string | null;
  /**
   * The newest paste of annotations (18d review): the step it landed on, the
   * ids of the marks it put there, and a `nonce` that is new with every
   * paste. A paste lands where its marks were copied, which can be out of
   * view — on another picture's enlarged step, beside its window (Revision
   * 2, decision 7) — so the step's canvas steps back to show it, once. Undo
   * and redo leave it as it is. Not saved.
   */
  diagramPasted: { stepId: string; ids: readonly string[]; nonce: number } | null;
  /**
   * Where the Pages view's camera stood when it last left the screen — a step
   * opened in Pose or Annotate, or the Steps view chosen — and the fit key it
   * stood under (`KeptCamera`), so the view comes back where the reader was,
   * not framed on page 1 (Zach, 2026-10-12); the pages it had on screen, from
   * 0, so the panes and the pages' images are those pages' from its first
   * frame back; and the step it had brought into view, which coming back with
   * it still selected scrolls to no further. View state: never saved, never
   * history, gone with the diagram.
   */
  diagramPagesCamera: DiagramPagesCamera | null;
}

/** The Pages view as it left the screen: its camera, the pages on screen, and the step it showed (`diagramPagesCamera`). */
export type DiagramPagesCamera = KeptCamera & {
  onScreen: { middle: number; first: number; last: number };
  shownStepId: string | null;
};

/** What an anchor is being picked for: an enlarge area on a step, or the step's own frame. */
export interface DiagramAnchorPick {
  stepId: string;
  /** The area's id, or `ZOOM_FRAME_ID` for the step's frame. */
  target: string;
}

/** The References browser's state (D20). Not saved. */
export interface DiagramReferencesBrowserState {
  /** Where the cards it adds go: fixed as it opens. */
  anchor: DiagramPullAnchor;
  /**
   * Which opening of the browser this is: a pull pressed in one that has
   * closed since adds nothing, and cannot close the one open now.
   */
  opening: number;
  /** The planned patterns' sequences, or the Find answer References has on screen. */
  mode: 'sequence' | 'find';
  /** The pattern shown, by its plan's cache key id; null for the first one listed. */
  pattern: string | null;
  /**
   * For Replace: the card the step was made from, marked "Shown now" when it
   * is found in the pattern's plan.
   */
  shown: {
    plan: string | null;
    card: number | null;
    line: { n: [number, number]; d: number } | null;
  } | null;
  /**
   * For Replace: the step's sheet's rim where it is now, when it can be found.
   * The browser opens on the pattern of that sheet when the plan the step
   * came from is no longer listed (planned again since), not on another.
   */
  sheet?: Point[][] | null;
  /**
   * Which of a card's marks a pull brings (17d), as the Show menu shows them:
   * for Replace, the step's own choice as it opens; once the menu is used,
   * its choice. Absent, the menu's remembered choice
   * (`diagramReferencesMarks`).
   */
  marks?: PaperExportMarks;
}

/** The Fold browser (fold-workspace plan D17): where what it adds goes, fixed as it opens, and which opening it is. */
export interface DiagramFoldBrowserState {
  anchor: DiagramPullAnchor;
  /** As the References browser's: a pull pressed in one that has closed since adds nothing. */
  opening: number;
}

export interface DiagramSliceActions {
  /**
   * Install a diagram read from a file (or none), with an empty history, and
   * the project's other diagrams (`diagramOthers`), carried as they came.
   */
  installDiagram: (read: ReadDiagram | null, others?: readonly Record<string, unknown>[]) => void;
  /**
   * Add an empty step after the selected one — the last of several (D7) — or
   * at the end, and select it alone. Creates the diagram on first use. The
   * new step's id, or null when the diagram is read-only.
   */
  addDiagramStep: () => string | null;
  /** Add an empty step before or after a given one, and select it. */
  insertDiagramStep: (stepId: string, where: 'before' | 'after') => string | null;
  /**
   * Add a turn (D22) — before or after a given entry, or where an add lands
   * (after the selection, the last of several, or at the end) — and select it
   * alone. Its id, or null on a read-only diagram.
   */
  insertDiagramTurn: (
    kind: DiagramTurnKind,
    at?: { stepId: string; where: 'before' | 'after' }
  ) => string | null;
  /** Change what a turn is: its axis, or how far and which way it rotates. Whether it changed. */
  setDiagramTurn: (turnId: string, kind: DiagramTurnKind) => boolean;
  /**
   * Make an empty step a turn in its place (D24), as one undo step, and select
   * the turn. Its id, or null for a step that is not empty or a read-only diagram.
   */
  makeDiagramStepTurn: (stepId: string, kind: DiagramTurnKind) => string | null;
  /**
   * The same, asking first when the step has words or marks, which a turn has
   * none of. The turn's id, or null when declined or not made.
   */
  confirmMakeDiagramStepTurn: (stepId: string, kind: DiagramTurnKind) => Promise<string | null>;
  /** Delete steps; the selection moves to the step that took the first one's place. */
  deleteDiagramSteps: (stepIds: readonly string[]) => boolean;
  /**
   * Delete steps, asking first when any of them has content
   * (`stepHasContent`). Resolves whether they were deleted. Every Delete the
   * user can reach — the key, a button, a menu — comes through here.
   */
  confirmDeleteDiagramSteps: (stepIds: readonly string[]) => Promise<boolean>;
  /** Move a step so it lands at `toIndex` (0-based, clamped). */
  moveDiagramStep: (stepId: string, toIndex: number) => boolean;
  /**
   * Move the steps and turns `stepIds` names just before entry `beforeId` (null:
   * at the end), gathered into one block in the diagram's order (`moveSteps`):
   * a drag of a selection, or its Position. One undo step; the moved entries
   * are selected after it, the primary kept where it is one of them. Whether
   * anything moved.
   */
  moveDiagramSteps: (stepIds: readonly string[], beforeId: string | null) => boolean;
  /**
   * Move each run of the steps and turns `stepIds` names one place earlier
   * (-1) or later (1) (`nudgeSteps`): Move Earlier and Later on a selection.
   * Nothing where the first or last selected entry is at that end. One undo
   * step; whether anything moved.
   */
  nudgeDiagramSteps: (stepIds: readonly string[], direction: -1 | 1) => boolean;
  /**
   * Move the steps and turns `stepIds` names, gathered, so the first step is
   * number `number` (`moveStepsToNumber`): a selection's Position. One undo
   * step; whether anything moved.
   */
  moveDiagramStepsToNumber: (stepIds: readonly string[], number: number) => boolean;
  /** Duplicate a step right after itself and select the copy. */
  duplicateDiagramStep: (stepId: string) => string | null;
  /**
   * Duplicate the steps and turns `stepIds` names, each run's copies right
   * after it (`duplicateSteps`; no turn copied right after a turn), and select
   * the copies. One undo step. The copies' ids in order, or null when none was
   * made: a newer build's step or turn among them is refused, and turns alone
   * copy nothing (`canDuplicateSteps`).
   */
  duplicateDiagramSteps: (stepIds: readonly string[]) => string[] | null;
  /**
   * Set a step's instruction.
   *
   * `loadId` is the diagram the edit was started against: an edit that
   * outlives its diagram is dropped, not written into the one that replaced it.
   * `session` names one sitting at the field (`TextAreaRow` passes one per
   * focus): successive commits of a session are one undo step, as long as
   * nothing else was recorded in between. `links` are the numbers in `text`
   * that follow their steps (`diagram/stepLinks/`); absent, those already in
   * the instruction follow what changed.
   */
  setDiagramStepText: (
    stepId: string,
    text: string,
    options?: { loadId?: number; session?: number; links?: readonly StepLink[] }
  ) => boolean;
  /**
   * Add uploaded pictures, already imported, as one undo step (D2's insertion
   * rule, and D7's with several selected). One picture onto a selected step
   * with none fills that step; otherwise each becomes a new step after the
   * selected one — the last of several — or at the end, in order, and the
   * last of them is selected alone. `loadId` is the diagram the import began
   * against: pictures that outlive it are dropped. `anchor` is where the rule
   * reads the selection to be (`diagramAddAnchor`) — the selection when the
   * files were picked or dropped, since an import takes time and the
   * selection may move meanwhile (absent: the selection now). The steps that
   * got pictures, and whether one was filled; null when nothing was added.
   */
  addDiagramPictures: (
    assets: readonly DiagramPictureAsset[],
    options?: { loadId?: number; anchor?: DiagramAddAnchor }
  ) => { stepIds: string[]; filled: boolean } | null;
  /** Give a step a picture in place of its own (Replace picture…, a drop on its card). */
  setDiagramStepPicture: (
    stepId: string,
    asset: DiagramPictureAsset,
    options?: { loadId?: number }
  ) => boolean;
  /** Take a step's picture away, keeping its instruction. */
  removeDiagramStepPicture: (stepId: string) => boolean;
  /** Record, or with none clear, what sanitizing changed in an upload. */
  noteDiagramPictureChanges: (assetId: string, notices: readonly SanitizeNotice[]) => void;
  /**
   * Set the diagram's title: what the title block and the title tab print,
   * and what exports are named after. `loadId` and `session` are a text
   * field's, as for an instruction (`setDiagramStepText`): an edit that
   * outlives its diagram is dropped, and the commits of one sitting at the
   * field are one undo step.
   */
  setDiagramTitle: (title: string, options?: { loadId?: number; session?: number }) => boolean;
  /**
   * Change the page setup. Edits in one `session` — a colour dragged through
   * its picker — are one undo step.
   */
  setDiagramPage: (patch: Partial<DiagramPageSetup>, options?: { session?: number }) => boolean;
  /**
   * Show the diagram's step numbers as `numbers` says
   * (`DiagramPageSetup.stepNumberDisplay`, and the flow's rule `stepNumbers`
   * where it gives one), each number a hand moved given its offset in
   * `offsets`, which keeps it where it was (`pages/stepNumberSwitch.ts`): one
   * undo step. A selected number that no longer stands apart leaves its step
   * selected whole.
   */
  setDiagramStepNumbers: (
    numbers: DiagramStepNumbersSetup,
    offsets: ReadonlyMap<string, [number, number] | null>
  ) => boolean;
  /**
   * Turn the first page's title block on or off, as its toggle does
   * (`setTitleBlockShown`): on at today's share, with a new diagram's title
   * where it has none, and its subtitle and credits where the diagram says
   * none, in the app's language; one undo step, in which the later pages'
   * counts shift as for any change of the block.
   */
  setDiagramTitleBlockShown: (enabled: boolean) => boolean;
  /**
   * Set what the first page's title block shows — its model and crease
   * pattern, their sizes, its subtitle, credits (one added, removed, or a
   * label or value set, text or the live step count) and note — each call
   * one undo step. Its room is the page setup's (`setDiagramPage`,
   * `titleBlock`); what it shows moves no step.
   *
   * `loadId` and `session` are a text field's, as for an instruction
   * (`setDiagramStepText`): an edit that outlives its diagram is dropped, and
   * the commits of one sitting at the field are one undo step.
   */
  setDiagramTitleBlockContent: (
    patch: DiagramTitleBlockContentPatch,
    options?: { loadId?: number; session?: number }
  ) => boolean;
  /**
   * Make a crease pattern read from a file the title block's crease pattern
   * (`implementation-plans/diagram-title-block-final-cp.md`): the asset added
   * and the pattern set to it, one undo step. `loadId` is the diagram's the
   * file was picked in: a read that outlives it is dropped.
   */
  setDiagramTitleBlockPatternUpload: (
    asset: DiagramCreasePatternAsset,
    options?: { loadId?: number }
  ) => boolean;
  /** Start a new page at the step, or stop doing so ("Start a new page here", D10). */
  setDiagramStepBreakBefore: (stepId: string, breakBefore: boolean) => boolean;
  /**
   * Give a step its own light, or — null — let it follow the diagram's again,
   * as one undo step "Change light", its picture as it is: for a light its
   * picture is already drawn in (`implementation-plans/diagram-step-light.md`,
   * D3). A light that needs a new picture is committed with it (D7).
   */
  setDiagramStepLight: (stepId: string, light: PaperLight | null) => boolean;
  /**
   * Give flow page `pageIndex` (from 0) its own count of steps, or — null —
   * take it away so it fills with the default (`setPageSteps` in
   * `diagram/pages/pageCounts.ts`): earlier pages without a count keep their
   * size as one, and the boundary with the next page moves. One undo step;
   * frames of steps it moves to another page go home, as after any edit.
   * Whether it changed.
   */
  setDiagramPageSteps: (pageIndex: number, count: number | null) => boolean;
  /** The paper style every step is painted in (D9): a built-in by id, or a resolved style. */
  setDiagramStyle: (style: DiagramStyle) => boolean;
  /** How Han characters are drawn when nothing else in a text says (Decision 2). */
  setDiagramHanStyle: (hanStyle: DiagramHanStyle) => boolean;
  /** Select one step or turn alone — several selected collapse to it — or, for null, nothing. */
  selectDiagramStep: (stepId: string | null) => void;
  /**
   * A press on a step or turn in the Steps grid, with its modifiers
   * (`pressListEntry`, Finder's rules): alone, Cmd to add or take away, Shift for
   * the range from the anchor, both to add the range. Several selected close
   * the detail.
   */
  pressDiagramStep: (stepId: string, press: ListPress) => void;
  /**
   * Shift+an arrow: the selection extended one entry earlier or later
   * (`extendListSelection`) — with nothing selected, on from `from`, the
   * entry whose card has focus.
   */
  extendDiagramSelection: (direction: ListSelectionDirection, from?: string | null) => void;
  /** Select All: every step and turn, the primary kept. */
  selectAllDiagramSteps: () => void;
  /** Nothing selected, as Escape leaves it. */
  clearDiagramSelection: () => void;
  selectDiagramPagesPart: (part: 'frame' | 'number' | 'picture' | 'text' | null) => void;
  /**
   * Select a step and open it in detail, with Select in hand when the detail
   * was closed. False when there is no such step.
   */
  openDiagramStep: (stepId: string, mode?: DiagramDetailMode) => boolean;
  /** Back to the list, keeping the step selected. */
  closeDiagramStep: () => void;
  /** Keep a step's annotations where they are on the picture it has now (`keepStepAnnotations`). */
  keepDiagramAnnotations: (stepId: string) => boolean;
  /** Turn the fold lines the app draws on or off for these steps (`diagram/foldLines/`). Whether any changed. */
  setDiagramFoldLines: (stepIds: readonly string[], on: boolean) => boolean;
  /** The diagram's own switch (`setAllFoldLines`): on or off for every step, and the steps to come. */
  setDiagramAllFoldLines: (on: boolean) => boolean;
  /** Draw fold lines on the steps that wait for their author's word. Whether any did. */
  drawWaitingDiagramFoldLines: () => boolean;
  /** Stop asking about {@link diagramFoldLineQuestion}. */
  closeDiagramFoldLineQuestion: () => void;
  /** Choose what Annotate draws next: a kind, Edit Path, or null for Select. */
  setDiagramAnnotateTool: (tool: AnnotateTool) => void;
  /** Turn Model on or off in Pose's 3D view: view state, never history. */
  setDiagramPoseTurnModel: (on: boolean) => void;
  /** Take a simulator tool in Pose's Simulated view: view state, never history. */
  setDiagramPoseSimulatorTool: (id: SimulatorToolId) => void;
  /**
   * Select a node of the selected arrow by its number along the path, or
   * none: view state, not history. Ignored unless a fold arrow is selected
   * and has that node.
   */
  selectDiagramPathNode: (node: number | null) => void;
  /**
   * Select one of the selected step's annotations alone, or an enlarged
   * step's frame, or — null — none, as a click on empty canvas and Escape do.
   */
  selectDiagramAnnotation: (annotationId: string | null) => void;
  /**
   * A Shift-click or a Cmd-click on a mark on the canvas: added to those
   * selected, or taken away. The frame, which is selected alone, is selected
   * as a plain press selects it.
   */
  toggleDiagramAnnotation: (annotationId: string) => void;
  /**
   * A press on a row of the Layers list, with its modifiers
   * (`pressListEntry`, as the Steps grid's cards take them): alone — the only
   * row selected let go — Cmd to add or take away, Shift for the range from
   * the anchor, both to add the range. The frame's row is selected alone.
   * Layers stays in front of a list with none left selected
   * (`diagramKeepsLayers`).
   */
  pressDiagramLayer: (annotationId: string, press: ListPress) => void;
  /** Select these of the selected step's marks together, the last of them the primary: what a box touched. None for none. */
  selectDiagramAnnotations: (annotationIds: readonly string[]) => void;
  /** Select All in Annotate: every mark on the selected step, with Select in hand to move them. */
  selectAllDiagramAnnotations: () => void;
  /**
   * Edit a step's annotations as one undo step called `label`: `edit` gets
   * the ones this build reads and returns them as they should be
   * (`editStepAnnotations`). `select` selects one afterwards, or several
   * together (null: none; absent: the selection stays, while its annotations
   * do); an edit that takes away every one selected keeps Layers in front
   * (`diagramKeepsLayers`). `session` names
   * one sitting at a label's field: its commits are one undo step, as an
   * instruction's are. `loadId` drops an edit that outlived its diagram.
   * `selectPathNode` selects a node of the selected arrow afterwards (null:
   * none; absent: as it was). `links`: the text of each mark named, by id, with
   * the numbers in it that follow their steps, as the edit leaves it. Whether
   * anything changed.
   */
  editDiagramAnnotations: (
    stepId: string,
    label: string,
    edit: (annotations: readonly KnownDiagramAnnotation[]) => readonly KnownDiagramAnnotation[],
    options?: {
      select?: string | null | readonly string[];
      selectPathNode?: number | null;
      session?: number;
      loadId?: number;
      links?: Readonly<Record<string, LinkedText>>;
    }
  ) => boolean;
  /** Turn or flip an upload's picture; refused for a step `poseBlocker` names. */
  setDiagramStepPose: (stepId: string, pose: UploadPose) => boolean;
  setDiagramView: (view: DiagramViewMode) => void;
  /** Keep where the Pages view's camera stood as it leaves the screen (`diagramPagesCamera`). */
  keepDiagramPagesCamera: (camera: DiagramPagesCamera) => void;
  /**
   * Capture a linked step's picture from the crease pattern as it stands and
   * commit it as one undo step (`diagramCapture.ts`): Link pattern, Refresh,
   * and Pose's Done. Resolves what happened, for the caller to say.
   */
  captureDiagramStep: (
    stepId: string,
    request: DiagramCaptureRequest
  ) => Promise<DiagramCaptureOutcome>;
  /**
   * Capture a step's picture from a Fold step as it is now — linking it, or
   * refreshing or re-posing a step linked to one (fold-workspace plan D17) —
   * and commit it as one undo step, the fold's marks swapped for the
   * capture's own (`setFoldStepPicture`).
   */
  captureDiagramFoldStep: (
    stepId: string,
    request: DiagramFoldCaptureRequest
  ) => Promise<DiagramFoldCaptureOutcome>;
  /** Stop a step's capture, if it is folding. */
  stopDiagramCapture: (stepId: string) => boolean;
  /**
   * Commit a picture captured for a step outside `captureDiagramStep` — a
   * Pose verb — as one undo step, under the same guard: dropped (null) when the
   * diagram was replaced, or the step is gone or its source changed, since the
   * capture began (`beginStepCapture`).
   */
  commitDiagramCapture: (
    start: CaptureRunStart,
    captured: { source: DiagramCpSource; picture: CapturedPicture },
    label: string
  ) => Promise<{ changed: boolean; tooDetailed: boolean; spreadFailed?: SpreadFailure } | null>;
  /**
   * Commit a linked step's layer order record, flagged, its picture kept, as
   * one undo step under the same guard (layer order D10): what a Pose verb
   * that could not draw the record's order leaves. Null when it was dropped.
   */
  commitDiagramLayerOrder: (
    start: CaptureRunStart,
    layerOrder: string,
    label: string
  ) => { changed: boolean } | null;
  /**
   * Give linked steps, by id, the sources and pictures `links` has for them,
   * made with nothing captured (`capture/turnedFlatPicture.ts`), as one undo
   * step named `label`. Whether anything changed.
   */
  setDiagramStepPictures: (links: ReadonlyMap<string, CapturedLink>, label: string) => boolean;
  /**
   * Land a drawn pattern, its picture taken, in a step that owns it, as one
   * undo step; a step it lands in anew is selected. Or why it did not land.
   */
  landDiagramPattern: (
    target: DiagramPatternTarget,
    landing: PatternLanding
  ) => PatternLandingOutcome;
  /**
   * Land an import's steps at `anchor` as one undo step, the first of them
   * filling an empty step there and selected; `assets` is what they name that
   * the diagram may not have. `foldLines` is whether the app draws their fold
   * lines; null, or left out, as it does other new steps'. The steps' ids, or
   * null when nothing landed.
   */
  landDiagramImport: (
    steps: readonly DiagramStep[],
    assets: readonly KnownDiagramAsset[],
    anchor: DiagramAddAnchor,
    foldLines?: boolean | null
  ) => string[] | null;
  /**
   * Choose a step's pattern: select it and show the pattern picker for it.
   * False for a step that is not there, or cannot be changed.
   */
  openDiagramPatternPicker: (stepId: string) => boolean;
  closeDiagramPatternPicker: () => void;
  /** Show a References step from the paper's front or back (its Pose: Turn over). */
  setDiagramReferencesSide: (stepId: string, mirrored: boolean) => boolean;
  /**
   * Open the References browser in the Diagram's centre (D20), the step's
   * detail closed. False on a diagram that cannot change.
   */
  openDiagramReferencesBrowser: (
    anchor: DiagramPullAnchor,
    options?: Partial<Omit<DiagramReferencesBrowserState, 'anchor' | 'opening'>>
  ) => boolean;
  /** Change what the open browser shows. */
  setDiagramReferencesBrowser: (
    patch: Partial<Omit<DiagramReferencesBrowserState, 'anchor' | 'opening'>>
  ) => void;
  closeDiagramReferencesBrowser: () => void;
  /**
   * Add cards pulled from the References browser as one undo step, placed by
   * `anchor` (`pullReferencesSteps`), and close the browser, the last of them
   * selected. `loadId` is the diagram the pull began against: one that
   * outlives it is dropped. `opening`, for a pull pressed in the browser, is
   * that browser's: once it has closed the pull adds nothing. The steps the
   * cards became, or null.
   */
  /**
   * Fold a References step's card another way (D23): one undo step, the
   * card's marks swapped for the way's (`lifted`, 17d) when they fit beside
   * the author's. Whether it changed.
   */
  setDiagramReferencesWay: (
    stepId: string,
    way: {
      signature: string;
      picture: DiagramStepDiagramPicture;
      sentence: string;
      lifted?: LiftedCard | null;
    }
  ) => boolean;
  /**
   * Make Marks Editable (17e): a References step whose card's marks are in
   * its picture shown as a fresh pull shows the card — `lifted`, its sheet
   * and every mark — the author's marks kept, as one undo step
   * (`makeCardMarksEditable`). `loadId` drops an edit that outlived its
   * diagram. Whether it changed.
   */
  makeDiagramStepMarksEditable: (
    stepId: string,
    lifted: LiftedCard,
    options?: { loadId?: number }
  ) => boolean;
  pullReferencesDiagramSteps: (
    sent: readonly SentReferencesEntry[],
    anchor: DiagramPullAnchor,
    options: { loadId: number; label: string; opening?: number }
  ) => ({ stepIds: string[]; turnIds: string[] } & PulledMarks) | null;
  /**
   * Open the Fold browser (plan D17) to add steps from the shown Fold
   * sequence where `anchor` says; the References browser and the pattern
   * picker close. False on a read-only diagram.
   */
  openDiagramFoldBrowser: (anchor: DiagramPullAnchor) => boolean;
  closeDiagramFoldBrowser: () => void;
  /**
   * Add steps captured from Fold steps — and the turns between them — where
   * `anchor` says, as one undo step, selecting the last, as a References pull
   * does (`pullReferencesSteps`); the Fold browser closes. `opening` names the
   * browser opening it was pressed in, when it was: one closed since adds
   * nothing. Null when nothing was added.
   */
  pullFoldDiagramSteps: (
    sent: readonly SentDiagramEntry[],
    anchor: DiagramPullAnchor,
    options: { loadId: number; label: string; opening?: number }
  ) => ({ stepIds: string[]; turnIds: string[] } & PulledMarks) | null;
  undoDiagram: () => boolean;
  redoDiagram: () => boolean;
  /**
   * The Enlarged toggle turned on (Revision 2, Z2): a frame captured from the
   * nearest earlier step with an area or a frame, the step's own areas gone
   * and its marks carried into the window — one undo step, which first gives
   * either step its faces when it is a flat capture made before they were
   * kept and its pattern can fold it again. Resolves whether it changed.
   */
  enlargeDiagramStep: (stepId: string) => Promise<boolean>;
  /** Enlarged turned off: the frame dropped, the marks carried back to the whole picture, as one undo step. */
  unenlargeDiagramStep: (stepId: string) => boolean;
  /**
   * Update (review fix 4): an enlarged step that is out of date captured
   * again from its area as it is now, as one undo step — what "Step N's area
   * changed" asks for. Resolves how many it placed: one, or none with the
   * area gone or the step up to date; null, refused, while an update of its
   * area runs.
   */
  updateEnlargedDiagramStep: (stepId: string) => Promise<number | null>;
  /**
   * Update All (Z7; review fix 4): every step enlarged from these areas that
   * is out of date (`stepsToUpdate`) captured again from its area as it is
   * now, as one undo step. Resolves how many it placed; null, refused, while
   * an update of one of its areas runs.
   */
  updateEnlargedDiagramSteps: (areaIds: readonly string[]) => Promise<number | null>;
  /**
   * Any other edit of an enlarged step's frame — moved, resized, reshaped,
   * its Size, Edge or anchor — as one undo step called `label`: `edit` gets
   * the diagram and returns it as it should be (`zoomFrames.ts`). Whether it
   * changed. `loadId` drops an edit that outlived its diagram.
   */
  editDiagramStepZoom: (
    stepId: string,
    label: string,
    edit: (document: DiagramDocument) => DiagramDocument,
    options?: { loadId?: number }
  ) => boolean;
  /**
   * A step just made an enlarge source — an area drawn on it — or x-rayed — an
   * x-ray laid on it (Revision 3, R3-18a A) — given its faces on the paper when
   * it is a flat capture made before they were kept and its pattern can fold
   * it again (Z11): folded into the newest undo step, the area's or the
   * x-ray's, while it is still the newest; nothing otherwise — a capture from
   * it gives them later, and an x-ray is drawn once a Refresh has. Resolves
   * whether it did.
   */
  giveDiagramStepPaperFaces: (stepId: string) => Promise<boolean>;
  /** Arm the anchor's pick mode for an area or a frame, or leave it (null). View state. */
  setDiagramAnchorPick: (pick: DiagramAnchorPick | null) => void;
  /**
   * Place a step by hand on the printed pages: its frame, number, picture or
   * text moved, or its picture's scale pinned — each field of `patch` set, or
   * cleared with null (`setStepPlace`). One undo step; edits in one `session`
   * at the same fields — a sitting of nudges — are one. Refused on a
   * read-only diagram, a newer build's step, a step whose placement only a
   * newer build reads, and for a pin on an enlarged step. `loadId` drops an
   * edit that outlived its diagram, as a debounced one may. Whether it changed.
   */
  setDiagramStepPlace: (
    stepId: string,
    patch: DiagramStepPlacePatch,
    options?: { session?: number; loadId?: number }
  ) => boolean;
  /**
   * Reset a step's placement, one undo step: an offset, its pin (`scale`),
   * every offset (`position`), or all of it (`all`), which alone drops a newer
   * build's placement too. Refused as {@link setDiagramStepPlace} is, but for
   * `all`. Whether it changed.
   */
  resetDiagramStepPlace: (stepId: string, part: DiagramPlaceReset) => boolean;
  /**
   * Reset every step's placement on one page (its index, from 0, as the
   * layout numbers them) or, for null, in the whole diagram: Reset This Page
   * and Reset All. One undo step. Whether it changed.
   */
  resetDiagramPlaces: (pageIndex: number | null) => boolean;
  /**
   * Reset the placement of every step `stepIds` names: Reset Layout on a
   * selection, its frames, pins and offsets back to where the layout puts
   * them (`resetStepPlaces`). One undo step. Whether it changed.
   */
  resetDiagramStepPlaces: (stepIds: readonly string[]) => boolean;
  /**
   * Take in the arrangements a layout of `ofDocument` packed, by the step each
   * flow page starts with (`implementation-plans/diagram-flow-packing.md`,
   * Decision 5; `adoptPageArrangements`): only while the diagram is still that
   * very document, and never a read-only one. A page that holds an
   * arrangement keeps it, one packed for another structure is refused, and a
   * stored one no page holds goes. On a page that takes one, a frame moved by
   * hand whose step changed band or page goes home, as the layout drew it
   * (`repackedFrames.ts`), with the reflow notice. Not an edit: no undo
   * entry, the undo history left as it is, and the project no dirtier than it
   * was — they are written with the next save, and a file written before
   * packs and draws the same when it opens. With them, `titleBlockRoom`:
   * the room the layout measured the title block's words to after an edit of
   * them (`DiagramPagesLayout.titleBlockRoom`), kept first
   * (`setTitleBlockRoom`), so page 1, packed for the block it grew, is held.
   * Whether it changed.
   */
  adoptDiagramPageArrangements: (
    arrangements: Readonly<Record<string, DiagramPageArrangement>>,
    ofDocument: DiagramDocument,
    titleBlockRoom?: number
  ) => boolean;
  /**
   * Re-pack Page: let go of the arrangement flow page `pageIndex` (from 0, as
   * the layout numbers them) holds, and of a newer build's, so the layout
   * packs it afresh (`repackPages`). One undo step, which Undo takes back
   * with the old arrangement. Frames placed by hand on it keep their offsets
   * where their steps keep their bands; the others go home, with the reflow
   * notice, as the packing is adopted. Whether it changed: false on a grid
   * and where nothing is held.
   */
  repackDiagramPage: (pageIndex: number) => boolean;
  /** Re-pack All Pages: {@link repackDiagramPage} for every page at once, one undo step. */
  repackDiagramPages: () => boolean;
}

export type DiagramSlice = DiagramSliceState & DiagramSliceActions;

export interface FoldSliceState {
  /**
   * The project's fold sequences (implementation-plans/fold-workspace.md, D7),
   * each with the value a newer build's is written back as: saved as an array,
   * one shown — the first (`shownFoldSequence`). Empty for none, and then the
   * file holds no key; the first edit creates one.
   */
  foldSequences: FoldSequences;
  /** Whole-array snapshots, its own stack under the `fold` context. */
  foldHistory: FoldHistory;
  /** Bumped on every replacement; see `nextFoldLoadId`. */
  foldLoadId: number;
  /**
   * The reader's place in the shown sequence (D6): the step on screen and the
   * branch each step continues along. Outside the document and outside undo —
   * never history, never dirty — but saved, in `workspace.viewState.fold`, and
   * reconciled after every undo, redo and delete. Null with no sequence.
   */
  foldReader: FoldReaderState | null;
  /**
   * An insert is under way (Insert, D5): from the moment the session's
   * `insertStep` starts until it returns — its wait for the replay, the
   * refold and the review. The reader stays where it is meanwhile
   * (`moveFoldCursor`), as any move would throw the refold away. False at
   * start; never saved, never undone.
   */
  foldInsertBusy: boolean;
}

export interface FoldSliceActions {
  /**
   * Install the sequences read from a file (or none) over an empty history,
   * the reader state held to the one shown.
   */
  installFoldSequences: (sequences: FoldSequences, reader: FoldReaderState | null) => void;
  /**
   * Commit a step under `draft.parent` in the shown sequence — creating one
   * for the first — as one undo step, the cursor moved onto it: append-only,
   * so a parent with children gains a branch. Its id, or null for a parent
   * that is no step there or is locked, a newer build's sequence, or a
   * `loadId` the sequences have been replaced since (a preview that outlived
   * them).
   */
  updateFoldReturn: (
    stepId: string,
    expected: import('../../fold/document/foldSequenceDocument').FoldReturnOp,
    op: import('../../fold/document/foldSequenceDocument').FoldReturnOp,
    expect: string,
    loadId?: number
  ) => boolean;
  updateFoldCollapse: (
    stepId: string,
    expected: import('../../fold/document/foldSequenceDocument').FoldCpJumpOp,
    op: import('../../fold/document/foldSequenceDocument').FoldCpJumpOp,
    expect: string,
    loadId: number
  ) => boolean;
  /**
   * A Repeat's operations as a step each, after `parent`, as one undo step,
   * the cursor moved onto the last. The last step's id, or null — nothing
   * written — when the sequences were replaced since `loadId`, the cursor is
   * not `parent`, or `parent` is not the active path's tip: no step starts a
   * branch (`implementation-plans/fold-insert-step.md`, D7).
   */
  commitFoldSteps: (
    parent: string | null,
    entries: readonly (Omit<FoldStepDraft, 'parent' | 'adopt'> & { returnTo?: number })[],
    loadId: number
  ) => string | null;
  /**
   * Insert (plan D2, D9): X, `options.id`, between `draft.after` and
   * `draft.before` of the shown sequence, every later step re-pinned as
   * `later.repins` says and each step `later.deletes` names deleted with
   * every step under it, as Delete step deletes it, as one undo step
   * ("Insert step"), the cursor moved onto X. X's id, or null — nothing
   * written — when the sequences were replaced since `loadId`, the cursor is
   * not on `draft.after`, or `draft.before` is no longer the step an insert
   * there goes before.
   */
  insertFoldStep: (
    draft: FoldInsertDraft,
    later: FoldInsertLater,
    options: { loadId?: number; id: string }
  ) => string | null;
  updateFoldRepeat: (
    stepId: string,
    expected: import('../../fold/document/foldSequenceDocument').FoldRepeatOp,
    op: import('../../fold/document/foldSequenceDocument').FoldRepeatOp,
    expect: string,
    loadId: number
  ) => boolean;
  /**
   * A step after `draft.parent`, the cursor moved onto it: its id, or null —
   * nothing written — when the sequences were replaced since `loadId`, or
   * `parent` already has a step after it: no step starts a branch
   * (`implementation-plans/fold-insert-step.md`, D7). `batch` names steps
   * committed one after another as one action (a drop of several crease
   * patterns): each extends the undo step the first opened, unless another
   * edit, an undo or a redo came between.
   */
  commitFoldStep: (
    draft: FoldStepDraft,
    options?: { loadId?: number; batch?: number }
  ) => string | null;
  /**
   * "Delete this step and what follows" (D6): the step and its subtree,
   * locked or not, as one undo step. Whether it changed.
   */
  deleteFoldStep: (stepId: string) => boolean;
  /**
   * Set a step's own layer spread — a spread, or `'off'` — or, for null, let
   * it take an earlier step's (`setFoldStepSpread` in `foldSequenceEdits`).
   * Edits in one `session` at one step — a drag of a slider — are one undo
   * step; `loadId` drops one that outlived its sequences. Whether it changed.
   */
  setFoldStepSpread: (
    stepId: string,
    spread: FoldSpreadSetting | null,
    options?: { session?: number; loadId?: number }
  ) => boolean;
  /** Replace the marks made on a step, or on the flat sheet for null, as one undo step. Whether it changed. */
  setFoldMarks: (stepId: string | null, marks: readonly FoldMarkEntry[]) => boolean;
  /**
   * Change the sheet's shape — the steps emptied with it (D7) — as one undo
   * step, creating the sequence when there is none. Whether it changed.
   */
  setFoldPaperShape: (shape: FoldPaperShape) => boolean;
  /**
   * Draw the shown sequence in another paper style (the Paper tab's Style),
   * keeping its steps, as one undo step, creating the sequence when there is
   * none. Whether it changed.
   */
  setFoldPaperStyle: (style: DocumentPaperStyle) => boolean;
  /** Rename the shown sequence, as one undo step, creating it when there is none. Whether it changed. */
  setFoldSequenceTitle: (title: string) => boolean;
  /**
   * Turn the sheet over before the first step, keeping the steps (they fold
   * their mirror image now), as one undo step, creating the sequence when
   * there is none. Whether it changed.
   */
  setFoldStartSide: (startSide: FoldStartSide) => boolean;
  /**
   * Put the reader on a step of the shown sequence — the flat sheet for null —
   * and the active path through it. View state. Whether it moved: never while
   * an insert is under way ({@link FoldSliceState.foldInsertBusy}), as every
   * strip click, arrow key, card verb and "go to step" link comes through here.
   */
  moveFoldCursor: (stepId: string | null) => boolean;
  /** The session says an insert started or ended ({@link FoldSliceState.foldInsertBusy}). */
  setFoldInsertBusy: (busy: boolean) => void;
  undoFold: () => boolean;
  redoFold: () => boolean;
}

export type FoldSlice = FoldSliceState & FoldSliceActions;

export type WorkspaceState = ProjectSlice &
  ExploriSlice &
  HistorySlice &
  EditingSlice &
  ClipboardSlice &
  ConditionSlice &
  CreasePatternSlice &
  OristudioBpSlice &
  SimulatorSlice &
  ReferencesSlice &
  DiagramSlice &
  FoldSlice;

export type WorkspaceSliceCreator<T> = StateCreator<
  WorkspaceState,
  [['zustand/devtools', never]],
  [],
  T
>;

export type { TreeEdit };
