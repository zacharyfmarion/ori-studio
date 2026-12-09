import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { ANALYTICS_EVENTS } from '../../analytics/events';
import type { SimulatorViewHandle } from '../../simulator/simulatorViewRegistry';
import type { DiagramCpRender, DiagramStep } from '../document/diagramDocument';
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

async function mounted(): Promise<FoldStep3dPose> {
  root = createRoot(document.createElement('div'));
  await act(async () => root!.render(<Probe step={foldStepStep('posed', { render: SPATIAL })} />));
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

it('says nothing while no live view shows: there is no up to set', async () => {
  const pose = await mounted();

  const upright = setUprightOf(pose);
  expect(upright.disabled).toBe(true);
  act(() => upright.run());

  expect(toasts.success).not.toHaveBeenCalled();
  expect(analytics.track).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.modelUprightSet);
});
