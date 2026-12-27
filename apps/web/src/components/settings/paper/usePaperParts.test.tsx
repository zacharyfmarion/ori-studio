import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PAPER_STYLE, type PaperStyle } from '../../../lib/paper/paperStyle';
import { usePaperParts, type PaperPartsOnShow } from './usePaperParts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const track = vi.hoisted(() => vi.fn());
vi.mock('../../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../analytics')>()),
  track,
}));

let root: Root;
const mounted: { current: PaperPartsOnShow | null } = { current: null };

function Probe({ style }: { style: PaperStyle }) {
  const parts = usePaperParts(style);
  useEffect(() => {
    mounted.current = parts;
  });
  return null;
}

/** What the hook says as of now. */
const parts = () => mounted.current!;

const render = (style: PaperStyle = DEFAULT_PAPER_STYLE) =>
  act(() => root.render(<Probe style={style} />));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  root = createRoot(document.createElement('div'));
  render();
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  track.mockClear();
});

describe('the parts of a style on show', () => {
  it('follows the mouse from part to part, a moment behind it', () => {
    act(() => parts().point('edges'));
    expect(parts().lit).toBeNull();
    wait(80);
    expect(parts().lit).toBe('edges');
    // Over the gap between two rows, nothing blinks.
    act(() => parts().point(null));
    wait(40);
    act(() => parts().point('valleyFolds'));
    wait(40);
    expect(parts().lit).toBe('edges');
    wait(40);
    expect(parts().lit).toBe('valleyFolds');
    act(() => parts().point(null));
    wait(80);
    expect(parts().lit).toBeNull();
  });

  it('points a part out as it opens, for long enough to find it, and then shows it as it is', () => {
    act(() => parts().show('mountainFolds'));
    expect([parts().open, parts().lit]).toEqual(['mountainFolds', 'mountainFolds']);
    // The mouse leaving the row that was pressed does not cut that short.
    act(() => parts().point(null));
    wait(1099);
    expect(parts().lit).toBe('mountainFolds');
    wait(1);
    expect([parts().open, parts().lit]).toEqual(['mountainFolds', null]);
  });

  it('points another part out at once if the mouse goes to one', () => {
    act(() => parts().show('mountainFolds'));
    act(() => parts().point('edges'));
    wait(80);
    expect(parts().lit).toBe('edges');
    act(() => parts().point(null));
    wait(80);
    expect(parts().lit).toBeNull();
  });

  it('points at nothing once it is closed', () => {
    act(() => parts().show('mountainFolds'));
    act(() => parts().close());
    expect([parts().open, parts().lit]).toEqual([null, null]);
    wait(2000);
    expect(parts().lit).toBeNull();
  });

  it('turns to a picture the part shows in, and stays on one where it does', () => {
    expect(parts().view).toBe('pattern');
    act(() => parts().show('valleyFolds'));
    expect(parts().view).toBe('pattern');
    act(() => parts().show('back'));
    expect(parts().view).toBe('simulation');
    act(() => parts().setView('folded'));
    act(() => parts().show('light'));
    expect(parts().view).toBe('folded');
    act(() => parts().show('arrows'));
    expect(parts().view).toBe('step');
  });

  it('goes by what a style draws: folds as edges are no folds in a simulation', () => {
    act(() => parts().setView('simulation'));
    act(() => parts().show('mountainFolds'));
    expect(parts().view).toBe('simulation');
    render({ ...DEFAULT_PAPER_STYLE, foldsAsEdges: true });
    act(() => parts().show('mountainFolds'));
    expect(parts().view).toBe('pattern');
  });

  it('puts a large picture away for a part that is not in it', () => {
    act(() => parts().setEnlarged('folded'));
    act(() => parts().show('front'));
    expect(parts().enlarged).toBe('folded');
    act(() => parts().show('arrows'));
    expect(parts().enlarged).toBeNull();
  });

  it('counts a part the person opened, and where they did', () => {
    act(() => parts().show('edges', 'row'));
    act(() => parts().show('back', 'picture'));
    // Open because a style was just made.
    act(() => parts().show('front'));
    expect(track.mock.calls).toEqual([
      ['paper style part opened', { part: 'edges', from: 'row' }],
      ['paper style part opened', { part: 'back', from: 'picture' }],
    ]);
  });
});
