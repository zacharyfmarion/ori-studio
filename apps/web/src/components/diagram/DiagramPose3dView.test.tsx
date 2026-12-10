import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, type ComponentProps, type PointerEvent as ReactPointerEvent } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraUniforms, OrbitView } from '@treemaker/origami-simulator';
import { openPoseTurnOf } from '../../diagram/capture/openPoseTurn';
import { poseTurnOrient } from '../../diagram/capture/poseTurn';
import { roomRotation } from '../../paper3d/roomCamera';
import { TURN_NONE } from '../../paper3d/turn/turnGimbal';
import {
  isTurnRingSegmentFar,
  TURN_RING_RADIUS,
  turnRingsDrawn,
  type TurnRingsDrawn,
} from '../../paper3d/turn/turnRings';
import {
  folded3dFigureScene,
  folded3dSceneMesh,
  type Folded3dSceneFigure,
} from '../../cp-workspace/folded/folded3dStoredScene';
import { DEFAULT_DIAGRAM_STYLE } from '../../diagram/document/diagramDocument';
import { diagramPaperStyle } from '../../diagram/pictures/diagramPaperStyle';
import type {
  OristudioCpFold3dTolerances,
  OristudioCpFolded3dRenderModel,
} from '../../engine/oristudioCpTypes';
import { DEFAULT_FOLDED_3D_CAMERA, type FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import type { Folded3dMesh } from '../../paper3d/folded3dMesh';
import { folded3dWindowView } from '../../paper3d/folded3dWindow';
import {
  nextSimulatorRollView,
  withRollAbsorbed,
  type SimulatorOrbitView,
} from '../../paper3d/orbit/simulatorOrbit';
import type {
  Folded3dMeshFrameSource,
  Folded3dMeshStatus,
} from '../../paper3d/useFolded3dMeshRuntime';
import { drawnCamera } from '../../simulator/simulatorSession';
import { DiagramPose3dView } from './DiagramPose3dView';

/**
 * Pose's 3D view with Fold's floor under it
 * (`implementation-plans/pose-floor-rotation.md`, section 4): laid on the
 * stage under the canvas, told each camera before the worker is, shown with
 * the frame that camera paints, and nothing a capture is built from changed.
 * The worker is this file's: it paints a camera when a test says, with the
 * camera the real one draws it with (`drawnCamera`), and its state is the
 * test's (`status`).
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FrameListener = (
  bitmap: ImageBitmap,
  camera: CameraUniforms,
  drawn: Folded3dMeshFrameSource
) => void;

const worker = vi.hoisted(() => ({
  mesh: null as Folded3dMesh | null,
  onFrame: null as FrameListener | null,
  setCamera: vi.fn(),
  status: 'ready' as Folded3dMeshStatus,
}));
vi.mock('../../paper3d/useFolded3dMeshRuntime', () => ({
  useFolded3dMeshRuntime: (options: { mesh: Folded3dMesh | null; onFrame: FrameListener }) => {
    worker.mesh = options.mesh;
    worker.onFrame = options.onFrame;
    return {
      status: worker.status,
      shallowDepthBuffer: false,
      setCamera: worker.setCamera,
      invalidate: () => undefined,
      setRenderSettings: () => undefined,
      setFaceFills: () => undefined,
    };
  },
}));
vi.mock('../../cp-workspace/folded/useSpatialFoldedMesh', () => ({
  usePreparedSpatialMesh: () => ({ mesh: null, status: 'preparing' }),
}));
let viewport: ComponentProps<typeof import('../../simulator/SimulatorViewport').SimulatorViewport>;
/**
 * Whether the viewport's `setView` and `setUpright` push the camera to the
 * view, as the orbit camera does: a test's call. `view` is the camera it
 * shows, as the test or the view last set it.
 */
const handle = vi.hoisted(() => ({ pushes: false, view: null as OrbitView | null }));
vi.mock('../../simulator/SimulatorViewport', async () => {
  const { useImperativeHandle } = await import('react');
  const { setUprightView } = await import('../../paper3d/orbit/simulatorOrbit');
  return {
    SimulatorViewport: (props: typeof viewport) => {
      viewport = props;
      useImperativeHandle(props.ref, () => ({
        setView: (view: OrbitView) => {
          handle.view = view;
          if (handle.pushes) props.pushCamera(view, 1200, 800);
        },
        presentBitmap: () => undefined,
        // The orbit camera's: the picture held, screen up the axis an orbit turns about.
        setUpright: () => {
          if (!handle.pushes || !handle.view) return;
          handle.view = setUprightView(handle.view);
          props.pushCamera(handle.view, 1200, 800);
        },
        resetView: () => undefined,
        zoomBy: () => undefined,
        showFrame: () => undefined,
        setModel: () => undefined,
        cancelToolGesture: () => false,
        pickDrawnFaces: () => null,
        drawnCamera: () => null,
      }));
      // The host's layers come after the canvas, as the viewport renders them (`overlay`).
      return (
        <>
          <canvas aria-label={props.ariaLabel} className={props.className} />
          {props.overlay}
        </>
      );
    },
  };
});
/** The cancel Escape would run (`registerDiagramGestureCancel`): the view's, while it holds one. */
const escape = vi.hoisted(() => ({ cancel: null as null | (() => boolean) }));
vi.mock('../../diagram/useDiagramShortcuts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/useDiagramShortcuts')>()),
  registerDiagramGestureCancel: (cancel: () => boolean) => {
    escape.cancel = cancel;
    return () => {
      if (escape.cancel === cancel) escape.cancel = null;
    };
  },
}));

