// @vitest-environment jsdom
import {
  createDiagram,
  createStep,
  insertPictureSteps,
  type DiagramDocument,
} from '../diagram/document/diagramDocument';
import {
  singleBoxPleatDesignTab,
  singleTreemakerDesignTab,
} from '../store/workspaceStore/designTabs';
import { useDiagramExportUiStore } from '../store/diagramExportUiStore';
import { useSelectionUiStore } from '../store/selectionUiStore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OristudioBpDocumentState } from '../engine/oristudioBpTypes';
import type { WorkspaceState } from '../store/workspaceStore/types';
import type { OristudioCpDocumentState } from '../engine/oristudioCpTypes';
import type { OristudioCpSelection } from '../lib/creasePatternViewport';
import { getWorkspaceCapabilities } from '../lib/workspaceCapabilities';
import { createFileService } from '../platform/fileService';
import { useHelpStore } from '../store/helpStore';
import { useLayoutStore } from '../store/layoutStore';
import { useSettingsStore } from '../store/settingsStore';
import { modalShortcuts } from '../test/modalShortcuts';
import { useWorkspaceStore } from '../store/workspaceStore';
import { selectWorkspaceCapabilities } from '../store/workspaceStore/capabilities';
import {
  createMenuActionHandler,
  handleMenuAction,
  isMenuActionId,
  type MenuActionId,
} from './menuActions';
import { registerCanvasSessionEnder } from '../cp-workspace/canvasObjects/canvasSessions';
import { registerModalHistory, registerModalShortcuts } from '../keyboard/dialogShortcuts';
import { handleAppKeyDown } from '../lib/appKeyboard';
import { registerToolHistory } from '../workspaces/toolHistory';

const analyticsMocks = vi.hoisted(() => ({ trackCountedUse: vi.fn() }));
vi.mock('../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../analytics')>()),
  trackCountedUse: analyticsMocks.trackCountedUse,
}));

// The default `showWorkspace` navigates for real, and the point of the tests
// below is that it is a default rather than a wiring line — so the router itself
// is what they watch.
const routingMocks = vi.hoisted(() => ({
  navigateTo: vi.fn(),
  currentPath: vi.fn<() => string | null>(() => '/welcome'),
}));

const printMocks = vi.hoisted(() => ({ printDiagram: vi.fn(() => Promise.resolve(true)) }));
vi.mock('../diagram/print/printDiagram', () => ({ printDiagram: printMocks.printDiagram }));

vi.mock('../routing/appRouter', () => ({
  navigateTo: routingMocks.navigateTo,
  currentPath: routingMocks.currentPath,
}));

function createDeps() {
  return {
    workspace: {
      createNewProject: vi.fn().mockResolvedValue(undefined),
      subdivideOristudioBpLayoutSheet: vi.fn().mockResolvedValue(true),
      unsubdivideOristudioBpLayoutSheet: vi.fn().mockResolvedValue(true),
      rotateOristudioBpLayoutSheet: vi.fn().mockResolvedValue(true),
      flipOristudioBpLayoutSheet: vi.fn().mockResolvedValue(true),
      loadExampleProject: vi.fn().mockResolvedValue(true),
      openProject: vi.fn().mockResolvedValue(true),
      importAddCreasePattern: vi.fn().mockResolvedValue(true),
      saveProject: vi.fn().mockResolvedValue(true),
      saveProjectAs: vi.fn().mockResolvedValue(true),
      saveProjectCopy: vi.fn().mockResolvedValue(true),
      exportV5: vi.fn().mockResolvedValue(true),
      exportV4: vi.fn().mockResolvedValue(true),
      exportCp: vi.fn().mockResolvedValue(true),
      exportFold: vi.fn().mockResolvedValue(true),
      exportBps: vi.fn().mockResolvedValue(true),
      exportOri: vi.fn().mockResolvedValue(true),
      exportOrh: vi.fn().mockResolvedValue(true),
      exportSvg: vi.fn().mockResolvedValue(true),
      exportPng: vi.fn().mockResolvedValue(true),
      undo: vi.fn().mockResolvedValue(undefined),
      redo: vi.fn().mockResolvedValue(undefined),
      cutSelection: vi.fn().mockResolvedValue(undefined),
      copySelection: vi.fn(),
      pasteClipboard: vi.fn().mockResolvedValue(undefined),
      deleteSelection: vi.fn().mockResolvedValue(undefined),
      optimizeScale: vi.fn().mockResolvedValue(undefined),
      optimizeEdges: vi.fn().mockResolvedValue(undefined),
      optimizeStrain: vi.fn().mockResolvedValue(undefined),
      buildCreasePattern: vi.fn().mockResolvedValue(undefined),
      select: vi.fn(),
      selectAll: vi.fn(),
      selectNone: vi.fn(),
      selectMovableParts: vi.fn(),
      selectCorridorFacets: vi.fn(),
      makeSelectedNodeRoot: vi.fn().mockResolvedValue(undefined),
      splitSelectedEdge: vi.fn().mockResolvedValue(undefined),
      setSelectedEdgeLengths: vi.fn().mockResolvedValue(undefined),
      scaleSelectedEdgeLengths: vi.fn().mockResolvedValue(undefined),
      renormalizeToSelectedEdge: vi.fn().mockResolvedValue(undefined),
      renormalizeToUnitScale: vi.fn().mockResolvedValue(undefined),
      absorbSelectedNodes: vi.fn().mockResolvedValue(undefined),
      absorbRedundantNodes: vi.fn().mockResolvedValue(undefined),
      absorbSelectedEdges: vi.fn().mockResolvedValue(undefined),
      perturbSelectedNodes: vi.fn().mockResolvedValue(undefined),
      perturbAllNodes: vi.fn().mockResolvedValue(undefined),
      removeSelectionStrain: vi.fn().mockResolvedValue(undefined),
      removeAllStrain: vi.fn().mockResolvedValue(undefined),
      relieveSelectionStrain: vi.fn().mockResolvedValue(undefined),
      relieveAllStrain: vi.fn().mockResolvedValue(undefined),
      addLargestStubForSelectedNodes: vi.fn().mockResolvedValue(undefined),
      addLargestStubForSelectedPoly: vi.fn().mockResolvedValue(undefined),
      triangulateTree: vi.fn().mockResolvedValue(undefined),
      activeEditingContext:
        'treemaker-tree' as import('../workspaces/editingContext').EditingContext,
      // The BP document and selection are per-design now, so the stub carries a
      // design tab rather than flat fields.
      ...singleBoxPleatDesignTab(),
      deleteOristudioBpTreeNode: vi.fn().mockResolvedValue(true),
      deleteExploriNode: vi.fn().mockResolvedValue(true),
      oristudioCpDocument: null as OristudioCpDocumentState | null,
      oristudioCpSelection: {
        lines: [1, 2],
        vertices: [],
        points: [],
        circles: [],
        texts: [],
        faces: [],
      } as OristudioCpSelection,
      setOristudioCpSelection: vi.fn(),
      requestReferencesAnalysis: vi.fn(),
      clearOristudioCpSelection: vi.fn(),
      requestOristudioCpAction: vi.fn(),
      requestOristudioCpSurface: vi.fn(),
      executeOristudioCpCommand: vi.fn().mockResolvedValue(true),
      transformOristudioCpSelection: vi.fn().mockResolvedValue(true),
      diagram: null as DiagramDocument | null,
      diagramSelectedStepId: null as string | null,
      diagramSelectedStepIds: [] as readonly string[],
      diagramView: 'steps' as WorkspaceState['diagramView'],
      diagramDetail: null as 'pose' | 'annotate' | null,
      diagramSelectedAnnotationId: null as string | null,
      diagramSelectedAnnotationIds: [] as readonly string[],
      diagramAnnotateTool: null as WorkspaceState['diagramAnnotateTool'],
      diagramSelectedPathNode: null as WorkspaceState['diagramSelectedPathNode'],
      confirmDeleteDiagramSteps: vi.fn().mockResolvedValue(true),
      selectAllDiagramSteps: vi.fn(),
      selectAllDiagramAnnotations: vi.fn(),
      editDiagramAnnotations: vi.fn().mockReturnValue(true),
    },
    layout: {
      activatePanel: vi.fn(),
      resetLayout: vi.fn(),
    },
    fileService: createFileService('web'),
    showStartScreen: vi.fn().mockResolvedValue(true),
    showWorkspace: vi.fn(),
    quit: vi.fn(),
    about: vi.fn(),
    settings: vi.fn(),
    selectByIndex: vi.fn(),
    requestPositiveNumber: vi.fn().mockResolvedValue(0.5),
  };
}

// The `edit.delete` CP branch is gated on a non-null document, so circle-only
// cases still need one even though circles are read straight off the selection.
function cpDocumentWithCircles(circleCount: number): OristudioCpDocumentState {
  return {
    handle: 1,
    loadSerial: 1,
    geometry: null,
    source: { format: 'cp', filename: 'circles.cp', path: null },
    operationDescriptors: [],
    lastCommandResult: null,
    summary: {
      title: 'circles',
      line_segments: 0,
      circles: circleCount,
      points: 0,
      aux_line_segments: 0,
      texts: 0,
      can_save_as_cp: false,
      is_empty: false,
    },
    document: {
      title: 'circles',
      metadata: {},
      crease_pattern: {
        line_segments: [],
        circles: Array.from({ length: circleCount }, (_, index) => ({
          x: index,
          y: 0,
          r: 1,
          color: 'Cyan3' as const,
          customized: 0,
          customized_color: { red: 0, green: 0, blue: 0 },
        })),
        points: [],
        aux_line_segments: [],
        texts: [],
        grid: {
          interval_grid_size: 2,
          grid_size: 8,
          grid_xa: 1,
          grid_xb: 0,
          grid_xc: 1,
          grid_ya: 1,
          grid_yb: 0,
          grid_yc: 1,
          grid_angle: 90,
          base_state: 'WithinPaper',
          vertical_scale_position: 0,
          horizontal_scale_position: 0,
          draw_diagonal_gridlines: false,
        },
      },
    },
  };
}

