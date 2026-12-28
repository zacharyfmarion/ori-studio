import { act, useMemo } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramStep } from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import type { StepViewNow } from './stepViewModels';
import { inSlices, startedWalk, type StepViewReads, type StepViewWalk } from './stepViewWalk';
import { useStepViewWalk } from './useStepViewWalk';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const UNREAD: StepViewNow = { status: 'unread' };

/** A walk that asks for `ids` in turn, and comes to how each was read. */
function* reading(...ids: string[]): StepViewWalk<string[]> {
  const read: string[] = [];
  for (const id of ids) read.push(`${id} ${(yield cpStep(id)).status}`);
  return read;
}

/** Reads that take `ms` of the clock each; the steps `replays` names have a Fold state to replay. */
function reads(ms = 0, replays: readonly string[] = []) {
  const read: string[] = [];
  return {
    read,
    now: (step: DiagramStep): StepViewNow => {
      if (replays.includes(step.id)) return { status: 'replay' };
      clock += ms;
      read.push(step.id);
      return UNREAD;
    },
    replay: vi.fn(async (step: DiagramStep): Promise<StepViewNow> => {
      read.push(`${step.id} replayed`);
      return { status: 'needs-refresh' };
    }),
  };
}

let clock = 0;
beforeEach(() => {
  clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});
afterEach(() => vi.restoreAllMocks());

describe('a walk taken in slices', () => {
  it('is over at once when it takes no longer than a slice', () => {
    const quick = startedWalk(reading('a', 'b', 'c'), reads(1));
    expect(quick.end()).toEqual({ value: ['a unread', 'b unread', 'c unread'] });
  });

  it('gives the thread back at the end of a slice, and goes on from there', async () => {
    const slow = reads(5);
    const walk = startedWalk(reading('a', 'b', 'c', 'd', 'e'), slow);
    expect(walk.end()).toBeNull();
    expect(slow.read).toEqual(['a', 'b']);
    const end = await walk.goOn(new AbortController().signal);
    expect(end).toEqual({ value: ['a unread', 'b unread', 'c unread', 'd unread', 'e unread'] });
    expect(slow.read).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('starts no replay by itself, and waits for each it meets when it goes on', async () => {
    const fold = reads(0, ['b', 'd']);
    const walk = startedWalk(reading('a', 'b', 'c', 'd'), fold);
    expect(fold.read).toEqual(['a']);
    expect(fold.replay).not.toHaveBeenCalled();
    expect(await walk.goOn(new AbortController().signal)).toEqual({
      value: ['a unread', 'b needs-refresh', 'c unread', 'd needs-refresh'],
    });
    expect(fold.read).toEqual(['a', 'b replayed', 'c', 'd replayed']);
  });

  it('stops when it is told to, and can be taken up again where it stopped', async () => {
    const slow = reads(5);
    const walk = startedWalk(reading('a', 'b', 'c', 'd', 'e'), slow);
    const stop = new AbortController();
    const stopped = walk.goOn(stop.signal);
    stop.abort();
    // As an effect run twice does: gone on with before the first has seen its stop.
    const again = walk.goOn(new AbortController().signal);
    expect(await stopped).toBeNull();
    expect(await again).toMatchObject({ value: { length: 5 } });
    expect(slow.read).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('stops at once while it waits for a replay, and waits for one again when it is taken up', async () => {
    const fold = reads(0, ['b']);
    fold.replay.mockImplementationOnce(() => new Promise(() => undefined));
    const walk = startedWalk(reading('a', 'b', 'c'), fold);
    const stop = new AbortController();
    const stopped = walk.goOn(stop.signal);
    stop.abort();
    expect(await stopped).toBeNull();
    expect(await walk.goOn(new AbortController().signal)).toEqual({
      value: ['a unread', 'b needs-refresh', 'c unread'],
    });
  });
});

describe('work done in slices', () => {
  /** `items` done one after another, each taking `ms` of the clock; those done so far. */
  function doing(ms: number, signal: AbortSignal) {
    const done: number[] = [];
    const finished = inSlices([1, 2, 3, 4, 5], signal, (item) => {
      clock += ms;
      done.push(item);
    });
    return { done, finished };
  }

  it('does each in turn, and gives the thread back at the end of a slice', async () => {
    const { done, finished } = doing(5, new AbortController().signal);
    expect(done).toEqual([1, 2]);
    expect(await finished).toBe(true);
    expect(done).toEqual([1, 2, 3, 4, 5]);
  });

  it('goes no further once it is stopped, and says it was', async () => {
    const stop = new AbortController();
    const { done, finished } = doing(5, stop.signal);
    stop.abort();
    expect(await finished).toBe(false);
    expect(done).toEqual([1, 2]);
  });
});

describe('a walk while a row is shown', () => {
  let root: Root;
  const shown: (string[] | null)[] = [];
  beforeEach(() => {
    shown.length = 0;
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => act(() => root.unmount()));

  function Row({ ids, by }: { ids: string; by: StepViewReads }) {
    const begin = useMemo(() => (ids ? () => reading(...ids.split(' ')) : null), [ids]);
    shown.push(useStepViewWalk(begin, by));
    return null;
  }

  it('shows a short walk’s end in its first render, never a row still working it out', () => {
    act(() => root.render(<Row ids="a b" by={reads(1)} />));
    expect(shown).toEqual([['a unread', 'b unread']]);
  });

  it('shows a long one’s when it lands, and nothing of one it no longer asks for', async () => {
    const slow = reads(5);
    act(() => root.render(<Row ids="a b c d" by={slow} />));
    expect(shown).toEqual([null]);
    act(() => root.render(<Row ids="x y z" by={slow} />));
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(shown.at(-1)).toEqual(['x unread', 'y unread', 'z unread']);
    expect(shown.filter((each) => each !== null)).toHaveLength(1);
    act(() => root.render(<Row ids="" by={slow} />));
    expect(shown.at(-1)).toBeNull();
  });
});
