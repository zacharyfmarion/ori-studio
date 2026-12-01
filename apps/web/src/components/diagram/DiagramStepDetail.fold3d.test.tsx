import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramPoseSpatialView } from '../../diagram/capture/poseController';
import { createDiagram, DEFAULT_DIAGRAM_STYLE, insertSteps, type DiagramStep } from '../../diagram/document/diagramDocument';
import { foldStepStep } from '../../diagram/document/diagramSteps.fixtures';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramStepDetail } from './DiagramStepDetail';
import { DiagramStepPose } from './DiagramStepPose';

/**
 * Pose for a Diagram step showing a Fold step's 3D state
 * (`implementation-plans/fold-3d-folds.md`, Phase 4: "Pose orbit through
 * DiagramPose3dView"), wired as the step detail mounts it: the live view
 * draws what the Fold session holds for the state, an orbit is captured once
 * the view rests, and the Step pane beside it offers the state's verbs — its
 * Set Upright turns the detail's live view, and Reset Pose is held while the
 * step sits at the state's default view. The Fold session (through the
 * gateway), the live view (WebGL) and the captures are stubbed; what each is
 * handed is what is checked.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The state's default view, as `foldStateDiagramCamera` answers it: where Reset Pose turns the step. */
const HOME: FoldedFigureCamera = { yaw: 2.356, pitch: -0.654, zoom: 1, orient: [0, 1, 0, -1, 0, 0, 0, 0, 1] };
const VIEW = { model: { cell_points: [] }, aux: [] } as unknown as DiagramPoseSpatialView;

const fold = vi.hoisted(() => ({
  read: vi.fn(),
  retained: 0,
}));
vi.mock('../../workspaces/foldGateway', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../workspaces/foldGateway')>()),
  loadedFold: () => null,
  loadFold: async () => ({
    foldSession: () => ({
      retain: () => {
        fold.retained += 1;
        return () => {
          fold.retained -= 1;
        };
      },
    }),
    readFoldStep3dView: fold.read,
  }),
}));

/** The live view, as the detail mounts it: what it is handed, its camera callback, and Set Upright's handle. */
const live = vi.hoisted(() => ({ props: null as null | Record<string, unknown>, setUpright: vi.fn() }));
vi.mock('./DiagramPose3dView', async () => {
  const { useEffect } = await import('react');
  return {
    DiagramPose3dView: ({ view, camera, spread, onCamera, registerLiveView }: Record<string, unknown>) => {
      live.props = { view, camera, spread, onCamera };
      const register = registerLiveView as (handle: { setUpright: () => void }) => () => void;
      useEffect(() => register({ setUpright: live.setUpright }), [register]);
      return <div data-pose-3d="" />;
    },
  };
});

const captures = vi.hoisted(() => ({
  orbit: vi.fn(async () => true),
  pose: vi.fn(async () => true),
  spread: vi.fn(async () => true),
}));
vi.mock('../../diagram/fold/foldStepActions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/fold/foldStepActions')>()),
  orbitDiagramFoldStep: captures.orbit,
  poseDiagramFoldStep3d: captures.pose,
  spreadDiagramFoldStep3d: captures.spread,
}));

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  live.props = null;
  fold.read.mockResolvedValue({ view: VIEW, home: HOME });
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

function standingStep(camera: FoldedFigureCamera, amount?: number): DiagramStep {
  return foldStepStep('step-3d', {
    moment: 'after',
    render: {
      mode: 'folded-3d',
      side: 'front',
      camera,
      ...(amount !== undefined ? { spread: { kind: 'spatial' as const, version: 1 as const, amount } } : {}),
    },
  });
}

/**
 * Open `step` in the detail, in Pose, as the Diagram panel does for a Fold
 * step — no linked pattern's Pose — with the Step pane's Pose section beside
 * it, which has its verbs.
 */
async function show(step: DiagramStep) {
  useWorkspaceStore.setState({ diagram: insertSteps(createDiagram({ title: 'Raise' }), [step], 0) });
  host ??= document.body.appendChild(document.createElement('div'));
  root ??= createRoot(host);
  await act(async () => {
    root!.render(
      <TooltipProvider>
        <DiagramStepDetail
          step={step}
          assets={{}}
          style={DEFAULT_DIAGRAM_STYLE}
          number={1}
          count={1}
          readOnly={false}
          mode="pose"
          onMode={() => {}}
          onAnnotateTool={() => {}}
          linkedPose={null}
          onBack={() => {}}
          onStep={() => {}}
          onUpload={() => {}}
          patternOpen
          onLink={() => {}}
          onFromReferences={() => {}}
          onGoToEdit={() => {}}
          dropping={false}
          drawerSlot={createRef()}
        />
        <DiagramStepPose step={step} actions={[]} />
      </TooltipProvider>
    );
  });
  // The Fold session is read once Fold's code has loaded.
  await act(async () => {
    await Promise.resolve();
  });
}