describe('menu actions', () => {
  it('recognizes shared command ids', () => {
    expect(isMenuActionId('file.new')).toBe(true);
    expect(isMenuActionId('cp.build')).toBe(true);
    expect(isMenuActionId('cp.checkCamv')).toBe(true);
    expect(isMenuActionId('not.real')).toBe(false);
  });

  it('dispatches document and layout commands', async () => {
    const deps = createDeps();
    const handle = createMenuActionHandler(deps);

    await expect(handle('file.new')).resolves.toBe(true);
    await expect(handle('view.edit')).resolves.toBe(true);
    await expect(handle('view.simulate')).resolves.toBe(true);
    await expect(handle('view.creasePattern')).resolves.toBe(true);
    await expect(handle('view.simulator')).resolves.toBe(true);
    await expect(handle('view.references')).resolves.toBe(true);
    await expect(handle('view.fold')).resolves.toBe(true);
    await expect(handle('view.properties')).resolves.toBe(true);
    await expect(handle('file.settings')).resolves.toBe(true);
    await expect(handle('help.about')).resolves.toBe(true);
    await expect(handle('app.about')).resolves.toBe(true);
    await expect(handle('cp.build')).resolves.toBe(true);
    await expect(handle('optimize.edges')).resolves.toBe(true);

    expect(deps.showStartScreen).toHaveBeenCalledOnce();
    expect(deps.workspace.createNewProject).not.toHaveBeenCalled();
    expect(deps.layout.activatePanel).toHaveBeenCalledWith('crease-pattern');
    expect(deps.layout.activatePanel).toHaveBeenCalledWith('simulator');
    expect(deps.layout.activatePanel).toHaveBeenCalledWith('references');
    expect(deps.layout.activatePanel).toHaveBeenCalledWith('fold');
    expect(deps.layout.activatePanel).toHaveBeenCalledWith('cp-properties');
    expect(deps.layout.activatePanel).toHaveBeenCalledTimes(7);
    expect(deps.settings).toHaveBeenCalledOnce();
    expect(deps.about).toHaveBeenCalledTimes(2);
    expect(deps.workspace.buildCreasePattern).toHaveBeenCalledOnce();
    expect(deps.workspace.optimizeEdges).toHaveBeenCalledOnce();
  });

  it('dispatches the four BP sheet transforms, each with its own direction', async () => {
    const deps = createDeps();
    const handle = createMenuActionHandler(deps);

    await expect(handle('bp.layout.rotateRight')).resolves.toBe(true);
    await expect(handle('bp.layout.rotateLeft')).resolves.toBe(true);
    await expect(handle('bp.layout.flipHorizontal')).resolves.toBe(true);
    await expect(handle('bp.layout.flipVertical')).resolves.toBe(true);

    // Right is clockwise and horizontal is left-to-right, matching the engine's
    // `rotate_layout_sheet(clockwise)` / `flip_layout_sheet(horizontal)`. A pair
    // wired the same way round would pass a one-call assertion.
    expect(deps.workspace.rotateOristudioBpLayoutSheet.mock.calls).toEqual([[true], [false]]);
    expect(deps.workspace.flipOristudioBpLayoutSheet.mock.calls).toEqual([[true], [false]]);
  });

  it('dispatches data-driven Examples entries by id prefix', async () => {
    const deps = createDeps();
    const handle = createMenuActionHandler(deps);

    await expect(handle('file.openExample:triad')).resolves.toBe(true);

    expect(deps.workspace.loadExampleProject).toHaveBeenCalledWith('triad');
    expect(deps.workspace.loadExampleProject).toHaveBeenCalledTimes(1);
  });

  it('dispatches CP diagnostics and selected-line commands through the shared CP runtime', async () => {
    const deps = createDeps();
    const handle = createMenuActionHandler(deps);

    await expect(handle('cp.checkCamv')).resolves.toBe(true);
    await expect(handle('cp.check1')).resolves.toBe(true);
    await expect(handle('cp.fix2')).resolves.toBe(true);
    await expect(handle('cp.deleteSelectedLines')).resolves.toBe(true);
    await expect(handle('cp.changeCreaseType')).resolves.toBe(true);
    await expect(handle('cp.makeMountain')).resolves.toBe(true);
    await expect(handle('cp.makeAuxiliary')).resolves.toBe(true);
    await expect(handle('cp.toggleMountainValley')).resolves.toBe(true);
    await expect(handle('cp.fixInaccurate')).resolves.toBe(true);
    await expect(handle('cp.replaceLineType')).resolves.toBe(true);
    await expect(handle('cp.deleteLineType')).resolves.toBe(true);
    await expect(handle('cp.organizeCircles')).resolves.toBe(true);
    await expect(handle('cp.deleteExtraVertices')).resolves.toBe(true);
    await expect(handle('cp.deleteExtraVerticesIgnoreColor')).resolves.toBe(true);

    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('CheckCamv');
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('Check1');
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('Fix2');
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('LineSegmentDelete', {
      line_ids: [1, 2],
    });
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('ChangeCreaseType', {
      line_ids: [1, 2],
    });
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('CreaseMakeMountain', {
      line_ids: [1, 2],
    });
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('CreaseMakeAux', {
      line_ids: [1, 2],
    });
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('CreaseToggleMv', {
      line_ids: [1, 2],
    });
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('OrganizeCircles');
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('DeleteExtraVertices');
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith(
      'DeleteExtraVerticesIgnoreColor'
    );
    expect(deps.workspace.requestOristudioCpAction).toHaveBeenCalledWith('FixInaccurate');
    expect(deps.workspace.requestOristudioCpAction).toHaveBeenCalledWith('ReplaceLineTypeSelect');
    expect(deps.workspace.requestOristudioCpAction).toHaveBeenCalledWith('DeleteLineTypeSelect');
  });

  it('dispatches CP selection transform actions through the workspace transform command', async () => {
    const deps = createDeps();
    const handle = createMenuActionHandler(deps);

    await expect(handle('cp.transformFlipHorizontal')).resolves.toBe(true);
    await expect(handle('cp.transformFlipVertical')).resolves.toBe(true);
    await expect(handle('cp.transformRotateLeft')).resolves.toBe(true);
    await expect(handle('cp.transformRotateRight')).resolves.toBe(true);

    expect(deps.workspace.transformOristudioCpSelection).toHaveBeenNthCalledWith(1, {
      kind: 'flip-horizontal',
    });
    expect(deps.workspace.transformOristudioCpSelection).toHaveBeenNthCalledWith(2, {
      kind: 'flip-vertical',
    });
    expect(deps.workspace.transformOristudioCpSelection).toHaveBeenNthCalledWith(3, {
      kind: 'rotate',
      angleDegrees: 90,
    });
    expect(deps.workspace.transformOristudioCpSelection).toHaveBeenNthCalledWith(4, {
      kind: 'rotate',
      angleDegrees: -90,
    });
  });

  it('does not dispatch selected-line CP commands without selected CP lines', async () => {
    const deps = createDeps();
    deps.workspace.oristudioCpSelection = {
      lines: [],
      points: [],
      circles: [],
      texts: [],
      faces: [],
    };
    const handle = createMenuActionHandler(deps);

    await expect(handle('cp.deleteSelectedLines')).resolves.toBe(false);
    await expect(handle('cp.makeMountain')).resolves.toBe(false);
    await expect(handle('cp.fixInaccurate')).resolves.toBe(false);
    await expect(handle('cp.replaceLineType')).resolves.toBe(false);

    expect(deps.workspace.executeOristudioCpCommand).not.toHaveBeenCalled();
    expect(deps.workspace.requestOristudioCpAction).not.toHaveBeenCalled();
  });

  it('opens contextual CP action settings from the menu', async () => {
    const deps = createDeps();
    deps.workspace.oristudioCpSelection = {
      lines: [],
      points: [],
      circles: [1],
      texts: [],
      faces: [],
    };
    const handle = createMenuActionHandler(deps);

    await expect(handle('cp.changeCircleColor')).resolves.toBe(true);

    expect(deps.workspace.requestOristudioCpAction).toHaveBeenCalledWith('CircleChangeColor');
    expect(deps.workspace.executeOristudioCpCommand).not.toHaveBeenCalled();
  });

  it('ends open canvas sessions before an undo or redo runs', async () => {
    // A text box mid-edit commits and a drag mid-gesture aborts *before* the
    // history step, whichever surface the undo came from — this arm is the one
    // every path reaches.
    const deps = createDeps();
    const handle = createMenuActionHandler(deps);
    const reasons: string[] = [];
    const unregister = registerCanvasSessionEnder((reason) => {
      reasons.push(`${reason}:${deps.workspace.undo.mock.calls.length}`);
    });
    try {
      await expect(handle('edit.undo')).resolves.toBe(true);
      await expect(handle('edit.redo')).resolves.toBe(true);
    } finally {
      unregister();
    }
    // Ended before the undo ran (no undo call yet), and again before the redo.
    expect(reasons).toEqual(['history:0', 'history:1']);
  });

  it('lets a tool holding work of its own take Undo and Redo first, before any canvas session ends', async () => {
    // Fold's Collapse steps back through its clicks and lines: the document's
    // undo would change the step that work was done on, and drop it.
    const deps = createDeps();
    deps.workspace.activeEditingContext = 'fold';
    const handle = createMenuActionHandler(deps);
    const ran: string[] = [];
    let answer: 'run' | 'hold' | 'pass' = 'run';
    const ended: string[] = [];
    const unregisterEnder = registerCanvasSessionEnder((reason) => ended.push(reason));
    const unregister = registerToolHistory('fold', {
      answer: () => answer,
      run: (verb) => ran.push(verb),
    });
    try {
      await expect(handle('edit.undo')).resolves.toBe(true);
      await expect(handle('edit.redo')).resolves.toBe(true);
      expect(ran).toEqual(['undo', 'redo']);
      // Held: neither the tool's step nor the document's runs.
      answer = 'hold';
      await expect(handle('edit.undo')).resolves.toBe(true);
      expect(ran).toEqual(['undo', 'redo']);
      expect(deps.workspace.undo).not.toHaveBeenCalled();
      expect(deps.workspace.redo).not.toHaveBeenCalled();
      expect(ended).toEqual([]);
      // Once it passes, Undo is the document's, as it always was.
      answer = 'pass';
      await expect(handle('edit.undo')).resolves.toBe(true);
      expect(deps.workspace.undo).toHaveBeenCalledOnce();
      expect(ended).toEqual(['history']);
      // Another workspace's Undo never asks Fold's tool.
      answer = 'run';
      deps.workspace.activeEditingContext = 'diagram';
      await expect(handle('edit.undo')).resolves.toBe(true);
      expect(ran).toEqual(['undo', 'redo']);
      expect(deps.workspace.undo).toHaveBeenCalledTimes(2);
    } finally {
      unregister();
      unregisterEnder();
    }
  });

  it('dispatches edit commands through workspace actions', async () => {
    const deps = createDeps();
    const handle = createMenuActionHandler(deps);

    await expect(handle('edit.undo')).resolves.toBe(true);
    await expect(handle('edit.copy')).resolves.toBe(true);
    await expect(handle('edit.selectAll')).resolves.toBe(true);
    await expect(handle('edit.deselectAll')).resolves.toBe(true);
    await expect(handle('edit.selectByIndex')).resolves.toBe(true);
    await expect(handle('edit.selectMovableParts')).resolves.toBe(true);
    await expect(handle('edit.selectCorridorFacets')).resolves.toBe(true);
    await expect(handle('edit.makeRoot')).resolves.toBe(true);
    await expect(handle('edit.renormalizeToEdge')).resolves.toBe(true);
    await expect(handle('edit.absorbNodes')).resolves.toBe(true);
    await expect(handle('edit.perturbAllNodes')).resolves.toBe(true);
    await expect(handle('edit.relieveAllStrain')).resolves.toBe(true);
    await expect(handle('edit.triangulateTree')).resolves.toBe(true);

    expect(deps.workspace.undo).toHaveBeenCalledOnce();
    expect(deps.workspace.copySelection).toHaveBeenCalledOnce();
    expect(deps.workspace.selectAll).toHaveBeenCalledOnce();
    expect(deps.workspace.selectNone).toHaveBeenCalledOnce();
    expect(deps.selectByIndex).toHaveBeenCalledOnce();
    expect(deps.workspace.selectMovableParts).toHaveBeenCalledOnce();
    expect(deps.workspace.selectCorridorFacets).toHaveBeenCalledOnce();
    expect(deps.workspace.makeSelectedNodeRoot).toHaveBeenCalledOnce();
    expect(deps.workspace.renormalizeToSelectedEdge).toHaveBeenCalledOnce();
    expect(deps.workspace.absorbSelectedNodes).toHaveBeenCalledOnce();
    expect(deps.workspace.perturbAllNodes).toHaveBeenCalledOnce();
    expect(deps.workspace.relieveAllStrain).toHaveBeenCalledOnce();
    expect(deps.workspace.triangulateTree).toHaveBeenCalledOnce();
  });

  it('routes generic selection commands to editable CP state in CP mode', async () => {
    const deps = createDeps();
    deps.workspace.activeEditingContext = 'crease-pattern';
    deps.workspace.oristudioCpDocument = {
      handle: 1,
      loadSerial: 1,
      geometry: null,
      source: { format: 'cp', filename: 'lines.cp', path: null },
      operationDescriptors: [],
      lastCommandResult: null,
      summary: {
        title: 'lines',
        line_segments: 2,
        circles: 0,
        points: 0,
        aux_line_segments: 0,
        texts: 0,
        can_save_as_cp: true,
        is_empty: false,
      },
      document: {
        title: 'lines',
        metadata: {},
        crease_pattern: {
          line_segments: [
            {
              a: { x: 0, y: 0 },
              b: { x: 1, y: 0 },
              color: 'Red1',
              active: 'Inactive0',
              selected: 0,
              customized: 0,
              customized_color: { red: 0, green: 0, blue: 0 },
            },
            {
              a: { x: 0, y: 0 },
              b: { x: 0, y: 1 },
              color: 'Blue2',
              active: 'Inactive0',
              selected: 0,
              customized: 0,
              customized_color: { red: 0, green: 0, blue: 0 },
            },
          ],
          circles: [],
          points: [],
          aux_line_segments: [],
          texts: [],
          grid: {
            interval_grid_size: 2,
            grid_size: 8,
            grid_xa: 1,
            grid_xb: 0,
            grid_xc: 1,
            grid_ya: 1,
            grid_yb: 0,
            grid_yc: 1,
            grid_angle: 90,
            base_state: 'WithinPaper',
            vertical_scale_position: 0,
            horizontal_scale_position: 0,
            draw_diagonal_gridlines: false,
          },
        },
      },
    };
    const handle = createMenuActionHandler(deps);

    await expect(handle('edit.selectAll')).resolves.toBe(true);
    await expect(handle('edit.deselectAll')).resolves.toBe(true);
    await expect(handle('edit.delete')).resolves.toBe(true);

    expect(deps.workspace.setOristudioCpSelection).toHaveBeenCalledWith({
      lines: [1, 2],
      points: [],
      circles: [],
      texts: [],
      faces: [],
    });
    expect(deps.workspace.clearOristudioCpSelection).toHaveBeenCalledOnce();
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('LineSegmentDelete', {
      line_ids: [1, 2],
      circle_ids: [],
    });
    expect(deps.workspace.selectAll).not.toHaveBeenCalled();
    expect(deps.workspace.selectNone).not.toHaveBeenCalled();
    expect(deps.workspace.deleteSelection).not.toHaveBeenCalled();
  });

  it('routes Delete in the Diagram to the selected steps, and never to a tree or crease pattern', async () => {
    const deps = createDeps();
    deps.workspace.activeEditingContext = 'diagram';
    // Something deletable elsewhere, which Delete in the Diagram must not touch.
    deps.workspace.oristudioCpDocument = {} as OristudioCpDocumentState;
    const handle = createMenuActionHandler(deps);

    deps.workspace.diagramSelectedStepId = 'step-2';
    deps.workspace.diagramSelectedStepIds = ['step-2'];
    await expect(handle('edit.delete')).resolves.toBe(true);
    expect(deps.workspace.confirmDeleteDiagramSteps).toHaveBeenLastCalledWith(['step-2']);

    // Several selected: all of them, asked about together, never the primary alone.
    deps.workspace.diagramSelectedStepIds = ['step-1', 'step-2'];
    await expect(handle('edit.delete')).resolves.toBe(true);
    expect(deps.workspace.confirmDeleteDiagramSteps).toHaveBeenLastCalledWith(['step-1', 'step-2']);

    deps.workspace.diagramSelectedStepId = null;
    deps.workspace.diagramSelectedStepIds = [];
    await expect(handle('edit.delete')).resolves.toBe(false);
    expect(deps.workspace.confirmDeleteDiagramSteps).toHaveBeenCalledTimes(2);
    expect(deps.workspace.deleteSelection).not.toHaveBeenCalled();
    expect(deps.workspace.executeOristudioCpCommand).not.toHaveBeenCalled();
    expect(deps.workspace.deleteOristudioBpTreeNode).not.toHaveBeenCalled();
  });

  it('selects every step and turn in the Diagram’s Steps view, and nothing more in its Pages view or a step’s detail', async () => {
    const deps = createDeps();
    deps.workspace.activeEditingContext = 'diagram';
    const handle = createMenuActionHandler(deps);

    // An empty diagram has nothing to select.
    deps.workspace.diagram = createDiagram();
    await expect(handle('edit.selectAll')).resolves.toBe(true);
    expect(deps.workspace.selectAllDiagramSteps).not.toHaveBeenCalled();

    deps.workspace.diagram = { ...createDiagram(), steps: [createStep(() => 'step-1')] };
    await expect(handle('edit.selectAll')).resolves.toBe(true);
    expect(deps.workspace.selectAllDiagramSteps).toHaveBeenCalledOnce();

    deps.workspace.diagramView = 'pages';
    await expect(handle('edit.selectAll')).resolves.toBe(true);
    deps.workspace.diagramView = 'steps';
    deps.workspace.diagramDetail = 'annotate';
    await expect(handle('edit.selectAll')).resolves.toBe(true);
    expect(deps.workspace.selectAllDiagramSteps).toHaveBeenCalledOnce();
    // Never the tree's Select All, whose parts are not on screen.
    expect(deps.workspace.selectAll).not.toHaveBeenCalled();
  });

  it('routes Delete in Annotate to the selected annotation, never to its step', async () => {
    const deps = createDeps();
    deps.workspace.activeEditingContext = 'diagram';
    // A step with a picture to annotate.
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4" viewBox="0 0 4 4"/>';
    const { document } = insertPictureSteps(
      createDiagram(),
      [{ id: 'asset-1', kind: 'svg', svg, widthPx: 4, heightPx: 4, bytes: svg.length }],
      0,
      (prefix) => (prefix === 'step' ? 'step-2' : `${prefix}-1`)
    );
    const marks = ['annotation-a', 'annotation-b', 'annotation-c'].map((id) => ({
      id,
      kind: 'circle' as const,
      from: [0.5, 0.5] as [number, number],
      to: [0.5, 0.5] as [number, number],
    }));
    deps.workspace.diagram = {
      ...document,
      steps: [{ ...document.steps[0]!, annotations: marks }],
    };
    deps.workspace.diagramSelectedStepId = 'step-2';
    deps.workspace.diagramDetail = 'annotate';
    const handle = createMenuActionHandler(deps);

    deps.workspace.diagramSelectedAnnotationId = null;
    await expect(handle('edit.delete')).resolves.toBe(false);
    expect(deps.workspace.editDiagramAnnotations).not.toHaveBeenCalled();

    deps.workspace.diagramSelectedAnnotationId = 'annotation-b';
    await expect(handle('edit.delete')).resolves.toBe(true);
    const [stepId, , edit, options] = deps.workspace.editDiagramAnnotations.mock.calls[0]!;
    expect(stepId).toBe('step-2');
    expect(options).toEqual({ select: null });
    const kept = edit([{ id: 'annotation-a' }, { id: 'annotation-b' }]);
    expect(kept).toEqual([{ id: 'annotation-a' }]);
    expect(deps.workspace.confirmDeleteDiagramSteps).not.toHaveBeenCalled();

    // Several selected: all of them, as one edit.
    deps.workspace.diagramSelectedAnnotationIds = ['annotation-a', 'annotation-b'];
    await expect(handle('edit.delete')).resolves.toBe(true);
    const [, label, editSeveral] = deps.workspace.editDiagramAnnotations.mock.calls[1]!;
    expect(label).toBe('Delete annotations');
    expect(editSeveral(marks).map(({ id }: { id: string }) => id)).toEqual(['annotation-c']);

    // A step with nothing to annotate shows Pose, and Delete is the step's again.
    deps.workspace.diagram = {
      ...document,
      steps: [{ ...document.steps[0]!, source: null, picture: null }],
    };
    await expect(handle('edit.delete')).resolves.toBe(true);
    expect(deps.workspace.confirmDeleteDiagramSteps).toHaveBeenCalledWith(['step-2']);
  });

  it('routes Delete in Edit Path to the selected node, and with none to the arrow', async () => {
    const deps = createDeps();
    deps.workspace.activeEditingContext = 'diagram';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4" viewBox="0 0 4 4"/>';
    const { document } = insertPictureSteps(
      createDiagram(),
      [{ id: 'asset-1', kind: 'svg', svg, widthPx: 4, heightPx: 4, bytes: svg.length }],
      0,
      (prefix) => (prefix === 'step' ? 'step-2' : `${prefix}-1`)
    );
    const arrow = {
      id: 'arrow',
      kind: 'valley-arrow' as const,
      from: [0.1, 0.5] as [number, number],
      to: [0.7, 0.5] as [number, number],
      bend: 0.5,
    };
    deps.workspace.diagram = {
      ...document,
      steps: [{ ...document.steps[0]!, annotations: [arrow] }],
    };
    deps.workspace.diagramSelectedStepId = 'step-2';
    deps.workspace.diagramDetail = 'annotate';
    deps.workspace.diagramSelectedAnnotationId = 'arrow';
    deps.workspace.diagramAnnotateTool = 'edit-path';
    // The half circle shows three nodes; the middle one is selected.
    deps.workspace.diagramSelectedPathNode = { annotationId: 'arrow', node: 1, nodes: 3 };
    const handle = createMenuActionHandler(deps);

    await expect(handle('edit.delete')).resolves.toBe(true);
    const [stepId, label, edit, options] = deps.workspace.editDiagramAnnotations.mock.calls[0]!;
    expect([stepId, label, options]).toEqual(['step-2', 'Delete node', { selectPathNode: 0 }]);
    const [shaped] = edit([arrow]);
    expect(shaped.path.map((node: { at: number[] }) => node.at)).toEqual([arrow.from, arrow.to]);

    // A selection taken against another count of nodes is none: the arrow goes, as with Select.
    deps.workspace.diagramSelectedPathNode = { annotationId: 'arrow', node: 1, nodes: 4 };
    await handle('edit.delete');
    const [, deleteLabel, deleteArrow, deleteOptions] =
      deps.workspace.editDiagramAnnotations.mock.calls[1]!;
    expect([deleteLabel, deleteOptions]).toEqual(['Delete annotation', { select: null }]);
    expect(deleteArrow([arrow])).toEqual([]);
    expect(deps.workspace.confirmDeleteDiagramSteps).not.toHaveBeenCalled();
  });

  it('routes Delete to selected editable CP points', async () => {
    const deps = createDeps();
    deps.workspace.activeEditingContext = 'crease-pattern';
    deps.workspace.oristudioCpSelection = {
      lines: [],
      points: [1],
      circles: [],
      texts: [],
      faces: [],
    };
    deps.workspace.oristudioCpDocument = {
      handle: 1,
      loadSerial: 1,
      geometry: null,
      source: { format: 'cp', filename: 'points.cp', path: null },
      operationDescriptors: [],
      lastCommandResult: null,
      summary: {
        title: 'points',
        line_segments: 2,
        circles: 0,
        points: 1,
        aux_line_segments: 0,
        texts: 0,
        can_save_as_cp: true,
        is_empty: false,
      },
      document: {
        title: 'points',
        metadata: {},
        crease_pattern: {
          line_segments: [
            {
              a: { x: 0, y: 0 },
              b: { x: 1, y: 0 },
              color: 'Red1',
              active: 'Inactive0',
              selected: 0,
              customized: 0,
              customized_color: { red: 0, green: 0, blue: 0 },
            },
            {
              a: { x: 1, y: 0 },
              b: { x: 2, y: 0 },
              color: 'Red1',
              active: 'Inactive0',
              selected: 0,
              customized: 0,
              customized_color: { red: 0, green: 0, blue: 0 },
            },
          ],
          circles: [],
          points: [{ x: 2, y: 2 }],
          aux_line_segments: [],
          texts: [],
          grid: {
            interval_grid_size: 2,
            grid_size: 8,
            grid_xa: 1,
            grid_xb: 0,
            grid_xc: 1,
            grid_ya: 1,
            grid_yb: 0,
            grid_yc: 1,
            grid_angle: 90,
            base_state: 'WithinPaper',
            vertical_scale_position: 0,
            horizontal_scale_position: 0,
            draw_diagonal_gridlines: false,
          },
        },
      },
    };
    const handle = createMenuActionHandler(deps);

    await expect(handle('edit.delete')).resolves.toBe(true);

    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledTimes(1);
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('DeletePoint', {
      points: [{ x: 2, y: 2 }],
      selection_distance: 1,
    });
  });

  it('routes Delete to selected CP circles', async () => {
    const deps = createDeps();
    deps.workspace.activeEditingContext = 'crease-pattern';
    deps.workspace.oristudioCpSelection = {
      lines: [],
      points: [],
      circles: [2],
      texts: [],
      faces: [],
    };
    deps.workspace.oristudioCpDocument = cpDocumentWithCircles(3);
    const handle = createMenuActionHandler(deps);

    await expect(handle('edit.delete')).resolves.toBe(true);

    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('LineSegmentDelete', {
      line_ids: [],
      circle_ids: [2],
    });
  });

  it('deletes selected CP lines and circles in one command', async () => {
    const deps = createDeps();
    deps.workspace.activeEditingContext = 'crease-pattern';
    deps.workspace.oristudioCpSelection = {
      lines: [1],
      points: [],
      circles: [3],
      texts: [],
      faces: [],
    };
    deps.workspace.oristudioCpDocument = cpDocumentWithCircles(3);
    const handle = createMenuActionHandler(deps);

    await expect(handle('edit.delete')).resolves.toBe(true);

    // One command, so a mixed selection produces a single history entry.
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledTimes(1);
    expect(deps.workspace.executeOristudioCpCommand).toHaveBeenCalledWith('LineSegmentDelete', {
      line_ids: [1],
      circle_ids: [3],
    });
  });

  it('does not dispatch Delete for an empty CP selection', async () => {
    const deps = createDeps();
    deps.workspace.activeEditingContext = 'crease-pattern';
    deps.workspace.oristudioCpDocument = cpDocumentWithCircles(1);
    deps.workspace.oristudioCpSelection = {
      lines: [],
      points: [],
      circles: [],
      texts: [],
      faces: [],
    };
    const handle = createMenuActionHandler(deps);

    await expect(handle('edit.delete')).resolves.toBe(false);

    expect(deps.workspace.executeOristudioCpCommand).not.toHaveBeenCalled();
  });

  // The other half of the Delete chain. The viewport declines the chord and it
  // arrives here, so this is where "Delete removes the selected BP node" is
  // actually decided -- for both BP panes, since either can hold the selection.
  describe('Delete in the Box Pleating editor', () => {
    /** The box-pleat kind's `deletableTarget` reads only the tree's root and its edges. */
    function bpDocument() {
      return {
        snapshot: { tree: { rootVertexId: 0, edges: [{ id: 1, vertices: [0, 1] }] } },
      } as unknown as OristudioBpDocumentState;
    }

    for (const context of ['bp-tree', 'bp-packing'] as const) {
      it(`deletes the selected vertex from the ${context} pane`, async () => {
        const deps = createDeps();
        deps.workspace.activeEditingContext = context;
        Object.assign(
          deps.workspace,
          singleBoxPleatDesignTab({
            document: bpDocument(),
            selection: { kind: 'bp-vertex', id: 1 },
          })
        );

        await expect(createMenuActionHandler(deps)('edit.delete')).resolves.toBe(true);

        expect(deps.workspace.deleteOristudioBpTreeNode).toHaveBeenCalledWith(1);
      });
    }

    it('deletes the child endpoint of a selected edge', async () => {
      const deps = createDeps();
      deps.workspace.activeEditingContext = 'bp-tree';
      Object.assign(
        deps.workspace,
        singleBoxPleatDesignTab({ document: bpDocument(), selection: { kind: 'bp-edge', id: 1 } })
      );

      await expect(createMenuActionHandler(deps)('edit.delete')).resolves.toBe(true);

      expect(deps.workspace.deleteOristudioBpTreeNode).toHaveBeenCalledWith(1);
    });

    it('leaves the root alone', async () => {
      const deps = createDeps();
      deps.workspace.activeEditingContext = 'bp-tree';
      Object.assign(
        deps.workspace,
        singleBoxPleatDesignTab({ document: bpDocument(), selection: { kind: 'bp-vertex', id: 0 } })
      );

      await expect(createMenuActionHandler(deps)('edit.delete')).resolves.toBe(false);

      expect(deps.workspace.deleteOristudioBpTreeNode).not.toHaveBeenCalled();
    });
  });

  it('requests in-app numeric values for parameterized edit commands', async () => {
    const deps = createDeps();
    deps.requestPositiveNumber
      .mockResolvedValueOnce(0.25)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1.5);
    const handle = createMenuActionHandler(deps);

    await expect(handle('edit.splitEdge')).resolves.toBe(true);
    await expect(handle('edit.setEdgeLength')).resolves.toBe(true);
    await expect(handle('edit.scaleEdgeLengths')).resolves.toBe(true);

    expect(deps.requestPositiveNumber).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ title: 'Split Edge', initialValue: '0.5' })
    );
    expect(deps.workspace.splitSelectedEdge).toHaveBeenCalledWith(0.25);
    expect(deps.workspace.setSelectedEdgeLengths).toHaveBeenCalledWith(2);
    expect(deps.workspace.scaleSelectedEdgeLengths).toHaveBeenCalledWith(1.5);
  });

  it('cancels parameterized edit commands when the in-app number modal is dismissed', async () => {
    const deps = createDeps();
    deps.requestPositiveNumber.mockResolvedValueOnce(null);

    await expect(createMenuActionHandler(deps)('edit.splitEdge')).resolves.toBe(false);

    expect(deps.workspace.splitSelectedEdge).not.toHaveBeenCalled();
  });

  it('routes file commands through the selected file service', async () => {
    const deps = createDeps();

    await expect(createMenuActionHandler(deps)('file.saveAs')).resolves.toBe(true);
    expect(deps.workspace.saveProjectAs).toHaveBeenCalledWith(deps.fileService);

    await expect(createMenuActionHandler(deps)('file.saveCopy')).resolves.toBe(true);
    expect(deps.workspace.saveProjectCopy).toHaveBeenCalledWith(deps.fileService);
    expect(deps.workspace.saveProjectAs).toHaveBeenCalledOnce();

    await expect(createMenuActionHandler(deps)('file.importAdd')).resolves.toBe(true);
    expect(deps.workspace.importAddCreasePattern).toHaveBeenCalledWith(deps.fileService);

    await expect(createMenuActionHandler(deps)('file.exportFold')).resolves.toBe(true);
    await expect(createMenuActionHandler(deps)('file.exportOri')).resolves.toBe(true);
    await expect(createMenuActionHandler(deps)('file.exportOrh')).resolves.toBe(true);
    await expect(createMenuActionHandler(deps)('file.exportV5')).resolves.toBe(true);
    await expect(createMenuActionHandler(deps)('file.exportCp')).resolves.toBe(true);
    expect(deps.workspace.exportFold).toHaveBeenCalledWith(deps.fileService);
    expect(deps.workspace.exportOri).toHaveBeenCalledWith(deps.fileService);
    expect(deps.workspace.exportOrh).toHaveBeenCalledWith(deps.fileService);
    expect(deps.workspace.exportV5).toHaveBeenCalledWith(deps.fileService);
    expect(deps.workspace.exportCp).toHaveBeenCalledWith(deps.fileService);
  });

  it('opens the CP image detector from the File menu', async () => {
    const deps = createDeps();
    const listener = vi.fn();
    window.addEventListener('ori-studio:detect-cp-image', listener);
    try {
      await expect(createMenuActionHandler(deps)('file.detectCpImage')).resolves.toBe(true);
      expect(listener).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener('ori-studio:detect-cp-image', listener);
    }
  });

  it('opens the Diagram’s export window from the File menu, a video and a web page on their own tabs, to give focus back where it was', async () => {
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    const { diagramLoadId: loadId } = useWorkspaceStore.getState();
    const handle = createMenuActionHandler(createDeps());
    try {
      await expect(handle('file.exportDiagram')).resolves.toBe(true);
      const { request } = useDiagramExportUiStore.getState();
      expect(request).toMatchObject({ loadId, tab: 'pdf' });
      expect(request!.returnFocus).toBe(button);
      // On the desktop its menu bar is live over the window, which turns to the tab asked for.
      await expect(handle('file.exportDiagramVideo')).resolves.toBe(true);
      expect(useDiagramExportUiStore.getState().request).toMatchObject({
        id: request!.id,
        tab: 'video',
      });
      await expect(handle('file.exportDiagramWebPage')).resolves.toBe(true);
      expect(useDiagramExportUiStore.getState().request).toMatchObject({
        id: request!.id,
        tab: 'web-page',
      });
    } finally {
      useDiagramExportUiStore.setState(useDiagramExportUiStore.getInitialState(), true);
      button.remove();
    }
  });

  it('prints the diagram from the File menu: its pages, through the print dialog', async () => {
    printMocks.printDiagram.mockClear();
    expect(isMenuActionId('file.printDiagram')).toBe(true);
    await expect(createMenuActionHandler(createDeps())('file.printDiagram')).resolves.toBe(true);
    expect(printMocks.printDiagram).toHaveBeenCalledOnce();
    // Nothing to print: the capability holds it back before it is asked.
    printMocks.printDiagram.mockClear();
    const disabled = {
      enabled: false,
      visible: true,
      label: 'Print Diagram...',
      reason: 'Add a step to the diagram to print it',
    };
    const deps = {
      ...createDeps(),
      capabilities: () =>
        ({ 'file.printDiagram': disabled }) as unknown as ReturnType<
          typeof getWorkspaceCapabilities
        >,
    };
    await expect(createMenuActionHandler(deps)('file.printDiagram')).resolves.toBe(false);
    expect(printMocks.printDiagram).not.toHaveBeenCalled();
  });

  it('does not dispatch disabled capabilities', async () => {
    const deps = {
      ...createDeps(),
      capabilities: () =>
        getWorkspaceCapabilities({
          activeEditingContext: 'crease-pattern',
          engineReady: true,
          status: 'crease_pattern_ready',
          edgeCount: 0,
          creaseCount: 4,
          facetCount: 1,
          hasEditableCreasePattern: false,
          hasImportedCreasePattern: true,
          hasBoxPleatDocument: false,
          boxPleatTreeEdgeCount: 0,
          boxPleatBusy: false,
          boxPleatCanSubdivide: true,
          boxPleatCanUnsubdivide: false,
          hasSimulationModel: true,
          oristudioCpSelectedLineCount: 0,
          oristudioCpSelectedPointCount: 0,
          oristudioCpSelectedCircleCount: 0,
          hasDeletableDesignSelection: false,
          canSaveDesign: true,
          hasProjectDocument: false,
          diagramStepCount: 0,
          hasDeletableDiagramSelection: false,
          diagramDeleteTarget: 'step',
          canCopyDiagramAnnotation: false,
          canPasteDiagramAnnotations: false,
          historyPastCount: 0,
          historyFutureCount: 0,
          clipboard: null,
          selection: { kind: 'tree' },
        }),
    };

    await expect(createMenuActionHandler(deps)('cp.build')).resolves.toBe(false);

    expect(deps.workspace.buildCreasePattern).not.toHaveBeenCalled();
  });

  it('returns false for unknown ids', async () => {
    await expect(createMenuActionHandler(createDeps())('unknown')).resolves.toBe(false);
  });
});

