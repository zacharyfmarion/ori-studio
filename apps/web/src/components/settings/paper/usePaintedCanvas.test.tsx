import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paintedCanvases } from '../../../test/paintedCanvases';
import { usePaintedCanvas } from './usePaintedCanvas';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Paint = Parameters<typeof usePaintedCanvas>[0];

function Painted({ paint }: { paint: Paint }) {
  return <canvas ref={usePaintedCanvas(paint)} />;
}

let root: Root;
let host: HTMLDivElement;
/** Who is waiting for the screen to be of another density than the one each asked for. */
let waiting: Map<() => void, string>;

/** Has the window go to a screen of another density. */
function moveTo(density: number) {
  const asked = [...waiting];
  vi.stubGlobal('devicePixelRatio', density);
  act(() => {
    for (const [changed, query] of asked) {
      if (query !== `(resolution: ${density}dppx)`) changed();
    }
  });
}

beforeEach(() => {
  waiting = new Map();
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('matchMedia', (query: string) => ({
    addEventListener: (_: string, changed: () => void) => waiting.set(changed, query),
    removeEventListener: (_: string, changed: () => void) => waiting.delete(changed),
  }));
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

const show = (paint: Paint) => act(() => root.render(<Painted paint={paint} />));
const canvas = () => host.querySelector('canvas')!;
const size = () => [canvas().width, canvas().height];

/** Something to paint with, and each size it was given and at what scale. */
function painter() {
  const painted: { box: number[]; scale: number[] }[] = [];
  const paint: Paint = (context, ...box) => {
    const { a, d } = context.getTransform();
    painted.push({ box, scale: [a, d] });
  };
  return { paint, painted };
}

describe('a painted canvas', () => {
  it('has the px of the screen that the browser says its box covers, also once it moves', () => {
    vi.stubGlobal('devicePixelRatio', 1.25);
    // 477.5 of them across: one more or fewer by where it starts.
    const covers = { width: 477, height: 366 };
    const { frame } = paintedCanvases({ width: 382, height: 293, covers });
    const { paint, painted } = painter();
    show(paint);
    expect(painted).toEqual([]);
    frame();
    expect(size()).toEqual([477, 366]);
    expect(painted).toEqual([{ box: [382, 293], scale: [477 / 382, 366 / 293] }]);
    covers.width = 478;
    frame();
    expect([size(), painted.length]).toEqual([[478, 366], 2]);
    frame();
    expect(painted).toHaveLength(2);
  });

  it('works them out for Safari, which does not say', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const { box, frame } = paintedCanvases({ width: 382, height: 293 });
    const { paint, painted } = painter();
    show(paint);
    frame();
    expect(size()).toEqual([764, 586]);
    expect(painted).toEqual([{ box: [382, 293], scale: [2, 2] }]);
    box.width = 400;
    frame();
    expect(size()).toEqual([800, 586]);
    expect(painted.at(-1)).toEqual({ box: [400, 293], scale: [2, 2] });
  });

  it('works them out for Chrome’s device mode, which says the box’s own', () => {
    vi.stubGlobal('devicePixelRatio', 3);
    const { frame } = paintedCanvases({
      width: 382,
      height: 293,
      covers: { width: 382, height: 293 },
    });
    show(painter().paint);
    frame();
    expect(size()).toEqual([1146, 879]);
  });

  it('is painted again for each density the screen comes to', () => {
    const { frame } = paintedCanvases({ width: 385, height: 294 });
    const { paint, painted } = painter();
    show(paint);
    frame();
    moveTo(2);
    frame();
    expect([size(), painted.at(-1)!.scale, painted.length]).toEqual([[770, 588], [2, 2], 2]);
    moveTo(1);
    frame();
    expect([size(), painted.at(-1)!.scale, painted.length]).toEqual([[385, 294], [1, 1], 3]);
    act(() => root.render(null));
    expect(waiting.size).toBe(0);
  });

  it('is painted again when the page is zoomed in Safari, which tells no query of it', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const { box, frame } = paintedCanvases({ width: 382, height: 293 });
    show(painter().paint);
    frame();
    vi.stubGlobal('devicePixelRatio', 2.5);
    Object.assign(box, { width: 306, height: 234 });
    act(() => void window.dispatchEvent(new Event('resize')));
    frame();
    expect(size()).toEqual([765, 585]);
  });

  it('is painted once a frame, with the last of what it was to be painted with', () => {
    const { frame } = paintedCanvases();
    const paints = [vi.fn<Paint>(), vi.fn<Paint>(), vi.fn<Paint>()];
    paints.forEach(show);
    frame();
    expect(paints.map((paint) => paint.mock.calls.length)).toEqual([0, 0, 1]);
    show(paints[2]!);
    frame();
    expect(paints[2]).toHaveBeenCalledTimes(1);
  });

  it('waits for its box to have a size', () => {
    const { box, frame } = paintedCanvases({ width: 0, height: 0 });
    const { paint, painted } = painter();
    show(paint);
    frame();
    expect(painted).toEqual([]);
    Object.assign(box, { width: 40, height: 30 });
    frame();
    expect(painted.map((each) => each.box)).toEqual([[40, 30]]);
  });
});
