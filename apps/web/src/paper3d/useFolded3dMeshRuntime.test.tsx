import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Folded3dMeshRuntime } from './useFolded3dMeshRuntime';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraUniforms, RenderSettings } from '@treemaker/origami-simulator';
import type { Folded3dMesh } from './folded3dMesh';
import type { SpatialFaceFills } from './spatialFaceFills';
import { useFolded3dMeshRuntime } from './useFolded3dMeshRuntime';
type Frame = { bitmap: ImageBitmap | null; camera?: CameraUniforms } | null;
const mock = vi.hoisted(() => ({
  token: 0,
  frames: [] as ((frame: Frame) => void)[],
  failures: [] as ((error: Error) => void)[],
  client: {
    attachBitmapOutput: vi.fn(async () => {}),
    loadFolded3dMesh: vi.fn(async () => ({
      token: ++mock.token,
      shallowDepthBuffer: false,
    })),
    releaseFolded3dMesh: vi.fn(async () => {}),
    setFolded3dMeshRenderSettings: vi.fn(
      () =>
        new Promise<{ bitmap: ImageBitmap | null } | null>(
          (resolve, reject) => {
            mock.frames.push(resolve);
            mock.failures.push(reject);
          }
        )
    ),
    setFolded3dMeshCamera: vi.fn(
      () =>
        new Promise<{ bitmap: ImageBitmap | null } | null>(
          (resolve, reject) => {
            mock.frames.push(resolve);
            mock.failures.push(reject);
          }
        )
    ),
  },
}));
vi.mock('../store/workspaceStore/simulatorRuntime', () => ({
  retainSimulatorClient: () => mock.client,
  releaseSimulatorClient: () => {},
}));
vi.mock('../simulator/useSimulatorPerfLog', () => ({
  useSimulatorPerfLog: () => {},
}));
vi.mock('./folded3dWindow', () => ({
  folded3dMeshPayload: () => ({ payload: {}, transferables: [] }),
}));

beforeEach(() => {
  mock.frames.length = 0;
  mock.failures.length = 0;
  mock.token = 0;
  vi.clearAllMocks();
});

const camera = (yaw: number) => ({ yaw, pitch: 0, zoom: 1 });
const bitmap = () => ({ close: vi.fn() }) as unknown as ImageBitmap;
async function mount() {
  const present = vi.fn();
  let current: Folded3dMeshRuntime;
  const root = createRoot(document.createElement('div'));
  function Harness({ mesh }: { mesh: Folded3dMesh | null }) {
    current = useFolded3dMeshRuntime({ mesh, onFrame: present });
    return null;
  }
  const render = (mesh: Folded3dMesh | null) =>
    act(async () => root.render(<Harness mesh={mesh} />));
  await render({} as Folded3dMesh);
  return {
    present,
    get runtime() {
      return current!;
    },
    render,
    unmount: () => act(async () => root.unmount()),
  };
}

it('presents slow completed frames during input and sends only the newest waiting camera', async () => {
  const h = await mount();
  act(() => {
    for (let yaw = 0; yaw < 100; yaw++)
      h.runtime.setCamera(camera(yaw), 100 + yaw, 100);
  });
  expect(mock.client.setFolded3dMeshCamera).toHaveBeenCalledTimes(1);
  const first = bitmap();
  const drawnWith = { width: 100, height: 100 } as CameraUniforms;
  await act(async () => mock.frames[0]!({ bitmap: first, camera: drawnWith }));
  expect(h.present).toHaveBeenCalledExactlyOnceWith(first, drawnWith);
  expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
    1,
    { view: camera(99), width: 199, height: 100 },
    undefined
  );
  act(() => {
    for (let yaw = 100; yaw < 200; yaw++)
      h.runtime.setCamera(camera(yaw), 300, 200);
  });
  expect(mock.client.setFolded3dMeshCamera).toHaveBeenCalledTimes(2);
  await act(async () => mock.frames[1]!({ bitmap: bitmap() }));
  expect(h.present).toHaveBeenCalledTimes(2);
  expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
    1,
    { view: camera(199), width: 300, height: 200 },
    undefined
  );
  await act(async () => mock.frames[2]!({ bitmap: bitmap() }));
  expect(h.present).toHaveBeenCalledTimes(3);
  expect(mock.client.setFolded3dMeshCamera).toHaveBeenCalledTimes(3);
  await h.unmount();
});

