import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramTurnModelInput } from '../../analytics';
import type { DiagramPoseSpatialView } from '../../diagram/capture/poseController';
import { poseTurnOrient } from '../../diagram/capture/poseTurn';
import { TURN_NONE, type Turn3d } from '../../paper3d/turn/turnGimbal';
import type { SimulatorViewHandle } from '../../simulator/simulatorViewRegistry';
import {
  createDiagram,
  DEFAULT_DIAGRAM_STYLE,
  insertSteps,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { foldStepStep } from '../../diagram/document/diagramSteps.fixtures';
import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import { DEFAULT_FOLDED_3D_CAMERA, type FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { PHONE_MEDIA_QUERY } from '../../platform/phoneLayout';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramStepDetail } from './DiagramStepDetail';

/**
 * Pose for a Diagram step showing a Fold step's 3D state
 * (`implementation-plans/fold-3d-folds.md`, Phase 4: "Pose orbit through
 * DiagramPose3dView"), wired as the step detail mounts it: the live view
 * draws what the Fold session holds for the state, an orbit is captured once
 * the view rests, and Reset Pose is held while the step sits at the state's
 * default view. The Fold session (through the gateway), the live view (WebGL)
 * and the captures are stubbed; what each is handed is what is checked.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The state's default view, as `foldStateDiagramCamera` answers it: where Reset Pose turns the step. */
const HOME: FoldedFigureCamera = {
  yaw: 2.356,
  pitch: -0.654,
  zoom: 1,
  orient: [0, 1, 0, -1, 0, 0, 0, 0, 1],
};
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

/** The live view, as the detail mounts it: what it is handed, and its camera callback. */
const live = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock('./DiagramPose3dView', () => ({
  DiagramPose3dView: ({
    view,
    camera,
    spread,
    onCamera,
    onOrbitGesture,
    registerLiveView,
    rest,
    turnModel,
  }: Record<string, unknown>) => {
    live.props = {
      view,
      camera,
      spread,
      onCamera,
      onOrbitGesture,
      registerLiveView,
      rest,
      turnModel,
    };
    return <div data-pose-3d="" />;
  },
}));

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
      ...(amount !== undefined
        ? { spread: { kind: 'spatial' as const, version: 1 as const, amount } }
        : {}),
    },
  });
}

/** Open `step` in the detail, in Pose, as the Diagram panel does for a Fold step: no linked pattern's Pose. */
async function show(step: DiagramStep) {
  useWorkspaceStore.setState({
    diagram: insertSteps(createDiagram({ title: 'Raise' }), [step], 0),
  });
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
          poseActions={[]}
          linkedPose={null}
          onBack={() => {}}
          onStep={() => {}}
          onUpload={() => {}}
          onDraw={() => {}}
          patternOpen
          onLink={() => {}}
          onFromReferences={() => {}}
          onGoToEdit={() => {}}
          dropping={false}
          drawerSlot={createRef()}
        />
      </TooltipProvider>
    );
  });
  // The Fold session is read once Fold's code has loaded.
  await act(async () => {
    await Promise.resolve();
  });
}