/**
 * File › Open and ⌘O from the start screen loaded the file into the store and
 * left the start screen on screen — no error, no toast, nothing in the console.
 * Every other opener navigates once the load succeeds, and the store→URL sync
 * that would have covered for this one deliberately bows out while off a
 * workspace path. So the handler has to say where it landed.
 *
 * Tested here rather than through App.tsx because App-level wiring is otherwise
 * unwatched: the same bug can be reintroduced by deleting one line, and the whole
 * keyboard suite stays green.
 */
describe('menu actions that leave the start screen', () => {
  beforeEach(() => {
    routingMocks.navigateTo.mockClear();
    routingMocks.currentPath.mockReturnValue('/welcome');
    useLayoutStore.setState({ activeWorkspace: 'edit' });
  });

  it('shows the workspace a successful open landed on', async () => {
    const deps = createDeps();

    await expect(createMenuActionHandler(deps)('file.open')).resolves.toBe(true);

    expect(deps.workspace.openProject).toHaveBeenCalledWith(deps.fileService);
    expect(deps.showWorkspace).toHaveBeenCalledOnce();
  });

  it('stays put when the open was cancelled or refused', async () => {
    const deps = createDeps();
    deps.workspace.openProject.mockResolvedValue(false);

    await expect(createMenuActionHandler(deps)('file.open')).resolves.toBe(false);

    expect(deps.showWorkspace).not.toHaveBeenCalled();
  });

  it('shows the workspace an example landed on, and not one that never loaded', async () => {
    const deps = createDeps();
    const handle = createMenuActionHandler(deps);

    await expect(handle('file.openExample:triad')).resolves.toBe(true);
    expect(deps.showWorkspace).toHaveBeenCalledOnce();

    // A declined discard prompt, an unknown id, or a failed parse: the store
    // establishes nothing, so the start screen is still the honest place to be.
    deps.workspace.loadExampleProject.mockResolvedValue(false);
    await expect(handle('file.openExample:triad')).resolves.toBe(false);
    expect(deps.showWorkspace).toHaveBeenCalledOnce();
  });

  it('follows a View entry, which picks a workspace without opening anything', async () => {
    const deps = createDeps();
    const handle = createMenuActionHandler(deps);

    await expect(handle('view.edit')).resolves.toBe(true);
    await expect(handle('view.design')).resolves.toBe(true);
    await expect(handle('view.conditions')).resolves.toBe(true);

    expect(deps.layout.activatePanel.mock.calls).toEqual([
      ['crease-pattern'],
      ['design'],
      ['conditions'],
    ]);
    expect(deps.showWorkspace).toHaveBeenCalledTimes(3);

    // Reset Layout rearranges the workspace you are already in.
    await expect(handle('view.resetLayout')).resolves.toBe(true);
    expect(deps.showWorkspace).toHaveBeenCalledTimes(3);
  });

  it('navigates by default, so there is no wiring line to forget', async () => {
    // `handleMenuAction` passes no `showWorkspace`; production runs this path.
    const { showWorkspace: _showWorkspace, ...deps } = createDeps();

    await expect(createMenuActionHandler(deps)('file.open')).resolves.toBe(true);

    expect(routingMocks.navigateTo).toHaveBeenCalledWith('/edit');
  });

  it('leaves the URL alone on a workspace path, where the sync owns it', async () => {
    routingMocks.currentPath.mockReturnValue('/edit');
    const { showWorkspace: _showWorkspace, ...deps } = createDeps();

    await expect(createMenuActionHandler(deps)('file.open')).resolves.toBe(true);

    // The subscription already navigates on the workspace change, and its
    // navigate is async — a second one here would push a duplicate history entry.
    expect(routingMocks.navigateTo).not.toHaveBeenCalled();
  });
});

