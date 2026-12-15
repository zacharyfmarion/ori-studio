import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraUniforms } from '@treemaker/origami-simulator';
import { roomRotation } from '../../paper3d/roomCamera';
import {
  turnRingsSource,
  type TurnRingsBinding,
  type TurnRingsSource,
} from '../../paper3d/turn/turnRingsSource';
import { TURN_NONE } from '../../paper3d/turn/turnGimbal';
import type { PaperGround } from './paperGround';
import { TurnRingsOver, TurnRingsUnder } from './TurnRings';
import { focusStore } from './TurnRings.testSupport';

/**
 * The rings' two canvases are drawn only when what they show changes
 * (`implementation-plans/fold-3d-hold-still.md`, stage 4): a frame that moves
 * the rings, the ring lit, the ring taken in hand or let go, the theme's inks,
 * the ground they are laid on, which gives them inks of its own
 * (`implementation-plans/pose-floor-rotation.md`, L18), or the canvas's width
 * on screen, which the strokes' widths are given in.
 * Never the frame on screen said again with each camera an orbit asks for, and
 * never the pointer moving along a ring, which moves the pill alone. Chromium
 * flushes a 2D canvas to the GPU process after every task that draws on it.
 * The orbit is the room's (`roomRotation`), which Fold re-exports as
 * `foldOrbitRotation`.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cameraAt = (yaw: number): CameraUniforms => ({
  center: [0, 0, 0],
  rotation: roomRotation({ yaw, pitch: -Math.PI / 2 + 0.44, roll: 0 }),
  scale: 100,
  width: 800,
  height: 600,
  depthRange: 10,
  camDist: 4,
});

/** A stroke as its canvas was asked for it: the ink and the width it was drawn in. */
interface Stroke {
  ink: string;
  width: number;
}

/** Each canvas's draws, seen as the clear each one starts with, and its strokes. */
const draws = new Map<HTMLCanvasElement, { clears: number; strokes: Stroke[] }>();
const contexts = new Map<HTMLCanvasElement, CanvasRenderingContext2D>();

/** A canvas's 2D context, the same one at every ask as a browser's is, recording what it is asked to draw. */
function recordingContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const kept = contexts.get(canvas);
  if (kept) return kept;
  const count = { clears: 0, strokes: [] as Stroke[] };
  draws.set(canvas, count);
  const context = {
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
      count.strokes.push({ ink: context.strokeStyle, width: context.lineWidth });
    },
    clearRect: () => {
      count.clears += 1;
    },
  };
  const recording = context as unknown as CanvasRenderingContext2D;
  contexts.set(canvas, recording);
  return recording;
}

/**
 * The theme's ring inks, as the rings read them off their canvas's computed
 * style: jsdom loads no stylesheet. Asked at each read, of the canvas read,
 * so a test can change the theme between two, or give a canvas inks by what
 * it carries, as the module does by its ground.
 */
function stubInks(inks: (canvas: HTMLCanvasElement) => Record<string, string>): void {
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) =>
    element instanceof HTMLCanvasElement
      ? ({
          getPropertyValue: (name: string) => inks(element)[name] ?? '',
        } as unknown as CSSStyleDeclaration)
      : computed(element, pseudo)
  );
}

