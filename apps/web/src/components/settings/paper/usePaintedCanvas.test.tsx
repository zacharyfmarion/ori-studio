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

describe('a painted canvas', () => {
  it('has the px of the screen its box covers, and is painted in the px of its box', () => {
    // From 623.5 to 917: the browser has its top on 624.
    const { frame } = paintedCanvases({ left: 10, top: 623.5, width: 385, height: 293.5 });
    const paint = vi.fn<Paint>();
    show(paint);
    expect(paint).not.toHaveBeenCalled();
    frame();
    expect(size()).toEqual([385, 293]);
    expect(paint.mock.calls.map(([, ...box]) => box)).toEqual([[385, 293.5]]);
  });

  it('is painted again for each density the screen comes to', () => {
    const { frame } = paintedCanvases({ left: 10, top: 623.5, width: 385, height: 293.5 });
    const paint = vi.fn<Paint>();
    show(paint);
    frame();
    moveTo(2);
    frame();
    expect([size(), paint.mock.calls.length]).toEqual([[770, 587], 2]);
    moveTo(1);
    frame();
    expect([size(), paint.mock.calls.length]).toEqual([[385, 293], 3]);
    act(() => root.render(null));
    expect(waiting.size).toBe(0);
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
    const { box, frame } = paintedCanvases({ left: 0, top: 0, width: 0, height: 0 });
    const paint = vi.fn<Paint>();
    show(paint);
    frame();
    expect(paint).not.toHaveBeenCalled();
    Object.assign(box, { width: 40, height: 30 });
    moveTo(2);
    frame();
    expect([size(), paint.mock.calls.length]).toEqual([[80, 60], 1]);
  });
});
