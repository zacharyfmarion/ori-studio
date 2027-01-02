import { act, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PostHogClientLike } from '../../analytics/bootstrap';
import { AnalyticsRuntimeProvider } from '../../analytics/runtime';
import type { KnownCreases } from '../../diagram/capture/captureCreases';
import type { DiagramSimulatedPose } from '../../diagram/capture/useDiagramSimulatedPose';
import { poseTurnSource } from '../../diagram/capture/usePoseTurn';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_SIMULATED_VIEW,
  type DiagramCpScope,
} from '../../diagram/document/diagramDocument';
import type { DiagramSimulatedHand } from '../../diagram/capture/useDiagramSimulatedHand';
import type { SimulatorShortcutId } from '../../keyboard/shortcuts';
import type { SimulatorViewHandle } from '../../simulator/simulatorViewRegistry';
import type { SimulatorViewportHandle } from '../../simulator/SimulatorViewport';
import type { SimulatorToolWindowModel } from '../../simulator/tools/actions';
import type { SimulatorToolId } from '../../simulator/tools/types';
import { accessibleName, allByRole, byRole } from '../../test/roleQueries';
import { SIMULATED_FOLD_EDGE_ANGLE } from '../../diagram/pictures/diagramPaperStyle';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramPoseSimulatedView } from './DiagramPoseSimulatedView';

/**
 * Pose's Simulated view. With Turn Model on it lays the floor and the rings
 * round the model, and with it off nothing
 * (`implementation-plans/diagram-simulated-copy-view-and-turn-model.md`,
 * part B). A step whose saved shape this build cannot put back keeps its picture, with
 * Fold Again (`implementation-plans/diagram-outdated-simulated-shape.md`).
 * While it runs, the simulator's tools are on its canvas and its rail, their
 * window in the stage's corner, Simulate's rows on its right-click, and on a
 * phone the Tools pill in the step's toolbar
 * (`implementation-plans/diagram-pose-simulator-tools.md`). The simulator is
 * this file's.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const simulated = vi.hoisted(() => ({
  pose: null as DiagramSimulatedPose | null,
  /** What the view asked its simulator for. */
  options: null as Record<string, unknown> | null,
}));
vi.mock('../../diagram/capture/useDiagramSimulatedPose', () => ({
  useDiagramSimulatedPose: (options: Record<string, unknown>) => {
    simulated.options = options;
    return simulated.pose;
  },
}));
const layout = vi.hoisted(() => ({ phone: false }));
vi.mock('../../platform/phoneLayout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/phoneLayout')>()),
  useIsPhoneLayout: () => layout.phone,
}));
/** What the canvas was handed of the tools and of Turn Model. */
const canvas = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock('../../simulator/SimulatorViewport', () => ({
  SimulatorViewport: (props: {
    ariaLabel?: string;
    className?: string;
    title?: string;
    overlay?: ReactNode;
  }) => {
    canvas.props = props;
    return (
      <>
        <canvas aria-label={props.ariaLabel} title={props.title} className={props.className} />
        {props.overlay}
      </>
    );
  },
}));

const TOOL_INPUT = { mode: 'pin', enabled: true, onGesture: () => undefined };
const HIGHLIGHTS = { faces: [3] };
/** The simulator's shared verbs, as the hands hand them on. */
const VERBS = {
  selectTool: vi.fn(),
  clearPins: vi.fn(),
  setOption: vi.fn(),
  springBack: vi.fn(),
};

/** The Pin tool's window: something to say, so it takes the corner. */
const PIN_WINDOW: SimulatorToolWindowModel = {
  kind: 'pin',
  title: 'Pin',
  meta: '3 faces pinned',
  instructions: ['Drag a box or click a face to pin it.'],
  toggles: [],
  pins: null,
  pose: null,
  needsPins: null,
  notices: [],
};

/**
 * The tools on the canvas, `id` in hand: Pin's window while it is in hand,
 * none under Orbit, unless `window` says; the hands holding `pinned` faces
 * and `posed`, the menu's rows for them `menu`.
 */
