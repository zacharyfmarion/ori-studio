import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraUniforms } from '@treemaker/origami-simulator';
import type { FoldPlacedLayer } from '../../../fold/canvas/placed/useFoldPlacedPane';
import type { TurnRingsBinding } from '../../../paper3d/turn/turnRingsSource';
import type { FloorPlacement } from '../../../paper3d/paperFloor';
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

/** A floor as the pane's source tells it: `show` moves it, or hides it with null. */
function floorOf() {
  let shown: FloorPlacement | null = null;
  const listeners = new Set<() => void>();
  return {
    shown: () => shown,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    show: (next: FloorPlacement | null) => {
      shown = next;
      for (const listener of listeners) listener();
    },
  };
}

const PLACEMENT: FloorPlacement = {
  homography: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  width: 100,
  height: 100,
  opacity: 1,
};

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

  it('lays the floor, which carries the pane’s ground, under the paper, whose canvas is clear over it while it is drawn, on either drawer (L31, L33)', () => {
    for (const drawer of ['gpu', 'cpu'] as const) {
      runtime.status = 'ready';
      const floor = floorOf();
      mount({ ...layerOf(drawer), floor });
      const layer = host!.querySelector('[data-fold-floor]')!;
      const paper = host!.querySelector('[data-fold-paper-bitmap]')!;
      expect(layer.compareDocumentPosition(paper) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // Not drawn (the top view): the canvas on its own ground, as with no floor, so that view is main's to the pixel.
      expect(paper.hasAttribute('data-ground')).toBe(false);
      act(() => floor.show(PLACEMENT));
      expect(paper.getAttribute('data-ground')).toBe('none');
      act(() => floor.show(null));
      expect(paper.hasAttribute('data-ground')).toBe(false);
    }
  });

  it('keeps the paper’s canvas clear over the Rotate tool’s far rings, the floor drawn or not', () => {
    runtime.status = 'ready';
    const floor = floorOf();
    const rings = {
      binding: {
        drawn: () => null,
        subscribe: () => () => undefined,
      } as unknown as TurnRingsBinding,
      focus: { focus: () => null, subscribe: () => () => undefined, leave: () => undefined },
      inkKey: '',
    };
    act(() =>
      root?.render(
        <FoldPlacedPaper
          layer={{ ...layerOf('gpu'), floor }}
          rings={rings}
          onStatus={() => undefined}
        />
      )
    );
    const far = host!.querySelector('[data-fold-rings="far"]')!;
    const paper = host!.querySelector('[data-fold-paper-bitmap]')!;
    expect(far.compareDocumentPosition(paper) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The pane's ground: the theme's ring colours, as before Pose's stage had inks of its own.
    expect(far.getAttribute('data-ground')).toBe('pane');
    expect(paper.getAttribute('data-ground')).toBe('none');
    act(() => floor.show(PLACEMENT));
    expect(paper.getAttribute('data-ground')).toBe('none');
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
