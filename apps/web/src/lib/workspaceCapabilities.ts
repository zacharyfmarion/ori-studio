import { isCpDetectBuildEnabled, isCpDetectSurfaceAvailable } from '../platform/features';
import { isPhoneLayout } from '../platform/phoneLayout';
import type { TFunction } from 'i18next';
import { DESIGN_KINDS, designKindRegistry } from '../designKinds/registry';
import type { DesignKindDescriptor } from '../designKinds/types';
import type { AppStatus, Selection } from './sampleProject';
import { FOLD_EXPORTS_ON_OFFER, type FoldExportTab } from '../store/foldExportUiStore';
import type { EditingContext } from '../workspaces/editingContext';
import type { ToolHistoryAnswer } from '../workspaces/toolHistory';

// Fallback translator returning the inline English default — used when a caller reads
// capabilities imperatively or in tests without a live i18n instance.
const identityTranslate = ((_key: string, defaultValue?: string) =>
  defaultValue ?? _key) as unknown as TFunction;

export type WorkspaceCapabilityId =
  | 'file.new'
  | 'file.open'
  | 'file.importAdd'
  | 'file.detectCpImage'
  | 'file.save'
  | 'file.saveAs'
  | 'file.saveCopy'
  | 'file.exportV5'
  | 'file.exportV4'
  | 'file.exportCp'
  | 'file.exportFold'
  | 'file.exportBps'
  | 'file.exportOri'
  | 'file.exportOrh'
  | 'file.exportSvg'
  | 'file.exportPng'
  | 'file.exportDiagram'
  | 'file.exportDiagramVideo'
  | 'file.exportDiagramWebPage'
  | 'file.printDiagram'
  | 'file.exportFoldedFold'
  | 'file.exportObj'
  | 'file.exportStl'
  | 'edit.undo'
  | 'edit.redo'
  | 'edit.cut'
  | 'edit.copy'
  | 'edit.paste'
  | 'edit.delete'
  | 'edit.selectAll'
  | 'edit.deselectAll'
  | 'edit.selectByIndex'
  | 'edit.selectMovableParts'
  | 'edit.selectCorridorFacets'
  | 'edit.makeRoot'
  | 'edit.splitEdge'
  | 'edit.setEdgeLength'
  | 'edit.scaleEdgeLengths'
  | 'edit.renormalizeToEdge'
  | 'edit.renormalizeToUnitScale'
  | 'edit.absorbNodes'
  | 'edit.absorbRedundantNodes'
  | 'edit.absorbEdges'
  | 'edit.perturbNodes'
  | 'edit.perturbAllNodes'
  | 'edit.removeStrain'
  | 'edit.removeAllStrain'
  | 'edit.relieveStrain'
  | 'edit.relieveAllStrain'
  | 'edit.addLargestStubForNodes'
  | 'edit.addLargestStubForPoly'
  | 'edit.triangulateTree'
  | 'view.design'
  | 'view.edit'
  | 'view.creasePattern'
  | 'view.simulate'
  | 'view.simulator'
  | 'view.references'
  | 'view.diagram'
  | 'view.fold'
  | 'view.conditions'
  | 'view.properties'
  | 'view.resetLayout'
  | 'optimize.scale'
  | 'optimize.edges'
  | 'optimize.strain'
  | 'bp.optimize.layout'
  | 'bp.layout.subdivide'
  | 'bp.layout.unsubdivide'
  | 'bp.layout.rotateRight'
  | 'bp.layout.rotateLeft'
  | 'bp.layout.flipHorizontal'
  | 'bp.layout.flipVertical'
  | 'cp.build'
  | 'cp.deleteSelectedLines'
  | 'cp.changeCreaseType'
  | 'cp.advanceCreaseType'
  | 'cp.makeUnassigned'
  | 'cp.makeUnassignedKeepDirection'
  | 'cp.makeMountain'
  | 'cp.makeValley'
  | 'cp.makeEdge'
  | 'cp.makeAuxiliary'
  | 'cp.toggleMountainValley'
  | 'cp.transformFlipHorizontal'
  | 'cp.transformFlipVertical'
  | 'cp.transformRotateLeft'
  | 'cp.transformRotateRight'
  | 'cp.replaceLineType'
  | 'cp.deleteLineType'
  | 'cp.checkCamv'
  | 'cp.check1'
  | 'cp.check2'
  | 'cp.check3'
  | 'cp.check4'
  | 'cp.fix1'
  | 'cp.fix2'
  | 'cp.deleteExtraVertices'
  | 'cp.deleteExtraVerticesIgnoreColor'
  | 'cp.fixInaccurate'
  | 'cp.exactSolve'
  | 'cp.analyzeReferences'
  | 'cp.changeCircleColor'
  | 'cp.organizeCircles'
  | 'cp.setActiveCreaseAngle'
  | 'insert.image'
  | 'insert.text'
  | FoldSequenceCapabilityId
  | FoldIoCapabilityId;

/** Fold's imports, hand-offs and exports: `fold.` and the action catalog's id where it has one. */
export type FoldIoCapabilityId =
  | 'fold.draw-pattern'
  | 'fold.import-cp'
  | 'fold.import-sample-preliminary-base'
  | 'fold.import-sample-waterbomb-base'
  | 'fold.import-sample-pleat-in-eighths'
  | 'fold.start-from-edit-folded-figure'
  | 'fold.send-to-edit'
  | 'fold.send-to-diagram'
  | 'fold.send-path-to-diagram'
  | 'fold.export'
  | 'fold.export-fold'
  | 'fold.export-step'
  | 'fold.export-steps'
  | 'fold.export-video';

/** The Fold sequence's verbs, by the action catalog's ids (`fold/foldActions`). */
export type FoldSequenceCapabilityId =
  | 'fold.valley'
  | 'fold.mountain'
  | 'fold.precrease'
  | 'fold.turn-over'
  | 'fold.rotate'
  | 'fold.unfold-to'
  | 'fold.unfold-last'
  | 'fold.repeat'
  | 'fold.delete-step';

export interface WorkspaceCapability {
  enabled: boolean;
  visible: boolean;
  label: string;
  reason: string;
}

export type WorkspaceCapabilities = Record<WorkspaceCapabilityId, WorkspaceCapability>;

export interface WorkspaceCapabilityInput {
  activeEditingContext: EditingContext;
  engineReady: boolean;
  status: AppStatus;
  edgeCount: number;
  creaseCount: number;
  facetCount: number;
  hasEditableCreasePattern: boolean;
  hasImportedCreasePattern: boolean;
  hasBoxPleatDocument: boolean;
  /** Tree edges in the active BP design — the optimizer needs something to pack. */
  boxPleatTreeEdgeCount: number;
  /** BP engine mutation in flight, including an optimizer run. */
  boxPleatBusy: boolean;
  /** Whether the engine would take a BP sheet subdivide / un-subdivide. */
  boxPleatCanSubdivide: boolean;
  boxPleatCanUnsubdivide: boolean;
  hasSimulationModel: boolean;
  oristudioCpSelectedLineCount: number;
  oristudioCpSelectedPointCount: number;
  oristudioCpSelectedCircleCount: number;
  /**
   * How many patterns in the document carry an attached `ExactSolveInput` — i.e.
   * how many the exact solver can be pointed at. One per check-suppression
   * region that CP detection created; a hand-drawn region has no attachment and
   * is not counted.
   *
   * Optional, and absent reads as zero, which disables `cp.exactSolve` with the
   * "nothing to solve" reason. That is the correct state for a document that has
   * had no detection run in it, and it is also what a caller that has not been
   * taught to supply this yet gets — the menu entry is inert rather than wrong.
   */
  oristudioCpSolvablePatternCount?: number;
  /**
   * Whether the active design kind has something Delete would remove.
   *
   * One flag for every kind, answered by its descriptor. It used to be
   * box-pleat's alone, with the other arms of this predicate naming TreeMaker
   * explicitly — so `edit.delete` was disabled for any kind not on the list, and
   * no amount of wiring behind it could run.
   */
  hasDeletableDesignSelection: boolean;
  /**
   * Whether the active design kind has something worth writing to a file.
   *
   * Also one flag for every kind, and for the same reason: `file.save` listed
   * the kinds it knew, and `saveProject` opens by rejecting a disabled
   * capability — so an unlisted kind's work could not be saved at all.
   */
  canSaveDesign: boolean;
  /**
   * Whether the project holds a project document — a diagram, fold sequences
   * (`store/workspaceStore/projectDocuments`). One is saved whatever else the
   * project holds — alone, beside a crease pattern, or beside designs — and
   * from any workspace, so it makes the project savable by itself.
   */
  hasProjectDocument: boolean;
  /** How many steps the diagram has: one is enough to export it. */
  diagramStepCount: number;
  /**
   * Whether the Diagram has something selected that Delete would remove, on a
   * diagram that is not read-only: in Annotate the selected annotations, else
   * the selected step ({@link diagramDeleteTarget}).
   */
  hasDeletableDiagramSelection: boolean;
  /**
   * What Delete removes in the Diagram: Edit Path's selected node, else the
   * selected annotation while annotating, or several, else the step, or
   * several.
   */
  diagramDeleteTarget: 'step' | 'steps' | 'annotation' | 'annotations' | 'node';
  /**
   * Whether Select All has the Diagram's steps to select: the Steps view, no
   * step open in its detail, and a step or turn in it. Absent reads as no.
   */
  canSelectAllDiagramSteps?: boolean;
  /** Whether Select All has the annotations of the step open in Annotate to select. Absent reads as no. */
  canSelectAllDiagramMarks?: boolean;
  /** Whether Copy has an annotation in the Diagram: those selected while annotating, on any diagram. */
  canCopyDiagramAnnotation: boolean;
  /** Whether Paste has a step to put annotations on: the one open in Annotate, on a diagram that can change. */
  canPasteDiagramAnnotations: boolean;
  /** The Fold reader is on a step, not the flat sheet: Delete Step has one. Absent reads as no. */
  foldStepAtCursor?: boolean;
  historyPastCount: number;
  historyFutureCount: number;
  /**
   * How the tool in hand answers Undo and Redo, ahead of the document's
   * history (`workspaces/toolHistory.ts`): a step of its own, work held that
   * the document's would drop, or neither. Absent reads as neither.
   */
  toolHistory?: { undo: ToolHistoryAnswer; redo: ToolHistoryAnswer };
  clipboard: unknown | null;
  selection: Selection;
  /**
   * Whether CP detection is offered on this surface. Defaults to the build
   * flag and the layout of the window this runs in; tests pass it.
   */
  cpDetectAvailable?: boolean;
  /**
   * The Fold sequence on screen, for its verbs, imports and hand-offs: how
   * many steps it has, whether it is a newer build's — shown and never
   * changed (plan D7) — and whether a numbered step is at the reader or
   * before it on its path — the page Export Step opens on; a turn before the
   * first step has none. Absent reads as an empty sequence that can change.
   */
  foldSequence?: { stepCount: number; readOnly: boolean; pageAtCursor: boolean };
  /** Whether Edit has a flat, solved folded figure a Fold sequence can start from. */
  hasFoldStartingFigure?: boolean;
}