it.each(['bitmap', 'eviction'] as const)(
  'ignores a late %s from a replaced mesh without releasing its new queue',
  async (reply) => {
    const h = await mount();
    act(() => h.runtime.setCamera(camera(0), 100, 100));
    await h.render({} as Folded3dMesh);
    act(() => h.runtime.setCamera(camera(1), 100, 100));
    const late = bitmap();
    await act(async () =>
      mock.frames[0]!(reply === 'bitmap' ? { bitmap: late } : null)
    );
    expect(late.close).toHaveBeenCalledTimes(reply === 'bitmap' ? 1 : 0);
    expect(h.present).not.toHaveBeenCalled();
    expect(mock.client.loadFolded3dMesh).toHaveBeenCalledTimes(2);
    expect(mock.client.setFolded3dMeshCamera).toHaveBeenCalledTimes(2);
    await act(async () => mock.frames[1]!({ bitmap: bitmap() }));
    expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
      2,
      { view: camera(1), width: 100, height: 100 },
      undefined
    );
    await h.unmount();
    const afterUnmount = bitmap();
    await act(async () => mock.frames[2]!({ bitmap: afterUnmount }));
    expect(afterUnmount.close).toHaveBeenCalledOnce();
  }
);

it('coalesces settings and camera together, including settings-only initialization', async () => {
  const h = await mount();
  const initial = { displacementScale: 0.5 } as RenderSettings;
  const latest = { displacementScale: 2 } as RenderSettings;
  act(() => {
    h.runtime.setRenderSettings(initial);
    h.runtime.setCamera(camera(1), 200, 300);
    h.runtime.setRenderSettings(latest);
  });
  expect(
    mock.client.setFolded3dMeshRenderSettings
  ).toHaveBeenCalledExactlyOnceWith(1, initial);
  expect(mock.client.setFolded3dMeshCamera).not.toHaveBeenCalled();
  await act(async () => mock.frames[0]!({ bitmap: null }));
  expect(mock.client.setFolded3dMeshCamera).toHaveBeenCalledExactlyOnceWith(
    1,
    { view: camera(1), width: 200, height: 300 },
    latest
  );
  await act(async () => mock.frames[1]!({ bitmap: bitmap() }));
  act(() => h.runtime.setRenderSettings(initial));
  expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
    1,
    { view: camera(1), width: 200, height: 300 },
    initial
  );
  await h.unmount();
});

it('recovers an evicted mesh with the latest camera and settings', async () => {
  const h = await mount();
  const settings = { displacementScale: 2 } as RenderSettings;
  act(() => {
    h.runtime.setCamera(camera(0), 100, 100);
    h.runtime.setCamera(camera(2), 200, 200);
    h.runtime.setRenderSettings(settings);
  });
  await act(async () => mock.frames[0]!(null));
  expect(mock.client.loadFolded3dMesh).toHaveBeenCalledTimes(2);
  expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
    2,
    { view: camera(2), width: 200, height: 200 },
    settings
  );
  expect(h.runtime.status).toBe('ready');
  await h.unmount();
});

it('releases the queue on failure and still sends the trailing view', async () => {
  const h = await mount();
  act(() => {
    h.runtime.setCamera(camera(0), 100, 100);
    h.runtime.setCamera(camera(1), 100, 100);
  });
  await act(async () => mock.failures[0]!(new Error('snapshot failed')));
  expect(mock.client.setFolded3dMeshCamera).toHaveBeenCalledTimes(2);
  await act(async () => mock.frames[1]!({ bitmap: bitmap() }));
  expect(h.present).toHaveBeenCalledOnce();
  await h.unmount();
});

