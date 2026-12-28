import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cpOverlayViewStore, type CpOverlayViews } from '../cpOverlayViewStore';
import { useCpCanvasView, type CpCanvasView } from './useCpCanvasView';

const at = (x: number): CpOverlayViews => {
  const view = { origin: [x, 0], ex: [1, 0], ey: [0, 1] } as const;
  return { model: view, user: { ...view } };
};

let root: Root;
let view: CpCanvasView;
let renders = 0;

function Screen() {
  const current = useCpCanvasView();
  useEffect(() => {
    view = current;
    renders += 1;
  });
  return null;
}

const look = (views: CpOverlayViews | null) => act(() => view.canvas.onViewChange(views));

beforeEach(() => {
  vi.useFakeTimers();
  renders = 0;
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Screen />));
});

afterEach(() => {
  look(null);
  act(() => root.unmount());
  vi.useRealTimers();
});

describe('how the canvas looks at the pattern', () => {
  it('has a view at once, and then the one it comes to rest at, drawing the screen for no other', () => {
    look(at(1));
    expect(view.settled).toEqual(at(1).model);
    const before = renders;
    for (let x = 2; x < 30; x += 1) look(at(x));
    expect(renders).toBe(before);
    expect(cpOverlayViewStore.get()).toEqual(at(29));

    act(() => void vi.advanceTimersByTime(100));
    expect(view.settled).toEqual(at(29).model);
    expect(renders).toBe(before + 1);
  });

  it('leaves nothing of a canvas that has gone for the next one to be drawn over', () => {
    look(at(1));
    look(at(2));
    look(null);
    expect(cpOverlayViewStore.get()).toBeNull();
    act(() => void vi.advanceTimersByTime(1000));
    expect(view.settled).toBeNull();

    look(at(7));
    expect(view.settled).toEqual(at(7).model);
  });

  it('does not take away the view of a canvas that has come since', () => {
    look(at(1));
    const next = at(5);
    act(() => cpOverlayViewStore.set(next));
    look(null);
    expect(cpOverlayViewStore.get()).toBe(next);
    act(() => cpOverlayViewStore.clear(next));
  });
});
