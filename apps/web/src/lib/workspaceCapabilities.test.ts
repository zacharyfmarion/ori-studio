import { describe, expect, it } from 'vitest';
import type { AppStatus, DocumentMode, Selection } from './sampleProject';
import type { EditingContext } from '../workspaces/editingContext';
import { getMenuBarDef } from '../menus/menuDefinition';
import { menuHasVisibleItems } from '../menus/menuVisibility';
import {
  getNextDocumentAction,
  getWorkspaceCapabilities,
  type WorkspaceCapabilityInput,
} from './workspaceCapabilities';

const treeSelection: Selection = { kind: 'tree' };

function capabilities({
  documentMode = 'tree',
  activeEditingContext = documentMode === 'crease-pattern' ? 'crease-pattern' : 'treemaker-tree',
  status = 'ready',
  edgeCount = 0,
  creaseCount = 0,
  facetCount = 0,
  engineReady = true,
  hasEditableCreasePattern = false,
  hasImportedCreasePattern = false,
  hasBoxPleatDocument = false,
  boxPleatTreeEdgeCount = 0,
  boxPleatBusy = false,
  boxPleatCanSubdivide = true,
  boxPleatCanUnsubdivide = false,
  oristudioCpSelectedLineCount = 0,
  oristudioCpSelectedPointCount = 0,
  oristudioCpSelectedCircleCount = 0,
  oristudioCpSolvablePatternCount = 0,
  hasDeletableDesignSelection = false,
  canSaveDesign = activeEditingContext !== 'crease-pattern',
  hasProjectDocument = false,
  diagramStepCount = 0,
  hasDeletableDiagramSelection = false,
  diagramDeleteTarget = 'step',
  canSelectAllDiagramSteps,
  canSelectAllDiagramMarks,
  canCopyDiagramAnnotation = false,
  canPasteDiagramAnnotations = false,
  historyPastCount = 0,
  historyFutureCount = 0,
  toolHistory,
  clipboard = null,
  selection = treeSelection,
  cpDetectAvailable,
  foldStepAtCursor,
  foldSequence,
}: {
  documentMode?: DocumentMode;
  activeEditingContext?: EditingContext;
  status?: AppStatus;
  edgeCount?: number;
  creaseCount?: number;
  facetCount?: number;
  engineReady?: boolean;
  hasEditableCreasePattern?: boolean;
  hasImportedCreasePattern?: boolean;
  hasBoxPleatDocument?: boolean;
  boxPleatTreeEdgeCount?: number;
  boxPleatBusy?: boolean;
  boxPleatCanSubdivide?: boolean;
  boxPleatCanUnsubdivide?: boolean;
  oristudioCpSelectedLineCount?: number;
  oristudioCpSelectedPointCount?: number;
  oristudioCpSelectedCircleCount?: number;
  oristudioCpSolvablePatternCount?: number;
  hasDeletableDesignSelection?: boolean;
  canSaveDesign?: boolean;
  hasProjectDocument?: boolean;
  diagramStepCount?: number;
  hasDeletableDiagramSelection?: boolean;
  diagramDeleteTarget?: WorkspaceCapabilityInput['diagramDeleteTarget'];
  canSelectAllDiagramSteps?: boolean;
  canSelectAllDiagramMarks?: boolean;
  canCopyDiagramAnnotation?: boolean;
  canPasteDiagramAnnotations?: boolean;
  historyPastCount?: number;
  historyFutureCount?: number;
  toolHistory?: WorkspaceCapabilityInput['toolHistory'];
  clipboard?: unknown | null;
  selection?: Selection;
  cpDetectAvailable?: boolean;
  foldStepAtCursor?: boolean;
  foldSequence?: WorkspaceCapabilityInput['foldSequence'];
} = {}) {
  return getWorkspaceCapabilities({
    activeEditingContext,
    engineReady,
    status,
    edgeCount,
    creaseCount,
    facetCount,
    hasEditableCreasePattern,
    hasImportedCreasePattern,
    hasBoxPleatDocument,
    boxPleatTreeEdgeCount,
    boxPleatBusy,
    boxPleatCanSubdivide,
    boxPleatCanUnsubdivide,
    hasSimulationModel: false,
    oristudioCpSelectedLineCount,
    oristudioCpSelectedPointCount,
    oristudioCpSelectedCircleCount,
    oristudioCpSolvablePatternCount,
    hasDeletableDesignSelection,
    canSaveDesign,
    hasProjectDocument,
    diagramStepCount,
    hasDeletableDiagramSelection,
    diagramDeleteTarget,
    canSelectAllDiagramSteps,
    canSelectAllDiagramMarks,
    canCopyDiagramAnnotation,
    canPasteDiagramAnnotations,
    historyPastCount,
    historyFutureCount,
    toolHistory,
    clipboard,
    selection,
    cpDetectAvailable,
    foldStepAtCursor,
    foldSequence,
  });
}