/**
 * Through `handleMenuAction` and the real stores, because that is the path the
 * native Edit ▸ Undo takes: no key event, so nothing upstream of the chokepoint
 * stops it while a dialog is up.
 */
describe('the menus behind a modal dialog', () => {
  const state = () => useWorkspaceStore.getState();
  const stepCount = () => state().diagram?.steps.length ?? 0;
  const counted = (commandId: string) =>
    analyticsMocks.trackCountedUse.mock.calls.some(
      ([event, properties]) => event === 'command invoked' && properties?.command_id === commandId
    );
  let dialog: HTMLElement | null = null;

  /** What every modal the app marks a barrier renders (`useModalDialog`). */
  function openModal() {
    dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('data-shortcut-barrier', '');
    document.body.append(dialog);
  }

  function closeModal() {
    dialog?.remove();
    dialog = null;
  }

  beforeEach(() => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    useLayoutStore.setState(useLayoutStore.getInitialState(), true);
    useHelpStore.setState(useHelpStore.getInitialState(), true);
    routingMocks.navigateTo.mockClear();
    routingMocks.currentPath.mockReturnValue('/welcome');
    // The Diagram on screen with two steps added, so its own history has two
    // entries to undo — and nothing in it needs the engine.
    useLayoutStore.getState().activateWorkspace('diagram');
    state().addDiagramStep();
    state().addDiagramStep();
    expect(state().activeEditingContext).toBe('diagram');
    expect(stepCount()).toBe(2);
    analyticsMocks.trackCountedUse.mockClear();
  });

  afterEach(() => {
    closeModal();
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    useLayoutStore.setState(useLayoutStore.getInitialState(), true);
    useHelpStore.setState(useHelpStore.getInitialState(), true);
  });

  it('holds Undo back, leaves the document as it was, and counts nothing', async () => {
    const past = state().diagramHistory.past.length;
    openModal();

    await expect(handleMenuAction('edit.undo')).resolves.toBe(false);

    expect(stepCount()).toBe(2);
    expect(state().diagramHistory.past).toHaveLength(past);
    expect(counted('edit.undo')).toBe(false);
  });

  it('holds Redo back too', async () => {
    await expect(handleMenuAction('edit.undo')).resolves.toBe(true);
    expect(stepCount()).toBe(1);
    const future = state().diagramHistory.future.length;
    analyticsMocks.trackCountedUse.mockClear();
    openModal();

    await expect(handleMenuAction('edit.redo')).resolves.toBe(false);

    expect(stepCount()).toBe(1);
    expect(state().diagramHistory.future).toHaveLength(future);
    expect(counted('edit.redo')).toBe(false);
  });

  it('undoes and redoes as before once the dialog closes', async () => {
    openModal();
    await handleMenuAction('edit.undo');
    closeModal();

    await expect(handleMenuAction('edit.undo')).resolves.toBe(true);
    expect(stepCount()).toBe(1);
    expect(counted('edit.undo')).toBe(true);

    await expect(handleMenuAction('edit.redo')).resolves.toBe(true);
    expect(stepCount()).toBe(2);
    expect(counted('edit.redo')).toBe(true);
  });

  it('keeps the workspace behind it where it is', async () => {
    openModal();

    await expect(handleMenuAction('view.edit')).resolves.toBe(false);
    await expect(handleMenuAction('cp.analyzeReferences')).resolves.toBe(false);

    expect(useLayoutStore.getState().activeWorkspace).toBe('diagram');
    expect(state().activeEditingContext).toBe('diagram');
    expect(routingMocks.navigateTo).not.toHaveBeenCalled();
    expect(counted('view.edit')).toBe(false);
  });

  it('switches workspace as before with no dialog open', async () => {
    await expect(handleMenuAction('view.edit')).resolves.toBe(true);

    expect(useLayoutStore.getState().activeWorkspace).toBe('edit');
    expect(routingMocks.navigateTo).toHaveBeenCalledWith('/edit');
    expect(counted('view.edit')).toBe(true);
  });

  it('still opens what is meant to go over a dialog', async () => {
    openModal();

    await expect(handleMenuAction('help.about')).resolves.toBe(true);

    expect(useHelpStore.getState().activeModal).toBe('about');
    expect(counted('help.about')).toBe(true);
  });

  /**
   * The native File menu, which put another document under any open dialog —
   * one Layer order's Apply then wrote an old figure's order into.
   */
  describe('File ▸ New, Open, Import (Add) and the examples', () => {
    // What each one reaches when it runs: the store's opener, or (New) the start screen.
    const openers = () => ({
      openProject: vi.fn().mockResolvedValue(true),
      importAddCreasePattern: vi.fn().mockResolvedValue(true),
      loadExampleProject: vi.fn().mockResolvedValue(true),
    });
    let opened: ReturnType<typeof openers>;
    const cases = [
      {
        id: 'file.new',
        commandId: 'file.new',
        ran: () => routingMocks.navigateTo.mock.calls.some(([path]) => path === '/welcome'),
      },
      {
        id: 'file.open',
        commandId: 'file.open',
        ran: () => opened.openProject.mock.calls.length > 0,
      },
      {
        id: 'file.importAdd',
        commandId: 'file.importAdd',
        ran: () => opened.importAddCreasePattern.mock.calls.length > 0,
      },
      // Counted by its prefix: the id carries the example.
      {
        id: 'file.openExample:triad',
        commandId: 'file.openExample',
        ran: () => opened.loadExampleProject.mock.calls.length > 0,
      },
    ];

    beforeEach(() => {
      opened = openers();
      // The engine up, and a crease pattern to import beside: each one enabled when nothing holds it.
      useWorkspaceStore.setState({
        ...opened,
        status: 'ready',
        oristudioCpDocument: cpDocumentWithCircles(0),
      });
    });

    it.each(cases)(
      'holds $id back, opens nothing, and counts nothing',
      async ({ id, commandId, ran }) => {
        openModal();

        await expect(handleMenuAction(id)).resolves.toBe(false);

        expect(ran()).toBe(false);
        expect(routingMocks.navigateTo).not.toHaveBeenCalled();
        expect(stepCount()).toBe(2);
        expect(counted(commandId)).toBe(false);
      }
    );

    it.each(cases)('runs $id as before with no dialog open', async ({ id, commandId, ran }) => {
      await expect(handleMenuAction(id)).resolves.toBe(true);

      expect(ran()).toBe(true);
      expect(counted(commandId)).toBe(true);
    });

    it.each(cases)('runs $id again once the dialog closes', async ({ id, ran }) => {
      openModal();
      await handleMenuAction(id);
      closeModal();

      await expect(handleMenuAction(id)).resolves.toBe(true);
      expect(ran()).toBe(true);
    });
  });

  /** The File menu's imports: each loads another file into the document under the dialog. */
  describe('File ▸ Import Diagram Steps and Detect CP from Image', () => {
    const DETECT_REQUEST = 'ori-studio:detect-cp-image';
    let detectRequests = 0;
    const countDetectRequest = () => {
      detectRequests += 1;
    };
    const openImport = vi.fn<(...args: unknown[]) => void>();
    const cases = [
      { id: 'file.importDiagramSteps', ran: () => openImport.mock.calls.length > 0 },
      { id: 'file.detectCpImage', ran: () => detectRequests > 0 },
    ];

    beforeEach(async () => {
      detectRequests = 0;
      window.addEventListener(DETECT_REQUEST, countDetectRequest);
      openImport.mockClear();
      const { useImportDialogStore } = await import('../diagram/import/importDialogStore');
      useImportDialogStore.setState({ open: openImport });
      // The engine up, so Detect CP from Image is enabled when nothing holds it.
      useWorkspaceStore.setState({ status: 'ready' });
    });

    afterEach(async () => {
      window.removeEventListener(DETECT_REQUEST, countDetectRequest);
      const { useImportDialogStore } = await import('../diagram/import/importDialogStore');
      useImportDialogStore.setState(useImportDialogStore.getInitialState(), true);
    });

    it.each(cases)('holds $id back, loads nothing, and counts nothing', async ({ id, ran }) => {
      openModal();

      await expect(handleMenuAction(id)).resolves.toBe(false);

      expect(ran()).toBe(false);
      expect(stepCount()).toBe(2);
      expect(counted(id)).toBe(false);
    });

    it.each(cases)('runs $id as before with no dialog open', async ({ id, ran }) => {
      await expect(handleMenuAction(id)).resolves.toBe(true);

      expect(ran()).toBe(true);
      expect(counted(id)).toBe(true);
    });
  });

  /** The Edit menu's clipboard, Delete and selection verbs, over a design with a node selected and one copied. */
  describe('Edit ▸ Cut, Copy, Paste, Delete and the selection verbs', () => {
    const verbs = () => ({
      cutSelection: vi.fn().mockResolvedValue(undefined),
      copySelection: vi.fn(),
      pasteClipboard: vi.fn().mockResolvedValue(undefined),
      deleteSelection: vi.fn().mockResolvedValue(undefined),
      selectAll: vi.fn(),
      selectNone: vi.fn(),
    });
    let ran: ReturnType<typeof verbs>;
    const cases = [
      { id: 'edit.cut', ran: () => ran.cutSelection.mock.calls.length > 0 },
      { id: 'edit.copy', ran: () => ran.copySelection.mock.calls.length > 0 },
      { id: 'edit.paste', ran: () => ran.pasteClipboard.mock.calls.length > 0 },
      { id: 'edit.delete', ran: () => ran.deleteSelection.mock.calls.length > 0 },
      { id: 'edit.selectAll', ran: () => ran.selectAll.mock.calls.length > 0 },
      { id: 'edit.deselectAll', ran: () => ran.selectNone.mock.calls.length > 0 },
      { id: 'edit.selectByIndex', ran: () => useSelectionUiStore.getState().isSelectByIndexOpen },
    ];

    beforeEach(() => {
      ran = verbs();
      useSelectionUiStore.setState(useSelectionUiStore.getInitialState(), true);
      useLayoutStore.getState().activateWorkspace('design');
      useWorkspaceStore.setState({
        ...ran,
        ...singleTreemakerDesignTab({ selection: { kind: 'node', id: 1 } }),
        activeEditingContext: 'treemaker-tree',
        status: 'ready',
        clipboard: { kind: 'tree', nodes: [], edges: [] },
      });
    });

    afterEach(() => {
      useSelectionUiStore.setState(useSelectionUiStore.getInitialState(), true);
    });

    it.each(cases)(
      'holds $id back, leaves the design alone, and counts nothing',
      async ({ id, ran }) => {
        openModal();

        await expect(handleMenuAction(id)).resolves.toBe(false);

        expect(ran()).toBe(false);
        expect(counted(id)).toBe(false);
      }
    );

    it.each(cases)('runs $id as before with no dialog open', async ({ id, ran }) => {
      await expect(handleMenuAction(id)).resolves.toBe(true);

      expect(ran()).toBe(true);
      expect(counted(id)).toBe(true);
    });

    it.each(cases)('runs $id behind a sheet, which is no barrier', async ({ id, ran }) => {
      openModal();
      dialog?.removeAttribute('data-shortcut-barrier');

      await expect(handleMenuAction(id)).resolves.toBe(true);
      expect(ran()).toBe(true);
    });
  });

  it('is not held back by a dialog that is not a barrier', async () => {
    // A sheet or drawer is `aria-modal` too, but wants the workspace's keys.
    openModal();
    dialog?.removeAttribute('data-shortcut-barrier');

    await expect(handleMenuAction('edit.undo')).resolves.toBe(true);
    expect(stepCount()).toBe(1);
  });

  /**
   * A dialog that keeps a history of its own (`registerModalHistory`): the
   * native Edit ▸ Undo and the keys inside it act on that history, not on the
   * Diagram behind.
   */
  describe('with a history of its own', () => {
    const unregisters: Array<() => void> = [];

    function keepHistory(root: HTMLElement | null, steps: { past: number; future: number }) {
      if (!root) throw new Error('no dialog open');
      const history = {
        undo: vi.fn(() => {
          steps.past -= 1;
          steps.future += 1;
        }),
        redo: vi.fn(() => {
          steps.future -= 1;
          steps.past += 1;
        }),
        canUndo: () => steps.past > 0,
        canRedo: () => steps.future > 0,
      };
      unregisters.push(registerModalHistory(root, history));
      return history;
    }

    afterEach(() => {
      while (unregisters.length) unregisters.pop()?.();
    });

    it('undoes and redoes in the dialog, leaves the document alone, and counts each', async () => {
      const past = state().diagramHistory.past.length;
      openModal();
      const history = keepHistory(dialog, { past: 1, future: 0 });

      await expect(handleMenuAction('edit.undo')).resolves.toBe(true);
      expect(history.undo).toHaveBeenCalledOnce();
      expect(counted('edit.undo')).toBe(true);
      await expect(handleMenuAction('edit.redo')).resolves.toBe(true);
      expect(history.redo).toHaveBeenCalledOnce();
      expect(counted('edit.redo')).toBe(true);

      expect(stepCount()).toBe(2);
      expect(state().diagramHistory.past).toHaveLength(past);
      expect(state().diagramHistory.future).toHaveLength(0);
    });

    it('refuses a step its history does not have, and counts nothing', async () => {
      openModal();
      const history = keepHistory(dialog, { past: 0, future: 0 });

      await expect(handleMenuAction('edit.undo')).resolves.toBe(false);
      await expect(handleMenuAction('edit.redo')).resolves.toBe(false);

      expect(history.undo).not.toHaveBeenCalled();
      expect(history.redo).not.toHaveBeenCalled();
      expect(stepCount()).toBe(2);
      expect(counted('edit.undo')).toBe(false);
      expect(counted('edit.redo')).toBe(false);
    });

    it('still holds the workspace switches back', async () => {
      openModal();
      keepHistory(dialog, { past: 1, future: 1 });

      await expect(handleMenuAction('view.edit')).resolves.toBe(false);

      expect(useLayoutStore.getState().activeWorkspace).toBe('diagram');
      expect(routingMocks.navigateTo).not.toHaveBeenCalled();
      expect(counted('view.edit')).toBe(false);
    });

    it('goes only to the dialog on top, and refuses again once unregistered', async () => {
      openModal();
      const history = keepHistory(dialog, { past: 2, future: 0 });
      // Settings over it, say, which keeps no history.
      const over = document.createElement('div');
      over.setAttribute('role', 'dialog');
      over.setAttribute('aria-modal', 'true');
      over.setAttribute('data-shortcut-barrier', '');
      document.body.append(over);

      await expect(handleMenuAction('edit.undo')).resolves.toBe(false);
      expect(history.undo).not.toHaveBeenCalled();
      over.remove();
      await expect(handleMenuAction('edit.undo')).resolves.toBe(true);
      expect(history.undo).toHaveBeenCalledOnce();

      unregisters.pop()?.();
      await expect(handleMenuAction('edit.undo')).resolves.toBe(false);
      expect(history.undo).toHaveBeenCalledOnce();
      expect(stepCount()).toBe(2);
    });

    it('takes the same route from ⌘Z and ⇧⌘Z pressed inside the dialog', async () => {
      openModal();
      const history = keepHistory(dialog, { past: 1, future: 0 });
      const surface = dialog?.appendChild(document.createElement('div'));
      if (!surface) throw new Error('no dialog open');
      const actions = {
        getActiveEditingContext: () => state().activeEditingContext,
        getSelection: () => ({ kind: 'tree' }) as const,
        handleMenuAction,
        selectNone: vi.fn(),
      };
      const press = (init: KeyboardEventInit) => {
        const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
        Object.defineProperty(event, 'target', { value: surface });
        return handleAppKeyDown(event, actions);
      };

      expect(press({ key: 'z', metaKey: true })).toBe(true);
      await vi.waitFor(() => expect(history.undo).toHaveBeenCalledOnce());
      expect(press({ key: 'Z', metaKey: true, shiftKey: true })).toBe(true);
      await vi.waitFor(() => expect(history.redo).toHaveBeenCalledOnce());

      expect(stepCount()).toBe(2);
      expect(counted('edit.undo')).toBe(true);
      expect(counted('edit.redo')).toBe(true);
    });
  });

  /** A dialog that edits a crease pattern (`registerModalShortcuts`): the menu bar's commands are its own. */
  describe('that answers the menus itself', () => {
    const DIALOG_COMMANDS = [
      'edit.copy',
      'edit.paste',
      'edit.delete',
      'edit.selectAll',
      'cp.makeMountain',
    ] as const;
    const unregisters: Array<() => void> = [];
    let behind: Record<string, ReturnType<typeof vi.fn>>;

    /** A dialog whose commands are the ones above, each answering `ran`. */
    function openEditor(ran = true) {
      openModal();
      if (!dialog) throw new Error('no dialog open');
      const command = vi.fn((id: MenuActionId) =>
        (DIALOG_COMMANDS as readonly string[]).includes(id) ? Promise.resolve(ran) : null
      );
      unregisters.push(registerModalShortcuts(dialog, modalShortcuts({ command })));
      return { root: dialog, command };
    }

    beforeEach(() => {
      behind = Object.fromEntries(
        [
          'copySelection',
          'pasteClipboard',
          'deleteSelection',
          'selectAll',
          'executeOristudioCpCommand',
          'openProject',
          'loadExampleProject',
        ].map((name) => [name, vi.fn().mockResolvedValue(true)])
      );
      useWorkspaceStore.setState(behind);
    });

    afterEach(() => {
      while (unregisters.length) unregisters.pop()?.();
      const reached = Object.entries(behind).filter(([, verb]) => verb.mock.calls.length > 0);
      expect(reached.map(([name]) => name)).toEqual([]);
      expect(stepCount()).toBe(2);
    });

    it.each(DIALOG_COMMANDS)('sends it %s, whatever the workspace behind allows', async (id) => {
      const { command } = openEditor();

      await expect(handleMenuAction(id)).resolves.toBe(true);

      expect(command.mock.calls).toEqual([[id]]);
      expect(counted(id)).toBe(true);
    });

    it.each(DIALOG_COMMANDS)('counts no %s it refuses, and takes it nowhere else', async (id) => {
      openEditor(false);

      await expect(handleMenuAction(id)).resolves.toBe(false);
      expect(counted(id)).toBe(false);
    });

    it.each([
      'file.open',
      'file.openExample:crane',
      'view.edit',
      'cp.build',
      'edit.selectByIndex',
      'fold.valley',
      'optimize.scale',
    ])('refuses %s, which is neither its own nor the app’s', async (id) => {
      openEditor();

      await expect(handleMenuAction(id)).resolves.toBe(false);

      expect(counted(id.split(':')[0]!)).toBe(false);
      expect(routingMocks.navigateTo).not.toHaveBeenCalled();
    });

    it('leaves the app its own: Save, Save a Copy, Print, Settings, About and an export', async () => {
      const saveProject = vi.fn().mockResolvedValue(true);
      const saveProjectCopy = vi.fn().mockResolvedValue(true);
      useWorkspaceStore.setState({ saveProject, saveProjectCopy, status: 'ready' });
      openEditor();

      for (const id of [
        'file.save',
        'file.saveCopy',
        'file.printDiagram',
        'file.settings',
        'help.about',
      ]) {
        await expect(handleMenuAction(id), id).resolves.toBe(true);
        expect(counted(id), id).toBe(true);
      }
      expect(saveProject).toHaveBeenCalledOnce();
      expect(saveProjectCopy).toHaveBeenCalledOnce();
      expect(printMocks.printDiagram).toHaveBeenCalled();
      expect(useSettingsStore.getState().isSettingsOpen).toBe(true);
      expect(useHelpStore.getState().activeModal).toBe('about');
      await expect(handleMenuAction('file.exportDiagram')).resolves.toBe(true);
      useSettingsStore.getState().closeSettings();
      useDiagramExportUiStore.setState(useDiagramExportUiStore.getInitialState(), true);
    });

    it('takes Undo and Redo to its history, never to its commands', async () => {
      const { root, command } = openEditor();
      await expect(handleMenuAction('edit.undo')).resolves.toBe(false);
      const history = { undo: vi.fn(), redo: vi.fn(), canUndo: () => true, canRedo: () => false };
      unregisters.push(registerModalHistory(root, history));

      await expect(handleMenuAction('edit.undo')).resolves.toBe(true);
      await expect(handleMenuAction('edit.redo')).resolves.toBe(false);

      expect(history.undo).toHaveBeenCalledOnce();
      expect(counted('edit.undo')).toBe(true);
      expect(counted('edit.redo')).toBe(false);
      expect(command).not.toHaveBeenCalled();
    });

    it('is still asked with a sheet of its own open, and not with a dialog over it', async () => {
      const { root, command } = openEditor();
      const over = document.createElement('div');
      over.setAttribute('role', 'dialog');
      over.setAttribute('aria-modal', 'true');
      root.append(over);
      await expect(handleMenuAction('edit.delete')).resolves.toBe(true);
      command.mockClear();

      over.setAttribute('data-shortcut-barrier', '');
      document.body.append(over);
      for (const id of DIALOG_COMMANDS) {
        await expect(handleMenuAction(id), id).resolves.toBe(false);
      }
      over.remove();
      expect(command).not.toHaveBeenCalled();
    });

    it('runs and counts none of its rows with a dialog over it, only the app’s own', async () => {
      const { command } = openEditor();
      const settings = document.createElement('div');
      settings.setAttribute('role', 'dialog');
      settings.setAttribute('aria-modal', 'true');
      settings.setAttribute('data-shortcut-barrier', '');
      document.body.append(settings);
      unregisters.push(() => settings.remove());

      // The Mac's menu bar still shows its Make Mountain, enabled.
      for (const id of ['cp.makeMountain', 'edit.delete', 'view.edit']) {
        await expect(handleMenuAction(id), id).resolves.toBe(false);
        expect(counted(id), id).toBe(false);
      }
      expect(routingMocks.navigateTo).not.toHaveBeenCalled();
      expect(command).not.toHaveBeenCalled();
      // The app's own still run, and Undo is the dialog's over it.
      await expect(handleMenuAction('help.about')).resolves.toBe(true);
      const history = { undo: vi.fn(), redo: vi.fn(), canUndo: () => true, canRedo: () => false };
      unregisters.push(registerModalHistory(settings, history));
      await expect(handleMenuAction('edit.undo')).resolves.toBe(true);
      expect(history.undo).toHaveBeenCalledOnce();
    });
  });
});

