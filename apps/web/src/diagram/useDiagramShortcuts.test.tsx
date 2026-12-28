import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramShortcutId, ViewportShortcutId } from '../keyboard/shortcuts';
import { useWorkspaceStore } from '../store/workspaceStore';
import { EDIT_PATH } from './annotate/annotateTools';
import { ARROW_BEND } from './annotate/annotationModel';
import { createDiagram, type KnownDiagramAnnotation } from './document/diagramDocument';
import { cpStep, stepsIn } from './document/diagramSteps.fixtures';
import { registerDiagramGestureCancel, useDiagramShortcuts } from './useDiagramShortcuts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const runtime = vi.hoisted(() => ({
  diagram: null as ((id: DiagramShortcutId) => boolean) | null,
  viewport: null as ((id: ViewportShortcutId) => boolean) | null,
  armed: null as (() => boolean) | null,
}));
vi.mock('../keyboard/shortcutRuntime', () => ({
  registerConditionalScopeExecutor: (
    _target: 'diagram',
    executor: (id: DiagramShortcutId) => boolean
  ) => {
    runtime.diagram = executor;
    return () => {
      runtime.diagram = null;
    };
  },
  registerViewportShortcutExecutor: (
    _surface: 'diagram',
    executor: (id: ViewportShortcutId) => boolean
  ) => {
    runtime.viewport = executor;
    return () => {
      runtime.viewport = null;
    };
  },
  registerArmedMode: (armed: () => boolean) => {
    runtime.armed = armed;
    return () => {
      runtime.armed = null;
    };
  },
  setActiveShortcutViewportSurface: () => {},
  releaseShortcutViewportSurface: () => {},
}));

const analytics = vi.hoisted(() => ({ trackDiagramStepsReordered: vi.fn() }));
vi.mock('../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../analytics')>()),
  ...analytics,
}));

const state = () => useWorkspaceStore.getState();
const order = () => state().diagram!.steps.map((entry) => entry.id);
const OVER = { kind: 'turn-over', axis: 'vertical' } as const;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

/** The step menu the keys open: none, unless a test opens one. */
const menu = { open: (_stepId: string): boolean => false };

function Keys() {
  useDiagramShortcuts({ openStepMenu: (stepId) => menu.open(stepId) });
  return null;
}

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<Keys />));
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  menu.open = () => false;
});

describe('moving a step with Alt+arrows past a turn (D22)', () => {
  it('in Pose, moves the step one step on or back, over the turn between', () => {
    const first = state().addDiagramStep()!;
    const turn = state().insertDiagramTurn(OVER)!;
    const second = state().addDiagramStep()!;
    expect(order()).toEqual([first, turn, second]);
    state().openDiagramStep(first, 'pose');
    expect(runtime.diagram!('diagram.moveStepLater')).toBe(true);
    // Step 1 is step 2 now; the turn stays before the step it came before.
    expect(order()).toEqual([turn, second, first]);
    expect(runtime.diagram!('diagram.moveStepEarlier')).toBe(true);
    expect(order()).toEqual([turn, first, second]);
  });

  it('in Pose, keeps a leading turn first', () => {
    const turn = state().insertDiagramTurn(OVER)!;
    const first = state().addDiagramStep()!;
    const second = state().addDiagramStep()!;
    expect(order()).toEqual([turn, first, second]);
    state().openDiagramStep(second, 'pose');
    runtime.diagram!('diagram.moveStepEarlier');
    expect(order()).toEqual([turn, second, first]);
  });

  it('in the grid, moves the selected entry among all of them, turns included', () => {
    const first = state().addDiagramStep()!;
    const turn = state().insertDiagramTurn(OVER)!;
    const second = state().addDiagramStep()!;
    state().selectDiagramStep(first);
    runtime.diagram!('diagram.moveStepLater');
    expect(order()).toEqual([turn, first, second]);
  });
});