/** Whether this build and surface offer CP detection at all: the flag is on and this is not a phone. */
export function cpDetectAvailableHere(): boolean {
  return isCpDetectSurfaceAvailable({
    buildEnabled: isCpDetectBuildEnabled(),
    phone: isPhoneLayout(),
  });
}

export function getWorkspaceCapabilities(
  input: WorkspaceCapabilityInput,
  t: TFunction = identityTranslate
): WorkspaceCapabilities {
  const isBpContext =
    input.activeEditingContext === 'bp-tree' || input.activeEditingContext === 'bp-packing';
  // The shell keys off the active editing context. `treeMode` is TreeMaker-tree
  // authoring specifically (optimize / build / tree edits / TreeMaker export);
  // BP authoring is `isBpContext`, and the crease-pattern editor is its own
  // context.
  const treeMode = input.activeEditingContext === 'treemaker-tree';
  const creasePatternMode = input.activeEditingContext === 'crease-pattern';
  const diagramMode = input.activeEditingContext === 'diagram';
  const foldMode = input.activeEditingContext === 'fold';
  // The workspaces whose undo stack belongs to them rather than to a design or
  // the crease pattern.
  const ownHistory = diagramMode || foldMode;
  const toolUndo = input.toolHistory?.undo ?? 'pass';
  const toolRedo = input.toolHistory?.redo ?? 'pass';
  const activeCpSurface =
    input.activeEditingContext === 'crease-pattern' && input.hasEditableCreasePattern;
  const isBusy = isWorkspaceBusy(input.status);
  const hasTreeEdges = input.edgeCount > 0;
  const hasCreasePattern =
    input.hasEditableCreasePattern ||
    input.hasImportedCreasePattern ||
    input.creaseCount > 0 ||
    input.facetCount > 0;
  const canOptimize =
    treeMode && input.engineReady && hasTreeEdges && !isBusy && input.status !== 'error';
  // The BP layout optimizer packs the design's flaps, so it needs a BP document
  // whose tree has edges. Its own busy flag is separate from the TreeMaker
  // `status` machine.
  const canOptimizeBpLayout =
    isBpContext &&
    input.hasBoxPleatDocument &&
    input.boxPleatTreeEdgeCount > 0 &&
    !input.boxPleatBusy;
  // Doubling and halving the layout grid are gated on the conditions the kernel
  // enforces, so the menu can say why it is disabled rather than failing after
  // the click.
  const canEditBpSheet = isBpContext && input.hasBoxPleatDocument && !input.boxPleatBusy;
  const canSubdivideBpSheet = canEditBpSheet && input.boxPleatCanSubdivide;
  const canUnsubdivideBpSheet = canEditBpSheet && input.boxPleatCanUnsubdivide;
  const canBuild =
    treeMode &&
    input.engineReady &&
    !isBusy &&
    (input.status === 'optimized' || input.status === 'crease_pattern_ready');
  const canExportTreeFold = treeMode && hasCreasePattern && !isBusy;
  const canExportEditableOrImportedFold =
    input.hasEditableCreasePattern || (creasePatternMode && input.hasImportedCreasePattern);
  // Not `creasePatternMode`: Save writes the whole workspace whichever pane has
  // focus (`saveActiveProject`), so leaving Edit must not take it away.
  const canSaveEditableCreasePattern = input.hasEditableCreasePattern;
  const canSaveProject =
    input.canSaveDesign || canSaveEditableCreasePattern || input.hasProjectDocument;
  // A box-pleat design saves as a native .osf (bundling its companion CP).
  const canExportEditableCp = input.hasEditableCreasePattern;
  const canExportCreasePattern = hasCreasePattern && !isBusy;
  const canEditCp = input.hasEditableCreasePattern && !isBusy;
  const hasSelectedCpLines = input.oristudioCpSelectedLineCount > 0;
  const solvablePatternCount = input.oristudioCpSolvablePatternCount ?? 0;
  // Scope is a *pattern* — the closed-boundary component — never the selection
  // and never a region's box. Exact solve is one global constrained
  // optimisation: Kawasaki couples every vertex through its fan and the boundary
  // is pinned to the unit square, so on a fragment it would either refuse or
  // silently move vertices shared with unselected geometry.
  //
  // Selection is therefore *disambiguation*, not extent, and only when there is
  // something to disambiguate: after a detection is added beside the user's own
  // work the document holds two paper squares, and a click has to say which one.
  // With a single solvable pattern the selection is not consulted at all —
  // requiring one there would be asking the user to state the only answer.
  const canExactSolveCp = canEditCp && solvablePatternCount > 0;
  const exactSolveNeedsDisambiguation =
    canExactSolveCp && solvablePatternCount > 1 && !hasSelectedCpLines;
  const hasSelectedCpPoints = input.oristudioCpSelectedPointCount > 0;
  const hasSelectedCpCircles = input.oristudioCpSelectedCircleCount > 0;
  const hasSelectedCpLinesOrCircles = hasSelectedCpLines || hasSelectedCpCircles;
  const hasSelection = selectionHasEditableParts(input.selection);
  const hasSelectedEdges = selectedEdgeCount(input.selection) > 0;
  const hasOneSelectedEdge = selectedEdgeCount(input.selection) === 1;
  const hasSelectedNodes = selectedNodeCount(input.selection) > 0;
  const hasOneSelectedNode = selectedNodeCount(input.selection) === 1;
  const clipboardKind = workspaceClipboardKind(input.clipboard);
  // In Annotate, where the Diagram's edits act on what is drawn on the open step.
  const diagramAnnotating =
    input.diagramDeleteTarget !== 'step' && input.diagramDeleteTarget !== 'steps';
  const buildLabel = hasCreasePattern
    ? t('common:capability.rebuildCp', 'Rebuild CP')
    : t('common:capability.buildCp', 'Build CP');
  const buildReason = hasCreasePattern
    ? t('common:capability.rebuildCreasePattern', 'Rebuild crease pattern')
    : t('common:capability.buildCreasePattern', 'Build crease pattern');

  const capabilities: WorkspaceCapabilities = {
    'file.new': capability(
      !isBusy,
      t('common:capability.new', 'New Project'),
      isBusy
        ? busyReason(input.status, t)
        : t('common:capability.startNewProject', 'Start a new Ori Studio project')
    ),
    'file.open': capability(
      !isBusy,
      t('common:capability.open', 'Open...'),
      isBusy
        ? busyReason(input.status, t)
        : t('common:capability.openProjectOrCreasePattern', 'Open a project or crease pattern')
    ),
    'file.importAdd': capability(
      canEditCp,
      t('common:capability.importAdd', 'Import (Add)...'),
      canEditCp
        ? t(
            'common:capability.importCreasePatternBeside',
            'Import a crease pattern beside the current one'
          )
        : input.hasEditableCreasePattern
          ? busyReason(input.status, t)
          : t(
              'common:capability.openEditableCpBeforeImporting',
              'Open an editable crease pattern before importing'
            )
    ),
    'file.detectCpImage': {
      ...capability(
        !isBusy,
        t('common:capability.detectCpFromImage', 'Detect CP from Image...'),
        isBusy
          ? busyReason(input.status, t)
          : t(
              'common:capability.detectSquareCpFromImage',
              'Detect a square crease pattern from an image'
            )
      ),
      // Hidden, not disabled: a build without the runtime has nothing to offer,
      // and a phone has no layout for the dialog.
      visible: input.cpDetectAvailable ?? cpDetectAvailableHere(),
    },
    'file.save': capability(
      canSaveProject && !isBusy,
      t('common:capability.save', 'Save'),
      input.canSaveDesign || (input.hasProjectDocument && !canSaveEditableCreasePattern)
        ? busyOr(t('common:capability.saveProject', 'Save Ori Studio project'), input.status, t)
        : canSaveEditableCreasePattern
          ? busyOr(
              t(
                'common:capability.saveEditableCpAsProject',
                'Save editable crease pattern as an Ori Studio project'
              ),
              input.status,
              t
            )
          : t(
              'common:capability.editableCpKernelUnavailable',
              'Editable crease-pattern kernel is unavailable'
            )
    ),
    'file.saveAs': capability(
      canSaveProject && !isBusy,
      t('common:capability.saveAs', 'Save As...'),
      input.canSaveDesign || (input.hasProjectDocument && !canSaveEditableCreasePattern)
        ? busyOr(
            t('common:capability.saveProjectAsNewFile', 'Save Ori Studio project as a new file'),
            input.status,
            t
          )
        : canSaveEditableCreasePattern
          ? busyOr(
              t(
                'common:capability.saveEditableCpAsNewProject',
                'Save editable crease pattern as a new Ori Studio project'
              ),
              input.status,
              t
            )
          : t(
              'common:capability.editableCpKernelUnavailable',
              'Editable crease-pattern kernel is unavailable'
            )
    ),
    'file.saveCopy': capability(
      canSaveProject && !isBusy,
      t('common:capability.saveCopy', 'Save a Copy...'),
      canSaveProject
        ? busyOr(
            t(
              'common:capability.saveCopyToNewFile',
              'Save a copy as a new file and keep working in this one'
            ),
            input.status,
            t
          )
        : t(
            'common:capability.editableCpKernelUnavailable',
            'Editable crease-pattern kernel is unavailable'
          )
    ),
    'file.exportV5': capability(
      treeMode && !isBusy,
      t('common:capability.exportTreeMaker5', 'Export TreeMaker 5...'),
      treeMode
        ? busyOr(
            t('common:capability.exportTreeMaker5Project', 'Export TreeMaker 5 project'),
            input.status,
            t
          )
        : t(
            'common:capability.treeMaker5ExportRequiresTree',
            'TreeMaker 5 export requires a tree document'
          )
    ),
    'file.exportV4': capability(
      treeMode && !isBusy,
      t('common:capability.exportTreeMaker4', 'Export TreeMaker 4...'),
      treeMode
        ? busyOr(
            t('common:capability.exportTreeMaker4Project', 'Export TreeMaker 4 project'),
            input.status,
            t
          )
        : t(
            'common:capability.treeMaker4ExportRequiresTree',
            'TreeMaker 4 export requires a tree document'
          )
    ),
    'file.exportCp': capability(
      canExportEditableCp && !isBusy,
      t('common:capability.exportCp', 'Export CP...'),
      canExportEditableCp
        ? busyOr(
            t('common:capability.exportEditableCpAsCp', 'Export editable crease pattern as CP'),
            input.status,
            t
          )
        : t(
            'common:capability.openEditableCpBeforeExportingCp',
            'Open an editable crease pattern before exporting CP'
          )
    ),
    'file.exportFold': capability(
      (canExportTreeFold || canExportEditableOrImportedFold) && !isBusy,
      t('common:capability.exportFold', 'Export FOLD...'),
      canExportTreeFold || canExportEditableOrImportedFold
        ? busyOr(t('common:capability.exportFoldDocument', 'Export FOLD document'), input.status, t)
        : treeMode
          ? t(
              'common:capability.buildCpBeforeExportingFold',
              'Build a crease pattern before exporting FOLD'
            )
          : t(
              'common:capability.openCpBeforeExportingFold',
              'Open a crease pattern before exporting FOLD'
            )
    ),
    // Folded-form exports. No menu entry: they belong to the simulator surface,
    // which will drive the store actions directly, so these gate that surface
    // rather than a File > Export item.
    //
    // Gated on the same "there is a crease pattern" condition as the FOLD export:
    // the simulator loads from those artifacts, and the handlers fail cleanly if
    // it has not produced geometry yet.
    'file.exportFoldedFold': capability(
      (canExportTreeFold || canExportEditableOrImportedFold) && !isBusy,
      t('common:capability.exportFoldedFold', 'Export Folded FOLD...'),
      canExportTreeFold || canExportEditableOrImportedFold
        ? busyOr(
            t(
              'common:capability.exportFoldedFoldDocument',
              'Export the simulated folded form as FOLD'
            ),
            input.status,
            t
          )
        : t(
            'common:capability.simulateBeforeExportingFolded',
            'Simulate a crease pattern before exporting its folded form'
          )
    ),
    'file.exportObj': capability(
      (canExportTreeFold || canExportEditableOrImportedFold) && !isBusy,
      t('common:capability.exportObj', 'Export OBJ...'),
      canExportTreeFold || canExportEditableOrImportedFold
        ? busyOr(
            t('common:capability.exportObjMesh', 'Export the simulated folded form as OBJ'),
            input.status,
            t
          )
        : t(
            'common:capability.simulateBeforeExportingFolded',
            'Simulate a crease pattern before exporting its folded form'
          )
    ),
    'file.exportStl': capability(
      (canExportTreeFold || canExportEditableOrImportedFold) && !isBusy,
      t('common:capability.exportStl', 'Export STL...'),
      canExportTreeFold || canExportEditableOrImportedFold
        ? busyOr(
            t('common:capability.exportStlMesh', 'Export the simulated folded form as STL'),
            input.status,
            t
          )
        : t(
            'common:capability.simulateBeforeExportingFolded',
            'Simulate a crease pattern before exporting its folded form'
          )
    ),
    'file.exportBps': commandCapability(
      input.hasBoxPleatDocument && !isBusy,
      input.hasBoxPleatDocument,
      t('common:capability.exportBps', 'Export .bps...'),
      input.hasBoxPleatDocument
        ? busyOr(
            t(
              'common:capability.exportBoxPleatAsBps',
              'Export the box-pleat design as a Box Pleating Studio .bps file'
            ),
            input.status,
            t
          )
        : t(
            'common:capability.openBoxPleatBeforeExportingBps',
            'Open a box-pleat design before exporting .bps'
          )
    ),
    'file.exportOri': capability(
      canExportEditableCp && !isBusy,
      t('common:capability.exportOri', 'Export ORI...'),
      canExportEditableCp
        ? busyOr(
            t(
              'common:capability.exportEditableCpAsOri',
              'Export editable crease pattern as an Oriedita ORI document'
            ),
            input.status,
            t
          )
        : t(
            'common:capability.openEditableCpBeforeExportingOri',
            'Open an editable crease pattern before exporting ORI'
          )
    ),
    'file.exportOrh': capability(
      canExportEditableCp && !isBusy,
      t('common:capability.exportOrh', 'Export ORH...'),
      canExportEditableCp
        ? busyOr(
            t(
              'common:capability.exportEditableCpAsOrh',
              'Export editable crease pattern as a legacy Oriedita/Orihime ORH document'
            ),
            input.status,
            t
          )
        : t(
            'common:capability.openEditableCpBeforeExportingOrh',
            'Open an editable crease pattern before exporting ORH'
          )
    ),
    'file.exportSvg': capability(
      canExportCreasePattern,
      t('common:capability.exportSvg', 'Export SVG...'),
      hasCreasePattern
        ? busyOr(
            t('common:capability.exportCreasePatternSvg', 'Export crease pattern SVG'),
            input.status,
            t
          )
        : t('common:capability.noCreasePatternToExport', 'No crease pattern to export')
    ),
    'file.exportPng': capability(
      canExportCreasePattern,
      t('common:capability.exportPng', 'Export PNG...'),
      hasCreasePattern
        ? busyOr(
            t('common:capability.exportCreasePatternPng', 'Export crease pattern PNG'),
            input.status,
            t
          )
        : t('common:capability.noCreasePatternToExport', 'No crease pattern to export')
    ),
    // From any workspace, and while an engine works: the diagram is its own.
    'file.exportDiagram': capability(
      input.diagramStepCount > 0,
      t('common:capability.exportDiagram', 'Export Diagram...'),
      input.diagramStepCount > 0
        ? t(
            'common:capability.exportDiagramHint',
            'Export the diagram as a PDF, as one SVG, as a file for each step, as a video or as a web page'
          )
        : t('common:capability.noDiagramToExport', 'Add a step to the diagram to export it')
    ),
    'file.exportDiagramVideo': capability(
      input.diagramStepCount > 0,
      t('common:capability.exportDiagramVideo', 'Export Diagram Video...'),
      input.diagramStepCount > 0
        ? t(
            'common:capability.exportDiagramVideoHint',
            'Export the diagram as an MP4 video, one step after another'
          )
        : t('common:capability.noDiagramToExport', 'Add a step to the diagram to export it')
    ),
    'file.exportDiagramWebPage': capability(
      input.diagramStepCount > 0,
      t('common:capability.exportDiagramWebPage', 'Export Diagram Web Page...'),
      input.diagramStepCount > 0
        ? t(
            'common:capability.exportDiagramWebPageHint',
            'Export the diagram as a web page to fold from, one step at a time'
          )
        : t('common:capability.noDiagramToExport', 'Add a step to the diagram to export it')
    ),
    // As the export: from any workspace, the pages the PDF would print.
    'file.printDiagram': capability(
      input.diagramStepCount > 0,
      t('common:capability.printDiagram', 'Print Diagram...'),
      input.diagramStepCount > 0
        ? t(
            'common:capability.printDiagramHint',
            'Print the diagram’s pages, as the PDF prints them'
          )
        : t('common:capability.noDiagramToPrint', 'Add a step to the diagram to print it')
    ),
    // The Diagram's and Fold's histories are their own: a TreeMaker build or
    // optimize running in another workspace is no reason to hold their Undo back.
    // A tool holding work of its own answers first: its step, or none while the
    // document's would drop that work.
    'edit.undo': capability(
      toolUndo === 'run' ||
        (toolUndo === 'pass' && input.historyPastCount > 0 && (ownHistory || !isBusy)),
      t('common:capability.undo', 'Undo'),
      toolUndo === 'hold'
        ? t('common:capability.toolHeld', 'Finish or cancel the tool in hand first')
        : toolUndo === 'run'
          ? t('common:capability.undoToolEdit', 'Undo the last change made with the tool in hand')
          : diagramMode
            ? t('common:capability.undoLastDiagramEdit', 'Undo the last diagram edit')
            : foldMode
              ? t('common:capability.undoLastFoldEdit', 'Undo the last change to the fold sequence')
              : activeCpSurface
                ? t('common:capability.undoLastCpEdit', 'Undo the last crease-pattern edit')
                : t('common:capability.undoLastTreeEdit', 'Undo the last tree edit')
    ),
    'edit.redo': capability(
      toolRedo === 'run' ||
        (toolRedo === 'pass' && input.historyFutureCount > 0 && (ownHistory || !isBusy)),
      t('common:capability.redo', 'Redo'),
      toolRedo === 'hold'
        ? t('common:capability.toolHeld', 'Finish or cancel the tool in hand first')
        : toolRedo === 'run'
          ? t('common:capability.redoToolEdit', 'Redo the next change made with the tool in hand')
          : diagramMode
            ? t('common:capability.redoNextDiagramEdit', 'Redo the next diagram edit')
            : foldMode
              ? t('common:capability.redoNextFoldEdit', 'Redo the next change to the fold sequence')
              : activeCpSurface
                ? t('common:capability.redoNextCpEdit', 'Redo the next crease-pattern edit')
                : t('common:capability.redoNextTreeEdit', 'Redo the next tree edit')
    ),
    // In the Diagram, Cut, Copy and Paste act on its annotations alone: a
    // selection or clipboard left in another workspace is not theirs.
    'edit.cut': capability(
      diagramMode
        ? input.canCopyDiagramAnnotation && input.canPasteDiagramAnnotations
        : treeMode && hasSelection && !isBusy,
      t('common:capability.cut', 'Cut'),
      diagramMode
        ? input.canCopyDiagramAnnotation
          ? input.diagramDeleteTarget === 'annotations'
            ? t('common:capability.cutSelectedDiagramAnnotations', 'Cut the selected annotations')
            : t('common:capability.cutSelectedDiagramAnnotation', 'Cut the selected annotation')
          : t('common:capability.selectDiagramAnnotationFirst', 'Select an annotation first')
        : treeMode
          ? t('common:capability.cutSelectedTreeParts', 'Cut selected tree parts')
          : t('common:capability.importedCpReadOnly', 'Imported crease patterns are read-only')
    ),
    'edit.copy': capability(
      diagramMode
        ? input.canCopyDiagramAnnotation
        : (treeMode && hasSelection) || (canEditCp && hasSelectedCpLines),
      t('common:capability.copy', 'Copy'),
      diagramMode
        ? input.canCopyDiagramAnnotation
          ? input.diagramDeleteTarget === 'annotations'
            ? t('common:capability.copySelectedDiagramAnnotations', 'Copy the selected annotations')
            : t('common:capability.copySelectedDiagramAnnotation', 'Copy the selected annotation')
          : t('common:capability.selectDiagramAnnotationFirst', 'Select an annotation first')
        : treeMode
          ? t('common:capability.copySelectedTreeParts', 'Copy selected tree parts')
          : canEditCp
            ? hasSelectedCpLines
              ? t('common:capability.copySelectedCpLines', 'Copy selected crease-pattern lines')
              : t(
                  'common:capability.selectCpLinesFirst',
                  'Select one or more crease-pattern lines first'
                )
            : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'edit.paste': capability(
      diagramMode
        ? input.canPasteDiagramAnnotations && clipboardKind === 'diagram-annotations'
        : (treeMode && clipboardKind === 'tree' && !isBusy) ||
            (canEditCp && clipboardKind === 'cp-lines'),
      t('common:capability.paste', 'Paste'),
      diagramMode
        ? !input.canPasteDiagramAnnotations
          ? t('common:capability.annotateToPaste', 'Open a step in Annotate to paste on it')
          : clipboardKind === 'diagram-annotations'
            ? clipboardAnnotationCount(input.clipboard) > 1
              ? t('common:capability.pasteCopiedDiagramAnnotations', 'Paste the copied annotations')
              : t('common:capability.pasteCopiedDiagramAnnotation', 'Paste the copied annotation')
            : t('common:capability.copyDiagramAnnotationFirst', 'Copy an annotation before pasting')
        : treeMode
          ? clipboardKind === 'tree'
            ? busyOr(
                t('common:capability.pasteCopiedTreeParts', 'Paste copied tree parts'),
                input.status,
                t
              )
            : t('common:capability.copyTreePartsBeforePasting', 'Copy tree parts before pasting')
          : canEditCp
            ? clipboardKind === 'cp-lines'
              ? t('common:capability.pasteCopiedCpLines', 'Paste copied crease-pattern lines')
              : t(
                  'common:capability.copyCpLinesBeforePasting',
                  'Copy crease-pattern lines before pasting'
                )
            : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'edit.delete': capability(
      (diagramMode && input.hasDeletableDiagramSelection) ||
        (input.hasDeletableDesignSelection && !activeCpSurface && !isBusy) ||
        (treeMode && !activeCpSurface && hasSelection && !isBusy) ||
        (canEditCp &&
          activeCpSurface &&
          (hasSelectedCpLines || hasSelectedCpPoints || hasSelectedCpCircles)),
      t('common:capability.deleteSelected', 'Delete Selected'),
      diagramMode
        ? input.diagramDeleteTarget === 'node'
          ? t('common:capability.deleteSelectedDiagramNode', 'Delete the selected node')
          : diagramAnnotating
            ? input.hasDeletableDiagramSelection
              ? input.diagramDeleteTarget === 'annotations'
                ? t(
                    'common:capability.deleteSelectedDiagramAnnotations',
                    'Delete the selected annotations'
                  )
                : t(
                    'common:capability.deleteSelectedDiagramAnnotation',
                    'Delete the selected annotation'
                  )
              : t('common:capability.selectDiagramAnnotationFirst', 'Select an annotation first')
            : input.hasDeletableDiagramSelection
              ? input.diagramDeleteTarget === 'steps'
                ? t('common:capability.deleteSelectedDiagramSteps', 'Delete the selected steps')
                : t('common:capability.deleteSelectedDiagramStep', 'Delete the selected step')
              : t('common:capability.selectDiagramStepFirst', 'Select a step first')
        : treeMode && !activeCpSurface
          ? t('common:capability.deleteSelectedTreeParts', 'Delete selected tree parts')
          : canEditCp
            ? hasSelectedCpLines
              ? t('common:capability.deleteSelectedCpLines', 'Delete selected crease-pattern lines')
              : hasSelectedCpPoints
                ? t(
                    'common:capability.deleteSelectedCpPoints',
                    'Delete selected crease-pattern points'
                  )
                : hasSelectedCpCircles
                  ? t(
                      'common:capability.deleteSelectedCpCircles',
                      'Delete selected crease-pattern circles'
                    )
                  : t(
                      'common:capability.selectCpLinesOrPointsFirst',
                      'Select one or more crease-pattern lines or points first'
                    )
            : t('common:capability.importedCpReadOnly', 'Imported crease patterns are read-only')
    ),
    // In the Diagram, every step and turn of the Steps view (D1), every
    // annotation of the step open in Annotate, and nothing in the Pages view
    // or in Pose, which show one step.
    'edit.selectAll': capability(
      !diagramMode ||
        input.canSelectAllDiagramSteps === true ||
        input.canSelectAllDiagramMarks === true,
      t('common:capability.selectAll', 'Select All'),
      !diagramMode
        ? t('common:capability.selectVisibleDocumentParts', 'Select visible document parts')
        : input.canSelectAllDiagramSteps === true
          ? t('common:capability.selectAllDiagramSteps', 'Select every step and turn')
          : diagramAnnotating
            ? input.canSelectAllDiagramMarks === true
              ? t(
                  'common:capability.selectAllDiagramAnnotations',
                  'Select every annotation on this step'
                )
              : t('common:capability.selectAllNoDiagramAnnotations', 'Draw on this step first')
            : input.diagramStepCount === 0
              ? t('common:capability.selectAllNoDiagramSteps', 'Add a step to the diagram first')
              : t(
                  'common:capability.selectAllInStepsView',
                  'Select All works in the Steps view and in Annotate'
                )
    ),
    'edit.deselectAll': capability(
      true,
      t('common:capability.deselectAll', 'Deselect All'),
      t('common:capability.clearCurrentSelection', 'Clear the current selection')
    ),
    'edit.selectByIndex': capability(
      true,
      t('common:capability.selectByIndex', 'Select By Index...'),
      t(
        'common:capability.selectPartByTreeMakerIndex',
        'Select a document part by its TreeMaker index'
      )
    ),
    'edit.selectMovableParts': capability(
      treeMode && !isBusy,
      t('common:capability.selectMovableParts', 'Select Movable Parts'),
      treeMode
        ? busyOr(
            t(
              'common:capability.selectUnpinnedLeafNodesAndEdges',
              'Select unpinned leaf nodes and movable edges'
            ),
            input.status,
            t
          )
        : t('common:capability.movablePartsRequireTree', 'Movable parts require a tree document')
    ),
    'edit.selectCorridorFacets': capability(
      input.facetCount > 0 && hasSelectedEdges,
      t('common:capability.selectCorridorFacets', 'Select Corridor Facets'),
      input.facetCount > 0
        ? hasSelectedEdges
          ? t(
              'common:capability.selectFacetsInEdgeCorridors',
              'Select facets in selected edge corridors'
            )
          : t('common:capability.selectTreeEdgesFirst', 'Select one or more tree edges first')
        : t(
            'common:capability.buildCpBeforeSelectingCorridorFacets',
            'Build a crease pattern before selecting corridor facets'
          )
    ),
    'edit.makeRoot': capability(
      treeMode && hasOneSelectedNode && !isBusy,
      t('common:capability.makeRoot', 'Make Root'),
      treeMode
        ? busyOr(
            t('common:capability.makeSelectedNodeRoot', 'Make selected node the root'),
            input.status,
            t
          )
        : t('common:capability.rootEditsRequireTree', 'Root edits require a tree document')
    ),
    'edit.splitEdge': capability(
      treeMode && hasOneSelectedEdge && !isBusy,
      t('common:capability.splitEdge', 'Split Edge...'),
      treeMode
        ? busyOr(t('common:capability.splitSelectedEdge', 'Split selected edge'), input.status, t)
        : t('common:capability.edgeEditsRequireTree', 'Edge edits require a tree document')
    ),
    'edit.setEdgeLength': capability(
      treeMode && hasSelectedEdges && !isBusy,
      t('common:capability.setEdgeLength', 'Set Edge Length...'),
      treeMode
        ? busyOr(
            t('common:capability.setSelectedEdgeLengths', 'Set selected edge lengths'),
            input.status,
            t
          )
        : t('common:capability.edgeEditsRequireTree', 'Edge edits require a tree document')
    ),
    'edit.scaleEdgeLengths': capability(
      treeMode && hasSelectedEdges && !isBusy,
      t('common:capability.scaleEdgeLengths', 'Scale Edge Lengths...'),
      treeMode
        ? busyOr(
            t('common:capability.scaleSelectedEdgeLengths', 'Scale selected edge lengths'),
            input.status,
            t
          )
        : t('common:capability.edgeEditsRequireTree', 'Edge edits require a tree document')
    ),
    'edit.renormalizeToEdge': capability(
      treeMode && hasOneSelectedEdge && !isBusy,
      t('common:capability.renormalizeToEdge', 'Renormalize To Edge'),
      treeMode
        ? busyOr(
            t('common:capability.renormalizeModelToEdge', 'Renormalize model to selected edge'),
            input.status,
            t
          )
        : t('common:capability.edgeEditsRequireTree', 'Edge edits require a tree document')
    ),
    'edit.renormalizeToUnitScale': capability(
      treeMode && input.edgeCount > 0 && !isBusy,
      t('common:capability.renormalizeToUnitScale', 'Renormalize To Unit Scale'),
      treeMode
        ? busyOr(
            t('common:capability.renormalizeModelToUnitScale', 'Renormalize model to unit scale'),
            input.status,
            t
          )
        : t('common:capability.treeEditsRequireTree', 'Tree edits require a tree document')
    ),
    'edit.absorbNodes': capability(
      treeMode && hasSelectedNodes && !isBusy,
      t('common:capability.absorbNodes', 'Absorb Nodes'),
      treeMode
        ? busyOr(
            t('common:capability.absorbSelectedRedundantNodes', 'Absorb selected redundant nodes'),
            input.status,
            t
          )
        : t('common:capability.nodeEditsRequireTree', 'Node edits require a tree document')
    ),
    'edit.absorbRedundantNodes': capability(
      treeMode && input.edgeCount > 0 && !isBusy,
      t('common:capability.absorbRedundantNodes', 'Absorb Redundant Nodes'),
      treeMode
        ? busyOr(
            t(
              'common:capability.absorbDegreeTwoInternalNodes',
              'Absorb all degree-two internal nodes'
            ),
            input.status,
            t
          )
        : t('common:capability.nodeEditsRequireTree', 'Node edits require a tree document')
    ),
    'edit.absorbEdges': capability(
      treeMode && hasSelectedEdges && !isBusy,
      t('common:capability.absorbEdges', 'Absorb Edges'),
      treeMode
        ? busyOr(
            t('common:capability.absorbSelectedEdges', 'Absorb selected edges'),
            input.status,
            t
          )
        : t('common:capability.edgeEditsRequireTree', 'Edge edits require a tree document')
    ),
    'edit.perturbNodes': capability(
      treeMode && hasSelectedNodes && !isBusy,
      t('common:capability.perturbNodes', 'Perturb Nodes'),
      treeMode
        ? busyOr(
            t('common:capability.perturbSelectedNodes', 'Perturb selected nodes'),
            input.status,
            t
          )
        : t('common:capability.nodeEditsRequireTree', 'Node edits require a tree document')
    ),
    'edit.perturbAllNodes': capability(
      treeMode && !isBusy,
      t('common:capability.perturbAllNodes', 'Perturb All Nodes'),
      treeMode
        ? busyOr(t('common:capability.perturbAllNodesReason', 'Perturb all nodes'), input.status, t)
        : t('common:capability.nodeEditsRequireTree', 'Node edits require a tree document')
    ),
    'edit.removeStrain': capability(
      treeMode && hasSelectedEdges && !isBusy,
      t('common:capability.removeStrain', 'Remove Strain'),
      treeMode
        ? busyOr(
            t('common:capability.clearSelectedEdgeStrain', 'Clear selected edge strain'),
            input.status,
            t
          )
        : t('common:capability.edgeEditsRequireTree', 'Edge edits require a tree document')
    ),
    'edit.removeAllStrain': capability(
      treeMode && input.edgeCount > 0 && !isBusy,
      t('common:capability.removeAllStrain', 'Remove All Strain'),
      treeMode
        ? busyOr(
            t('common:capability.clearAllEdgeStrain', 'Clear all edge strain'),
            input.status,
            t
          )
        : t('common:capability.edgeEditsRequireTree', 'Edge edits require a tree document')
    ),
    'edit.relieveStrain': capability(
      treeMode && hasSelectedEdges && !isBusy,
      t('common:capability.relieveStrain', 'Relieve Strain'),
      treeMode
        ? busyOr(
            t(
              'common:capability.absorbSelectedStrainIntoLength',
              'Absorb selected strain into edge length'
            ),
            input.status,
            t
          )
        : t('common:capability.edgeEditsRequireTree', 'Edge edits require a tree document')
    ),
    'edit.relieveAllStrain': capability(
      treeMode && input.edgeCount > 0 && !isBusy,
      t('common:capability.relieveAllStrain', 'Relieve All Strain'),
      treeMode
        ? busyOr(
            t(
              'common:capability.absorbAllStrainIntoLengths',
              'Absorb all strain into edge lengths'
            ),
            input.status,
            t
          )
        : t('common:capability.edgeEditsRequireTree', 'Edge edits require a tree document')
    ),
    'edit.addLargestStubForNodes': capability(
      false,
      t('common:capability.addLargestStubFromNodes', 'Add Largest Stub From Nodes'),
      t('common:capability.stubFinderPortPending', 'Stub finder port is pending')
    ),
    'edit.addLargestStubForPoly': capability(
      false,
      t('common:capability.addLargestStubFromPoly', 'Add Largest Stub From Poly'),
      t('common:capability.stubFinderPortPending', 'Stub finder port is pending')
    ),
    'edit.triangulateTree': capability(
      false,
      t('common:capability.triangulateTree', 'Triangulate Tree'),
      t(
        'common:capability.stubFinderTriangulationPortPending',
        'Stub finder triangulation port is pending'
      )
    ),
    'view.design': capability(
      true,
      t('common:capability.design', 'Design'),
      t('common:capability.showDesignWorkspace', 'Show the design workspace')
    ),
    'view.edit': capability(
      true,
      t('common:capability.edit', 'Edit'),
      t('common:capability.showEditWorkspace', 'Show the edit workspace')
    ),
    'view.creasePattern': capability(
      true,
      t('common:capability.edit', 'Edit'),
      t('common:capability.showEditWorkspace', 'Show the edit workspace')
    ),
    'view.simulate': capability(
      true,
      t('common:capability.simulate', 'Simulate'),
      t('common:capability.showSimulateWorkspace', 'Show the simulate workspace')
    ),
    'view.simulator': capability(
      true,
      t('common:capability.simulate', 'Simulate'),
      t('common:capability.showSimulateWorkspace', 'Show the simulate workspace')
    ),
    'view.references': capability(
      true,
      t('common:capability.references', 'References'),
      t('common:capability.showReferencesWorkspace', 'Show the references workspace')
    ),
    'view.diagram': capability(
      true,
      t('common:capability.diagram', 'Diagram'),
      t('common:capability.showDiagramWorkspace', 'Show the diagram workspace')
    ),
    'view.fold': capability(
      true,
      t('common:capability.fold', 'Fold'),
      t('common:capability.showFoldWorkspace', 'Show the fold workspace')
    ),
    'view.conditions': capability(
      true,
      t('common:capability.conditions', 'Conditions'),
      t('common:capability.showConditionsPane', 'Show the conditions pane')
    ),
    // Visible everywhere like the other View entries (it navigates to Edit),
    // enabled once there is a crease pattern whose objects it could describe.
    'view.properties': capability(
      canEditCp,
      t('common:capability.properties', 'Properties'),
      canEditCp
        ? t('common:capability.showPropertiesPane', 'Show the properties pane')
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'view.resetLayout': capability(
      true,
      t('common:capability.resetLayout', 'Reset Layout'),
      t('common:capability.resetPaneLayout', 'Reset pane layout')
    ),
    'optimize.scale': commandCapability(
      canOptimize,
      treeMode,
      t('common:capability.optimizeScale', 'Optimize Scale'),
      canOptimize
        ? t('common:capability.optimizeScale', 'Optimize Scale')
        : disabledOptimizeReason(input, isBusy, hasTreeEdges, t)
    ),
    'optimize.edges': commandCapability(
      canOptimize,
      treeMode,
      t('common:capability.optimizeEdges', 'Optimize Edges'),
      canOptimize
        ? t('common:capability.optimizeEdges', 'Optimize Edges')
        : disabledOptimizeReason(input, isBusy, hasTreeEdges, t)
    ),
    'optimize.strain': commandCapability(
      canOptimize,
      treeMode,
      t('common:capability.optimizeStrain', 'Optimize Strain'),
      canOptimize
        ? t('common:capability.optimizeStrain', 'Optimize Strain')
        : disabledOptimizeReason(input, isBusy, hasTreeEdges, t)
    ),
    'bp.optimize.layout': commandCapability(
      canOptimizeBpLayout,
      isBpContext,
      t('common:capability.bpOptimizeLayout', 'Optimize Layout'),
      canOptimizeBpLayout
        ? t(
            'common:capability.bpOptimizeLayoutReason',
            'Pack the box-pleat flaps into the smallest sheet'
          )
        : disabledBpOptimizeReason(input, t)
    ),
    'bp.layout.subdivide': commandCapability(
      canSubdivideBpSheet,
      isBpContext,
      t('common:capability.bpSubdivide', 'Subdivide Grid'),
      canSubdivideBpSheet
        ? t(
            'common:capability.bpSubdivideReason',
            'Double the grid and scale the design with it, so every crease keeps its position'
          )
        : t('common:capability.bpSubdivideUnavailable', 'The grid cannot be doubled any further')
    ),
    'bp.layout.unsubdivide': commandCapability(
      canUnsubdivideBpSheet,
      isBpContext,
      t('common:capability.bpUnsubdivide', 'Un-subdivide Grid'),
      canUnsubdivideBpSheet
        ? t('common:capability.bpUnsubdivideReason', 'Halve the grid and scale the design with it')
        : t(
            'common:capability.bpUnsubdivideUnavailable',
            'The grid can only be halved when every flap sits on an even grid line'
          )
    ),
    // Rotating and flipping need no condition beyond having a sheet to act on.
    // Both are isometries of it — a rotation swaps the sheet's width and height
    // along with the design — so neither can push a flap off the paper, which is
    // also why upstream's Edit menu gates them on nothing but an open project.
    'bp.layout.rotateRight': commandCapability(
      canEditBpSheet,
      isBpContext,
      t('common:capability.bpRotateRight', 'Rotate Right'),
      bpSheetTransformReason(
        canEditBpSheet,
        t(
          'common:capability.bpRotateRightReason',
          'Turn the whole design a quarter turn clockwise'
        ),
        input,
        t
      )
    ),
    'bp.layout.rotateLeft': commandCapability(
      canEditBpSheet,
      isBpContext,
      t('common:capability.bpRotateLeft', 'Rotate Left'),
      bpSheetTransformReason(
        canEditBpSheet,
        t(
          'common:capability.bpRotateLeftReason',
          'Turn the whole design a quarter turn counterclockwise'
        ),
        input,
        t
      )
    ),
    'bp.layout.flipHorizontal': commandCapability(
      canEditBpSheet,
      isBpContext,
      t('common:capability.bpFlipHorizontal', 'Horizontal Flip'),
      bpSheetTransformReason(
        canEditBpSheet,
        t('common:capability.bpFlipHorizontalReason', 'Mirror the design left to right'),
        input,
        t
      )
    ),
    'bp.layout.flipVertical': commandCapability(
      canEditBpSheet,
      isBpContext,
      t('common:capability.bpFlipVertical', 'Vertical Flip'),
      bpSheetTransformReason(
        canEditBpSheet,
        t('common:capability.bpFlipVerticalReason', 'Mirror the design top to bottom'),
        input,
        t
      )
    ),
    'cp.build': commandCapability(
      canBuild,
      treeMode,
      buildLabel,
      canBuild ? buildReason : disabledBuildReason(input, isBusy, hasTreeEdges, t)
    ),
    'cp.deleteSelectedLines': capability(
      canEditCp && hasSelectedCpLines,
      t('common:capability.deleteSelectedCpLinesLabel', 'Delete Selected CP Lines'),
      canEditCp
        ? hasSelectedCpLines
          ? t('common:capability.deleteSelectedCpLines', 'Delete selected crease-pattern lines')
          : t(
              'common:capability.selectCpLinesFirst',
              'Select one or more crease-pattern lines first'
            )
        : t(
            'common:capability.openEditableCpBeforeDeletingLines',
            'Open an editable crease pattern before deleting lines'
          )
    ),
    'cp.changeCreaseType': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.changeCreaseType', 'Change Crease Type'),
      t('common:capability.changeSelectedCpLineTypes', 'Change selected crease-pattern line types'),
      t
    ),
    'cp.advanceCreaseType': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.advanceCreaseType', 'Advance Crease Type'),
      t(
        'common:capability.advanceSelectedCpLineTypes',
        'Advance selected crease-pattern line types'
      ),
      t
    ),
    // Both unassign verbs, for the same reason every sibling here has an entry:
    // without one the menu item never disables, so on an empty selection these
    // two were the only live items in a list of greyed-out ones.
    'cp.makeUnassignedKeepDirection': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.makeUnassignedKeepDirection', 'Make Unassigned (Keep Direction)'),
      t(
        'common:capability.makeSelectedLinesUnassignedKeepDirection',
        'Leave selected lines undecided, remembering which way they folded'
      ),
      t
    ),
    'cp.makeUnassigned': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.makeUnassigned', 'Make Unassigned'),
      t('common:capability.makeSelectedLinesUnassigned', 'Leave selected lines undecided'),
      t
    ),
    'cp.makeMountain': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.makeMountain', 'Make Mountain'),
      t('common:capability.makeSelectedLinesMountain', 'Make selected lines mountain folds'),
      t
    ),
    'cp.makeValley': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.makeValley', 'Make Valley'),
      t('common:capability.makeSelectedLinesValley', 'Make selected lines valley folds'),
      t
    ),
    'cp.makeEdge': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.makeEdge', 'Make Edge'),
      t('common:capability.makeSelectedLinesEdge', 'Make selected lines edge folds'),
      t
    ),
    'cp.makeAuxiliary': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.makeAuxiliary', 'Make Auxiliary'),
      t(
        'common:capability.convertSelectedLinesToAuxiliary',
        'Convert selected lines to auxiliary lines'
      ),
      t
    ),
    'cp.toggleMountainValley': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.toggleMountainValley', 'Toggle Mountain/Valley'),
      t(
        'common:capability.toggleSelectedMountainValleyLines',
        'Toggle selected mountain and valley lines'
      ),
      t
    ),
    'cp.transformFlipHorizontal': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.flipHorizontal', 'Flip Horizontal'),
      t(
        'common:capability.flipSelectedCpLinesHorizontally',
        'Flip selected crease-pattern lines horizontally'
      ),
      t
    ),
    'cp.transformFlipVertical': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.flipVertical', 'Flip Vertical'),
      t(
        'common:capability.flipSelectedCpLinesVertically',
        'Flip selected crease-pattern lines vertically'
      ),
      t
    ),
    'cp.transformRotateLeft': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.rotateLeft90', 'Rotate Left 90'),
      t('common:capability.rotateSelectedCpLinesLeft', 'Rotate selected crease-pattern lines left'),
      t
    ),
    'cp.transformRotateRight': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.rotateRight90', 'Rotate Right 90'),
      t(
        'common:capability.rotateSelectedCpLinesRight',
        'Rotate selected crease-pattern lines right'
      ),
      t
    ),
    'cp.replaceLineType': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.replaceSelectedLineType', 'Replace Selected Line Type...'),
      t(
        'common:capability.openLineTypeReplacementSettings',
        'Open line-type replacement settings for selected lines'
      ),
      t
    ),
    'cp.deleteLineType': selectedCpLineCapability(
      canEditCp,
      hasSelectedCpLines,
      t('common:capability.deleteSelectedLineType', 'Delete Selected Line Type...'),
      t(
        'common:capability.openLineTypeDeletionSettings',
        'Open line-type deletion settings for selected lines'
      ),
      t
    ),
    'cp.checkCamv': capability(
      canEditCp,
      t('common:capability.checkCamv', 'Check foldability'),
      canEditCp
        ? t(
            'common:capability.checkMaekawaVertexFoldability',
            'Check Maekawa and related vertex flat-foldability issues'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.check1': capability(
      canEditCp,
      t('common:capability.checkOverlaps', 'Check Overlaps'),
      canEditCp
        ? t(
            'common:capability.checkOverlappingCreases',
            'Check overlapping or contained non-auxiliary creases'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.check2': capability(
      canEditCp,
      t('common:capability.checkTJunctions', 'Check T-junctions'),
      canEditCp
        ? t(
            'common:capability.checkNearTIntersections',
            'Check near T-intersections between creases'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.check3': capability(
      canEditCp,
      t('common:capability.checkVertexFoldability', 'Check Vertex Foldability'),
      canEditCp
        ? t(
            'common:capability.checkVertexFoldabilityMarkers',
            'Check vertex flat-foldability markers'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.check4': capability(
      canEditCp,
      t('common:capability.checkMaekawaBlb', 'Check Maekawa/BLB'),
      canEditCp
        ? t(
            'common:capability.checkMaekawaAngleBlbViolations',
            'Check Maekawa, angle, and big-little-big violations'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.fix1': capability(
      canEditCp,
      t('common:capability.repairOverlaps', 'Repair Overlaps'),
      canEditCp
        ? t(
            'common:capability.mergeDuplicatesSelectOverlaps',
            'Merge exact duplicates and select remaining overlapping creases'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.fix2': capability(
      canEditCp,
      t('common:capability.splitTJunctions', 'Split T-junctions'),
      canEditCp
        ? t(
            'common:capability.splitNearTIntersections',
            'Split near T-intersections using Oriedita tolerances'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.deleteExtraVertices': capability(
      canEditCp,
      t('common:capability.deleteExtraVertices', 'Delete Extra Vertices'),
      canEditCp
        ? t(
            'common:capability.mergeCollinearSameType',
            'Merge collinear crease pairs that meet at a vertex, when both are the same type'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.deleteExtraVerticesIgnoreColor': capability(
      canEditCp,
      t('common:capability.deleteExtraVerticesIgnoreType', 'Delete Extra Vertices (Ignore Type)'),
      canEditCp
        ? t(
            'common:capability.mergeCollinearAnyType',
            'Merge collinear crease pairs regardless of type — a mountain and a valley merge to an edge'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.fixInaccurate': capability(
      canEditCp && hasSelectedCpLines,
      t('common:capability.fixInaccurateCreases', 'Fix Inaccurate Creases...'),
      canEditCp
        ? hasSelectedCpLines
          ? t(
              'common:capability.openInaccurateCreaseRepairSettings',
              'Open inaccurate-crease repair settings for selected lines'
            )
          : t(
              'common:capability.selectCpLinesFirst',
              'Select one or more crease-pattern lines first'
            )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.exactSolve': capability(
      canExactSolveCp && !exactSolveNeedsDisambiguation,
      t('common:capability.exactSolve', 'Exact Solve...'),
      canEditCp
        ? canExactSolveCp
          ? exactSolveNeedsDisambiguation
            ? t(
                'common:capability.selectCreaseInPatternToSolve',
                'Select a crease in the pattern you want to solve'
              )
            : t(
                'common:capability.solveDetectedPatternExactly',
                'Re-solve the detected pattern to exact coordinates'
              )
          : t(
              'common:capability.detectCpBeforeExactSolve',
              'Exact solve needs a detected crease pattern; run Detect CP from Image first'
            )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.analyzeReferences': capability(
      canEditCp,
      t('common:capability.analyzeReferences', 'Analyze References'),
      canEditCp
        ? t(
            'common:capability.analyzeReferencesHint',
            'Find which of this pattern\u2019s lines are hard to locate by folding'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.changeCircleColor': capability(
      canEditCp && hasSelectedCpLinesOrCircles,
      t('common:capability.changeCircleColor', 'Change Circle Color...'),
      canEditCp
        ? hasSelectedCpLinesOrCircles
          ? t(
              'common:capability.openCircleColorSettings',
              'Open color settings for selected circles or auxiliary lines'
            )
          : t(
              'common:capability.selectCirclesOrAuxLinesFirst',
              'Select one or more circles or auxiliary lines first'
            )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.organizeCircles': capability(
      canEditCp,
      t('common:capability.organizeCircles', 'Organize Circles'),
      canEditCp
        ? t('common:capability.pruneZeroRadiusCircles', 'Prune invalid zero-radius circles')
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    // Insert places something onto the crease-pattern canvas, so the whole menu
    // is gated on there being one. `menuHasVisibleItems` then drops the top-level
    // Insert entry outside a CP surface, the way Design and Crease Pattern
    // already vanish.
    'insert.image': capability(
      canEditCp,
      t('common:capability.insertImage', 'Image...'),
      canEditCp
        ? t(
            'common:capability.placeReferenceImage',
            'Place a reference image on the crease pattern'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'insert.text': capability(
      canEditCp,
      t('common:capability.insertText', 'Text'),
      canEditCp
        ? t('common:capability.placeTextBox', 'Place a text box on the crease pattern')
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    'cp.setActiveCreaseAngle': capability(
      canEditCp,
      t('common:capability.setActiveCreaseAngle', 'Set Crease Angle...'),
      canEditCp
        ? t(
            'common:capability.chooseAngleForNewCreases',
            'Choose the fold angle new mountain and valley creases take'
          )
        : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
    ),
    ...foldSequenceCapabilities(input, foldMode, t),
    ...foldIoCapabilities(input, foldMode, t),
  };

  return maskCapabilitiesForContext(capabilities, input.activeEditingContext);
}

/**
 * Fold's imports and hand-offs (plan D16, D10, D11): shown only while
 * folding. An import adds a step, so a sequence a newer build wrote takes
 * none; part way along the path it goes in before the next step
 * (`implementation-plans/fold-insert-step.md`, D8), which the dialog says.
 * Any sheet takes a pattern of its own shape (an empty sequence adopts
 * the pattern's), and a pattern of another shape is the engine's to refuse.
 * What leaves the sequence needs a step to carry, and Export Step a page to
 * open on: a numbered step at the reader or before it. Whether every step of
 * the path still folds is the session's to say when the verb runs.
 */
function foldIoCapabilities(
  input: WorkspaceCapabilityInput,
  foldMode: boolean,
  t: TFunction
): Record<FoldIoCapabilityId, WorkspaceCapability> {
  const sequence = input.foldSequence ?? { stepCount: 0, readOnly: false, pageAtCursor: false };
  const importBlock = sequence.readOnly
    ? t(
        'common:capability.foldReadOnly',
        'This sequence was made with a newer Ori Studio and opens read-only'
      )
    : null;
  // Its reason is what it does, or why it cannot.
  const fold = (label: string, reason: string, blocked: string | null) =>
    commandCapability(foldMode && blocked === null, foldMode, label, blocked ?? reason);
  const importing = (label: string, reason: string) => fold(label, reason, importBlock);
  const figureBlock =
    importBlock ??
    (input.hasFoldStartingFigure
      ? null
      : t('common:capability.foldNoStartingFigure', 'Fold the crease pattern flat in Edit first'));
  const outBlock =
    sequence.stepCount > 0 ? null : t('common:capability.foldNoSteps', 'Fold a step first');
  const out = (label: string, reason: string) => fold(label, reason, outBlock);
  // An entry for one tab of the export window: there with the tab.
  const exporting = (
    tab: FoldExportTab,
    label: string,
    reason: string,
    blocked: string | null = outBlock
  ): WorkspaceCapability => {
    const entry = fold(label, reason, blocked);
    return FOLD_EXPORTS_ON_OFFER.includes(tab)
      ? entry
      : { ...entry, visible: false, enabled: false };
  };
  // The step on screen's page: none with the sheet on screen, or a turn before the first step.
  const pageBlock =
    outBlock ??
    (sequence.pageAtCursor
      ? null
      : t('common:capability.foldGoToStep', 'Go to a step to export it'));
  return {
    'fold.draw-pattern': importing(
      t('common:capability.foldDrawPattern', 'Draw Pattern...'),
      t('panels:fold.actions.drawPatternTitle', 'Draw the next step’s whole crease pattern')
    ),
    'fold.import-cp': importing(
      t('common:capability.foldImportCp', 'Import CP...'),
      t(
        'common:capability.foldImportCpHint',
        'Add a step that collapses the paper into a crease pattern'
      )
    ),
    'fold.import-sample-preliminary-base': importing(
      t('common:capability.foldSamplePreliminaryBase', 'Square Base'),
      t(
        'common:capability.foldImportSampleHint',
        'Add a step that collapses the paper into a sample crease pattern'
      )
    ),
    'fold.import-sample-waterbomb-base': importing(
      t('common:capability.foldSampleWaterbombBase', 'Waterbomb Base'),
      t(
        'common:capability.foldImportSampleHint',
        'Add a step that collapses the paper into a sample crease pattern'
      )
    ),
    'fold.import-sample-pleat-in-eighths': importing(
      t('common:capability.foldSamplePleatInEighths', 'Pleat in Eighths'),
      t(
        'common:capability.foldImportSampleHint',
        'Add a step that collapses the paper into a sample crease pattern'
      )
    ),
    'fold.start-from-edit-folded-figure': fold(
      t('common:capability.foldStartFromEditFigure', 'Start from Edit’s Folded Figure'),
      t(
        'common:capability.foldStartFromEditFigureHint',
        'Add a step that collapses the paper into Edit’s folded figure'
      ),
      figureBlock
    ),
    'fold.send-to-edit': out(
      t('common:capability.foldSendToEdit', 'Send to Edit'),
      t(
        'common:capability.foldSendToEditHint',
        'Send the active step’s crease pattern to the Edit canvas'
      )
    ),
    // A step on screen to send is the session's to say when the verb runs, as a path's steps folding is.
    'fold.send-to-diagram': out(
      t('common:capability.foldSendToDiagram', 'Send Step to Diagram'),
      t(
        'common:capability.foldSendToDiagramHint',
        'Add the step on screen to the end of the diagram, linked to it'
      )
    ),
    'fold.send-path-to-diagram': out(
      t('common:capability.foldSendPathToDiagram', 'Send Steps to Diagram'),
      t(
        'common:capability.foldSendPathToDiagramHint',
        'Add every step up to the one on screen to the end of the diagram, linked to them'
      )
    ),
    'fold.export': out(
      t('common:capability.foldExport', 'Export Sequence...'),
      t(
        'common:capability.foldExportHint',
        'Export the steps shown as a video, as a picture of each or as one FOLD file'
      )
    ),
    // A 3D state is written as a 3D frame (`implementation-plans/fold-3d-folds.md`, "Downstream").
    'fold.export-fold': exporting(
      'fold',
      t('common:capability.foldExportFold', 'Export FOLD...'),
      t(
        'common:capability.foldExportFoldHint',
        'Export the steps shown as one FOLD file, a frame per step'
      )
    ),
    'fold.export-step': exporting(
      'steps',
      t('common:capability.foldExportStep', 'Export Step...'),
      t(
        'common:capability.foldExportStepHint',
        'Export the step on screen’s crease pattern as SVG or PNG'
      ),
      pageBlock
    ),
    'fold.export-steps': exporting(
      'steps',
      t('common:capability.foldExportSteps', 'Export Steps...'),
      t('common:capability.foldExportStepsHint', 'Export each step’s crease pattern, as one ZIP')
    ),
    'fold.export-video': exporting(
      'video',
      t('common:capability.foldExportVideo', 'Export Video...'),
      t(
        'common:capability.foldExportVideoHint',
        'Export the steps shown as an MP4 video of the paper being folded'
      )
    ),
  };
}

// The per-design-kind capability sets that used to live here —
// `TREE_ONLY_EDIT_CAPABILITIES` and `BP_HIDDEN_CAPABILITIES` — now live on the
// kinds themselves, in `designKinds/treemaker.ts` and `designKinds/boxPleat.ts`.
// Masking below reads them from the registry, so a third design kind declares
// what it owns and hides without touching this file.

// Undo/redo stay in the Edit menu while simulating or reading references
// (rendered inert — neither context has a history stack, so the count is zero
// and they are disabled). Every other `edit.*` command authors the tree and is
// hidden.
const SIMULATE_VISIBLE_EDIT = new Set<WorkspaceCapabilityId>(['edit.undo', 'edit.redo']);

/**
 * The contexts that only *read* the crease pattern. Both consume the model the
 * Edit workspace authored and offer no authoring of their own, so they share one
 * mask arm; a third read-only workspace joins here rather than growing a second
 * `if`.
 */
const READ_ONLY_CONTEXTS: ReadonlySet<EditingContext> = new Set(['simulate', 'references']);

/**
 * What stays in the Edit menu while authoring a diagram: its own undo, redo,
 * Delete, Select All of its steps, and Cut, Copy and Paste of annotations in
 * Annotate; the rest of `edit.*` authors a tree.
 */
const DIAGRAM_VISIBLE_EDIT = new Set<WorkspaceCapabilityId>([
  'edit.undo',
  'edit.redo',
  'edit.cut',
  'edit.copy',
  'edit.paste',
  'edit.delete',
  'edit.selectAll',
]);

/**
 * What stays in the Edit menu while folding: undo and redo, live on the fold
 * sequence's own stack. The rest of `edit.*` authors a tree or the crease
 * pattern; a Fold verb that earns a row joins here.
 */
const FOLD_VISIBLE_EDIT = new Set<WorkspaceCapabilityId>(['edit.undo', 'edit.redo']);

/**
 * The contexts that author a document of their own, neither the crease pattern
 * nor a tree, by the `edit.*` verbs each keeps. They share one mask arm, as the
 * read-only contexts do; a third joins here rather than growing another `if`.
 */
const OWN_DOCUMENT_VISIBLE_EDIT: Partial<
  Record<EditingContext, ReadonlySet<WorkspaceCapabilityId>>
> = {
  diagram: DIAGRAM_VISIBLE_EDIT,
  fold: FOLD_VISIBLE_EDIT,
};

export function maskCapabilitiesForContext(
  capabilities: WorkspaceCapabilities,
  context: EditingContext,
  kinds: readonly DesignKindDescriptor[] = DESIGN_KINDS
): WorkspaceCapabilities {
  const masked = { ...capabilities };
  const ids = Object.keys(masked) as WorkspaceCapabilityId[];
  const hide = (id: WorkspaceCapabilityId) => {
    masked[id] = { ...masked[id], visible: false, enabled: false };
  };

  const registry = designKindRegistry(kinds);
  // The design kind being authored, or null in the contexts no design owns —
  // the CP editor, simulate, references, and the method chooser.
  const activeKind = registry.forContext(context);

  // Each kind's `owned` commands only apply while that kind is being authored;
  // hide them everywhere else. This is what collapses TreeMaker's
  // Node/Edge/Strain/Stubs submenus and tree-only Select items away from the CP
  // editor, a Box-Pleat design, simulate, and the NUX.
  for (const kind of registry.all) {
    if (kind === activeKind) continue;
    for (const id of kind.capabilities.owned) hide(id);
  }

  // The Crease Pattern menu operates on the editable crease pattern, so it only
  // belongs to the CP editor. Hide those `cp.*` commands everywhere else so the
  // whole menu collapses in Design/Simulate/BP. `cp.build` is exempt — it lives
  // in the Design menu and is gated separately by `treeMode`. (A kind that wants
  // `cp.build` gone too says so in its own `hiddenPrefixes`; box-pleat does.)
  if (context !== 'crease-pattern') {
    for (const id of ids) {
      if (id.startsWith('cp.') && id !== 'cp.build') hide(id);
    }
  }

  const ownEdit = OWN_DOCUMENT_VISIBLE_EDIT[context];
  if (ownEdit) {
    // The Diagram and Fold author their own documents, not the crease pattern
    // or a tree: only navigation, file operations and their own Edit verbs
    // apply. Neither is a read-only context — undo and redo act on the diagram
    // or the fold sequence.
    for (const id of ids) {
      const foreign =
        id.startsWith('cp.') ||
        id.startsWith('optimize.') ||
        id.startsWith('insert.') ||
        (id.startsWith('edit.') && !ownEdit.has(id));
      if (foreign) hide(id);
    }
    return masked;
  }

  if (READ_ONLY_CONTEXTS.has(context)) {
    // Simulate and References are read-only consumers of the crease pattern:
    // only navigation (`view.*`), file operations, playback (`simulator.*`), and
    // inert undo/redo apply. Every authoring command is hidden.
    //
    // `insert.*` is authoring too — it places an image or a text box *on the
    // crease pattern* — and was the one family this list missed, so the Insert
    // menu stood open over both read-only workspaces offering to edit a document
    // neither of them can touch.
    for (const id of ids) {
      const isAuthoring =
        id.startsWith('cp.') ||
        id.startsWith('optimize.') ||
        id.startsWith('insert.') ||
        (id.startsWith('edit.') && !SIMULATE_VISIBLE_EDIT.has(id));
      if (isAuthoring) hide(id);
    }
    return masked;
  }

  // What the active kind additionally suppresses: commands that exist elsewhere
  // but make no sense while authoring this kind.
  if (activeKind) {
    const { hiddenIds, hiddenPrefixes } = activeKind.capabilities;
    for (const id of ids) {
      if (hiddenPrefixes.some((prefix) => id.startsWith(prefix))) hide(id);
    }
    for (const id of hiddenIds) hide(id);
  }

  return masked;
}

export function getNextDocumentAction(
  capabilities: WorkspaceCapabilities
): WorkspaceCapabilityId | null {
  if (capabilities['cp.build'].visible && capabilities['cp.build'].enabled) return 'cp.build';
  if (capabilities['optimize.scale'].visible) return 'optimize.scale';
  return null;
}

export function isWorkspaceBusy(status: AppStatus): boolean {
  return (
    status === 'loading_engine' || status === 'optimizing' || status === 'building_crease_pattern'
  );
}

function capability(enabled: boolean, label: string, reason: string): WorkspaceCapability {
  return { enabled, visible: true, label, reason };
}

/**
 * The Fold sequence's verbs (`fold/sequence/foldCommands`): shown only while
 * folding, and enabled on a sequence this build may change — Delete Step
 * also on a step to delete. Finer gating (a step still folding, or broken) is
 * the action catalog's, asked when the verb runs, which toasts its reason when
 * it turns one down (`runFoldMenuVerb`); the store does not know it.
 */
function foldSequenceCapabilities(
  input: WorkspaceCapabilityInput,
  foldMode: boolean,
  t: TFunction
): Record<FoldSequenceCapabilityId, WorkspaceCapability> {
  const canChange = foldMode && input.foldSequence?.readOnly !== true;
  const blocked = foldMode
    ? t(
        'common:capability.foldReadOnly',
        'This sequence was made with a newer Ori Studio and opens read-only'
      )
    : t('common:capability.openFoldFirst', 'Open the Fold workspace first');
  const verb = (
    enabled: boolean,
    label: string,
    reason: string,
    why = blocked
  ): WorkspaceCapability => ({
    enabled,
    visible: foldMode,
    label,
    reason: enabled ? reason : why,
  });
  const canDelete = canChange && input.foldStepAtCursor === true;
  return {
    'fold.valley': verb(
      canChange,
      t('common:capability.foldValley', 'Valley Fold'),
      t('common:capability.armValleyFold', 'Fold the moving side toward you')
    ),
    'fold.mountain': verb(
      canChange,
      t('common:capability.foldMountain', 'Mountain Fold'),
      t('common:capability.armMountainFold', 'Fold the moving side away from you')
    ),
    'fold.precrease': verb(
      canChange,
      t('tools:fold.tool.precrease', 'Precrease'),
      t('tools:fold.tool.precreaseHelp', 'Fold and unfold, leaving a crease to use later.')
    ),
    'fold.turn-over': verb(
      canChange,
      t('common:capability.foldTurnOver', 'Turn Over'),
      t('common:capability.addTurnOver', 'Turn the model over, as a step of its own')
    ),
    'fold.unfold-to': verb(
      canDelete,
      t('panels:fold.return.open', 'Unfold to step…'),
      t('panels:fold.return.retain', 'Return to an earlier pose, keeping all creases.'),
      canChange ? t('panels:fold.return.empty', 'Fold a step first.') : blocked
    ),
    'fold.unfold-last': verb(
      canDelete,
      t('panels:fold.return.last', 'Unfold last step'),
      t('panels:fold.return.retain', 'Return to an earlier pose, keeping all creases.'),
      canChange ? t('panels:fold.return.empty', 'Fold a step first.') : blocked
    ),
    'fold.repeat': verb(
      canDelete,
      t('panels:fold.repeat.open', 'Repeat…'),
      t(
        'common:capability.repeatOnOtherSide',
        'Repeat the steps through this one across a symmetry axis, on the other side or behind'
      ),
      canChange ? t('panels:fold.return.empty', 'Fold a step first.') : blocked
    ),
    'fold.rotate': verb(
      canChange,
      t('common:capability.foldRotate', 'Rotate'),
      t(
        'common:capability.takeRotate',
        'Take the Rotate tool: turn the model by a part of a turn or an exact angle, as a step of its own'
      )
    ),
    'fold.delete-step': verb(
      canDelete,
      t('common:capability.foldDeleteStep', 'Delete Step'),
      t(
        'common:capability.deleteFoldStep',
        'Delete the step on screen and every step that follows it'
      ),
      canChange
        ? t(
            'common:capability.foldSheetNoStep',
            'The flat sheet is where the steps start: there is no step to delete'
          )
        : blocked
    ),
  };
}

function selectedCpLineCapability(
  canEditCp: boolean,
  hasSelectedCpLines: boolean,
  label: string,
  enabledReason: string,
  t: TFunction
): WorkspaceCapability {
  return capability(
    canEditCp && hasSelectedCpLines,
    label,
    canEditCp
      ? hasSelectedCpLines
        ? enabledReason
        : t('common:capability.selectCpLinesFirst', 'Select one or more crease-pattern lines first')
      : t('common:capability.openEditableCpFirst', 'Open an editable crease pattern first')
  );
}

function workspaceClipboardKind(clipboard: unknown | null): string | null {
  if (!clipboard || typeof clipboard !== 'object' || !('kind' in clipboard)) return null;
  const kind = (clipboard as { kind?: unknown }).kind;
  return typeof kind === 'string' ? kind : null;
}

/** How many annotations a clipboard of the Diagram's holds: what Paste puts down. */
function clipboardAnnotationCount(clipboard: unknown): number {
  const { annotations } = (clipboard ?? {}) as { annotations?: unknown };
  return Array.isArray(annotations) ? annotations.length : 0;
}

function commandCapability(
  enabled: boolean,
  visible: boolean,
  label: string,
  reason: string
): WorkspaceCapability {
  return { enabled, visible, label, reason };
}

function busyOr(reason: string, status: AppStatus, t: TFunction): string {
  return isWorkspaceBusy(status) ? busyReason(status, t) : reason;
}

function busyReason(status: AppStatus, t: TFunction): string {
  if (status === 'loading_engine')
    return t('common:capability.engineStillLoading', 'Engine is still loading');
  if (status === 'optimizing')
    return t('common:capability.optimizationRunning', 'Optimization is running');
  if (status === 'building_crease_pattern')
    return t('common:capability.creasePatternBuildRunning', 'Crease pattern build is running');
  return t('common:capability.oriStudioBusy', 'Ori Studio is busy');
}

function disabledBpOptimizeReason(input: WorkspaceCapabilityInput, t: TFunction): string {
  if (!input.hasBoxPleatDocument)
    return t(
      'common:capability.bpOptimizeNeedsDocument',
      'Open a box-pleat design before optimizing'
    );
  if (input.boxPleatBusy)
    return t('common:capability.bpOptimizeBusy', 'The box-pleat engine is busy');
  if (input.boxPleatTreeEdgeCount === 0)
    return t(
      'common:capability.bpOptimizeNeedsEdges',
      'Add box-pleat tree edges before optimizing'
    );
  return t('common:capability.bpOptimizeUnavailable', 'Layout optimization is unavailable');
}

/**
 * What to say about a sheet transform: what it does, or why it cannot run.
 *
 * The transforms themselves are always available, so the only ways to be
 * disabled are having no design or catching the engine mid-run — which is what
 * `canEditBpSheet` is, spelled out.
 */
function bpSheetTransformReason(
  enabled: boolean,
  reason: string,
  input: WorkspaceCapabilityInput,
  t: TFunction
): string {
  if (enabled) return reason;
  if (!input.hasBoxPleatDocument)
    return t(
      'common:capability.bpSheetNeedsDocument',
      'Open a box-pleat design before transforming the sheet'
    );
  return t('common:capability.bpSheetBusy', 'The box-pleat engine is busy');
}

function disabledOptimizeReason(
  input: WorkspaceCapabilityInput,
  isBusy: boolean,
  hasTreeEdges: boolean,
  t: TFunction
): string {
  if (input.activeEditingContext !== 'treemaker-tree')
    return t(
      'common:capability.optimizationRequiresTree',
      'Optimization requires an editable tree document'
    );
  if (!input.engineReady || input.status === 'loading_engine')
    return t('common:capability.engineStillLoading', 'Engine is still loading');
  if (isBusy) return busyReason(input.status, t);
  if (!hasTreeEdges)
    return t(
      'common:capability.addTreeEdgeBeforeOptimizing',
      'Add at least one tree edge before optimizing'
    );
  if (input.status === 'error')
    return t(
      'common:capability.resolveEngineErrorBeforeOptimizing',
      'Resolve the current engine error before optimizing'
    );
  return t('common:capability.optimizationUnavailable', 'Optimization is unavailable');
}

function disabledBuildReason(
  input: WorkspaceCapabilityInput,
  isBusy: boolean,
  hasTreeEdges: boolean,
  t: TFunction
): string {
  if (input.activeEditingContext !== 'treemaker-tree')
    return t(
      'common:capability.buildCpRequiresTree',
      'Build CP requires an editable tree document'
    );
  if (!input.engineReady || input.status === 'loading_engine')
    return t('common:capability.engineStillLoading', 'Engine is still loading');
  if (isBusy) return busyReason(input.status, t);
  if (input.status === 'error')
    return t(
      'common:capability.resolveEngineErrorBeforeBuilding',
      'Resolve the current engine error before building the crease pattern'
    );
  if (!hasTreeEdges)
    return t(
      'common:capability.addTreeEdgesThenOptimize',
      'Add tree edges, then optimize before building the crease pattern'
    );
  return t(
    'common:capability.optimizeScaleBeforeBuild',
    'Optimize Scale before building the crease pattern'
  );
}

function selectedEdgeCount(selection: Selection): number {
  if (selection.kind === 'edge') return 1;
  if (selection.kind === 'multi') return selection.edges.length;
  return 0;
}

function selectedNodeCount(selection: Selection): number {
  if (selection.kind === 'node') return 1;
  if (selection.kind === 'multi') return selection.nodes.length;
  return 0;
}

function selectionHasEditableParts(selection: Selection): boolean {
  if (selection.kind === 'tree') return false;
  if (selection.kind === 'multi') {
    return (
      selection.nodes.length +
        selection.edges.length +
        selection.paths.length +
        selection.conditions.length >
      0
    );
  }
  return (
    selection.kind === 'node' ||
    selection.kind === 'edge' ||
    selection.kind === 'path' ||
    selection.kind === 'condition'
  );
}
