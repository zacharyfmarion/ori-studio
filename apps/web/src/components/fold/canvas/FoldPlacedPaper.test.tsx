import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraUniforms } from '@treemaker/origami-simulator';
import type { FoldPlacedLayer } from '../../../fold/canvas/placed/useFoldPlacedPane';
import type { Folded3dMeshStatus } from '../../../paper3d/useFolded3dMeshRuntime';

/**
 * The folded pane's 3D view picks its drawer: the core's GPU runtime only on
 * the `gpu` drawer; a mesh the worker cannot load hands the layer to the
 * `cpu` drawer, with no error shown; a mesh swapped for another (the spread
 * mesh over the rest mesh) keeps the last frame up without the loading mark.
 */

const runtime = vi.hoisted(() => ({
  status: 'loading' as Folded3dMeshStatus,
  mounted: 0,
  onFrame: null as ((bitmap: ImageBitmap, camera: CameraUniforms) => void) | null,
  // Stable, as the runtime's own callbacks are.
  setCamera: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock('../../../paper3d/useFolded3dMeshRuntime', () => ({
  useFolded3dMeshRuntime: (options: {
    onFrame: (bitmap: ImageBitmap, camera: CameraUniforms) => void;
  }) => {
    runtime.mounted += 1;
    runtime.onFrame = options.onFrame;
    return {
      status: runtime.status,
      shallowDepthBuffer: false,
      setCamera: runtime.setCamera,
      invalidate: runtime.invalidate,
      setRenderSettings: () => undefined,
      setFaceFills: () => undefined,
    };
  },
}));
vi.mock('../../../analytics/useFold3dViewShownEvent', () => ({
  useFold3dViewShownEvent: () => undefined,
}));

const { FoldPlacedPaper } = await import('./FoldPlacedPaper');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  runtime.status = 'loading';
  runtime.mounted = 0;
  runtime.onFrame = null;
  runtime.setCamera.mockClear();
  runtime.invalidate.mockClear();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

function layerOf(
  drawer: FoldPlacedLayer['drawer'],
  failed = vi.fn(),
  paint = vi.fn()
): FoldPlacedLayer {
  return {
    canvasRef: { current: null },
    onFrame: () => undefined,
    mesh: {} as FoldPlacedLayer['mesh'],
    settings: {} as FoldPlacedLayer['settings'],
    paint,
    attach: () => undefined,
    drawer,
    cpu: { subscribe: () => () => undefined, shown: () => null },
    failed,
    fills: null,
    floor: { subscribe: () => () => undefined, shown: () => null },
  };
}

function mount(layer: FoldPlacedLayer) {
  const statuses: Folded3dMeshStatus[] = [];
  act(() =>
    root?.render(<FoldPlacedPaper layer={layer} onStatus={(status) => statuses.push(status)} />)
  );
  return statuses;
}

describe('FoldPlacedPaper', () => {
  it('runs the core’s GPU runtime only on the GPU drawer', () => {
    const waiting = mount(layerOf(null));
    expect(runtime.mounted).toBe(0);
    expect(waiting.at(-1)).toBe('loading');
    const cpu = mount(layerOf('cpu'));
    expect(runtime.mounted).toBe(0);
    expect(cpu.at(-1)).toBe('ready');
    runtime.status = 'ready';
    mount(layerOf('gpu'));
    expect(runtime.mounted).toBeGreaterThan(0);
  });

  it('clears a frame the GPU drew once the pane draws the picture itself, so it cannot show through under it', () => {
    const clearRect = vi.fn();
    runtime.status = 'ready';
    const layer = layerOf('gpu');
    mount(layer);
    // The canvas the GPU's frames are painted on, as mounted.
    const canvas = layer.canvasRef.current!;
    expect(canvas).toBe(host!.querySelector('[data-fold-paper-bitmap]'));
    canvas.getContext = (() => ({ clearRect })) as unknown as typeof canvas.getContext;
    mount({ ...layer, drawer: 'cpu' });
    expect(clearRect).toHaveBeenCalledWith(0, 0, canvas.width, canvas.height);
  });

  it('asks for its camera again when the browser restores the canvas’s lost context, the frame on it gone', () => {
    runtime.status = 'ready';
    const attach = vi.fn();
    const layer = { ...layerOf('gpu'), attach };
    mount(layer);
    expect(attach).toHaveBeenCalledOnce();
    const attached = attach.mock.calls[0]![0];
    expect(attached).toEqual({ setCamera: runtime.setCamera, invalidate: runtime.invalidate });
    // Restored blank: the runtime is told first, so the camera asked again is drawn, not dropped as on screen.
    act(() => {
      layer.canvasRef.current!.dispatchEvent(new Event('contextrestored'));
    });
    expect(runtime.invalidate).toHaveBeenCalledOnce();
    expect(attach).toHaveBeenCalledTimes(2);
    expect(attach.mock.calls[1]![0]).toBe(attached);
    expect(runtime.invalidate.mock.invocationCallOrder[0]!).toBeLessThan(
      attach.mock.invocationCallOrder[1]!
    );
    // Gone with the runtime: a restore after it is not its to answer.
    mount({ ...layer, drawer: 'cpu' });
    act(() => {
      layer.canvasRef.current!.dispatchEvent(new Event('contextrestored'));
    });
    expect(runtime.invalidate).toHaveBeenCalledOnce();
  });

  it('lays the floor, which carries the pane’s ground, under the paper, whose canvas is clear over it on either drawer (L31)', () => {
    for (const drawer of ['gpu', 'cpu'] as const) {
      runtime.status = 'ready';
      mount(layerOf(drawer));
      const floor = host!.querySelector('[data-fold-floor]')!;
      const paper = host!.querySelector('[data-fold-paper-bitmap]')!;
      expect(floor.compareDocumentPosition(paper) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(paper.getAttribute('data-ground')).toBe('none');
    }
  });

  it('hands a mesh the worker cannot load to the main-thread drawer, showing no error', () => {
    runtime.status = 'error';
    const failed = vi.fn();
    const statuses = mount(layerOf('gpu', failed));
    expect(failed).toHaveBeenCalled();
    expect(statuses).not.toContain('error');
  });

  it('keeps the last frame up while a swapped mesh loads: the loading mark only before the first frame', () => {
    const paint = vi.fn();
    const layer = layerOf('gpu', vi.fn(), paint);
    const first = mount(layer);
    expect(first.at(-1)).toBe('loading');
    runtime.status = 'ready';
    const ready = mount({ ...layer });
    expect(ready.at(-1)).toBe('ready');
    act(() => runtime.onFrame!({} as ImageBitmap, {} as CameraUniforms));
    expect(paint).toHaveBeenCalledTimes(1);
    // The spread mesh lands over the rest mesh: the runtime reloads, and the pane keeps its picture.
    runtime.status = 'loading';
    const swapped = mount({ ...layer, mesh: {} as FoldPlacedLayer['mesh'] });
    expect(swapped.at(-1)).toBe('ready');
  });
});