describe('the keys with several entries selected (diagram-batch-step-actions)', () => {
  /** `first turn second third`, the first two selected, the turn the primary. */
  function twoSelected() {
    const first = state().addDiagramStep()!;
    const turn = state().insertDiagramTurn(OVER)!;
    const second = state().addDiagramStep()!;
    const third = state().addDiagramStep()!;
    state().pressDiagramStep(first, { toggle: false, range: false });
    state().pressDiagramStep(turn, { toggle: false, range: true });
    expect(state().diagramSelectedStepIds).toEqual([first, turn]);
    expect(state().diagramSelectedStepId).toBe(turn);
    analytics.trackDiagramStepsReordered.mockClear();
    return [first, turn, second, third];
  }

  it('moves them all with Alt+arrows, still selected, counted as the keys', () => {
    const [first, turn, second, third] = twoSelected();
    expect(runtime.diagram!('diagram.moveStepLater')).toBe(true);
    expect(order()).toEqual([second, first, turn, third]);
    expect(state().diagramSelectedStepIds).toEqual([first, turn]);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenCalledWith('keys', 2, false);
    expect(runtime.diagram!('diagram.moveStepEarlier')).toBe(true);
    // At the start: claimed, and nothing moves.
    expect(runtime.diagram!('diagram.moveStepEarlier')).toBe(true);
    expect(order()).toEqual([first, turn, second, third]);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenCalledTimes(2);
  });

  it('grows and shrinks them by one with Shift+arrows, in the Steps view alone', () => {
    const [first, turn, second] = twoSelected();
    expect(runtime.diagram!('diagram.extendSelectionLater')).toBe(true);
    expect(state().diagramSelectedStepIds).toEqual([first, turn, second]);
    expect(runtime.diagram!('diagram.extendSelectionEarlier')).toBe(true);
    expect(state().diagramSelectedStepIds).toEqual([first, turn]);
    state().setDiagramView('pages');
    expect(runtime.diagram!('diagram.extendSelectionLater')).toBe(false);
  });

  it('clears them all with Escape', () => {
    twoSelected();
    expect(runtime.viewport!('viewport.cancel')).toBe(true);
    expect(state().diagramSelectedStepIds).toEqual([]);
    expect(state().diagramSelectedStepId).toBeNull();
  });

  it('opens their menu at the primary with the menu key, keeping them all', () => {
    const [first, turn] = twoSelected();
    expect(runtime.viewport!('viewport.contextMenu')).toBe(false);
    const opened: string[] = [];
    menu.open = (stepId) => {
      opened.push(stepId);
      return true;
    };
    expect(runtime.viewport!('viewport.contextMenu')).toBe(true);
    expect(opened).toEqual([turn]);
    expect(state().diagramSelectedStepIds).toEqual([first, turn]);
  });
});

describe('a step moved by the keys alone', () => {
  it('is counted as moved by the keys, once it moved', () => {
    const first = state().addDiagramStep()!;
    const second = state().addDiagramStep()!;
    state().selectDiagramStep(first);
    analytics.trackDiagramStepsReordered.mockClear();
    runtime.diagram!('diagram.moveStepLater');
    expect(order()).toEqual([second, first]);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenCalledWith('keys', 1, false);
    // Already last: nothing moved, nothing counted.
    runtime.diagram!('diagram.moveStepLater');
    expect(analytics.trackDiagramStepsReordered).toHaveBeenCalledOnce();
  });
});