/** Each ring's ink in `theme`, named by the theme, so a stroke says which it was drawn in. */
const themeInks = (theme: string): Record<string, string> => ({
  '--ring-front-back': `${theme} front/back`,
  '--ring-left-right': `${theme} left/right`,
  '--ring-spin': `${theme} spin`,
  '--ring-core': `${theme} core`,
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  draws.clear();
  contexts.clear();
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

/** The rings as the pane feeds them: asked with each camera, told of each frame painted. */
function mount() {
  const source = turnRingsSource();
  const binding: TurnRingsBinding = {
    drawn: source.drawn,
    subscribe: source.subscribe,
    covered: () => false,
    take: () => 0,
    turn: () => undefined,
    release: () => undefined,
  };
  const focus = focusStore();
  /** Both halves, rendered as the pane renders them; `inkKey` names the theme, `ground` what they are laid on. */
  const render = (inkKey: string, ground?: PaperGround) =>
    act(() =>
      root?.render(
        <>
          <TurnRingsUnder binding={binding} focus={focus} inkKey={inkKey} ground={ground} />
          <TurnRingsOver
            binding={binding}
            focus={focus}
            inkKey={inkKey}
            ground={ground}
            turn={TURN_NONE}
          />
        </>
      )
    );
  render('light');
  const near = host!.querySelector<HTMLCanvasElement>('canvas[data-fold-rings="near"]')!;
  const far = host!.querySelector<HTMLCanvasElement>('canvas[data-fold-rings="far"]')!;
  const counts = () => [draws.get(near)!.clears, draws.get(far)!.clears];
  return { source, focus, render, near, far, counts };
}

/** A frame painted at `yaw`, asked for with the rings up, as the pane does it. */
function paintAt(source: TurnRingsSource, yaw: number): void {
  const camera = cameraAt(yaw);
  act(() => {
    source.asked(camera.rotation, roomRotation({ yaw, pitch: -1, roll: 0 }), TURN_NONE, 1);
    source.painted(camera);
  });
}

describe('the rings’ canvases', () => {
  it('draw once a frame through an orbit: not again for the frame on screen said with each camera asked for', () => {
    const { source, counts } = mount();
    // Mounted with no frame: cleared once.
    expect(counts()).toEqual([1, 1]);
    const first = cameraAt(0.3);
    act(() => {
      source.asked(first.rotation, roomRotation({ yaw: 0.3, pitch: -1, roll: 0 }), TURN_NONE, 1);
      source.painted(first);
    });
    expect(counts()).toEqual([2, 2]);
    // Each move of the orbit: the pane asks for a camera and says the frame on screen was painted.
    let shown = first;
    let drawn = 2;
    for (const yaw of [0.32, 0.34, 0.36]) {
      const next = cameraAt(yaw);
      act(() => {
        source.asked(next.rotation, roomRotation({ yaw, pitch: -1, roll: 0 }), TURN_NONE, 1);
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
    paintAt(source, 0.5);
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
    paintAt(source, 0.7);
    const strokes = draws.get(near)!.strokes.length;
    act(() => {
      near.dispatchEvent(new Event('contextrestored'));
    });
    expect(counts()).toEqual([3, 2]);
    expect(draws.get(near)!.strokes.length).toBe(2 * strokes);
  });

  it('draw again in the new inks when the theme changes, and not for a render that changes nothing', () => {
    let theme = 'light';
    stubInks(() => themeInks(theme));
    const { source, render, near, far, counts } = mount();
    paintAt(source, 0.5);
    expect(counts()).toEqual([2, 2]);
    const light = [near, far].map((canvas) => [...draws.get(canvas)!.strokes]);
    for (const strokes of light) {
      expect(strokes.length).toBeGreaterThan(0);
      for (const { ink } of strokes) expect(ink).toMatch(/^light /);
    }
    // The theme changes: the pane renders both halves with its new key.
    theme = 'dark';
    render('dark');
    expect(counts()).toEqual([3, 3]);
    [near, far].forEach((canvas, k) => {
      const before = light[k]!;
      const again = draws.get(canvas)!.strokes.slice(before.length);
      expect(again).toEqual(
        before.map((stroke) => ({ ...stroke, ink: stroke.ink.replace(/^light /, 'dark ') }))
      );
    });
    render('dark');
    expect(counts()).toEqual([3, 3]);
  });

  it('draw in the inks of the ground they are laid on, the pane’s unless told, and again when it changes', () => {
    // The module gives a canvas its inks by the ground it carries: named by that ground here.
    stubInks((canvas) => themeInks(canvas.dataset.ground ?? 'none'));
    const { source, render, near, far, counts } = mount();
    expect([near.dataset.ground, far.dataset.ground]).toEqual(['pane', 'pane']);
    paintAt(source, 0.5);
    expect(counts()).toEqual([2, 2]);
    const pane = [near, far].map((canvas) => [...draws.get(canvas)!.strokes]);
    for (const strokes of pane) {
      expect(strokes.length).toBeGreaterThan(0);
      for (const { ink } of strokes) expect(ink).toMatch(/^pane /);
    }
    // Laid on a stage (Pose's): the same strokes, in the stage's inks.
    render('light', 'stage');
    expect([near.dataset.ground, far.dataset.ground]).toEqual(['stage', 'stage']);
    expect(counts()).toEqual([3, 3]);
    [near, far].forEach((canvas, k) => {
      const before = pane[k]!;
      expect(draws.get(canvas)!.strokes.slice(before.length)).toEqual(
        before.map((stroke) => ({ ...stroke, ink: stroke.ink.replace(/^pane /, 'stage ') }))
      );
    });
    render('light', 'stage');
    expect(counts()).toEqual([3, 3]);
  });

  it('draw the near half again when its width on screen changes, then not for the pointer alone', () => {
    const { source, focus, near, counts } = mount();
    paintAt(source, 0.5);
    const start = draws.get(near)!.strokes.length;
    act(() => focus.set({ ring: 'spin', dragging: false, x: 10, y: 10 }));
    expect(counts()).toEqual([3, 3]);
    const lit = draws.get(near)!.strokes.slice(start);
    // jsdom lays nothing out, so the canvas was 0 px wide on screen and drawn at 1 drawn px a CSS px.
    // Now the near canvas is laid out 400 px wide, and the pointer moves along the ring lit.
    Object.defineProperty(near, 'clientWidth', { configurable: true, value: 400 });
    act(() => focus.set({ ring: 'spin', dragging: false, x: 14, y: 11 }));
    expect(counts()).toEqual([4, 3]);
    // The camera's 800 drawn px over 400 CSS px: every width twice what it was.
    expect(draws.get(near)!.strokes.slice(start + lit.length)).toEqual(
      lit.map((stroke) => ({ ...stroke, width: 2 * stroke.width }))
    );
    act(() => focus.set({ ring: 'spin', dragging: false, x: 18, y: 12 }));
    expect(counts()).toEqual([4, 3]);
  });
});