function fakeHand(
  id: SimulatorToolId = 'orbit',
  enabled = true,
  {
    window = id === 'pin' ? PIN_WINDOW : null,
    pinned = 0,
    posed = false,
    menu = [],
  }: {
    window?: SimulatorToolWindowModel | null;
    pinned?: number;
    posed?: boolean;
    menu?: SimulatorShortcutId[];
  } = {}
): DiagramSimulatedHand {
  const button = (tool: SimulatorToolId, label: string) => ({
    id: tool,
    icon: tool,
    label,
    description: '',
    shortcut: `simulator.tool.${tool}`,
    active: tool === id,
    badge: false,
    select: () => undefined,
  });
  const buttons = [button('orbit', 'Orbit'), button('pin', 'Pin'), button('pull', 'Pull')];
  return {
    tools: {
      tool: { id },
      enabled,
      toolInput: TOOL_INPUT,
      highlights: HIGHLIGHTS,
      view: { activeToolId: id, pinnedCount: pinned, posed },
      verbs: VERBS,
    },
    actions: { rail: buttons, picker: buttons, window, menu },
    pulling: () => false,
  } as unknown as DiagramSimulatedHand;
}

/** Turn Model on the model, its rings `up` or not, with no frame drawn yet. */
function fakeTurn(up: boolean) {
  return {
    up,
    source: { ...poseTurnSource(), restart: vi.fn() },
    focus: { focus: () => null, subscribe: () => () => undefined, leave: () => undefined },
    gesture: up ? { down: () => false, move: () => false, end: () => false } : undefined,
  } satisfies DiagramSimulatedPose['turn'];
}

const PROPS: ComponentProps<typeof DiagramPoseSimulatedView> = {
  stepId: 'step-1',
  scope: {} as DiagramCpScope,
  known: {} as KnownCreases,
  render: { foldPercent: 100, view: DEFAULT_SIMULATED_VIEW },
  style: DEFAULT_DIAGRAM_STYLE,
  annotations: null,
  onSave: async () => null,
  wantsSave: () => false,
  fallback: <img src="fallback.svg" alt="" />,
  // The transport goes to the detail's Pose bar: here a toolbar of its own, marked as the detail
  // marks it, for the tool window to step over.
  toolbar: (transport) => (
    <div role="toolbar" aria-label="Pose" data-viewport-toolbar="">
      {transport}
    </div>
  ),
  // The detail's toolbar slot for a phone's Tools pill: none unless a test hands one.
  toolsSlot: null,
  // The detail's frame: `show` hands it the host, which holds the stage and the bar.
  windowContainer: null,
};

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  simulated.pose = {
    status: 'ready',
    error: null,
    viewportRef: { current: null },
    runtime: { gpuActive: true, setRenderSettings: () => undefined },
    pushCamera: () => undefined,
    view: DEFAULT_SIMULATED_VIEW,
    size: null,
    atStored: true,
    held: false,
    resume: () => undefined,
    foldAgain: () => undefined,
    playing: false,
    foldPercent: 100,
    togglePlay: () => undefined,
    step: () => undefined,
    scrub: () => undefined,
    rewind: () => undefined,
    runVerb: vi.fn(),
    hand: fakeHand(),
    turn: fakeTurn(false),
    floor: { shown: () => null, subscribe: () => () => undefined },
  };
  // jsdom draws no canvas: the rings' layers find no context, and draw nothing.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  layout.phone = false;
  canvas.props = null;
  localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  localStorage.clear();
});

function fakeClient() {
  return {
    init: vi.fn(),
    register: vi.fn(),
    opt_in_capturing: vi.fn(),
    opt_out_capturing: vi.fn(),
    identify: vi.fn(),
    capture: vi.fn(),
    reset: vi.fn(),
  } satisfies PostHogClientLike;
}

function shown(client: ReturnType<typeof fakeClient>): number {
  return client.capture.mock.calls.filter((call) => call[0] === 'diagram outdated shape shown')
    .length;
}