describe('the anchor’s pick mode and the touch View sheet’s Escape (review of 16g)', () => {
  it('claims Escape while a pick is armed in the Diagram, and not once another workspace has the keys', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"/>';
    state().addDiagramPictures([
      { id: 'asset-1', kind: 'svg', svg, widthPx: 400, heightPx: 300, bytes: svg.length },
    ]);
    const stepId = state().diagramSelectedStepId!;
    useWorkspaceStore.setState({ activePanelId: 'diagram' });
    state().openDiagramStep(stepId, 'annotate');
    state().editDiagramAnnotations(stepId, 'Enlarge area', () => [
      { id: 'area', kind: 'zoom', from: [0.5, 0.4], to: [0.5, 0.4], radius: 0.2 },
    ]);
    state().selectDiagramAnnotation('area');
    expect(runtime.armed!()).toBe(false);
    state().setDiagramAnchorPick({ stepId, target: 'area' });
    expect(runtime.armed!()).toBe(true);
    // The Diagram tab stays mounted out of sight, its pick armed: the crease pattern's sheet must still close on Escape.
    useWorkspaceStore.setState({ activePanelId: 'crease-pattern' });
    expect(state().activeEditingContext).toBe('crease-pattern');
    expect(runtime.armed!()).toBe(false);
  });
});

describe('Escape over a drag a Pose view holds (pose-floor-rotation, L10)', () => {
  it('drops the drag and keeps the detail open, and leaves the detail on the next press', () => {
    const stepId = state().addDiagramStep()!;
    state().openDiagramStep(stepId, 'pose');
    // A drag in hand in Pose (the Spread view's reveal), registered as that view registers it.
    let inHand = true;
    const cancel = vi.fn(() => {
      const had = inHand;
      inHand = false;
      return had;
    });
    const release = registerDiagramGestureCancel(cancel);
    try {
      expect(runtime.viewport!('viewport.cancel')).toBe(true);
      expect(cancel).toHaveBeenCalledOnce();
      expect(state().diagramDetail).toBe('pose');
      // Nothing in hand now: the next Escape leaves the detail, as ever.
      expect(runtime.viewport!('viewport.cancel')).toBe(true);
      expect(state().diagramDetail).toBeNull();
      expect(state().diagramSelectedStepId).toBe(stepId);
    } finally {
      release();
    }
  });

  it('drops a ring in hand, then puts Turn Model down, then leaves the detail', () => {
    const step = cpStep('step-3d', {
      mode: 'folded-3d',
      camera: { yaw: 0.5, pitch: -0.4, zoom: 1 },
      side: 'front',
    });
    useWorkspaceStore.setState({
      diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps: [step] },
    });
    state().openDiagramStep(step.id, 'pose');
    state().setDiagramPoseTurnModel(true);
    // A ring in hand, its cancel registered as the 3D view registers it while Turn Model is on.
    let inHand = true;
    const release = registerDiagramGestureCancel(() => {
      const had = inHand;
      inHand = false;
      return had;
    });
    try {
      expect(runtime.viewport!('viewport.cancel')).toBe(true);
      expect(inHand).toBe(false);
      expect(state().diagramPoseTurnModel).toBe(true);
      // Nothing in hand: Turn Model goes down, and the detail stays.
      expect(runtime.viewport!('viewport.cancel')).toBe(true);
      expect(state().diagramPoseTurnModel).toBe(false);
      expect(state().diagramDetail).toBe('pose');
      expect(runtime.viewport!('viewport.cancel')).toBe(true);
      expect(state().diagramDetail).toBeNull();
    } finally {
      release();
    }
  });

  it('leaves Turn Model alone in Annotate, whose rungs Escape walks instead', () => {
    const step = cpStep('step-3d', {
      mode: 'folded-3d',
      camera: { yaw: 0.5, pitch: -0.4, zoom: 1 },
      side: 'front',
    });
    useWorkspaceStore.setState({
      diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps: [step] },
    });
    state().openDiagramStep(step.id, 'annotate');
    state().setDiagramPoseTurnModel(true);
    expect(runtime.viewport!('viewport.cancel')).toBe(true);
    expect(state().diagramDetail).toBeNull();
    expect(state().diagramPoseTurnModel).toBe(true);
  });

  it('leaves Turn Model alone where its rings are not up: a flat step, or a read-only diagram', () => {
    const flat = cpStep('step-flat', {
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 0,
      foldCase: 1,
    });
    const spatial = cpStep('step-3d', {
      mode: 'folded-3d',
      camera: { yaw: 0.5, pitch: -0.4, zoom: 1 },
      side: 'front',
    });
    useWorkspaceStore.setState({
      diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps: [flat, spatial] },
    });
    state().openDiagramStep(flat.id, 'pose');
    state().setDiagramPoseTurnModel(true);
    expect(runtime.viewport!('viewport.cancel')).toBe(true);
    expect(state().diagramDetail).toBeNull();
    expect(state().diagramPoseTurnModel).toBe(true);
    state().openDiagramStep(spatial.id, 'pose');
    state().setDiagramPoseTurnModel(true);
    useWorkspaceStore.setState({ diagramReadOnly: true });
    expect(runtime.viewport!('viewport.cancel')).toBe(true);
    expect(state().diagramDetail).toBeNull();
    expect(state().diagramPoseTurnModel).toBe(true);
  });
});

