import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  viewRotationFor,
  type CameraUniforms,
  type FoldDocument,
  type OrbitView,
} from '@treemaker/origami-simulator';
import { FRAMING_MEASURE_MS } from './framingFollow';
import type {
  SimulatorFramePayload,
  SimulatorLoadOptions,
  SimulatorWorkerApi,
} from './simulatorSession';

/**
 * What a session's frames say when the worker draws them: the camera each was
 * drawn with, and the paper the framing measured for a host that asked.
 *
 * Node has no WebGL2, so the GPU solver here is the reference solver under the
 * GPU solver's name. It steps the same paper, draws nothing, and keeps the
 * cameras it was asked to draw with — which is all this file asks about. The
 * drawing itself is `bench:gpu-parity`'s, in a real browser.
 */
const drawn: CameraUniforms[] = [];
const BUFFER = 1024;

vi.mock('@treemaker/origami-simulator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@treemaker/origami-simulator')>();
  class StandInGpuSolver extends actual.ReferenceSolver {
    private readonly nodes: number;
    constructor(_canvas: unknown, ...args: ConstructorParameters<typeof actual.ReferenceSolver>) {
      super(...args);
      this.nodes = args[0].prepared.vertexCount;
    }
    static isSupported() {
      return true;
    }
    get vertexCount() {
      return this.nodes;
    }
    get drawingBufferSize() {
      return { width: BUFFER, height: BUFFER };
    }
    onContextLost() {
      return () => undefined;
    }
    setHighlightTriangles() {}
    setEmphasisTriangles() {}
    setFoldedOrder() {}
    render(camera: CameraUniforms) {
      drawn.push(camera);
    }
  }
  return { ...actual, WebglSolver: StandInGpuSolver };
});

const { createSimulatorSession } = await import('./simulatorSession');

/** A square with a mountain across its diagonal. */
const SHEET: FoldDocument = {
  vertices_coords: [
    [-1, -1, 0],
    [1, -1, 0],
    [1, 1, 0],
    [-1, 1, 0],
  ],
  edges_vertices: [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [0, 2],
  ],
  edges_assignment: ['B', 'B', 'B', 'B', 'M'],
  edges_foldAngle: [null, null, null, null, -150],
  faces_vertices: [
    [0, 1, 2],
    [0, 2, 3],
  ],
};

const WIDTH = 400;
const HEIGHT = 300;
const SIDE: OrbitView = { yaw: 0.7, pitch: 0.4, zoom: 1.5 };

let session: SimulatorWorkerApi;
let now = 0;

beforeEach(() => {
  drawn.length = 0;
  now = 1_000;
  // The framing measures on a clock, and these tests say what time it is.
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        public width: number,
        public height: number
      ) {}
    }
  );
  vi.stubGlobal('createImageBitmap', async () => ({ close: () => undefined }));
  session = createSimulatorSession();
  session.dispose();
  session.attachBitmapOutput(WIDTH, HEIGHT);
});