/** One of the kernel's own folded models (`paper3d/__fixtures__`). */
const renderModel = (name: string) =>
  JSON.parse(
    readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'paper3d', '__fixtures__', name),
      'utf8'
    )
  ) as OristudioCpFolded3dRenderModel;

const HINGE = renderModel('hinge_90.rendermodel.json');
const BOX_90 = renderModel('box_90.rendermodel.json');

const TOLERANCES: OristudioCpFold3dTolerances = {
  angle_radians: 1e-7,
  distance_relative: 1e-6,
  flat_snap_degrees: 1e-6,
  overlap_area_relative: 1e-9,
};

/** The stage's box, CSS px. */
const BOX = { width: 600, height: 400 };

let root: Root;
let host: HTMLDivElement;
let props: ComponentProps<typeof DiagramPose3dView>;

function show(patch: Partial<typeof props> = {}) {
  props = { ...props, ...patch };
  act(() => root.render(<DiagramPose3dView {...props} />));
}

/** The worker's frame for a camera asked, presented as the runtime presents it: drawn from the view's settings. */
function paint(view: OrbitView, width: number, height: number) {
  const mesh = worker.mesh!;
  const camera = drawnCamera(
    { view, center: mesh.center, radius: mesh.radius, width, height },
    width,
    height
  );
  worker.onFrame!({ close: () => undefined } as unknown as ImageBitmap, camera, {
    mesh,
    settings: viewport.renderSettings ?? null,
  });
}

/** A Shift-drag from the step's default camera, `dx` px along. */
function rolledFromDefault(dx: number): SimulatorOrbitView {
  const start = folded3dWindowView(DEFAULT_FOLDED_3D_CAMERA);
  return nextSimulatorRollView(
    start,
    { x: 0, y: 0, yaw: start.yaw, pitch: start.pitch, roll: 0 },
    { x: dx, y: 0 }
  );
}

const plane = () => host.querySelector<HTMLElement>('[data-fold-floor-plane]')!;

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    ...BOX,
    left: 0,
    top: 0,
    right: BOX.width,
    bottom: BOX.height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  worker.setCamera.mockReset();
  worker.status = 'ready';
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  props = {
    stepId: 'step-3d',
    view: { model: HINGE, aux: null },
    camera: DEFAULT_FOLDED_3D_CAMERA,
    style: DEFAULT_DIAGRAM_STYLE,
    onCamera: vi.fn(),
    ghost: null,
    fallback: <img src="fallback.svg" alt="" />,
  };
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

