import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraUniforms } from '@treemaker/origami-simulator';
import { foldOrbitRotation } from '../../../fold/canvas/placed/foldPlacedCamera';
import type {
  FoldRingFocus,
  FoldRingFocusStore,
} from '../../../fold/canvas/placed/useFoldRotateRings';
import { foldRingsSource, type FoldRingsBinding } from '../../../fold/tools/rotate/foldRingsSource';
import { FOLD_TURN_NONE } from '../../../fold/tools/rotate/foldTurnGimbal';
import { FoldRotateRingsOver, FoldRotateRingsUnder } from './FoldRotateRings';

/**
 * The rings' two canvases are drawn only when what they show changes
 * (`implementation-plans/fold-3d-hold-still.md`, stage 4): a frame that moves
 * the rings, the ring lit, the ring taken in hand or let go. Never the frame
 * on screen said again with each camera an orbit asks for, and never the
 * pointer moving along a ring, which moves the pill alone. Chromium flushes a
 * 2D canvas to the GPU process after every task that draws on it.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cameraAt = (yaw: number): CameraUniforms => ({
  center: [0, 0, 0],
  rotation: foldOrbitRotation({ yaw, pitch: -Math.PI / 2 + 0.44, roll: 0 }),
  scale: 100,
  width: 800,
  height: 600,
  depthRange: 10,
  camDist: 4,
});

/** Each canvas's draws, seen as the clear each one starts with, and its strokes. */
const draws = new Map<HTMLCanvasElement, { clears: number; strokes: number }>();

function recordingContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const count = { clears: 0, strokes: 0 };
  draws.set(canvas, count);
  return {
    lineCap: 'butt',
    lineJoin: 'miter',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    shadowBlur: 0,
    shadowColor: 'transparent',
    setLineDash: () => undefined,
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    stroke: () => {
      count.strokes += 1;
    },
    clearRect: () => {
      count.clears += 1;
    },
  } as unknown as CanvasRenderingContext2D;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  draws.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    return recordingContext(this);
  } as unknown as typeof HTMLCanvasElement.prototype.getContext);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.restoreAllMocks();
});

/** The ring in focus, as `useFoldRotateRings` keeps it: every change told, the pointer's place included. */
function focusStore(): FoldRingFocusStore & { set: (next: FoldRingFocus | null) => void } {
  let focus: FoldRingFocus | null = null;
  const listeners = new Set<() => void>();
  const set = (next: FoldRingFocus | null) => {
    focus = next;
    for (const listener of listeners) listener();
  };
  return {
    focus: () => focus,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    leave: () => set(null),
    set,
  };
}

/** The rings as the pane feeds them: asked with each camera, told of each frame painted. */
function mount() {
  const source = foldRingsSource();
  const binding: FoldRingsBinding = {
    drawn: source.drawn,
    subscribe: source.subscribe,
    covered: () => false,
    take: () => 0,
    turn: () => undefined,
    release: () => undefined,
  };
  const focus = focusStore();
  act(() =>
    root?.render(
      <>
        <FoldRotateRingsUnder binding={binding} focus={focus} inkKey="light" />
        <FoldRotateRingsOver binding={binding} focus={focus} inkKey="light" />
      </>
    )
  );
  const near = host!.querySelector<HTMLCanvasElement>('canvas[data-fold-rings="near"]')!;
  const far = host!.querySelector<HTMLCanvasElement>('canvas[data-fold-rings="far"]')!;
  const counts = () => [draws.get(near)!.clears, draws.get(far)!.clears];
  return { source, focus, near, far, counts };
}

describe('the rings’ canvases', () => {
  it('draw once a frame through an orbit: not again for the frame on screen said with each camera asked for', () => {
    const { source, counts } = mount();
    // Mounted with no frame: cleared once.
    expect(counts()).toEqual([1, 1]);
    const first = cameraAt(0.3);
    act(() => {
      source.asked(
        first.rotation,
        foldOrbitRotation({ yaw: 0.3, pitch: -1, roll: 0 }),
        FOLD_TURN_NONE,
        1
      );
      source.painted(first);
    });
    expect(counts()).toEqual([2, 2]);
    // Each move of the orbit: the pane asks for a camera and says the frame on screen was painted.
    let shown = first;
    let drawn = 2;
    for (const yaw of [0.32, 0.34, 0.36]) {
      const next = cameraAt(yaw);
      act(() => {
        source.asked(
          next.rotation,
          foldOrbitRotation({ yaw, pitch: -1, roll: 0 }),
          FOLD_TURN_NONE,
          1
        );
        source.painted(shown);
      });
      expect(counts()).toEqual([drawn, drawn]);
      // Then the worker paints it: the rings move with it.
      act(() => source.painted(next));
      drawn += 1;
      expect(counts()).toEqual([drawn, drawn]);
      shown = next;
    }
    expect(counts()).toEqual([5, 5]);
  });

  it('draw when the ring lit, or in hand, changes; never for the pointer moving along it', () => {
    const { source, focus, counts } = mount();
    const camera = cameraAt(0.5);
    act(() => {
      source.asked(
        camera.rotation,
        foldOrbitRotation({ yaw: 0.5, pitch: -1, roll: 0 }),
        FOLD_TURN_NONE,
        1
      );
      source.painted(camera);
    });
    expect(counts()).toEqual([2, 2]);
    act(() => focus.set({ ring: 'spin', dragging: false, x: 10, y: 10 }));
    expect(counts()).toEqual([3, 3]);
    // Along the ring: the pill follows, the rings stay as drawn.
    act(() => focus.set({ ring: 'spin', dragging: false, x: 14, y: 11 }));
    act(() => focus.set({ ring: 'spin', dragging: false, x: 18, y: 12 }));
    expect(counts()).toEqual([3, 3]);
    expect(document.querySelector('[data-fold-ring-pill]')?.getAttribute('data-ring')).toBe('spin');
    // Another ring lit; taken in hand; dragged; let go; left.
    act(() => focus.set({ ring: 'leftRight', dragging: false, x: 40, y: 12 }));
    expect(counts()).toEqual([4, 4]);
    act(() => focus.set({ ring: 'leftRight', dragging: true, x: 40, y: 12 }));
    expect(counts()).toEqual([5, 5]);
    act(() => focus.set({ ring: 'leftRight', dragging: true, x: 46, y: 20 }));
    expect(counts()).toEqual([5, 5]);
    act(() => focus.set({ ring: 'leftRight', dragging: false, x: 46, y: 20 }));
    expect(counts()).toEqual([6, 6]);
    act(() => focus.leave());
    expect(counts()).toEqual([7, 7]);
    expect(document.querySelector('[data-fold-ring-pill]')).toBeNull();
  });

  it('draw the rings again on a context the browser restored blank', () => {
    const { source, near, counts } = mount();
    const camera = cameraAt(0.7);
    act(() => {
      source.asked(
        camera.rotation,
        foldOrbitRotation({ yaw: 0.7, pitch: -1, roll: 0 }),
        FOLD_TURN_NONE,
        1
      );
      source.painted(camera);
    });
    const strokes = draws.get(near)!.strokes;
    act(() => {
      near.dispatchEvent(new Event('contextrestored'));
    });
    expect(counts()).toEqual([3, 2]);
    expect(draws.get(near)!.strokes).toBe(2 * strokes);
  });
});