/** The view, its analytics going to `client`, and the bar's tooltips provided. */
function show(
  client: PostHogClientLike | null = null,
  props: Partial<ComponentProps<typeof DiagramPoseSimulatedView>> = {}
) {
  act(() =>
    root.render(
      <AnalyticsRuntimeProvider client={client}>
        <TooltipProvider>
          <DiagramPoseSimulatedView {...PROPS} windowContainer={host} {...props} />
        </TooltipProvider>
      </AnalyticsRuntimeProvider>
    )
  );
}

const stage = () => host.querySelector<HTMLElement>('[data-status]')!;
/** The stage's hint in its bottom-right corner, or null for none. */
const stageHint = () => host.querySelector('[data-stage-hint]')?.textContent ?? null;
/** The tool's window, portaled out of the view. */
const toolWindow = () =>
  document.querySelector<HTMLElement>('section[aria-label="Simulator tool options"]');
const menuRows = () =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((row) => row.textContent);

/** A right-click on the stage, as a mouse makes one: whether the page's own menu was let through. */
function rightClick(target: HTMLElement): boolean {
  let allowed = true;
  act(() => {
    allowed = target.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 30 })
    );
  });
  return allowed;
}

/** The stage laid out, as a browser lays it out: a window anchors to nothing that measures 0×0. */
function layOutStage() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 764,
    bottom: 700,
    width: 764,
    height: 700,
    toJSON: () => ({}),
  } as DOMRect);
}

it('lays nothing round its canvas with Turn Model off: no floor, no rings, and the orbit’s hint', () => {
  show();
  expect(simulated.options).toMatchObject({ stepId: 'step-1', turnModel: false });
  expect(host.querySelector('[data-status="ready"] canvas')).not.toBeNull();
  expect(host.querySelector('[data-under]')).toBeNull();
  expect(host.querySelector('[data-fold-floor]')).toBeNull();
  expect(host.querySelector('[data-fold-rings]')).toBeNull();
  expect(canvas.props).toMatchObject({ gesture: undefined, overlay: undefined });
  expect(stageHint()).toBe('Drag to turn · Double-click to reset');
});

it('lays the floor and the rings round the model with Turn Model on, lends the canvas their press, and says how to turn it', () => {
  layOutStage();
  const turn = fakeTurn(true);
  simulated.pose = { ...simulated.pose!, turn };
  show(null, { turnModel: true });
  expect(simulated.options).toMatchObject({ turnModel: true });
  const [floor, far, near] = [
    '[data-fold-floor]',
    '[data-fold-rings="far"]',
    '[data-fold-rings="near"]',
  ].map((selector) => stage().querySelector(selector)!);
  const model = stage().querySelector('canvas[aria-label]')!;
  // Floor, far halves, the paper, the near halves: the order the 3D view paints them in.
  const follows = (a: Element, b: Element) =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  expect([follows(floor!, far!), follows(far!, model), follows(model, near!)]).toEqual([
    true,
    true,
    true,
  ]);
  expect(far!.getAttribute('data-ground')).toBe('stage');
  expect(near!.getAttribute('data-ground')).toBe('stage');
  // The rings' press beside the tools', which stay on the canvas.
  expect(canvas.props).toMatchObject({ gesture: turn.gesture, toolInput: TOOL_INPUT });
  expect(stageHint()).toBe('Drag a ring to turn the model · Drag elsewhere to turn the view');

  // A tool with something to say still has the corner, the rings where they were.
  simulated.pose = { ...simulated.pose, hand: fakeHand('pin') };
  show(null, { turnModel: true });
  expect(toolWindow()).not.toBeNull();
  expect(stageHint()).toBeNull();
  expect(stage().querySelector('[data-fold-rings="far"]')).toBe(far);
});

it('counts Turn Model’s turn from the upright the bar’s Set Upright sets', () => {
  const said: string[] = [];
  const turn = fakeTurn(true);
  turn.source.restart.mockImplementation(() => void said.push('count restarted'));
  const viewport = { setUpright: () => void said.push('set upright') };
  simulated.pose = {
    ...simulated.pose!,
    turn,
    viewportRef: { current: viewport as unknown as SimulatorViewportHandle },
  };
  const registerLiveView = vi.fn((_view: SimulatorViewHandle) => () => undefined);
  show(null, { registerLiveView, turnModel: true });
  act(() => registerLiveView.mock.calls[0]![0].setUpright());
  expect(said).toEqual(['set upright', 'count restarted']);
});