it('lays the floor on the stage under the canvas, told each camera before the worker, so even a frame back at once shows it', () => {
  show();
  const stage = host.querySelector<HTMLElement>('[data-under]');
  expect(stage).not.toBeNull();
  const floor = stage!.querySelector('[data-fold-floor][data-ground="stage"]');
  expect(floor).not.toBeNull();
  // Under the canvas: before it on the stage, which paints them in that order.
  const canvas = stage!.querySelector('canvas')!;
  expect(floor!.compareDocumentPosition(canvas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(plane().style.display).toBe('');
  // A worker that paints the camera inside the ask: the floor already has it.
  worker.setCamera.mockImplementation(paint);
  act(() => viewport.pushCamera(folded3dWindowView(DEFAULT_FOLDED_3D_CAMERA), 1200, 800));
  expect(worker.setCamera).toHaveBeenCalledOnce();
  expect(plane().style.display).toBe('block');
});

it('moves the floor with the frame on screen, not with the camera asked', () => {
  show();
  act(() => viewport.pushCamera(folded3dWindowView(DEFAULT_FOLDED_3D_CAMERA), 1200, 800));
  expect(plane().style.display).toBe('');
  const [first] = worker.setCamera.mock.calls;
  act(() => paint(...(first as [OrbitView, number, number])));
  const atFirst = plane().style.transform;
  expect(atFirst).not.toBe('');
  // The next camera asked: the floor stays with the frame on screen until the worker paints it.
  act(() => viewport.pushCamera(rolledFromDefault(90), 1200, 800));
  expect(plane().style.transform).toBe(atFirst);
  act(() => paint(...(worker.setCamera.mock.lastCall as [OrbitView, number, number])));
  expect(plane().style.transform).not.toBe(atFirst);
});

it('lays no floor on a stage that comes back after the worker failed, until its canvas is painted', () => {
  show();
  worker.setCamera.mockImplementation(paint);
  act(() => viewport.pushCamera(folded3dWindowView(DEFAULT_FOLDED_3D_CAMERA), 1200, 800));
  expect(plane().style.display).toBe('block');
  const asked = worker.setCamera.mock.lastCall as [OrbitView, number, number];
  // No GPU context for a load: the stored picture replaces the stage, its canvas and the floor on it.
  worker.status = 'error';
  show();
  expect(host.querySelector('[data-under]')).toBeNull();
  expect(host.querySelector('img[src="fallback.svg"]')).not.toBeNull();
  // Another model while the picture shows (the runtime says `loading` once its effect runs): a new
  // stage, whose canvas is blank.
  show({ view: { model: BOX_90, aux: null } });
  worker.status = 'loading';
  show();
  expect(host.querySelector('[data-under]')).not.toBeNull();
  // No paper on it yet, so no floor: never the last model's, at that model's height.
  expect(plane().style.display).toBe('');
  // The new model's first frame, at the camera last asked (asked again for this model), brings it back.
  act(() => paint(...asked));
  expect(plane().style.display).toBe('block');
});

it('changes nothing a capture is built from: the camera it reports, roll kept, and the mesh it shares', () => {
  const view = rolledFromDefault(80);
  const kept = withRollAbsorbed(view);
  const expected: FoldedFigureCamera = {
    yaw: kept.yaw,
    pitch: kept.pitch,
    zoom: kept.zoom,
    orient: kept.orient!,
  };
  // The scene the step's capture builds from a camera (`folded3dFigureScene`), before any view is up.
  const figure = (camera: FoldedFigureCamera): Folded3dSceneFigure => ({
    camera,
    displayStyle: 'Paper5',
    folded3d: { verdict: { verdict: 'folded' }, diagnostics: { tolerances: TOLERANCES } },
  });
  const options = { style: diagramPaperStyle(DEFAULT_DIAGRAM_STYLE), space: 'document' as const };
  const before = folded3dFigureScene(figure(expected), HINGE, options);
  expect(before).not.toBeNull();
  const onCamera = vi.fn();
  show({ onCamera });
  // The view draws the mesh the captures of its model build, which the floor reads and never writes.
  const shared = folded3dSceneMesh(HINGE, null);
  expect(shared.kind === 'mesh' && worker.mesh === shared.mesh).toBe(true);
  const positions = Float32Array.from(worker.mesh!.positions);
  worker.setCamera.mockImplementation(paint);
  act(() => viewport.pushCamera(view, 1200, 800));
  expect(plane().style.display).toBe('block');
  // The worker draws the roll; the step keeps it in its orient (L4).
  expect(worker.setCamera.mock.lastCall![0]).toMatchObject({ roll: view.roll });
  expect(onCamera).toHaveBeenLastCalledWith(expected);
  expect(worker.mesh!.positions).toEqual(positions);
  expect(folded3dFigureScene(figure(onCamera.mock.lastCall![0]), HINGE, options)).toEqual(before);
});

describe('Turn Model on the view (section 6)', () => {
  beforeEach(() => {
    // jsdom draws no canvas: the rings' layers find no context, and draw nothing.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => {
    handle.pushes = false;
    handle.view = null;
  });

  const stageCanvas = () => host.querySelector<HTMLCanvasElement>('canvas[aria-label]')!;
  const hint = () => host.querySelector('[data-under] > p')?.textContent;

  /** The rings the frame painted for `camera` shows, at no turn: what the view's rings are drawn from. */
  function ringsAt(camera: CameraUniforms): TurnRingsDrawn {
    const kept = withRollAbsorbed(folded3dWindowView(DEFAULT_FOLDED_3D_CAMERA));
    const room = roomRotation({ yaw: kept.yaw, pitch: kept.pitch, roll: 0 });
    return turnRingsDrawn(camera, room, TURN_RING_RADIUS * worker.mesh!.radius, TURN_NONE);
  }

  /** A sample on the spin ring's near half, as far from the other rings as any: where a press takes spin. */
  function onSpinRing(drawn: TurnRingsDrawn, from = 0): { x: number; y: number; index: number } {
    const spin = drawn.rings.spin.samples;
    const others = [...drawn.rings.leftRight.samples, ...drawn.rings.frontBack.samples];
    let best = { x: 0, y: 0, index: -1, clear: -1 };
    for (let i = from; i + 1 < spin.length; i += 1) {
      if (isTurnRingSegmentFar(spin, i)) continue;
      const clear = Math.min(...others.map((s) => Math.hypot(s.x - spin[i]!.x, s.y - spin[i]!.y)));
      if (clear > best.clear) best = { ...spin[i]!, index: i, clear };
    }
    return best;
  }

  /** A pointer event at drawn px `at` of a frame `width` px wide, on the stage's canvas. */
  function pointer(type: string, at: { x: number; y: number }, width: number) {
    const scale = BOX.width / width;
    const canvas = stageCanvas();
    return {
      type,
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      shiftKey: false,
      clientX: at.x * scale,
      clientY: at.y * scale,
      currentTarget: canvas,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
    } as unknown as ReactPointerEvent;
  }

  it('changes nothing with Turn Model off: no rings, nothing lent the viewport, and the orbit’s hint', () => {
    show();
    expect(host.querySelector('[data-fold-rings]')).toBeNull();
    expect(viewport.gesture).toBeUndefined();
    expect(viewport.overlay).toBeUndefined();
    expect(hint()).toBe('Drag to turn · Double-click to reset');
    expect(openPoseTurnOf('step-3d')).toBeNull();
  });

  it('lays the far halves over the floor under the canvas, the near halves over it, lends the press, and says how to turn it', () => {
    show({ turnModel: true });
    const stage = host.querySelector<HTMLElement>('[data-under]')!;
    const floor = stage.querySelector('[data-fold-floor]')!;
    const far = stage.querySelector('[data-fold-rings="far"]')!;
    const near = stage.querySelector('[data-fold-rings="near"]')!;
    const canvas = stageCanvas();
    const follows = (a: Element, b: Element) =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    // Floor, far halves, the paper, the near halves: the order the stage paints them in (L19).
    expect(follows(floor, far)).toBe(true);
    expect(follows(far, canvas)).toBe(true);
    expect(follows(canvas, near)).toBe(true);
    // In the stage's inks, as the floor wears the stage's look: its white is every theme's.
    expect(far.getAttribute('data-ground')).toBe('stage');
    expect(near.getAttribute('data-ground')).toBe('stage');
    expect(viewport.gesture).toBeDefined();
    expect(hint()).toBe('Drag a ring to turn the model · Drag elsewhere to turn the view');
    // Off again: as it was.
    show({ turnModel: false });
    expect(host.querySelector('[data-fold-rings]')).toBeNull();
    expect(viewport.gesture).toBeUndefined();
  });

  it('turns the model by the camera as a ring is dragged, says the rings turned it, and Escape puts it back', () => {
    const onCamera = vi.fn();
    show({ turnModel: true, onCamera });
    handle.pushes = true;
    worker.setCamera.mockImplementation(paint);
    const start = folded3dWindowView(DEFAULT_FOLDED_3D_CAMERA);
    act(() => viewport.pushCamera(start, 1200, 800));
    const frame = worker.setCamera.mock.lastCall as [OrbitView, number, number];
    const camera = drawnCamera(
      {
        view: frame[0],
        center: worker.mesh!.center,
        radius: worker.mesh!.radius,
        width: 1200,
        height: 800,
      },
      1200,
      800
    );
    // The Step pane's fields have the turn once the frame is on screen.
    expect(openPoseTurnOf('step-3d')?.turn).toEqual(TURN_NONE);
    const canvas = stageCanvas();
    canvas.setPointerCapture = vi.fn();
    canvas.hasPointerCapture = vi.fn(() => true);
    canvas.releasePointerCapture = vi.fn();
    const rings = ringsAt(camera);
    const grab = onSpinRing(rings);
    const gesture = viewport.gesture!;
    let took = false;
    act(() => {
      took = gesture.down(pointer('pointerdown', grab, camera.width));
    });
    expect(took).toBe(true);
    // Along the ring, a few samples on: the model spins, its yaw, pitch and zoom kept.
    const along =
      rings.rings.spin.samples[(grab.index + 6) % (rings.rings.spin.samples.length - 1)]!;
    act(() => {
      gesture.move(pointer('pointermove', along, camera.width));
    });
    const [moved, turned] = onCamera.mock.lastCall as [FoldedFigureCamera, string];
    expect(turned).toBe('rings');
    expect(moved).toMatchObject({ yaw: start.yaw, pitch: start.pitch, zoom: start.zoom });
    const spin = openPoseTurnOf('step-3d')!.turn!;
    expect(spin.spin).not.toBe(0);
    expect(spin).toEqual({ frontBack: 0, leftRight: 0, spin: spin.spin });
    expect(moved.orient).toEqual(poseTurnOrient(spin, undefined));
    // Escape mid-drag: the camera it was taken at, nothing said to have turned it.
    expect(escape.cancel?.()).toBe(true);
    expect(onCamera).toHaveBeenLastCalledWith(DEFAULT_FOLDED_3D_CAMERA);
    expect(openPoseTurnOf('step-3d')?.turn).toEqual(TURN_NONE);
    // The rest of the drag does nothing; letting go ends it.
    const reported = onCamera.mock.calls.length;
    act(() => {
      gesture.move(pointer('pointermove', grab, camera.width));
      gesture.end(pointer('pointerup', grab, camera.width));
    });
    expect(onCamera).toHaveBeenCalledTimes(reported);
    expect(escape.cancel?.()).toBe(false);
  });

  it('counts from where the model is when Turn Model comes on, and again from the upright the live view’s Set Upright sets (L13)', () => {
    let live: { setUpright: () => void } | null = null;
    const registerLiveView = (view: { setUpright: () => void }) => {
      live = view;
      return () => {
        live = null;
      };
    };
    const onCamera = vi.fn();
    const turned: FoldedFigureCamera = {
      ...DEFAULT_FOLDED_3D_CAMERA,
      orient: poseTurnOrient({ frontBack: 30, leftRight: 0, spin: 50 }, undefined)!,
    };
    show({ turnModel: true, camera: turned, registerLiveView, onCamera });
    handle.pushes = true;
    worker.setCamera.mockImplementation(paint);
    const start = folded3dWindowView(turned);
    handle.view = start;
    act(() => viewport.pushCamera(start, 1200, 800));
    // On at a turned camera: 0 there.
    expect(openPoseTurnOf('step-3d')?.turn).toEqual(TURN_NONE);
    act(() => openPoseTurnOf('step-3d')!.setRing('spin', 30));
    expect(openPoseTurnOf('step-3d')?.turn).toEqual({ frontBack: 0, leftRight: 0, spin: 30 });
    const reported = onCamera.mock.calls.length;
    act(() => live!.setUpright());
    // The upright camera is reported as Set Upright always reports it, and the count starts there.
    expect(onCamera).toHaveBeenCalledTimes(reported + 1);
    expect((onCamera.mock.lastCall as [FoldedFigureCamera])[0]).toMatchObject({
      yaw: 0,
      pitch: -Math.PI / 2,
    });
    expect(openPoseTurnOf('step-3d')?.turn).toEqual(TURN_NONE);
  });
});