/** A button by its name: its label, or the words on it (the Step pane's rows). */
const button = (name: string) =>
  [...host!.querySelectorAll<HTMLButtonElement>('button')].find(
    (each) => each.getAttribute('aria-label') === name || each.textContent?.trim() === name
  ) ?? null;

describe('DiagramStepDetail, Pose of a Fold step’s 3D state', () => {
  it('draws the state the Fold session holds in the live view, at the step’s camera, and lets the session go', async () => {
    const step = standingStep(HOME);
    await show(step);
    expect(host!.querySelector('[data-pose-3d]')).not.toBeNull();
    expect(live.props).toMatchObject({ view: VIEW, camera: HOME });
    // Read for the step it shows, from the session held only while it was read.
    expect(fold.read).toHaveBeenCalledOnce();
    expect(fold.read.mock.calls[0]![1]).toMatchObject({ step: 'fstep-2', moment: 'after' });
    expect(fold.retained).toBe(0);
  });

  it('shows the stored picture, not a live view, when the session cannot say what the state is', async () => {
    fold.read.mockResolvedValue(null);
    await show(standingStep(HOME));
    expect(host!.querySelector('[data-pose-3d]')).toBeNull();
    expect(host!.querySelector('img')).not.toBeNull();
  });

  it('captures an orbit once the view rests, one capture for the drag, and none for a view back where it was', async () => {
    const step = standingStep(HOME);
    await show(step);
    const onCamera = live.props!.onCamera as (camera: FoldedFigureCamera) => void;
    const orbit = { yaw: 0.956, pitch: -0.134, zoom: 1 };
    await act(async () => {
      onCamera({ yaw: 0.5, pitch: -0.2, zoom: 1 });
      onCamera(orbit);
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(captures.orbit).toHaveBeenCalledOnce();
    expect(captures.orbit.mock.calls[0]!.slice(0, 2)).toEqual([step.id, orbit]);
    // Dragged away and back before it rests: the step is where it was, and nothing is captured.
    await act(async () => {
      onCamera(orbit);
      onCamera(HOME);
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(captures.orbit).toHaveBeenCalledOnce();
  });

  it('holds the Step pane’s Reset Pose at the state’s default view, and offers it anywhere else', async () => {
    await show(standingStep(HOME));
    expect(button('Reset Pose')?.disabled).toBe(true);
    act(() => button('Reset Pose')!.click());
    expect(captures.pose).not.toHaveBeenCalled();
    act(() => root?.unmount());
    root = null;

    const posed = standingStep({ yaw: 0.956, pitch: -0.134, zoom: 1 });
    await show(posed);
    expect(button('Reset Pose')?.disabled).toBe(false);
    act(() => button('Reset Pose')!.click());
    expect(captures.pose).toHaveBeenCalledWith(posed.id, 'reset');
  });

  it('turns the live view’s amount into the spread it draws while its layers are spread', async () => {
    await show(standingStep(HOME, 0.07));
    expect(live.props).toMatchObject({ spread: { kind: 'spatial', amount: 0.07 } });
  });

  it('offers the state’s verbs in the Step pane, its Set Upright turning the detail’s live view', async () => {
    await show(standingStep(HOME));
    // Its side is the Side field and its spread the Spread layers switch; the rest are rows under them.
    expect(host!.querySelector('[role="group"][aria-label="Side"]')).not.toBeNull();
    expect(host!.querySelector('button[role="switch"][aria-label="Spread layers"]')).not.toBeNull();
    expect(button('View From Above')).not.toBeNull();
    act(() => button('View From Above')!.click());
    expect(captures.pose).toHaveBeenLastCalledWith('step-3d', 'view-top');
    expect(button('Set Upright')?.disabled).toBe(false);
    act(() => button('Set Upright')!.click());
    expect(live.setUpright).toHaveBeenCalledOnce();
  });
});