const button = (name: string) => host!.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`);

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

  it('captures a drag that pauses once, when it lets go, at the view it let go at', async () => {
    const step = standingStep(HOME);
    await show(step);
    const onCamera = live.props!.onCamera as (camera: FoldedFigureCamera) => void;
    const onOrbitGesture = live.props!.onOrbitGesture as (active: boolean) => void;
    const last = { yaw: 1.2, pitch: -0.3, zoom: 1 };
    await act(async () => {
      onOrbitGesture(true);
      onCamera({ yaw: 0.5, pitch: -0.2, zoom: 1 });
      // Held still with the button down, longer than the rest: nothing is captured.
      await new Promise((resolve) => setTimeout(resolve, 600));
      onCamera({ yaw: 0.9, pitch: -0.25, zoom: 1 });
      await new Promise((resolve) => setTimeout(resolve, 600));
      onCamera(last);
    });
    expect(captures.orbit).not.toHaveBeenCalled();
    await act(async () => {
      onOrbitGesture(false);
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(captures.orbit).toHaveBeenCalledOnce();
    expect(captures.orbit.mock.calls[0]!.slice(0, 2)).toEqual([step.id, last]);
  });

  it('stops a capture in flight when the view is pressed again, and captures the view once the press lets go', async () => {
    const step = standingStep(HOME);
    await show(step);
    const onCamera = live.props!.onCamera as (camera: FoldedFigureCamera) => void;
    const onOrbitGesture = live.props!.onOrbitGesture as (active: boolean) => void;
    let finish!: () => void;
    const slow = new Promise<boolean>((resolve) => {
      finish = () => resolve(true);
    });
    captures.orbit.mockImplementationOnce(() => slow);
    const orbit = { yaw: 0.956, pitch: -0.134, zoom: 1 };
    await act(async () => {
      onCamera(orbit);
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(captures.orbit).toHaveBeenCalledOnce();
    const [, , current, signal] = captures.orbit.mock.calls[0] as unknown as [
      string,
      FoldedFigureCamera,
      () => boolean,
      AbortSignal,
    ];
    expect(signal.aborted).toBe(false);
    // A press while it runs: stopped, and what it finishes is not the step's.
    await act(async () => onOrbitGesture(true));
    expect(signal.aborted).toBe(true);
    expect(current()).toBe(false);
    await act(async () => {
      finish();
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(captures.orbit).toHaveBeenCalledOnce();
    // Let go with no move: the view still shows that orbit, and it is captured.
    await act(async () => {
      onOrbitGesture(false);
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(captures.orbit).toHaveBeenCalledTimes(2);
    expect(captures.orbit.mock.calls[1]!.slice(0, 2)).toEqual([step.id, orbit]);
  });

  it('holds Reset Pose at the state’s default view, and offers it anywhere else', async () => {
    await show(standingStep(HOME));
    expect(button('Reset Pose')?.getAttribute('aria-disabled')).toBe('true');
    act(() => button('Reset Pose')!.click());
    expect(captures.pose).not.toHaveBeenCalled();
    act(() => root?.unmount());
    root = null;

    const posed = standingStep({ yaw: 0.956, pitch: -0.134, zoom: 1 });
    await show(posed);
    expect(button('Reset Pose')?.getAttribute('aria-disabled')).toBeNull();
    act(() => button('Reset Pose')!.click());
    expect(captures.pose).toHaveBeenCalledWith(posed.id, 'reset');
  });

  it('turns the live view’s amount into the spread it draws while its layers are spread', async () => {
    await show(standingStep(HOME, 0.07));
    expect(live.props).toMatchObject({ spread: { kind: 'spatial', amount: 0.07 } });
  });

  it('leaves Spread Layers to the Step drawer on a phone, as a linked pattern’s 3D picture does', async () => {
    await show(standingStep(HOME));
    expect(button('Spread Layers')).not.toBeNull();
    act(() => root?.unmount());
    root = null;
    onPhone();
    await show(standingStep(HOME));
    expect(button('View From the Other Side')).not.toBeNull();
    expect(button('Spread Layers')).toBeNull();
  });

  // Flat-only use is unchanged: a flat fold seen in perspective kept Spread Layers in a phone's toolbar before 3D.
  it('keeps Spread Layers in a phone’s toolbar for a flat fold seen in perspective, as it had it', async () => {
    onPhone();
    await show(
      foldStepStep('step-flat', {
        render: {
          mode: 'folded-flat',
          side: 'front',
          rotationDeg: 0,
          foldCase: 1,
          spread: DEFAULT_CONNECTED_SPREAD,
          presentation: {
            kind: 'perspective',
            camera: DEFAULT_FOLDED_3D_CAMERA,
            orderSide: 'front',
          },
        },
      })
    );
    expect(button('Spread Layers')).not.toBeNull();
    expect(fold.read).not.toHaveBeenCalled();
  });

  describe('Turn Model (`implementation-plans/pose-floor-rotation.md`, section 6)', () => {
    type OnCamera = (camera: FoldedFigureCamera, turned?: DiagramTurnModelInput) => void;
    /** The camera a turn of the model shows from the state's home view: the view's `usePoseTurn`. */
    const turnedTo = (turn: Turn3d): FoldedFigureCamera => {
      const orient = poseTurnOrient(turn, HOME.orient);
      return { yaw: HOME.yaw, pitch: HOME.pitch, zoom: HOME.zoom, ...(orient ? { orient } : {}) };
    };
    const rest = () => new Promise((resolve) => setTimeout(resolve, 600));

    it('hands the view the state’s home orient to turn the model from, and Turn Model while it is on', async () => {
      await show(standingStep(HOME));
      expect(live.props!.rest).toBe(HOME.orient);
      expect(live.props!.turnModel).toBe(false);
      // Held while no live view shows: there is no model to turn.
      expect(button('Turn Model')?.getAttribute('aria-disabled')).toBe('true');
      act(() => button('Turn Model')!.click());
      expect(useWorkspaceStore.getState().diagramPoseTurnModel).toBe(false);
      // Its live view up, as the view registers it.
      const register = live.props!.registerLiveView as (view: SimulatorViewHandle) => () => void;
      act(() => {
        register({ setUpright: vi.fn() } as unknown as SimulatorViewHandle);
      });
      expect(button('Turn Model')?.getAttribute('aria-pressed')).toBe('false');
      act(() => button('Turn Model')!.click());
      expect(useWorkspaceStore.getState().diagramPoseTurnModel).toBe(true);
      expect(live.props!.turnModel).toBe(true);
      expect(button('Turn Model')?.getAttribute('aria-pressed')).toBe('true');
    });

    it('captures one ring drag as one capture, counted as the rings’, and a drag dropped with Escape as none', async () => {
      const step = standingStep(HOME);
      await show(step);
      const onCamera = live.props!.onCamera as OnCamera;
      const onOrbitGesture = live.props!.onOrbitGesture as (active: boolean) => void;
      const last = turnedTo({ frontBack: 0, leftRight: 0, spin: 55 });
      await act(async () => {
        onOrbitGesture(true);
        for (const spin of [10, 25, 40])
          onCamera(turnedTo({ frontBack: 0, leftRight: 0, spin }), 'rings');
        await rest();
        onCamera(last, 'rings');
      });
      expect(captures.orbit).not.toHaveBeenCalled();
      await act(async () => {
        onOrbitGesture(false);
        await rest();
      });
      expect(captures.orbit).toHaveBeenCalledOnce();
      expect(captures.orbit.mock.calls[0]).toEqual([
        step.id,
        last,
        expect.any(Function),
        expect.any(AbortSignal),
        'rings',
      ]);
      // Escape mid-drag: the camera the ring was taken at, nothing said to have turned it; then the pointer lets go.
      await act(async () => {
        onOrbitGesture(true);
        onCamera(turnedTo({ frontBack: 0, leftRight: 30, spin: 0 }), 'rings');
        onCamera(HOME);
        onOrbitGesture(false);
        await rest();
      });
      expect(captures.orbit).toHaveBeenCalledOnce();
    });

    it('captures field edits within the view’s rest of each other as one capture, counted as the fields’', async () => {
      const step = standingStep(HOME);
      await show(step);
      const onCamera = live.props!.onCamera as OnCamera;
      const last = turnedTo({ frontBack: 10, leftRight: 0, spin: 30 });
      await act(async () => {
        onCamera(turnedTo({ frontBack: 0, leftRight: 0, spin: 15 }), 'fields');
        await new Promise((resolve) => setTimeout(resolve, 200));
        onCamera(turnedTo({ frontBack: 0, leftRight: 0, spin: 30 }), 'fields');
        await new Promise((resolve) => setTimeout(resolve, 200));
        onCamera(last, 'fields');
        await rest();
      });
      expect(captures.orbit).toHaveBeenCalledOnce();
      expect(captures.orbit.mock.calls[0]).toEqual([
        step.id,
        last,
        expect.any(Function),
        expect.any(AbortSignal),
        'fields',
      ]);
    });

    it('holds Reset Pose again once a turn is back at 0: the home orient’s own numbers', async () => {
      await show(standingStep(turnedTo({ frontBack: 20, leftRight: 0, spin: 0 })));
      expect(button('Reset Pose')?.getAttribute('aria-disabled')).toBeNull();
      act(() => root?.unmount());
      root = null;
      const back = turnedTo(TURN_NONE);
      expect(back.orient).toBe(HOME.orient);
      await show(standingStep(back));
      expect(button('Reset Pose')?.getAttribute('aria-disabled')).toBe('true');
      // A view back at the stored camera, from a turn, is nothing to capture.
      await act(async () => {
        (live.props!.onCamera as OnCamera)(back);
        await rest();
      });
      expect(captures.orbit).not.toHaveBeenCalled();
    });
  });
});

function onPhone() {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === PHONE_MEDIA_QUERY,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  );
}
