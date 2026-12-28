import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { SimulatorGesture } from '../../simulator/tools/types';
import type {
  SimulatorFrameView,
  SimulatorModelView,
  SimulatorRuntime,
} from '../../simulator/useSimulatorRuntime';
import {
  useDiagramSimulatedHand,
  type DiagramSimulatedHand,
  type UseDiagramSimulatedHandOptions,
} from './useDiagramSimulatedHand';

/**
 * Pose's hands over a stand-in runtime: Simulate's tools bound to Pose's own
 * port, what the pose hook is told of what they do, and when a pull is in the
 * hand.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../analytics/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics/runtime')>()),
  track: () => undefined,
}));
vi.mock('sonner', () => ({ toast: { error: () => undefined } }));
vi.mock('../../monitoring', () => ({ reportError: () => undefined }));

const SURFACE = { width: 400, height: 300 };
const CLICK: SimulatorGesture = {
  kind: 'click',
  point: { x: 5, y: 5 },
  shift: false,
  touch: false,
};
const pull = (phase: 'begin' | 'move' | 'end' | 'cancel'): SimulatorGesture => ({
  kind: 'pull',
  phase,
  point: { x: 10, y: 20 },
  touch: false,
});

function fakeRuntime(restored: unknown = null) {
  const model = {
    faceGroups: Int32Array.from({ length: 10 }, (_, face) => face),
    restored,
  } as unknown as SimulatorModelView;
  return {
    model,
    gpuActive: true,
    pickFaces: vi.fn(async () => [4]),
    setPinnedFaces: vi.fn(async () => ({ applied: 1, dropped: 0 })),
    beginPull: vi.fn(async () => 'pulling' as const),
    movePull: vi.fn(),
    endPull: vi.fn(async () => ({ movedCreases: 3 })),
    releasePose: vi.fn(async () => true),
  };
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const seen: { hand: DiagramSimulatedHand | null } = { hand: null };

function Probe(props: UseDiagramSimulatedHandOptions) {
  const hand = useDiagramSimulatedHand(props);
  useLayoutEffect(() => {
    seen.hand = hand;
  });
  return null;
}

function mount(props: Partial<UseDiagramSimulatedHandOptions> = {}) {
  const all: UseDiagramSimulatedHandOptions = {
    stepId: 'step-s',
    runtime: fakeRuntime() as unknown as SimulatorRuntime,
    viewportRef: { current: null },
    ready: true,
    commitAtRest: vi.fn(),
    onPullEnd: vi.fn(),
    ...props,
  };
  host ??= document.body.appendChild(document.createElement('div'));
  root ??= createRoot(host);
  act(() => root!.render(<Probe {...all} />));
  return all;
}

const hand = () => seen.hand!;
const gesture = (made: SimulatorGesture) =>
  act(() => hand().tools.toolInput.onGesture(made, SURFACE));
const settle = () => act(async () => {});

beforeEach(() => {
  useWorkspaceStore.setState({ diagramPoseSimulatorTool: 'orbit', simulatorActiveToolId: 'orbit' });
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
  host?.remove();
  host = null;
  seen.hand = null;
});

describe('useDiagramSimulatedHand', () => {
  it('keeps the tool in hand as Pose’s, with Clear pins and Spring back in its window', async () => {
    const runtime = fakeRuntime({ pins: [2], posed: true });
    mount({ runtime: runtime as unknown as SimulatorRuntime });
    await settle();
    expect(hand().tools.tool.id).toBe('orbit');
    act(() => hand().tools.verbs.selectTool('pin', 'rail'));
    expect(hand().tools.tool.id).toBe('pin');
    const store = useWorkspaceStore.getState();
    expect(store.diagramPoseSimulatorTool).toBe('pin');
    expect(store.simulatorActiveToolId).toBe('orbit');
    // Pins and a pose on the paper: Clear pins and Spring back in the window, as Simulate's has them.
    expect(hand().actions.window).toMatchObject({
      kind: 'pin',
      pins: { clearLabel: 'Clear pins' },
      pose: { springBackLabel: 'Spring back' },
    });
  });

  it('adopts the pins and pose a load restored, and sends none of them back', async () => {
    const runtime = fakeRuntime({ pins: [2, 6], posed: true });
    const { commitAtRest } = mount({ runtime: runtime as unknown as SimulatorRuntime });
    await settle();
    expect(hand().tools.pinned).toEqual([2, 6]);
    expect(hand().tools.view.posed).toBe(true);
    expect(runtime.setPinnedFaces).not.toHaveBeenCalled();
    expect(commitAtRest).not.toHaveBeenCalled();
  });

  it('has each hand change committed once the worker has it, and not a pose the fold took back', async () => {
    const runtime = fakeRuntime();
    const { commitAtRest } = mount({ runtime: runtime as unknown as SimulatorRuntime });
    await settle();
    act(() => hand().tools.verbs.selectTool('pin', 'rail'));
    gesture(CLICK);
    await settle();
    expect(runtime.setPinnedFaces).toHaveBeenCalledWith([4], runtime.model);
    expect(commitAtRest).toHaveBeenCalledOnce();

    act(() => hand().tools.verbs.selectTool('pull', 'rail'));
    gesture(pull('begin'));
    await settle();
    gesture(pull('end'));
    await settle();
    expect(runtime.endPull).toHaveBeenCalled();
    expect(commitAtRest).toHaveBeenCalledTimes(2);

    // The fold moving took the pose back: a fold move, saved as Pose is left.
    act(() =>
      hand().tools.observeFrame({
        converged: false,
        poseEnded: 'fold',
      } as unknown as SimulatorFrameView)
    );
    expect(commitAtRest).toHaveBeenCalledTimes(2);
  });

  it('knows a pull is in the hand from its press to its let-go, kept or abandoned', async () => {
    useWorkspaceStore.setState({ diagramPoseSimulatorTool: 'pull' });
    const runtime = fakeRuntime({ pins: [2], posed: false });
    const { onPullEnd } = mount({ runtime: runtime as unknown as SimulatorRuntime });
    await settle();
    expect(hand().pulling()).toBe(false);
    gesture(pull('begin'));
    expect(hand().pulling()).toBe(true);
    gesture(pull('move'));
    expect(hand().pulling()).toBe(true);
    gesture(pull('cancel'));
    expect(hand().pulling()).toBe(false);
    expect(onPullEnd).toHaveBeenCalledOnce();
    gesture(pull('begin'));
    gesture(pull('end'));
    expect(hand().pulling()).toBe(false);
    expect(onPullEnd).toHaveBeenCalledTimes(2);
    // An end with no pull pressed is no pull ending.
    gesture(pull('end'));
    expect(onPullEnd).toHaveBeenCalledTimes(2);
    await settle();
    // Every step still reached the tools.
    expect(runtime.beginPull).toHaveBeenCalledTimes(2);
  });

  it('takes no input while Pose’s simulator is not ready', async () => {
    mount({ ready: false });
    await settle();
    expect(hand().tools.enabled).toBe(false);
    expect(hand().tools.toolInput.enabled).toBe(false);
  });
});