describe('workspace capabilities', () => {
  it('disables optimize and build when tree documents have no edges', () => {
    const state = capabilities();

    expect(state['file.detectCpImage']).toMatchObject({
      enabled: true,
      reason: 'Detect a square crease pattern from an image',
    });
    expect(state['optimize.scale'].enabled).toBe(false);
    expect(state['optimize.scale'].reason).toBe('Add at least one tree edge before optimizing');
    expect(state['cp.build'].enabled).toBe(false);
    expect(state['cp.build'].reason).toBe(
      'Add tree edges, then optimize before building the crease pattern'
    );
    expect(getNextDocumentAction(state)).toBe('optimize.scale');
  });

  it('hides Detect CP from Image on a phone, and where the build does not carry it', () => {
    const shown = capabilities({ cpDetectAvailable: true });
    expect(shown['file.detectCpImage'].visible).toBe(true);
    const hidden = capabilities({ cpDetectAvailable: false });
    expect(hidden['file.detectCpImage'].visible).toBe(false);
  });

  it('enables optimization before CP build and build after optimization', () => {
    const needsOptimization = capabilities({ status: 'needs_optimization', edgeCount: 2 });
    expect(needsOptimization['optimize.scale'].enabled).toBe(true);
    expect(needsOptimization['cp.build'].enabled).toBe(false);

    const optimized = capabilities({ status: 'optimized', edgeCount: 2 });
    expect(optimized['optimize.scale'].enabled).toBe(true);
    expect(optimized['cp.build'].enabled).toBe(true);
    expect(optimized['cp.build'].label).toBe('Build CP');
    expect(getNextDocumentAction(optimized)).toBe('cp.build');
  });

  it('allows rebuilding an existing generated crease pattern', () => {
    const state = capabilities({
      status: 'crease_pattern_ready',
      edgeCount: 2,
      creaseCount: 4,
      facetCount: 1,
    });

    expect(state['cp.build'].enabled).toBe(true);
    expect(state['cp.build'].label).toBe('Rebuild CP');
    expect(state['file.exportV5'].enabled).toBe(true);
    expect(state['file.exportFold'].enabled).toBe(true);
  });

  it('enables corridor facet selection only after CP generation with selected edges', () => {
    const noEdge = capabilities({ facetCount: 2 });
    expect(noEdge['edit.selectCorridorFacets'].enabled).toBe(false);

    const selectedEdge = capabilities({ facetCount: 2, selection: { kind: 'edge', id: 1 } });
    expect(selectedEdge['edit.selectCorridorFacets'].enabled).toBe(true);
    expect(selectedEdge['edit.selectByIndex'].enabled).toBe(true);
    expect(selectedEdge['edit.selectMovableParts'].enabled).toBe(true);
  });

  it('gates core editing commands by selected part type', () => {
    const edgeState = capabilities({ edgeCount: 2, selection: { kind: 'edge', id: 1 } });
    expect(edgeState['edit.splitEdge'].enabled).toBe(true);
    expect(edgeState['edit.setEdgeLength'].enabled).toBe(true);
    expect(edgeState['edit.renormalizeToEdge'].enabled).toBe(true);
    expect(edgeState['edit.makeRoot'].enabled).toBe(false);

    const nodeState = capabilities({ edgeCount: 2, selection: { kind: 'node', id: 2 } });
    expect(nodeState['edit.makeRoot'].enabled).toBe(true);
    expect(nodeState['edit.perturbNodes'].enabled).toBe(true);
    expect(nodeState['edit.absorbNodes'].enabled).toBe(true);
    expect(nodeState['edit.splitEdge'].enabled).toBe(false);

    expect(edgeState['edit.triangulateTree'].enabled).toBe(false);
    expect(edgeState['edit.triangulateTree'].reason).toBe(
      'Stub finder triangulation port is pending'
    );
  });

  it('does not call an empty CP-ready tree a rebuildable crease pattern', () => {
    const state = capabilities({ status: 'crease_pattern_ready', edgeCount: 2 });

    expect(state['cp.build'].enabled).toBe(true);
    expect(state['cp.build'].label).toBe('Build CP');
    expect(getNextDocumentAction(state)).toBe('cp.build');
  });

  it('disables tree-only commands for imported crease-pattern documents', () => {
    const state = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      creaseCount: 5,
      facetCount: 1,
      hasImportedCreasePattern: true,
    });

    expect(state['optimize.scale'].enabled).toBe(false);
    expect(state['optimize.scale'].reason).toBe('Optimization requires an editable tree document');
    expect(state['cp.build'].enabled).toBe(false);
    expect(state['cp.build'].reason).toBe('Build CP requires an editable tree document');
    expect(state['file.save'].enabled).toBe(false);
    expect(state['file.exportCp'].enabled).toBe(false);
    expect(state['file.exportFold'].enabled).toBe(true);
    expect(state['file.exportOri'].enabled).toBe(false);
    expect(state['file.exportOrh'].enabled).toBe(false);
    expect(state['file.exportSvg'].enabled).toBe(true);
    expect(getNextDocumentAction(state)).toBe(null);
  });

  it('gives the Diagram its own undo, redo, Delete, Cut, Copy and Paste, and nothing that authors a pattern or tree', () => {
    const idle = capabilities({ activeEditingContext: 'diagram', canSaveDesign: false });
    expect(idle['edit.undo']).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'Undo the last diagram edit',
    });
    expect(idle['edit.delete']).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'Select a step first',
    });

    const live = capabilities({
      activeEditingContext: 'diagram',
      canSaveDesign: false,
      historyPastCount: 2,
      historyFutureCount: 1,
      hasDeletableDiagramSelection: true,
      // Selections elsewhere that Delete, Cut and Copy must not act on from here.
      hasEditableCreasePattern: true,
      oristudioCpSelectedLineCount: 3,
    });
    expect(live['edit.undo'].enabled).toBe(true);
    expect(live['edit.redo']).toMatchObject({
      enabled: true,
      reason: 'Redo the next diagram edit',
    });
    expect(live['edit.delete']).toMatchObject({
      enabled: true,
      reason: 'Delete the selected step',
    });
    for (const id of [
      'edit.deselectAll',
      'edit.selectByIndex',
      'insert.image',
      'cp.checkCamv',
      'optimize.scale',
    ] as const) {
      expect(live[id].visible, id).toBe(false);
    }
    // Select All selects the Steps view's steps and turns, and says why not
    // where there are none to select there.
    expect(
      capabilities({
        activeEditingContext: 'diagram',
        diagramStepCount: 3,
        canSelectAllDiagramSteps: true,
      })['edit.selectAll']
    ).toMatchObject({ visible: true, enabled: true, reason: 'Select every step and turn' });
    expect(
      capabilities({ activeEditingContext: 'diagram', diagramStepCount: 3 })['edit.selectAll']
    ).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'Select All works in the Steps view and in Annotate',
    });
    expect(idle['edit.selectAll']).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'Add a step to the diagram first',
    });
    expect(live['view.diagram']).toMatchObject({ visible: true, enabled: true });

    // In Annotate, Delete removes the selected annotation, and says so.
    const annotating = (hasDeletableDiagramSelection: boolean) =>
      capabilities({
        activeEditingContext: 'diagram',
        diagramDeleteTarget: 'annotation',
        hasDeletableDiagramSelection,
      })['edit.delete'];
    expect(annotating(true)).toMatchObject({
      enabled: true,
      reason: 'Delete the selected annotation',
    });
    expect(annotating(false)).toMatchObject({
      enabled: false,
      reason: 'Select an annotation first',
    });
    // With Edit Path's node selected, Delete takes the node out, and says so.
    expect(
      capabilities({
        activeEditingContext: 'diagram',
        diagramDeleteTarget: 'node',
        hasDeletableDiagramSelection: true,
      })['edit.delete']
    ).toMatchObject({ enabled: true, reason: 'Delete the selected node' });

    // Several selected: Delete, Cut and Copy say so; Select All selects every one, and says when there is none.
    const several = capabilities({
      activeEditingContext: 'diagram',
      diagramStepCount: 1,
      diagramDeleteTarget: 'annotations',
      hasDeletableDiagramSelection: true,
      canCopyDiagramAnnotation: true,
      canSelectAllDiagramMarks: true,
    });
    expect(several['edit.delete'].reason).toBe('Delete the selected annotations');
    expect(several['edit.cut'].reason).toBe('Cut the selected annotations');
    expect(several['edit.copy'].reason).toBe('Copy the selected annotations');
    expect(several['edit.selectAll']).toMatchObject({
      enabled: true,
      reason: 'Select every annotation on this step',
    });
    expect(
      capabilities({
        activeEditingContext: 'diagram',
        diagramStepCount: 1,
        diagramDeleteTarget: 'annotation',
      })['edit.selectAll']
    ).toMatchObject({ enabled: false, reason: 'Draw on this step first' });

    // Cut, Copy and Paste act on annotations, and say what they need when they cannot.
    expect(live['edit.copy']).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'Select an annotation first',
    });
    expect(live['edit.cut']).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'Select an annotation first',
    });
    expect(live['edit.paste']).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'Open a step in Annotate to paste on it',
    });
    const clipboardVerbs = (canCopyDiagramAnnotation: boolean, clipboard: unknown | null) => {
      const state = capabilities({
        activeEditingContext: 'diagram',
        canCopyDiagramAnnotation,
        canPasteDiagramAnnotations: true,
        clipboard,
      });
      return { cut: state['edit.cut'], copy: state['edit.copy'], paste: state['edit.paste'] };
    };
    const annotations = { kind: 'diagram-annotations', annotations: [], pastes: {} };
    expect(clipboardVerbs(true, null)).toMatchObject({
      cut: { enabled: true, reason: 'Cut the selected annotation' },
      copy: { enabled: true, reason: 'Copy the selected annotation' },
      paste: { enabled: false, reason: 'Copy an annotation before pasting' },
    });
    expect(clipboardVerbs(false, annotations).paste).toMatchObject({
      enabled: true,
      reason: 'Paste the copied annotation',
    });
    const copied = { kind: 'diagram-annotations', annotations: [{}, {}], pastes: {} };
    expect(clipboardVerbs(false, copied).paste.reason).toBe('Paste the copied annotations');
    // The tree's clipboard is not the Diagram's to paste, nor the crease pattern's, open beside it.
    const tree = { kind: 'tree', nodes: [], edges: [] };
    expect(clipboardVerbs(false, tree).paste).toMatchObject({
      enabled: false,
      reason: 'Copy an annotation before pasting',
    });
    const lines = capabilities({
      activeEditingContext: 'diagram',
      hasEditableCreasePattern: true,
      canPasteDiagramAnnotations: true,
      clipboard: { kind: 'cp-lines', lines: [] },
    })['edit.paste'];
    expect(lines).toMatchObject({ enabled: false, reason: 'Copy an annotation before pasting' });
  });

  it("keeps the Diagram's own edits while TreeMaker is busy, and saving held until it is done", () => {
    const busy = capabilities({
      activeEditingContext: 'diagram',
      status: 'optimizing',
      canSaveDesign: false,
      hasProjectDocument: true,
      historyPastCount: 1,
      historyFutureCount: 1,
      hasDeletableDiagramSelection: true,
    });
    expect(busy['edit.undo'].enabled).toBe(true);
    expect(busy['edit.redo'].enabled).toBe(true);
    expect(busy['edit.delete'].enabled).toBe(true);
    // The save writes every workspace, the one being optimized too.
    expect(busy['file.save'].enabled).toBe(false);
  });

  it('gives Fold its own live undo and redo, and nothing that authors a pattern or tree', () => {
    const idle = capabilities({ activeEditingContext: 'fold', canSaveDesign: false });
    expect(idle['edit.undo']).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'Undo the last change to the fold sequence',
    });
    expect(idle['edit.redo']).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'Redo the next change to the fold sequence',
    });

    // Not the read-only arm: undo and redo work, and a TreeMaker build or
    // optimize running elsewhere does not hold them back, as the Diagram's.
    const live = capabilities({
      activeEditingContext: 'fold',
      status: 'optimizing',
      canSaveDesign: false,
      historyPastCount: 2,
      historyFutureCount: 1,
      // Selections and a clipboard elsewhere that no Fold verb acts on.
      hasEditableCreasePattern: true,
      oristudioCpSelectedLineCount: 3,
      hasDeletableDesignSelection: true,
      clipboard: { kind: 'cp-lines', lines: [] },
    });
    expect(live['edit.undo']).toMatchObject({ visible: true, enabled: true });
    expect(live['edit.redo']).toMatchObject({ visible: true, enabled: true });
    for (const id of [
      'edit.cut',
      'edit.copy',
      'edit.paste',
      'edit.delete',
      'edit.selectAll',
      'edit.triangulateTree',
      'cp.build',
      'cp.checkCamv',
      'cp.makeMountain',
      'optimize.scale',
      'insert.image',
      'insert.text',
    ] as const) {
      expect(live[id], id).toMatchObject({ visible: false, enabled: false });
    }
    expect(live['view.fold']).toMatchObject({ visible: true, enabled: true, label: 'Fold' });
    expect(live['view.edit'].visible).toBe(true);
    expect(live['file.open'].visible).toBe(true);
  });

  it('offers Undo and Redo as the tool in hand answers them, ahead of the fold sequence', () => {
    // Collapse with a crease set and nothing to redo: its Undo, though the sequence has no step to undo.
    const holding = capabilities({
      activeEditingContext: 'fold',
      canSaveDesign: false,
      historyPastCount: 0,
      historyFutureCount: 3,
      toolHistory: { undo: 'run', redo: 'hold' },
    });
    expect(holding['edit.undo']).toMatchObject({
      enabled: true,
      reason: 'Undo the last change made with the tool in hand',
    });
    // Held: the sequence's Redo would drop the creases set, so none is offered, and the hint says what frees it.
    expect(holding['edit.redo']).toMatchObject({
      enabled: false,
      reason: 'Finish or cancel the tool in hand first',
    });
    const heldUndo = capabilities({
      activeEditingContext: 'fold',
      canSaveDesign: false,
      historyPastCount: 2,
      historyFutureCount: 0,
      toolHistory: { undo: 'hold', redo: 'run' },
    });
    expect(heldUndo['edit.undo']).toMatchObject({
      enabled: false,
      reason: 'Finish or cancel the tool in hand first',
    });
    expect(heldUndo['edit.redo']).toMatchObject({
      enabled: true,
      reason: 'Redo the next change made with the tool in hand',
    });
    // Holding nothing: the sequence's own, as without a tool.
    const passing = capabilities({
      activeEditingContext: 'fold',
      canSaveDesign: false,
      historyPastCount: 1,
      historyFutureCount: 0,
      toolHistory: { undo: 'pass', redo: 'pass' },
    });
    expect(passing['edit.undo']).toMatchObject({
      enabled: true,
      reason: 'Undo the last change to the fold sequence',
    });
    expect(passing['edit.redo']).toMatchObject({
      enabled: false,
      reason: 'Redo the next change to the fold sequence',
    });
  });

  it('offers the Fold sequence’s verbs only while folding, on a sequence this build may change', () => {
    const verbs = [
      'fold.valley',
      'fold.mountain',
      // Without its own capability the menu bar kept a Fold menu of Precrease alone everywhere else.
      'fold.precrease',
      'fold.turn-over',
      'fold.rotate',
      'fold.repeat',
      'fold.delete-step',
    ] as const;
    for (const activeEditingContext of ['treemaker-tree', 'crease-pattern', 'diagram'] as const) {
      const elsewhere = capabilities({ activeEditingContext, foldStepAtCursor: true });
      for (const id of verbs)
        expect(elsewhere[id], `${activeEditingContext} ${id}`).toMatchObject({
          visible: false,
          enabled: false,
        });
    }

    const atSheet = capabilities({ activeEditingContext: 'fold' });
    expect(atSheet['fold.turn-over']).toMatchObject({
      visible: true,
      enabled: true,
      label: 'Turn Over',
    });
    // The flat sheet has no step to delete.
    expect(atSheet['fold.delete-step']).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'The flat sheet is where the steps start: there is no step to delete',
    });
    // Repeat mirrors the steps through the one on screen: the flat sheet has none.
    expect(atSheet['fold.repeat']).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'Fold a step first.',
    });
    expect(
      capabilities({ activeEditingContext: 'fold', foldStepAtCursor: true })['fold.delete-step']
        .enabled
    ).toBe(true);
    expect(
      capabilities({ activeEditingContext: 'fold', foldStepAtCursor: true })['fold.repeat']
    ).toMatchObject({
      visible: true,
      enabled: true,
      label: 'Repeat…',
    });

    const newer = capabilities({
      activeEditingContext: 'fold',
      foldStepAtCursor: true,
      foldSequence: { stepCount: 1, readOnly: true, pageAtCursor: true },
    });
    for (const id of verbs) {
      expect(newer[id], id).toMatchObject({
        visible: true,
        enabled: false,
        reason: 'This sequence was made with a newer Ori Studio and opens read-only',
      });
    }
  });

  it('drops the whole Fold menu outside Fold, every row of it gated', () => {
    const fold = getMenuBarDef().find((menu) => menu.label === 'Fold');
    expect(fold).toBeDefined();
    for (const activeEditingContext of ['treemaker-tree', 'crease-pattern', 'diagram'] as const) {
      expect(
        menuHasVisibleItems(fold!, capabilities({ activeEditingContext })),
        activeEditingContext
      ).toBe(false);
    }
    expect(menuHasVisibleItems(fold!, capabilities({ activeEditingContext: 'fold' }))).toBe(true);
  });

  it('shows the Fold workspace from every context', () => {
    for (const activeEditingContext of [
      'treemaker-tree',
      'crease-pattern',
      'simulate',
      'diagram',
      'fold',
    ] as const) {
      expect(
        capabilities({ activeEditingContext })['view.fold'],
        activeEditingContext
      ).toMatchObject({
        visible: true,
        enabled: true,
      });
    }
  });

  it('saves a project that has a project document — a diagram, fold sequences — from any workspace, whatever else it holds', () => {
    for (const activeEditingContext of [
      'treemaker-tree',
      'crease-pattern',
      'bp-tree',
      'fold',
    ] as const) {
      const state = capabilities({
        activeEditingContext,
        canSaveDesign: false,
        hasProjectDocument: true,
      });
      expect(state['file.save'], activeEditingContext).toMatchObject({
        enabled: true,
        reason: 'Save Ori Studio project',
      });
      expect(state['file.saveAs'].enabled, activeEditingContext).toBe(true);
    }
    // Beside an editable crease pattern on its own canvas, the crease pattern
    // names the save as it always has.
    expect(
      capabilities({
        documentMode: 'crease-pattern',
        hasEditableCreasePattern: true,
        canSaveDesign: false,
        hasProjectDocument: true,
      })['file.save'].reason
    ).toBe('Save editable crease pattern as an Ori Studio project');
    // And a busy engine still holds it back.
    expect(
      capabilities({ status: 'optimizing', canSaveDesign: false, hasProjectDocument: true })[
        'file.save'
      ].enabled
    ).toBe(false);
  });

  it.each(['file.exportDiagram', 'file.exportDiagramVideo', 'file.exportDiagramWebPage'] as const)(
    'offers %s for a diagram with a step from any workspace, while an engine works too',
    (id) => {
      expect(capabilities({ hasProjectDocument: true, diagramStepCount: 0 })[id]).toMatchObject({
        enabled: false,
        reason: 'Add a step to the diagram to export it',
      });
      for (const activeEditingContext of ['diagram', 'treemaker-tree', 'crease-pattern'] as const) {
        const state = capabilities({
          activeEditingContext,
          status: 'optimizing',
          hasProjectDocument: true,
          diagramStepCount: 3,
        });
        expect(state[id].enabled, activeEditingContext).toBe(true);
      }
    }
  );

  it('prints a diagram with a step from any workspace, as it exports one', () => {
    expect(
      capabilities({ hasProjectDocument: true, diagramStepCount: 0 })['file.printDiagram']
    ).toMatchObject({
      enabled: false,
      reason: 'Add a step to the diagram to print it',
    });
    for (const activeEditingContext of ['diagram', 'treemaker-tree', 'crease-pattern'] as const) {
      const state = capabilities({
        activeEditingContext,
        status: 'optimizing',
        hasProjectDocument: true,
        diagramStepCount: 3,
      });
      expect(state['file.printDiagram'].enabled, activeEditingContext).toBe(true);
    }
  });

  it('enables CP save actions when an editable CP kernel is available', () => {
    const state = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      creaseCount: 5,
      facetCount: 1,
      hasEditableCreasePattern: true,
      hasImportedCreasePattern: true,
    });

    expect(state['file.save']).toMatchObject({
      enabled: true,
      reason: 'Save editable crease pattern as an Ori Studio project',
    });
    expect(state['file.saveAs']).toMatchObject({
      enabled: true,
      reason: 'Save editable crease pattern as a new Ori Studio project',
    });
    expect(state['file.exportCp']).toMatchObject({
      enabled: true,
      reason: 'Export editable crease pattern as CP',
    });
    expect(state['file.exportFold']).toMatchObject({
      enabled: true,
      reason: 'Export FOLD document',
    });
    expect(state['file.exportOri']).toMatchObject({
      enabled: true,
      reason: 'Export editable crease pattern as an Oriedita ORI document',
    });
    expect(state['file.exportOrh']).toMatchObject({
      enabled: true,
      reason: 'Export editable crease pattern as a legacy Oriedita/Orihime ORH document',
    });
    expect(state['cp.checkCamv'].enabled).toBe(true);
    expect(state['cp.deleteSelectedLines'].enabled).toBe(false);
    expect(state['cp.fixInaccurate'].enabled).toBe(false);
    expect(state['cp.makeMountain'].enabled).toBe(false);
    expect(state['cp.changeCircleColor'].enabled).toBe(false);
    expect(state['cp.organizeCircles'].enabled).toBe(true);
  });

  // A crease-pattern-only workspace — any opened .cp/.ori/.orh/.fold, or an
  // .osf with no design in it — has nothing for `canSaveDesign` to answer, so
  // the editable crease pattern is the whole save. Save writes the workspace,
  // not the pane in focus, so switching to References, Simulate or the Design
  // chooser must not take it away.
  it('saves a crease-pattern-only workspace from every workspace', () => {
    for (const context of ['crease-pattern', 'simulate', 'references', 'design-nux'] as const) {
      const state = capabilities({
        activeEditingContext: context,
        status: 'crease_pattern_ready',
        hasEditableCreasePattern: true,
        canSaveDesign: false,
      });

      expect(state['file.save'], context).toMatchObject({
        visible: true,
        enabled: true,
        reason: 'Save editable crease pattern as an Ori Studio project',
      });
      expect(state['file.saveAs'], context).toMatchObject({
        visible: true,
        enabled: true,
        reason: 'Save editable crease pattern as a new Ori Studio project',
      });
    }
  });

  it.each([
    ['a tree design', { activeEditingContext: 'treemaker-tree' }, true],
    ['a box-pleat design', { activeEditingContext: 'bp-tree', hasBoxPleatDocument: true }, true],
    [
      'a crease pattern alone',
      { status: 'crease_pattern_ready', hasEditableCreasePattern: true, canSaveDesign: false },
      true,
    ],
    ['a diagram alone', { canSaveDesign: false, hasProjectDocument: true }, true],
    ['a pattern open read-only', { documentMode: 'crease-pattern', canSaveDesign: false }, false],
    ['an engine at work', { status: 'optimizing' }, false],
  ] as const)('offers Save a Copy as it offers Save As: %s', (_, input, enabled) => {
    const state = capabilities(input);

    expect(state['file.saveCopy']).toMatchObject({ visible: true, enabled });
    expect(state['file.saveAs'].enabled).toBe(enabled);
    if (enabled) {
      expect(state['file.saveCopy'].reason).toBe(
        'Save a copy as a new file and keep working in this one'
      );
    }
  });

  it('enables FOLD export for new editable CP documents without an imported source', () => {
    const state = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      hasEditableCreasePattern: true,
    });

    expect(state['file.exportFold']).toMatchObject({
      enabled: true,
      reason: 'Export FOLD document',
    });
    expect(state['file.exportOri']).toMatchObject({
      enabled: true,
      reason: 'Export editable crease pattern as an Oriedita ORI document',
    });
    expect(state['file.exportOrh']).toMatchObject({
      enabled: true,
      reason: 'Export editable crease pattern as a legacy Oriedita/Orihime ORH document',
    });
  });

  it('enables selected-line CP commands only when editable CP lines are selected', () => {
    const state = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      hasEditableCreasePattern: true,
      hasImportedCreasePattern: true,
      oristudioCpSelectedLineCount: 2,
    });

    expect(state['cp.deleteSelectedLines']).toMatchObject({
      enabled: true,
      reason: 'Delete selected crease-pattern lines',
    });
    expect(state['edit.delete']).toMatchObject({
      enabled: true,
      reason: 'Delete selected crease-pattern lines',
    });
    expect(state['cp.fixInaccurate']).toMatchObject({
      enabled: true,
      reason: 'Open inaccurate-crease repair settings for selected lines',
    });
    expect(state['cp.makeMountain']).toMatchObject({
      enabled: true,
      reason: 'Make selected lines mountain folds',
    });
    expect(state['edit.copy']).toMatchObject({
      enabled: true,
      reason: 'Copy selected crease-pattern lines',
    });
    expect(state['cp.transformFlipHorizontal']).toMatchObject({
      enabled: true,
      reason: 'Flip selected crease-pattern lines horizontally',
    });
    expect(state['cp.transformRotateRight']).toMatchObject({
      enabled: true,
      reason: 'Rotate selected crease-pattern lines right',
    });
    expect(state['cp.replaceLineType']).toMatchObject({
      enabled: true,
      reason: 'Open line-type replacement settings for selected lines',
    });
  });

  it('enables CP paste only for a copied CP line payload', () => {
    const emptyClipboard = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      hasEditableCreasePattern: true,
      oristudioCpSelectedLineCount: 1,
    });
    const cpClipboard = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      hasEditableCreasePattern: true,
      oristudioCpSelectedLineCount: 1,
      clipboard: { kind: 'cp-lines' },
    });
    const treeClipboard = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      hasEditableCreasePattern: true,
      oristudioCpSelectedLineCount: 1,
      clipboard: { kind: 'tree' },
    });

    expect(emptyClipboard['edit.paste']).toMatchObject({
      enabled: false,
      reason: 'Copy crease-pattern lines before pasting',
    });
    expect(cpClipboard['edit.paste']).toMatchObject({
      enabled: true,
      reason: 'Paste copied crease-pattern lines',
    });
    expect(treeClipboard['edit.paste'].enabled).toBe(false);
  });

  it('enables Delete Selected when editable CP points are selected', () => {
    const state = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      hasEditableCreasePattern: true,
      hasImportedCreasePattern: true,
      oristudioCpSelectedPointCount: 1,
    });

    expect(state['edit.delete']).toMatchObject({
      enabled: true,
      reason: 'Delete selected crease-pattern points',
    });
    expect(state['cp.deleteSelectedLines'].enabled).toBe(false);
  });

  it('enables Delete Selected when editable CP circles are selected', () => {
    const state = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      hasEditableCreasePattern: true,
      hasImportedCreasePattern: true,
      oristudioCpSelectedCircleCount: 1,
    });

    expect(state['edit.delete']).toMatchObject({
      enabled: true,
      reason: 'Delete selected crease-pattern circles',
    });
    // Circles are not lines, so the line-specific menu entry stays disabled.
    expect(state['cp.deleteSelectedLines'].enabled).toBe(false);
  });

  it('enables selected-circle CP actions only when circle or auxiliary selections exist', () => {
    const noSelection = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      hasEditableCreasePattern: true,
      hasImportedCreasePattern: true,
    });
    const circleSelection = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      hasEditableCreasePattern: true,
      hasImportedCreasePattern: true,
      oristudioCpSelectedCircleCount: 1,
    });

    expect(noSelection['cp.changeCircleColor'].enabled).toBe(false);
    expect(circleSelection['cp.changeCircleColor']).toMatchObject({
      enabled: true,
      reason: 'Open color settings for selected circles or auxiliary lines',
    });
  });

  it('enables undo and redo for editable CP history', () => {
    const state = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      hasEditableCreasePattern: true,
      hasImportedCreasePattern: true,
      historyPastCount: 1,
      historyFutureCount: 1,
    });

    expect(state['edit.undo']).toMatchObject({
      enabled: true,
      reason: 'Undo the last crease-pattern edit',
    });
    expect(state['edit.redo']).toMatchObject({
      enabled: true,
      reason: 'Redo the next crease-pattern edit',
    });
  });

  it('offers the Properties pane only with an editable crease pattern', () => {
    // The pane edits canvas objects of the CP document, so without one there is
    // nothing for it to show; the reason names what to do about that.
    const editable = capabilities({
      documentMode: 'crease-pattern',
      status: 'crease_pattern_ready',
      hasEditableCreasePattern: true,
    });
    expect(editable['view.properties']).toMatchObject({
      visible: true,
      enabled: true,
      reason: 'Show the properties pane',
    });

    const tree = capabilities({ documentMode: 'tree' });
    expect(tree['view.properties']).toMatchObject({
      enabled: false,
      reason: 'Open an editable crease pattern first',
    });
  });

  it('disables workflow actions while the engine is busy or unavailable', () => {
    for (const status of ['loading_engine', 'optimizing', 'building_crease_pattern'] as const) {
      const state = capabilities({
        status,
        edgeCount: 2,
        engineReady: status !== 'loading_engine',
      });

      expect(state['optimize.scale'].enabled).toBe(false);
      expect(state['cp.build'].enabled).toBe(false);
    }

    const errorState = capabilities({ status: 'error', edgeCount: 2 });
    expect(errorState['optimize.scale'].enabled).toBe(false);
    expect(errorState['cp.build'].enabled).toBe(false);
  });

  it('hides TreeMaker/CP commands in a Box-Pleat context', () => {
    const bp = capabilities({
      activeEditingContext: 'bp-tree',
      documentMode: 'tree',
      edgeCount: 2,
      historyPastCount: 1,
    });
    // Design menu + toolbar (TreeMaker/CP), tree-edit submenus, and CP exports hide.
    for (const id of [
      'optimize.scale',
      'optimize.edges',
      'cp.build',
      'cp.deleteSelectedLines',
      'edit.triangulateTree',
      'edit.absorbNodes',
      'view.conditions',
      'file.exportV5',
    ] as const) {
      expect(bp[id].visible).toBe(false);
      expect(bp[id].enabled).toBe(false);
    }
    // Generic commands stay; undo reads the BP history count.
    expect(bp['file.new'].visible).toBe(true);
    expect(bp['file.open'].visible).toBe(true);
    expect(bp['edit.undo'].visible).toBe(true);
    expect(bp['edit.undo'].enabled).toBe(true);
  });

  it('shows BP layout optimization only in a Box-Pleat context', () => {
    for (const context of ['bp-tree', 'bp-packing'] as const) {
      const bp = capabilities({
        activeEditingContext: context,
        hasBoxPleatDocument: true,
        boxPleatTreeEdgeCount: 3,
      });
      expect(bp['bp.optimize.layout'].visible).toBe(true);
      expect(bp['bp.optimize.layout'].enabled).toBe(true);
    }

    // Everywhere else the toolbar button and the Design menu entry are absent.
    for (const context of ['treemaker-tree', 'crease-pattern', 'simulate', 'references'] as const) {
      const other = capabilities({
        activeEditingContext: context,
        hasBoxPleatDocument: true,
        boxPleatTreeEdgeCount: 3,
      });
      expect(other['bp.optimize.layout'].visible).toBe(false);
    }
  });

  it('disables BP layout optimization without a document, edges, or while busy', () => {
    const noDocument = capabilities({ activeEditingContext: 'bp-tree' });
    expect(noDocument['bp.optimize.layout'].visible).toBe(true);
    expect(noDocument['bp.optimize.layout'].enabled).toBe(false);

    const noEdges = capabilities({
      activeEditingContext: 'bp-tree',
      hasBoxPleatDocument: true,
      boxPleatTreeEdgeCount: 0,
    });
    expect(noEdges['bp.optimize.layout'].enabled).toBe(false);

    const busy = capabilities({
      activeEditingContext: 'bp-tree',
      hasBoxPleatDocument: true,
      boxPleatTreeEdgeCount: 3,
      boxPleatBusy: true,
    });
    expect(busy['bp.optimize.layout'].enabled).toBe(false);
  });

  it('gates subdivide and un-subdivide on what the kernel would take', () => {
    const both = capabilities({
      activeEditingContext: 'bp-packing',
      hasBoxPleatDocument: true,
      boxPleatCanSubdivide: true,
      boxPleatCanUnsubdivide: true,
    });
    expect(both['bp.layout.subdivide'].enabled).toBe(true);
    expect(both['bp.layout.unsubdivide'].enabled).toBe(true);

    // Halving is only sound when every flap sits on an even grid line, so the
    // menu says why rather than failing after the click.
    const odd = capabilities({
      activeEditingContext: 'bp-packing',
      hasBoxPleatDocument: true,
      boxPleatCanUnsubdivide: false,
    });
    expect(odd['bp.layout.unsubdivide'].visible).toBe(true);
    expect(odd['bp.layout.unsubdivide'].enabled).toBe(false);

    const ceiling = capabilities({
      activeEditingContext: 'bp-packing',
      hasBoxPleatDocument: true,
      boxPleatCanSubdivide: false,
    });
    expect(ceiling['bp.layout.subdivide'].enabled).toBe(false);
  });

  it('gates rotate and flip on nothing but having a sheet to act on', () => {
    // Both are isometries of the sheet — a rotation swaps its width and height
    // along with the design — so neither can push a flap off the paper, and
    // there is no third condition to check.
    const transforms = [
      'bp.layout.rotateRight',
      'bp.layout.rotateLeft',
      'bp.layout.flipHorizontal',
      'bp.layout.flipVertical',
    ] as const;

    const ready = capabilities({
      activeEditingContext: 'bp-packing',
      hasBoxPleatDocument: true,
      // Deliberately at the grid's ceiling and off an even line: what stops
      // subdivide and un-subdivide has no bearing on turning the sheet.
      boxPleatCanSubdivide: false,
      boxPleatCanUnsubdivide: false,
    });
    for (const id of transforms) expect(ready[id].enabled).toBe(true);

    const busy = capabilities({
      activeEditingContext: 'bp-packing',
      hasBoxPleatDocument: true,
      boxPleatBusy: true,
    });
    const empty = capabilities({ activeEditingContext: 'bp-packing' });
    for (const id of transforms) {
      expect(busy[id].enabled).toBe(false);
      expect(empty[id].enabled).toBe(false);
      // Still visible, and still saying which verb it is and why it is off.
      expect(empty[id].visible).toBe(true);
      expect(empty[id].reason).not.toBe(ready[id].reason);
    }

    for (const context of ['treemaker-tree', 'crease-pattern', 'simulate', 'references'] as const) {
      const other = capabilities({ activeEditingContext: context, hasBoxPleatDocument: true });
      for (const id of transforms) expect(other[id].visible).toBe(false);
    }
  });

  it('shows the grid subdivision commands only in a Box-Pleat context', () => {
    const noDocument = capabilities({ activeEditingContext: 'bp-packing' });
    expect(noDocument['bp.layout.subdivide'].visible).toBe(true);
    expect(noDocument['bp.layout.subdivide'].enabled).toBe(false);

    for (const context of ['treemaker-tree', 'crease-pattern', 'simulate', 'references'] as const) {
      const other = capabilities({ activeEditingContext: context, hasBoxPleatDocument: true });
      expect(other['bp.layout.subdivide'].visible).toBe(false);
      expect(other['bp.layout.unsubdivide'].visible).toBe(false);
    }
  });

  it('hides tree-authoring Edit commands in the crease-pattern context', () => {
    const cp = capabilities({
      activeEditingContext: 'crease-pattern',
      documentMode: 'crease-pattern',
      hasEditableCreasePattern: true,
    });
    // The Node/Edge/Strain/Stubs submenus and tree-only Select items collapse
    // away so the Edit menu never surfaces tree operations in the CP editor.
    for (const id of [
      'edit.makeRoot',
      'edit.splitEdge',
      'edit.absorbNodes',
      'edit.removeStrain',
      'edit.triangulateTree',
      'edit.selectByIndex',
      'edit.selectMovableParts',
      'edit.selectCorridorFacets',
    ] as const) {
      expect(cp[id].visible).toBe(false);
      expect(cp[id].enabled).toBe(false);
    }
    // Context-agnostic Edit commands stay visible.
    for (const id of [
      'edit.undo',
      'edit.redo',
      'edit.cut',
      'edit.copy',
      'edit.paste',
      'edit.delete',
      'edit.selectAll',
      'edit.deselectAll',
    ] as const) {
      expect(cp[id].visible).toBe(true);
    }
  });

  it('keeps tree-authoring Edit commands visible in the treemaker-tree context', () => {
    const tree = capabilities({ activeEditingContext: 'treemaker-tree', edgeCount: 2 });
    for (const id of ['edit.makeRoot', 'edit.absorbNodes', 'edit.selectMovableParts'] as const) {
      expect(tree[id].visible).toBe(true);
    }
  });

  it('shows the Crease Pattern menu only in the crease-pattern context', () => {
    const cpMenuIds = [
      'cp.deleteSelectedLines',
      'cp.changeCreaseType',
      'cp.transformFlipHorizontal',
      'cp.checkCamv',
      'cp.fix1',
      'cp.deleteExtraVerticesIgnoreColor',
      'cp.organizeCircles',
    ] as const;

    // Visible in the CP editor.
    const cp = capabilities({
      activeEditingContext: 'crease-pattern',
      documentMode: 'crease-pattern',
      hasEditableCreasePattern: true,
    });
    for (const id of cpMenuIds) expect(cp[id].visible).toBe(true);

    // Hidden in Design (tree) and Simulate — cp.build (a Design-menu command)
    // stays visible while authoring a tree.
    const tree = capabilities({ activeEditingContext: 'treemaker-tree', edgeCount: 2 });
    for (const id of cpMenuIds) {
      expect(tree[id].visible).toBe(false);
      expect(tree[id].enabled).toBe(false);
    }
    expect(tree['cp.build'].visible).toBe(true);

    const sim = capabilities({ activeEditingContext: 'simulate' });
    for (const id of cpMenuIds) expect(sim[id].visible).toBe(false);
    const refs = capabilities({ activeEditingContext: 'references' });
    for (const id of cpMenuIds) expect(refs[id].visible).toBe(false);
  });

  it('enables Save and Export .bps for a loaded box-pleat design', () => {
    const withBp = capabilities({
      activeEditingContext: 'bp-tree',
      hasBoxPleatDocument: true,
    });
    expect(withBp['file.save'].enabled).toBe(true);
    expect(withBp['file.saveAs'].enabled).toBe(true);
    expect(withBp['file.exportBps'].visible).toBe(true);
    expect(withBp['file.exportBps'].enabled).toBe(true);

    // Without a box-pleat design, Export .bps is hidden and Save is not a BP save.
    const withoutBp = capabilities({ activeEditingContext: 'treemaker-tree', edgeCount: 0 });
    expect(withoutBp['file.exportBps'].visible).toBe(false);
    expect(withoutBp['file.exportBps'].enabled).toBe(false);
  });

  it('shows only playback/navigation commands with inert undo in the Simulate context', () => {
    const sim = capabilities({
      activeEditingContext: 'simulate',
      documentMode: 'tree',
      edgeCount: 2,
      // The store selector zeroes the history count for simulate (it has no own
      // stack), so undo/redo arrive here already at zero — hence inert.
      historyPastCount: 0,
      historyFutureCount: 0,
    });
    // Every authoring command — tree edits, CP edits, optimization — is hidden.
    for (const id of [
      'edit.delete',
      'edit.copy',
      'edit.selectAll',
      'edit.triangulateTree',
      'cp.build',
      'cp.makeMountain',
      'optimize.scale',
    ] as const) {
      expect(sim[id].visible).toBe(false);
      expect(sim[id].enabled).toBe(false);
    }
    // Navigation, file operations, and playback stay.
    expect(sim['view.simulate'].visible).toBe(true);
    expect(sim['view.design'].visible).toBe(true);
    expect(sim['file.open'].visible).toBe(true);
    // Undo/redo remain visible but inert — the simulate context has no history.
    expect(sim['edit.undo'].visible).toBe(true);
    expect(sim['edit.undo'].enabled).toBe(false);
    expect(sim['edit.redo'].visible).toBe(true);
    expect(sim['edit.redo'].enabled).toBe(false);
  });

  it('masks the References context like Simulate: read-only, with inert undo', () => {
    // References reads the crease pattern and writes nothing back, so the
    // authoring commands go and navigation, file operations and the inert
    // undo/redo stay — the same arm as Simulate, which is the point.
    const refs = capabilities({
      activeEditingContext: 'references',
      documentMode: 'tree',
      edgeCount: 2,
      historyPastCount: 0,
      historyFutureCount: 0,
    });
    for (const id of [
      'edit.delete',
      'edit.copy',
      'edit.selectAll',
      'edit.triangulateTree',
      'cp.build',
      'cp.makeMountain',
      'optimize.scale',
      // Insert places an image or a text box *on the crease pattern*, so it is
      // authoring like the rest — and it was the one family the read-only arm
      // missed, leaving the Insert menu open over both read-only workspaces.
      'insert.image',
      'insert.text',
    ] as const) {
      expect(refs[id].visible).toBe(false);
      expect(refs[id].enabled).toBe(false);
    }
    expect(refs['view.references'].visible).toBe(true);
    expect(refs['view.references'].enabled).toBe(true);
    expect(refs['view.edit'].visible).toBe(true);
    expect(refs['file.open'].visible).toBe(true);
    expect(refs['edit.undo'].visible).toBe(true);
    expect(refs['edit.undo'].enabled).toBe(false);
    expect(refs['edit.redo'].visible).toBe(true);
    expect(refs['edit.redo'].enabled).toBe(false);
  });
});