describe('options for a pane that pans, tints and picks', () => {
  const drawn = (width: number) =>
    ({ width, height: 100, scale: 1 }) as unknown as CameraUniforms;
  const fills: SpatialFaceFills = [
    { faces: [0, 2], color: [0.3, 0.7, 0.6], mix: 0.3 },
  ];

  it('sends the principal point with the camera, and none when absent', async () => {
    const h = await mount();
    act(() => h.runtime.setCamera(camera(0), 100, 80, [10, -5]));
    expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
      1,
      { view: camera(0), width: 100, height: 80, principal: [10, -5] },
      undefined
    );
    await act(async () => mock.frames[0]!({ bitmap: bitmap() }));
    act(() => h.runtime.setCamera(camera(1), 100, 80));
    const sent = mock.client.setFolded3dMeshCamera.mock.calls.at(-1) as unknown[];
    expect(sent[1]).toEqual({ view: camera(1), width: 100, height: 80 });
    expect('principal' in (sent[1] as object)).toBe(false);
    await h.unmount();
  });

  it('hands every frame over with the camera it was drawn with', async () => {
    const h = await mount();
    act(() => {
      h.runtime.setCamera(camera(0), 100, 100);
      h.runtime.setCamera(camera(1), 120, 100);
    });
    const first = bitmap();
    await act(async () => mock.frames[0]!({ bitmap: first, camera: drawn(100) }));
    // The frame on screen is the first one's, though a newer camera was asked for.
    expect(h.present).toHaveBeenLastCalledWith(first, drawn(100));
    const second = bitmap();
    await act(async () => mock.frames[1]!({ bitmap: second, camera: drawn(120) }));
    expect(h.present).toHaveBeenLastCalledWith(second, drawn(120));
    await h.unmount();
  });

  it('sends fills once, with the next frame, and never again with a camera', async () => {
    const h = await mount();
    act(() => {
      h.runtime.setCamera(camera(0), 100, 100);
      h.runtime.setFaceFills(fills);
    });
    // The first message left before the fills were set; they wait for the next.
    expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
      1,
      { view: camera(0), width: 100, height: 100 },
      undefined
    );
    await act(async () => mock.frames[0]!({ bitmap: bitmap() }));
    expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
      1,
      { view: camera(0), width: 100, height: 100 },
      undefined,
      fills
    );
    await act(async () => mock.frames[1]!({ bitmap: bitmap() }));
    // The same list again is no change; an orbit carries none.
    act(() => {
      h.runtime.setFaceFills(fills);
      h.runtime.setCamera(camera(1), 100, 100);
    });
    expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
      1,
      { view: camera(1), width: 100, height: 100 },
      undefined
    );
    await act(async () => mock.frames[2]!({ bitmap: bitmap() }));
    // Null clears them, and says so.
    act(() => h.runtime.setFaceFills(null));
    expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
      1,
      { view: camera(1), width: 100, height: 100 },
      undefined,
      null
    );
    await h.unmount();
  });

  it('holds fills set before any camera until there is something to draw', async () => {
    const h = await mount();
    act(() => h.runtime.setFaceFills(fills));
    expect(mock.client.setFolded3dMeshCamera).not.toHaveBeenCalled();
    expect(mock.client.setFolded3dMeshRenderSettings).not.toHaveBeenCalled();
    const settings = { displacementScale: 0 } as RenderSettings;
    act(() => h.runtime.setRenderSettings(settings));
    expect(
      mock.client.setFolded3dMeshRenderSettings
    ).toHaveBeenCalledExactlyOnceWith(1, settings, fills);
    await h.unmount();
  });

  it('gives a reloaded mesh the fills its predecessor had', async () => {
    const h = await mount();
    act(() => {
      h.runtime.setFaceFills(fills);
      h.runtime.setCamera(camera(0), 100, 100);
    });
    expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
      1,
      { view: camera(0), width: 100, height: 100 },
      undefined,
      fills
    );
    // Evicted: the worker's new mesh starts with no fills.
    await act(async () => mock.frames[0]!(null));
    expect(mock.client.loadFolded3dMesh).toHaveBeenCalledTimes(2);
    expect(mock.client.setFolded3dMeshCamera).toHaveBeenLastCalledWith(
      2,
      { view: camera(0), width: 100, height: 100 },
      undefined,
      fills
    );
    await h.unmount();
  });
});
