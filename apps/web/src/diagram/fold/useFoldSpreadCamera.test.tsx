import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { ANALYTICS_EVENTS } from '../../analytics/events';
import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import type { SimulatorViewHandle } from '../../simulator/simulatorViewRegistry';
import type { DiagramCpRender, DiagramStep } from '../document/diagramDocument';
import { foldStepStep } from '../document/diagramSteps.fixtures';
import { useFoldSpreadCamera } from './useFoldSpreadCamera';

/**
 * Set Upright on a Fold step's spread layers seen in perspective: the live
 * view turns its up and says nothing itself, so the Pose's verb says and
 * counts it, as the 3D picture's (`useFoldStep3dPose`) and every other
 * surface's Set Upright does.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toasts = vi.hoisted(() => ({ error: vi.fn(), message: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));

const SPREAD_IN_PERSPECTIVE: DiagramCpRender = {
  mode: 'folded-flat',
  side: 'front',
  rotationDeg: 0,
  foldCase: 1,
  spread: DEFAULT_CONNECTED_SPREAD,
  presentation: { kind: 'perspective', camera: DEFAULT_FOLDED_3D_CAMERA, orderSide: 'front' },
};

type SpreadCamera = ReturnType<typeof useFoldSpreadCamera>;

const seen: { camera: SpreadCamera | null } = { camera: null };
let root: Root | null = null;

function Probe({ step }: { step: DiagramStep }) {
  const camera = useFoldSpreadCamera(step, true);
  useLayoutEffect(() => {
    seen.camera = camera;
  });
  return null;
}

async function mounted(): Promise<SpreadCamera> {
  root = createRoot(document.createElement('div'));
  await act(async () =>
    root!.render(<Probe step={foldStepStep('spread', { render: SPREAD_IN_PERSPECTIVE })} />)
  );
  return seen.camera!;
}

const setUprightOf = (camera: SpreadCamera) =>
  camera.actions!.find((action) => action.id === 'set-upright')!;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  seen.camera = null;
  vi.clearAllMocks();
});

it('turns the live view’s up, then says so and counts it', async () => {
  const camera = await mounted();
  const view: SimulatorViewHandle = { setUpright: vi.fn() };
  await act(async () => {
    camera.registerLiveView(view);
  });

  const upright = setUprightOf(seen.camera!);
  expect(upright.disabled).toBe(false);
  act(() => upright.run());

  expect(view.setUpright).toHaveBeenCalledOnce();
  expect(toasts.success).toHaveBeenCalledWith('Up direction set — drag to turn around it');
  expect(analytics.track).toHaveBeenCalledWith(ANALYTICS_EVENTS.modelUprightSet);
});

it('says nothing while no live view shows: there is no up to set', async () => {
  const camera = await mounted();

  const upright = setUprightOf(camera);
  expect(upright.disabled).toBe(true);
  act(() => upright.run());

  expect(toasts.success).not.toHaveBeenCalled();
  expect(analytics.track).not.toHaveBeenCalledWith(ANALYTICS_EVENTS.modelUprightSet);
});
