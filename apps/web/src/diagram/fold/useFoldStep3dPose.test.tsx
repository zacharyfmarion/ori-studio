import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { ANALYTICS_EVENTS } from '../../analytics/events';
import type { SimulatorViewHandle } from '../../simulator/simulatorViewRegistry';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { dropWaitingOrbit } from '../capture/waitingOrbit';
import { createDiagram, type DiagramCpRender, type DiagramStep } from '../document/diagramDocument';
import { foldStepStep } from '../document/diagramSteps.fixtures';
import { useFoldStep3dPose, type FoldStep3dPose } from './useFoldStep3dPose';

/**
 * Set Upright on a Fold step's 3D picture (plan "Hold still on 3D models",
 * L25): the live view turns its up and says nothing itself, so the Pose's verb
 * says and counts it, as every other surface's Set Upright does.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toasts = vi.hoisted(() => ({ error: vi.fn(), message: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));
// The state's view is Fold's to read: none here, which holds nothing this verb needs.
vi.mock('../../workspaces/foldGateway', () => ({
  loadFold: async () => ({
    foldSession: () => ({ retain: () => () => undefined }),
    readFoldStep3dView: async () => null,
  }),
}));
// An orbit's capture, stood in for: only whether one lands is this test's.
const actions = vi.hoisted(() => ({
  orbitDiagramFoldStep: vi.fn(async (_stepId: string, ..._rest: unknown[]) => undefined),
}));
vi.mock('./foldStepActions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./foldStepActions')>()),
  ...actions,
}));

const SPATIAL = {
  mode: 'folded-3d',
  side: 'front',
  camera: { yaw: 0.5, pitch: -0.6, zoom: 1, orient: [1, 0, 0, 0, 0, 1, 0, -1, 0] },
} as const satisfies DiagramCpRender;

const seen: { pose: FoldStep3dPose | null } = { pose: null };
let root: Root | null = null;

function Probe({ step }: { step: DiagramStep }) {
  const pose = useFoldStep3dPose(step, true);
  useLayoutEffect(() => {
    seen.pose = pose;
  });
  return null;
}

async function mounted(
  step: DiagramStep = foldStepStep('posed', { render: SPATIAL })
): Promise<FoldStep3dPose> {
  root = createRoot(document.createElement('div'));
  await act(async () => root!.render(<Probe step={step} />));
  return seen.pose!;
}

const setUprightOf = (pose: FoldStep3dPose) =>
  pose.actions.find((action) => action.id === 'set-upright')!;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  seen.pose = null;
  vi.clearAllMocks();
});

it('turns the live view’s up, then says so and counts it', async () => {
  const pose = await mounted();
  const view: SimulatorViewHandle = { setUpright: vi.fn() };
  await act(async () => {
    pose.registerLiveView(view);
  });

  const upright = setUprightOf(seen.pose!);
  expect(upright.disabled).toBe(false);
  act(() => upright.run());

  expect(view.setUpright).toHaveBeenCalledOnce();
  expect(toasts.success).toHaveBeenCalledWith('Up direction set — drag to turn around it');
  expect(analytics.track).toHaveBeenCalledWith(ANALYTICS_EVENTS.modelUprightSet);
});

it('drops an orbit waiting to rest when a verb beside the view asks, as its own verbs do', async () => {
  const step = foldStepStep('posed', { render: SPATIAL });
  useWorkspaceStore.setState({
    diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps: [step] },
  });
  const turned = { ...SPATIAL.camera, yaw: 1.2 };
  /** The view goes, capturing the orbit waiting as it does, and what that comes to lands. */
  const leave = async () => {
    await act(async () => root?.unmount());
    root = null;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  // Left alone, the orbit waiting is captured as the view goes.
  let pose = await mounted(step);
  act(() => pose.onCamera(turned));
  await leave();
  expect(actions.orbitDiagramFoldStep).toHaveBeenCalledOnce();
  expect(actions.orbitDiagramFoldStep.mock.calls[0]![0]).toBe('posed');

  // Dropped first (Copy view from's Apply), it never is.
  actions.orbitDiagramFoldStep.mockClear();
  pose = await mounted(step);
  act(() => pose.onCamera(turned));
  dropWaitingOrbit('posed');
  await leave();
  expect(actions.orbitDiagramFoldStep).not.toHaveBeenCalled();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

it('says nothing while no live view shows: there is no up to set', async () => {
  const pose = await mounted();

  const upright = setUprightOf(pose);
  expect(upright.disabled).toBe(true);
  act(() => upright.run());

  expect(toasts.success).not.toHaveBeenCalled();
  expect(analytics.track).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.modelUprightSet);
});