it('keeps the picture of a step whose saved shape this build cannot put back, with Fold Again', () => {
  const foldAgain = vi.fn();
  simulated.pose = { ...simulated.pose!, status: 'outdated', foldAgain };
  const client = fakeClient();
  show(client);
  // The stored picture shows; the paused model stays laid out, hidden, for Fold Again.
  expect(host.querySelector('img[src="fallback.svg"]')).not.toBeNull();
  expect(host.querySelector('[data-status="outdated"]')?.hasAttribute('data-hidden')).toBe(true);
  expect(byRole(host, 'status', /can’t put it back/).textContent).toBe(
    'An earlier version saved its shape, and this one can’t put it back. Its picture stays as it is.'
  );
  // The transport waits for Fold Again.
  expect(byRole(host, 'button', 'Play').hasAttribute('disabled')).toBe(true);
  // Counted once per showing, not per render.
  expect(shown(client)).toBe(1);
  show(client);
  expect(shown(client)).toBe(1);

  act(() => byRole(host, 'button', 'Fold Again').click());
  expect(foldAgain).toHaveBeenCalledOnce();
});

it('offers Fold Again only beside that line', () => {
  simulated.pose = { ...simulated.pose!, status: 'no-gpu' };
  const client = fakeClient();
  show(client);
  expect(byRole(host, 'status', /needs WebGL2/)).toBeTruthy();
  expect(allByRole(host, 'button').map(accessibleName)).not.toContain('Fold Again');
  expect(shown(client)).toBe(0);
});

it('draws a fold as one only past the angle the step’s picture draws it past', () => {
  // The live view stands in for the picture Pose saves, which draws by it too.
  show();
  expect(canvas.props).toMatchObject({ foldEdgeAngle: SIMULATED_FOLD_EDGE_ANGLE });
});

it('puts the simulator’s tools on its canvas: their input, the pins’ tint, and a rail on the stage', () => {
  show();
  expect(canvas.props).toMatchObject({ toolInput: TOOL_INPUT, highlights: HIGHLIGHTS });
  const rail = byRole(host, 'toolbar', 'Simulator tools');
  expect(rail.hasAttribute('data-floating')).toBe(true);
  expect(allByRole(rail, 'button').map(accessibleName)).toEqual(['Orbit', 'Pin', 'Pull']);
  // Over the stage, beside the canvas: nothing on the stage moves for it.
  expect(rail.closest('[data-status="ready"]')).not.toBeNull();
  expect(rail.contains(host.querySelector('canvas'))).toBe(false);
});

it('shows the rail only while the simulator is ready, and never on a phone', () => {
  simulated.pose = { ...simulated.pose!, status: 'loading' };
  show();
  expect(allByRole(host, 'toolbar').map(accessibleName)).not.toContain('Simulator tools');
  simulated.pose = { ...simulated.pose, status: 'ready' };
  layout.phone = true;
  show();
  expect(allByRole(host, 'toolbar').map(accessibleName)).not.toContain('Simulator tools');
});

it('says what a drag does with the tool in hand, in Pose’s own words under Orbit', () => {
  show();
  const orbitCanvas = host.querySelector('canvas')!;
  expect(orbitCanvas.getAttribute('aria-label')).toBe('Simulated model: drag to turn it');
  expect(orbitCanvas.hasAttribute('title')).toBe(false);
  simulated.pose = { ...simulated.pose!, hand: fakeHand('pin') };
  show();
  const pinCanvas = host.querySelector('canvas')!;
  expect(pinCanvas.getAttribute('aria-label')).toMatch(/pin it/);
  expect(pinCanvas.getAttribute('title')).toBe(
    'Drag a box or click a face to pin it, scroll to zoom'
  );
});