/**
 * Through `handleMenuAction` and the real stores, because Cmd+A and Edit ›
 * Select All reach the Diagram only past the capability gate, which a handler
 * built without one never asks.
 */
describe('Select All in the Diagram', () => {
  const state = () => useWorkspaceStore.getState();
  const PLAIN = { toggle: false, range: false } as const;

  beforeEach(() => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    useLayoutStore.setState(useLayoutStore.getInitialState(), true);
    useLayoutStore.getState().activateWorkspace('diagram');
  });

  afterEach(() => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    useLayoutStore.setState(useLayoutStore.getInitialState(), true);
  });

  it('selects every step and turn in the Steps view, and is held back where it would select nothing', async () => {
    // Nothing to select yet: disabled, and it says what is missing.
    expect(selectWorkspaceCapabilities(state())['edit.selectAll']).toMatchObject({
      visible: true,
      enabled: false,
      reason: 'Add a step to the diagram first',
    });
    await expect(handleMenuAction('edit.selectAll')).resolves.toBe(false);

    const first = state().addDiagramStep()!;
    const turn = state().insertDiagramTurn({ kind: 'turn-over', axis: 'vertical' })!;
    const last = state().addDiagramStep()!;
    state().pressDiagramStep(first, PLAIN);
    expect(selectWorkspaceCapabilities(state())['edit.selectAll']).toMatchObject({
      visible: true,
      enabled: true,
    });

    await expect(handleMenuAction('edit.selectAll')).resolves.toBe(true);
    expect(state().diagramSelectedStepIds).toEqual([first, turn, last]);

    // The Pages view shows one step, and selects no more.
    state().pressDiagramStep(first, PLAIN);
    state().setDiagramView('pages');
    expect(selectWorkspaceCapabilities(state())['edit.selectAll']).toMatchObject({
      enabled: false,
      reason: 'Select All works in the Steps view and in Annotate',
    });
    await expect(handleMenuAction('edit.selectAll')).resolves.toBe(false);
    expect(state().diagramSelectedStepIds).toEqual([first]);
  });

  it('selects every mark on the step in Annotate, and says to draw first where there is none', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3" viewBox="0 0 4 3"/>';
    state().addDiagramPictures([
      { id: 'asset-1', kind: 'svg', svg, widthPx: 4, heightPx: 3, bytes: svg.length },
    ]);
    const stepId = state().diagramSelectedStepId!;
    state().openDiagramStep(stepId, 'annotate');
    expect(selectWorkspaceCapabilities(state())['edit.selectAll']).toMatchObject({
      enabled: false,
      reason: 'Draw on this step first',
    });
    await expect(handleMenuAction('edit.selectAll')).resolves.toBe(false);

    const mark = (id: string, x: number) =>
      ({ id, kind: 'star', from: [x, 0.3], to: [x, 0.3] }) as const;
    state().editDiagramAnnotations(stepId, 'Add', () => [mark('a', 0.2), mark('b', 0.6)] as never);
    expect(selectWorkspaceCapabilities(state())['edit.selectAll']).toMatchObject({
      enabled: true,
      reason: 'Select every annotation on this step',
    });
    await expect(handleMenuAction('edit.selectAll')).resolves.toBe(true);
    expect(state().diagramSelectedAnnotationIds).toEqual(['a', 'b']);
    // The steps' own selection is untouched, and Annotate still open.
    expect(state().diagramSelectedStepIds).toEqual([stepId]);
    expect(state().diagramDetail).toBe('annotate');
    // Pose has no marks to select.
    state().openDiagramStep(stepId, 'pose');
    expect(selectWorkspaceCapabilities(state())['edit.selectAll'].enabled).toBe(false);
  });
});
