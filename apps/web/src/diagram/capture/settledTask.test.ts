import { afterEach, describe, expect, it, vi } from 'vitest';
import { settledTask } from './settledTask';
afterEach(() => vi.useRealTimers());
describe('settled view captures', () => {
  it('keeps only the newest value and flushes on leaving before the timer', async () => {
    vi.useFakeTimers();
    const write = vi.fn(async (_value: number) => {}),
      task = settledTask<number>(write);
    task.offer(1);
    task.offer(2);
    await task.flush();
    expect(write.mock.calls.map((call) => call[0])).toEqual([2]);
    await vi.runAllTimersAsync();
    expect(write).toHaveBeenCalledTimes(1);
  });
  it('waits for the newest view to rest even when the previous capture finishes mid-gesture', async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const first = new Promise<void>((r) => {
      release = r;
    });
    const seen: number[] = [];
    const task = settledTask<number>(async (value) => {
      seen.push(value);
      if (value === 1) await first;
    });
    task.offer(1);
    const done = task.flush();
    await Promise.resolve();
    task.offer(2);
    task.offer(3);
    release();
    await done;
    expect(seen).toEqual([1]);
    await vi.advanceTimersByTimeAsync(449);
    expect(seen).toEqual([1]);
    await vi.advanceTimersByTimeAsync(1);
    expect(seen).toEqual([1, 3]);
    await task.flush();
  });
  it('invalidates an edit waiting when history moves', async () => {
    let release!: () => void;
    const wait = new Promise<void>((r) => {
      release = r;
    });
    const seen: number[] = [];
    const task = settledTask<number>(async (value, current) => {
      await wait;
      if (current()) seen.push(value);
    });
    task.offer(1);
    const done = task.flush();
    await Promise.resolve();
    task.cancel();
    release();
    await done;
    expect(seen).toEqual([]);
  });
  it('invalidates a running capture when a newer view is offered', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const committed: number[] = [];
    const task = settledTask<number>(async (value, current) => {
      if (value === 1) await gate;
      if (current()) committed.push(value);
    });
    task.offer(1);
    const done = task.flush();
    await Promise.resolve();
    task.offer(2);
    release();
    await done;
    await task.flush();
    expect(committed).toEqual([2]);
    task.cancel();
  });

  it('captures nothing while a press holds the view, however long it rests, and once from its release', async () => {
    vi.useFakeTimers();
    const write = vi.fn(async (_value: number) => {}),
      task = settledTask<number>(write);
    // A drag that pauses twice for longer than the rest.
    task.hold();
    task.offer(1);
    await vi.advanceTimersByTimeAsync(1000);
    task.offer(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(write).not.toHaveBeenCalled();
    // Let go: the rest starts now.
    task.release();
    await vi.advanceTimersByTimeAsync(449);
    expect(write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(write.mock.calls.map((call) => call[0])).toEqual([2]);
    // A press and a release with no move between them: the view rests where it was, and nothing more is captured.
    task.hold();
    task.release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('stops a capture running when a press comes, and captures its view again once the press lets go', async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const runs: { value: number; current: () => boolean; signal: AbortSignal }[] = [];
    const committed: number[] = [];
    const task = settledTask<number>(async (value, current, signal) => {
      runs.push({ value, current, signal });
      if (runs.length === 1) await gate;
      if (current()) committed.push(value);
    });
    task.offer(1);
    await vi.advanceTimersByTimeAsync(450);
    expect(runs).toHaveLength(1);
    // A press while it runs: stopped, and nothing it finishes lands.
    task.hold();
    expect(runs[0]!.signal.aborted).toBe(true);
    expect(runs[0]!.current()).toBe(false);
    release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(runs).toHaveLength(1);
    expect(committed).toEqual([]);
    // The press let go with no move: the view it stopped is still what is shown, and is captured.
    task.release();
    await vi.advanceTimersByTimeAsync(450);
    expect(runs.map((run) => run.value)).toEqual([1, 1]);
    expect(runs[1]!.signal.aborted).toBe(false);
    expect(committed).toEqual([1]);
  });

  it('captures the newest view, not the one a press stopped, when the press moved it', async () => {
    vi.useFakeTimers();
    const runs: number[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const task = settledTask<number>(async (value) => {
      runs.push(value);
      if (runs.length === 1) await gate;
    });
    task.offer(1);
    await vi.advanceTimersByTimeAsync(450);
    task.hold();
    task.offer(2);
    release();
    task.release();
    await vi.advanceTimersByTimeAsync(450);
    expect(runs).toEqual([1, 2]);
  });

  it('stops the capture running on a newer view or a cancel', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const task = settledTask<number>(async (_value, _current, signal) => {
      signals.push(signal);
      await new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), { once: true })
      );
    });
    task.offer(1);
    await vi.advanceTimersByTimeAsync(450);
    task.offer(2);
    expect(signals[0]!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(450);
    expect(signals).toHaveLength(2);
    task.cancel();
    expect(signals[1]!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(signals).toHaveLength(2);
  });

  it('captures the view waiting when it goes, held or not', async () => {
    vi.useFakeTimers();
    const write = vi.fn(async (_value: number) => {}),
      task = settledTask<number>(write);
    task.hold();
    task.offer(1);
    await task.flush();
    expect(write.mock.calls.map((call) => call[0])).toEqual([1]);
  });
});