it('gives the stage’s bottom-right corner to the tool’s window, and the hint back under Orbit', () => {
  layOutStage();
  // Orbit, with nothing to say: no window, and the hint in the corner.
  show();
  expect(toolWindow()).toBeNull();
  expect(stageHint()).toBe('Drag to turn · Double-click to reset');
  const rail = byRole(host, 'toolbar', 'Simulator tools');
  const canvasEl = host.querySelector('canvas');

  // Pin in hand: its window, and no hint under it — one surface in that corner.
  simulated.pose = { ...simulated.pose!, hand: fakeHand('pin') };
  show();
  expect(toolWindow()).not.toBeNull();
  expect(toolWindow()!.textContent).toContain('Drag a box or click a face to pin it.');
  expect(stageHint()).toBeNull();
  // Portaled, so it lays out nothing on the stage: the rail and the canvas are where they were.
  expect(stage().contains(toolWindow())).toBe(false);
  expect(byRole(host, 'toolbar', 'Simulator tools')).toBe(rail);
  expect(host.querySelector('canvas')).toBe(canvasEl);

  // Orbit again, with nothing to say: the hint is back.
  simulated.pose = { ...simulated.pose, hand: fakeHand('orbit') };
  show();
  expect(toolWindow()).toBeNull();
  expect(stageHint()).toBe('Drag to turn · Double-click to reset');

  // Orbit with something to say (a notice, say): the window, still never both.
  simulated.pose = {
    ...simulated.pose,
    hand: fakeHand('orbit', true, { window: { ...PIN_WINDOW, kind: 'pins' } }),
  };
  show();
  expect(toolWindow()).not.toBeNull();
  expect(stageHint()).toBeNull();
});

it('puts the window in the frame’s corner, stepping over the Pose bar where the two would meet', () => {
  // The frame 800×700 (jsdom's window is 1024×768), its stage ending 56px above its foot, and the bar.
  let bar = { left: 200, right: 480, top: 640 };
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    const box = this.matches('[data-viewport-toolbar]')
      ? { ...bar, bottom: 688 }
      : { left: 0, top: 0, right: 800, bottom: this === host ? 700 : 644 };
    const { left, top, right, bottom } = box;
    const size = { width: right - left, height: bottom - top };
    return { ...box, ...size, x: left, y: top, toJSON: () => ({}) } as DOMRect;
  });
  simulated.pose = { ...simulated.pose!, hand: fakeHand('pin') };
  show();
  // Beside the bar: 12px in from the frame's edges, on the bar's baseline rather than the stage's.
  expect(toolWindow()!.style).toMatchObject({ left: '500px', bottom: '80px', width: '288px' });

  // A phone's bar, wrapped across the frame's foot: the window sits over it, clear of its controls.
  bar = { left: 8, right: 792, top: 540 };
  act(() => window.dispatchEvent(new Event('resize')));
  expect(toolWindow()!.style).toMatchObject({ left: '500px', bottom: '236px' });
});

