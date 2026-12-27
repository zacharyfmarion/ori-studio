import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PAPER_STYLE, type PaperStyle } from '../../../lib/paper/paperStyle';
import { useSettingsStore } from '../../../store/settingsStore';
import { usePaperParts, type PaperPartsOnShow } from './usePaperParts';
import { paperStylesIn, type LivePaperStyles } from './paperStyleHistory';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const track = vi.hoisted(() => vi.fn());
vi.mock('../../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../analytics')>()),
  track,
}));

let style: PaperStyle;
/** The styles, with `style` on screen as of now. */
const live: LivePaperStyles = {
  styles: () => {
    const styles = paperStylesIn(useSettingsStore.getInitialState());
    return { ...styles, paperStyle: { ...styles.paperStyle, display: style } };
  },
  subscribe: () => () => {},
};

let root: Root;
const mounted: { current: PaperPartsOnShow | null } = { current: null };

function Probe() {
  const parts = usePaperParts(live);
  useEffect(() => {
    mounted.current = parts;
  });
  return null;
}

/** What the hook says as of now. */
const parts = () => mounted.current!;
/** The part that is pointed out. */
const pointed = () => parts().pointed.getState();
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  style = DEFAULT_PAPER_STYLE;
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  track.mockClear();
});

describe('the parts of a style on show', () => {
  it('points out the part whose row the mouse is on, at once', () => {
    act(() => parts().point('edges', 'row'));
    expect(pointed()).toBe('edges');
    act(() => parts().point('valleyFolds', 'row'));
    expect(pointed()).toBe('valleyFolds');
    act(() => parts().point(null, 'row'));
    wait(80);
    expect(pointed()).toBeNull();
  });

  it('does not blink over the gap between two rows', () => {
    act(() => parts().point('edges', 'row'));
    act(() => parts().point(null, 'row'));
    wait(79);
    expect(pointed()).toBe('edges');
    act(() => parts().point('valleyFolds', 'row'));
    wait(500);
    expect(pointed()).toBe('valleyFolds');
  });

  it('points out a part of a picture where the mouse rests, not every one it crosses', () => {
    const seen: unknown[] = [];
    const stop = parts().pointed.subscribe((part) => seen.push(part));
    for (const part of ['front', 'edges', 'front'] as const) {
      act(() => parts().point(part, 'picture'));
      wait(39);
    }
    act(() => parts().point('valleyFolds', 'picture'));
    wait(40);
    expect(seen).toEqual(['valleyFolds']);
    stop();
  });

  it('has the section itself draw nothing again for what is pointed out', () => {
    const before = parts();
    act(() => parts().point('edges', 'row'));
    expect(parts()).toBe(before);
  });

  it('points a part out as it opens, for long enough to find it, and then shows it as it is', () => {
    act(() => parts().show('mountainFolds'));
    expect([parts().open, pointed()]).toEqual(['mountainFolds', 'mountainFolds']);
    // The mouse leaving the row that was pressed does not cut that short.
    act(() => parts().point(null, 'row'));
    wait(1099);
    expect(pointed()).toBe('mountainFolds');
    wait(1);
    expect([parts().open, pointed()]).toEqual(['mountainFolds', null]);
  });

  it('points another part out at once if the mouse goes to one', () => {
    act(() => parts().show('mountainFolds'));
    act(() => parts().point('edges', 'row'));
    expect(pointed()).toBe('edges');
    act(() => parts().point(null, 'row'));
    wait(80);
    expect(pointed()).toBeNull();
  });

  it('points at nothing once it is closed', () => {
    act(() => parts().show('mountainFolds'));
    act(() => parts().close());
    expect([parts().open, pointed()]).toEqual([null, null]);
    wait(2000);
    expect(pointed()).toBeNull();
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
    style = { ...DEFAULT_PAPER_STYLE, foldsAsEdges: true };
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
