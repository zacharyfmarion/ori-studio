import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CameraUniforms, OrbitView } from '@treemaker/origami-simulator';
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
vi.mock('../../simulator/SimulatorViewport', () => ({
  SimulatorViewport: (props: typeof viewport) => {
    viewport = props;
    return <canvas aria-label={props.ariaLabel} className={props.className} />;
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