describe('Edit Path’s arrow keys (decision 6)', () => {
  /** Two steps, the first with a picture, open in Annotate on a default valley arrow in Edit Path. */
  function shaping() {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"/>';
    state().addDiagramPictures([
      { id: 'asset-1', kind: 'svg', svg, widthPx: 400, heightPx: 300, bytes: svg.length },
    ]);
    const stepId = state().diagramSelectedStepId!;
    state().addDiagramStep();
    state().openDiagramStep(stepId, 'annotate');
    state().editDiagramAnnotations(stepId, 'Add annotation', () => [
      { id: 'v', kind: 'valley-arrow', from: [0.2, 0.5], to: [0.6, 0.5], bend: ARROW_BEND },
    ]);
    state().selectDiagramAnnotation('v');
    state().setDiagramAnnotateTool(EDIT_PATH);
    return stepId;
  }
  const arrow = () => stepsIn(state().diagram!)[0]!.annotations[0] as KnownDiagramAnnotation;

  it('nudge the selected node, one undo step a press, and leave the step where it is', () => {
    const stepId = shaping();
    state().selectDiagramPathNode(1);
    const past = state().diagramHistory.past.length;
    expect(runtime.diagram!('diagram.nudgeNodeRight')).toBe(true);
    expect(runtime.diagram!('diagram.nudgeNodeDownLarge')).toBe(true);
    expect(arrow().path![1]!.at[0]).toBeCloseTo(0.601, 12);
    expect(arrow().path![1]!.at[1]).toBeCloseTo(0.51, 12);
    expect(state().diagramHistory.past).toHaveLength(past + 2);
    expect(state().diagramSelectedStepId).toBe(stepId);
    // The node stays selected through its own nudges: the arc became a path of as many nodes.
    expect(state().diagramSelectedPathNode).toMatchObject({ node: 1, nodes: 2 });
    expect(runtime.diagram!('diagram.nudgeNodeLeft')).toBe(true);
  });

  it('decline with no node selected, so the same arrows walk the steps', () => {
    const stepId = shaping();
    expect(runtime.diagram!('diagram.nudgeNodeRight')).toBe(false);
    expect(arrow().path).toBeUndefined();
    expect(runtime.diagram!('diagram.nextStep')).toBe(true);
    expect(state().diagramSelectedStepId).not.toBe(stepId);
  });

  it('decline while a control that uses the arrows has focus', () => {
    shaping();
    state().selectDiagramPathNode(0);
    const tabs = document.createElement('div');
    tabs.setAttribute('role', 'tablist');
    const tab = document.createElement('button');
    tabs.append(tab);
    document.body.append(tabs);
    tab.focus();
    expect(runtime.diagram!('diagram.nudgeNodeRight')).toBe(false);
    tabs.remove();
    expect(runtime.diagram!('diagram.nudgeNodeRight')).toBe(true);
  });
});