describe('cp.exactSolve', () => {
  const cp = (extra: Record<string, unknown> = {}) =>
    capabilities({
      documentMode: 'crease-pattern',
      hasEditableCreasePattern: true,
      ...extra,
    });

  it('is disabled with the solver reason when nothing carries an attachment', () => {
    // v1 offers Solve only where a detection attached an `ExactSolveInput`, so
    // an ordinary hand-drawn document has nothing to point the solver at — and
    // the reason says which action produces one rather than just "unavailable".
    const state = cp();

    expect(state['cp.exactSolve'].enabled).toBe(false);
    expect(state['cp.exactSolve'].reason).toBe(
      'Exact solve needs a detected crease pattern; run Detect CP from Image first'
    );
  });

  it('reads an absent count as nothing to solve rather than as everything', () => {
    // The field is optional so a caller that has not been taught to supply it
    // still compiles. Absent has to mean disabled: the other way round would
    // offer the command over a document with no attachment at all.
    const state = capabilities({
      documentMode: 'crease-pattern',
      hasEditableCreasePattern: true,
      oristudioCpSolvablePatternCount: undefined,
    });

    expect(state['cp.exactSolve'].enabled).toBe(false);
  });

  it('needs no selection when there is only one pattern to solve', () => {
    // Scope is the pattern, not the selection. Requiring a selection with a
    // single candidate would be asking the user to state the only answer.
    const state = cp({ oristudioCpSolvablePatternCount: 1 });

    expect(state['cp.exactSolve'].enabled).toBe(true);
    expect(state['cp.exactSolve'].reason).toBe(
      'Re-solve the detected pattern to exact coordinates'
    );
  });

  it('asks for a selection only to disambiguate two patterns', () => {
    // After a detection is added beside the user's own work the document holds
    // two paper squares, and a click is the only thing that says which.
    const ambiguous = cp({ oristudioCpSolvablePatternCount: 2 });
    expect(ambiguous['cp.exactSolve'].enabled).toBe(false);
    expect(ambiguous['cp.exactSolve'].reason).toBe(
      'Select a crease in the pattern you want to solve'
    );

    const disambiguated = cp({
      oristudioCpSolvablePatternCount: 2,
      oristudioCpSelectedLineCount: 3,
    });
    expect(disambiguated['cp.exactSolve'].enabled).toBe(true);
  });

  it('falls back to the no-document reason before the no-attachment one', () => {
    const state = capabilities({ oristudioCpSolvablePatternCount: 1 });

    expect(state['cp.exactSolve'].enabled).toBe(false);
    expect(state['cp.exactSolve'].reason).toBe('Open an editable crease pattern first');
  });

  it('is hidden outside the crease-pattern editor, like every other cp.* command', () => {
    const design = capabilities({
      activeEditingContext: 'treemaker-tree',
      hasEditableCreasePattern: true,
      oristudioCpSolvablePatternCount: 1,
    });

    expect(design['cp.exactSolve'].visible).toBe(false);
  });
});