it('keeps the window to a running simulator, collapsed as the Diagram’s windows are', () => {
  layOutStage();
  simulated.pose = { ...simulated.pose!, status: 'loading', hand: fakeHand('pin') };
  show();
  expect(toolWindow()).toBeNull();
  simulated.pose = { ...simulated.pose, status: 'ready' };
  show();
  // Collapsing it is the Diagram's preference, which Annotate's window shares: not Simulate's.
  act(() => toolWindow()!.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
  expect(localStorage.getItem('oristudio:diagram-tool-hint-collapsed')).toBe('true');
  expect(localStorage.getItem('oristudio:simulator-tool-hint-collapsed')).toBeNull();
});

it('starts the window collapsed on a phone, as Fold’s does, and open elsewhere', () => {
  layOutStage();
  const expanded = () =>
    toolWindow()!.querySelector('button[aria-expanded]')!.getAttribute('aria-expanded');
  simulated.pose = { ...simulated.pose!, hand: fakeHand('pin') };
  show();
  expect(expanded()).toBe('true');
  act(() => root.unmount());
  root = createRoot(host);
  layout.phone = true;
  show();
  expect(expanded()).toBe('false');
  // Opened, it stays open: a choice once made is the one read back.
  act(() => toolWindow()!.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click());
  expect(expanded()).toBe('true');
  expect(localStorage.getItem('oristudio:diagram-tool-hint-collapsed')).toBe('false');
});

it('registers its view for the bar’s Set Upright alone, while the simulator runs', () => {
  const unregister = vi.fn();
  const registerLiveView = vi.fn(() => unregister);
  simulated.pose = { ...simulated.pose!, hand: fakeHand('pin', true, { pinned: 3, posed: true }) };
  show(null, { registerLiveView });
  expect(registerLiveView).toHaveBeenCalledWith({ setUpright: expect.any(Function) });
  // What the hands hold is the tool window's (Clear pins, Spring back), not the bar's: a pin or
  // the pose let go registers nothing again.
  simulated.pose = { ...simulated.pose, hand: fakeHand('pin', true, { pinned: 2, posed: false }) };
  show(null, { registerLiveView });
  expect(registerLiveView).toHaveBeenCalledOnce();
  expect(unregister).not.toHaveBeenCalled();
  // Not running: nothing for the bar to act on.
  simulated.pose = { ...simulated.pose, status: 'loading' };
  show(null, { registerLiveView });
  expect(unregister).toHaveBeenCalledOnce();
  expect(registerLiveView).toHaveBeenCalledOnce();
});

it('offers Simulate’s rows on a right-click, with no View submenu, each run as its key runs it', () => {
  const runVerb = vi.fn();
  simulated.pose = {
    ...simulated.pose!,
    runVerb,
    hand: fakeHand('pin', true, {
      pinned: 3,
      posed: true,
      menu: ['simulator.pins.clear', 'simulator.pull.springBack'],
    }),
  };
  const client = fakeClient();
  show(client);
  // The page's own menu never opens over the view.
  expect(rightClick(stage())).toBe(false);
  const rows = menuRows();
  // Each row is its label, then its key where it has one.
  [
    'Play',
    'Fold Backward',
    'Fold Forward',
    'Jump To Flat',
    'Jump To Folded',
    'Restart Simulation',
    'Reset Simulator View',
    'Clear Pins',
    'Spring Back',
  ].forEach((label, index) => expect(rows[index]).toMatch(new RegExp(`^${label}`)));
  expect(rows).toHaveLength(9);
  expect(rows.some((row) => row?.startsWith('View'))).toBe(false);
  expect(client.capture).toHaveBeenCalledWith(
    'context menu opened',
    expect.objectContaining({ surface: 'diagram-pose', target_kind: 'empty', has_selection: false })
  );

  const clear = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((row) =>
    row.textContent?.startsWith('Clear Pins')
  );
  act(() => clear!.click());
  expect(runVerb).toHaveBeenCalledWith('simulator.pins.clear', 'context-menu');
  expect(menuRows()).toEqual([]);

  // The view's menu, not the rail's: Simulate's rail sits beside its view.
  rightClick(allByRole(byRole(host, 'toolbar', 'Simulator tools'), 'button')[1]);
  expect(menuRows()).toEqual([]);
});

it('opens no menu while the simulator is not running, nor the page’s own over the view', () => {
  simulated.pose = { ...simulated.pose!, status: 'loading' };
  show();
  expect(rightClick(stage())).toBe(false);
  expect(menuRows()).toEqual([]);
});

it('seats the Tools pill in the step’s toolbar on a phone, there before the simulator wakes', () => {
  // The detail's slot, left of its Settings pill: outside the stage and the Pose bar.
  const slot = document.body.appendChild(document.createElement('div'));
  simulated.pose = { ...simulated.pose!, status: 'loading' };
  layout.phone = true;
  show(null, { toolsSlot: slot });
  expect(allByRole(slot, 'button').map(accessibleName)).toEqual(['Tools']);
  // Not on the Pose bar, as Simulate's and Edit's are not on theirs.
  expect(allByRole(host, 'button').map(accessibleName)).not.toContain('Tools');
  simulated.pose = { ...simulated.pose, status: 'ready' };
  show(null, { toolsSlot: slot });
  expect(allByRole(slot, 'button').map(accessibleName)).toEqual(['Tools']);
  // Elsewhere the rail has the tools: no pill.
  layout.phone = false;
  show(null, { toolsSlot: slot });
  expect(slot.childElementCount).toBe(0);
  slot.remove();
});