describe('F, Flip Arc (review)', () => {
  /** A step open in Annotate on one white arrow, selected. */
  function selected(path: KnownDiagramAnnotation['path']) {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"/>';
    state().addDiagramPictures([
      { id: 'asset-1', kind: 'svg', svg, widthPx: 400, heightPx: 300, bytes: svg.length },
    ]);
    const stepId = state().diagramSelectedStepId!;
    state().openDiagramStep(stepId, 'annotate');
    state().editDiagramAnnotations(stepId, 'Add annotation', () => [
      {
        id: 'w',
        kind: 'white-arrow',
        from: [0.2, 0.5],
        to: [0.6, 0.5],
        path,
        width: 'regular',
        tail: 'pointed',
      },
    ]);
    state().selectDiagramAnnotation('w');
    return stepId;
  }
  const arrow = () => stepsIn(state().diagram!)[0]!.annotations[0] as KnownDiagramAnnotation;

  it('is no key of a straight white arrow’s, which a flip mirrors onto itself, and flips a bent one', () => {
    const stepId = selected([{ at: [0.2, 0.5] }, { at: [0.6, 0.5] }]);
    const past = state().diagramHistory.past.length;
    expect(runtime.diagram!('diagram.flipArc')).toBe(false);
    expect(state().diagramHistory.past).toHaveLength(past);
    state().editDiagramAnnotations(stepId, 'Shape', () => [
      { ...arrow(), path: [{ at: [0.2, 0.5], out: [0.3, 0.3] }, { at: [0.6, 0.5] }] },
    ]);
    state().selectDiagramAnnotation('w');
    expect(runtime.diagram!('diagram.flipArc')).toBe(true);
    expect(arrow().path![0]!.out![1]).toBeCloseTo(0.7, 12);
  });

  it('is Flip Horizontal on an eye: it looks the other way and stays as upright, and is no key of one looking straight down (Revision 3, R3-9b A)', () => {
    const stepId = selected(undefined);
    state().editDiagramAnnotations(stepId, 'Eye', () => [
      { id: 'w', kind: 'eye', from: [0.4, 0.5], to: [0.4, 0.5], angle: 30 },
    ]);
    state().selectDiagramAnnotation('w');
    expect(runtime.diagram!('diagram.flipArc')).toBe(true);
    // Down and to the left, not a half turn's up and to the left.
    expect(arrow().angle).toBe(150);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Flip horizontal');
    state().editDiagramAnnotations(stepId, 'Eye', () => [{ ...arrow(), angle: 90 }]);
    state().selectDiagramAnnotation('w');
    const past = state().diagramHistory.past.length;
    expect(runtime.diagram!('diagram.flipArc')).toBe(false);
    expect(state().diagramHistory.past).toHaveLength(past);
  });

  it('flips the arcs of every arrow selected together, as one undo step, and is no key where one selected has none', () => {
    const stepId = selected(undefined);
    const mark = (id: string, kind: 'valley-arrow' | 'mountain-arrow' | 'valley-line') =>
      ({ id, kind, from: [0.2, 0.5], to: [0.6, 0.5], bend: 0.2 }) as KnownDiagramAnnotation;
    state().editDiagramAnnotations(stepId, 'Add', () => [
      mark('v', 'valley-arrow'),
      mark('m', 'mountain-arrow'),
      { ...mark('l', 'valley-line'), bend: undefined },
    ]);
    const past = state().diagramHistory.past.length;
    state().selectDiagramAnnotations(['v', 'l']);
    expect(runtime.diagram!('diagram.flipArc')).toBe(false);
    state().selectDiagramAnnotations(['v', 'm']);
    expect(runtime.diagram!('diagram.flipArc')).toBe(true);
    const bends = (stepsIn(state().diagram!)[0]!.annotations as KnownDiagramAnnotation[]).map(
      ({ bend }) => bend
    );
    expect(bends).toEqual([-0.2, -0.2, undefined]);
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramSelectedAnnotationIds).toEqual(['v', 'm']);
  });
});