afterEach(() => {
  session.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function load(options: SimulatorLoadOptions = {}) {
  const info = session.load(SHEET, {
    framing: 'shape',
    view: { camera: { view: SIDE, width: WIDTH, height: HEIGHT } },
    ...options,
  });
  expect(info.backend).toBe('webgl2');
  return info;
}

async function frame(steps = 0): Promise<SimulatorFramePayload> {
  const payload = await session.settle(steps, {});
  if (!payload) throw new Error('expected a frame, got a stale-session null');
  return payload;
}

/** The paper where the solver holds it now. */
function paper(): number[] {
  return Array.from(new Float32Array(session.exportGeometry().positions));
}

function measured(payload: SimulatorFramePayload): number[] | null {
  return payload.measured && Array.from(new Float32Array(payload.measured));
}

describe('the camera a frame was drawn with', () => {
  it('goes with every frame the worker draws, in the pixels it was drawn in', async () => {
    load();
    const payload = await frame();

    expect(payload.positions).toBeNull();
    expect(payload.bitmap).not.toBeNull();
    expect(payload.camera).toEqual(drawn.at(-1));
    expect(payload.camera).toMatchObject({ width: WIDTH, height: HEIGHT });
    expect(payload.camera?.rotation).toEqual(viewRotationFor(SIDE));
  });

  it('goes with a frame drawn again for a new camera, new settings or new pins', async () => {
    load();
    await frame();

    const turned: OrbitView = { yaw: -0.3, pitch: 1.1, zoom: 2 };
    const orbited = await session.setCamera({ view: turned, width: WIDTH, height: HEIGHT });
    expect(orbited?.bitmap).not.toBeNull();
    expect(orbited?.camera).toEqual(drawn.at(-1));
    expect(orbited?.camera.rotation).toEqual(viewRotationFor(turned));

    const restyled = await session.setRenderSettings({} as never);
    expect(restyled?.bitmap).not.toBeNull();
    expect(restyled?.camera).toEqual(orbited?.camera);

    const pinned = await session.setPinnedFaces([0]);
    expect(pinned).toMatchObject({ applied: 1, dropped: 0 });
    expect(pinned?.camera).toEqual(orbited?.camera);
  });

  it('goes with a frame drawn again to light up the pin a row points at', async () => {
    load();
    const before = await frame();
    const frames = drawn.length;

    const lit = await session.setEmphasizedFaces([0]);
    expect(drawn).toHaveLength(frames + 1);
    expect(lit?.bitmap).not.toBeNull();
    expect(lit?.camera).toEqual(before.camera);
  });
});

describe('the paper a frame measured', () => {
  it('is left out for a host that did not ask', async () => {
    load();
    expect((await frame()).measured).toBeNull();
  });

  it('goes with the frames that measured it, as it was drawn, and no others', async () => {
    load({ sendMeasured: true });
    const first = await frame();
    expect(measured(first)).toEqual(paper());

    // Folding on, but measured a moment ago.
    session.setFoldPercent(60);
    now += FRAMING_MEASURE_MS / 2;
    expect((await frame(40)).measured).toBeNull();

    now += FRAMING_MEASURE_MS;
    const later = await frame(40);
    expect(measured(later)).toEqual(paper());
    expect(measured(later)).not.toEqual(measured(first));
  });

  it('is measured once more as the paper comes to rest, and then not again', async () => {
    load({ sendMeasured: true, solver: { foldPercent: 60 } });
    await frame(20);

    // At rest within the wait between two measures.
    now += 1;
    const rested = await frame(20_000);
    expect(rested.converged).toBe(true);
    expect(measured(rested)).toEqual(paper());

    now += 1;
    expect((await frame()).measured).toBeNull();
  });

  it('is measured again when a stored shape is put back, however lately it was', async () => {
    load({ sendMeasured: true, solver: { foldPercent: 60 } });
    await frame(20_000);
    const read = session.readShape();
    if (read === null || typeof read === 'string') throw new Error(`expected a shape: ${read}`);

    session.setFoldPercent(10);
    now += FRAMING_MEASURE_MS;
    const lower = await frame(20_000);
    expect(lower.converged).toBe(true);

    // The shape is at rest as it lands, so the clock alone would not ask.
    session.restoreShape({ foldPercent: 60, shape: read });
    now += 1;
    const restored = await frame();
    expect(restored.converged).toBe(true);
    expect(measured(restored)).toEqual(paper());
    expect(measured(restored)).not.toEqual(measured(lower));
  });

  it('is measured again when the paper is laid flat', async () => {
    load({ sendMeasured: true, solver: { foldPercent: 60 } });
    await frame(20_000);

    session.reset();
    now += 1;
    const flat = await frame(20_000);
    expect(flat.converged).toBe(true);
    expect(measured(flat)).toEqual(paper());
  });
});
