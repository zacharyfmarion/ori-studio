import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useKeptAtCommit } from './useKeptAtCommit';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Box {
  value: string;
}

/** What one render is handed, and whether it throws once it has kept what it keeps. */
interface Attempt {
  value: string | null;
  fail?: boolean;
}

/** What one render kept: the value it was handed, and what each keeper returned. */
interface Seen {
  fresh: Box | null;
  present: Box | null;
  held: Box | null;
}

/** Handed a value by `next` each time it renders, made afresh as the values that looped the Fold canvas were. */
function Keeper({ next, seen }: { next: () => Attempt; seen: (kept: Seen) => void }) {
  const attempt = next();
  const fresh = attempt.value === null ? null : { value: attempt.value };
  // The newest value present, as the Fold canvas's `useLastPresent` keeps its scene.
  const present = useKeptAtCommit<Box>((last) => fresh ?? last);
  // The first of a run of equal values, as `usePicture` holds its picture.
  const held = useKeptAtCommit<Box>((last) =>
    fresh && fresh.value !== last?.value ? fresh : last
  );
  seen({ fresh, present, held });
  if (attempt.fail) throw new Error('a render thrown away');
  return <span>{present?.value ?? 'nothing'}</span>;
}

let host: HTMLDivElement;
let root: Root;
let renders: Seen[];
let uncaught: unknown[];
let recovered: unknown[];

/** One update, its renders handed `attempts` in turn (the last again once they run out). */
function render(...attempts: Attempt[]) {
  const queue = [...attempts];
  const next = () => (queue.length > 1 ? queue.shift()! : queue[0]!);
  act(() => root.render(<Keeper next={next} seen={(kept) => renders.push(kept)} />));
}

describe('useKeptAtCommit', () => {
  beforeEach(() => {
    host = document.createElement('div');
    renders = [];
    uncaught = [];
    recovered = [];
    root = createRoot(host, {
      onUncaughtError: (error) => uncaught.push(error),
      onRecoverableError: (error) => recovered.push(error),
    });
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it('settles on a value made afresh on every render: one render an update, nothing thrown', () => {
    // Past React's 25 re-renders and the guard's 12: a keeper in state would not finish the first.
    for (let update = 0; update < 30; update += 1) render({ value: 'a' });
    expect(uncaught).toEqual([]);
    expect(renders).toHaveLength(30);
    // Each render returns what it chose: the fresh value, or the one it holds, the very object.
    for (const kept of renders) expect(kept.present).toBe(kept.fresh);
    for (const kept of renders) expect(kept.held).toBe(renders[0]!.fresh);
    expect(host.textContent).toBe('a');
  });

  it('falls back to the last committed value when the value is absent', () => {
    render({ value: 'a' });
    const a = renders.at(-1)!.fresh;
    render({ value: null });
    expect(renders.at(-1)!.present).toBe(a);
    expect(host.textContent).toBe('a');
    render({ value: 'b' });
    const b = renders.at(-1)!.fresh;
    render({ value: null });
    render({ value: null });
    expect(renders.at(-1)!.present).toBe(b);
    expect(renders.at(-1)!.held).toBe(b);
    expect(host.textContent).toBe('b');
    expect(uncaught).toEqual([]);
  });

  it('never falls back to a render that was thrown away', () => {
    render({ value: 'a' });
    const a = renders.at(-1)!.fresh;
    // This update's first render is handed 'b' and throws; React throws it away and renders again, handed nothing.
    render({ value: 'b', fail: true }, { value: null });
    const [thrown, retried] = renders.slice(-2);
    expect(thrown!.present).toEqual({ value: 'b' });
    expect(recovered).toHaveLength(1);
    expect(retried!.fresh).toBeNull();
    expect(retried!.present).toBe(a);
    expect(retried!.held).toBe(a);
    expect(host.textContent).toBe('a');
    expect(uncaught).toEqual([]);
  });
});
