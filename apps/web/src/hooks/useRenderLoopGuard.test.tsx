import { act, Component, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { redactSensitiveText } from '../lib/redact';
import { RENDER_LOOP_LIMIT, RenderLoopError, useRenderLoopGuard } from './useRenderLoopGuard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The last value handed in that was not null, kept in state as the Fold canvas's hooks keep theirs. */
function useLastPresent<T>(value: T | null): T | null {
  const guard = useRenderLoopGuard('useLastPresent test value');
  const [kept, setKept] = useState<T | null>(value);
  if (value !== null && value !== kept) setKept(guard(value));
  return value ?? kept;
}

const caught: { error: unknown } = { error: null };

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    caught.error = error;
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Keeps `value`, or an object made afresh on every render when `fresh`. */
function Keeper({ value, fresh }: { value: number; fresh: boolean }) {
  const kept = useLastPresent(fresh ? { value } : value);
  return <span>{JSON.stringify(kept)}</span>;
}

let host: HTMLDivElement;
let root: Root;

const render = (value: number, fresh: boolean) =>
  act(() =>
    root.render(
      <Boundary>
        <Keeper value={value} fresh={fresh} />
      </Boundary>
    )
  );

describe('useRenderLoopGuard', () => {
  beforeEach(() => {
    caught.error = null;
    host = document.createElement('div');
    // React reports the error the boundary caught on the console too; the boundary's copy is the one read here.
    root = createRoot(host, { onCaughtError: () => undefined });
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it('names the place whose value is new on every render, before React gives up without a name', () => {
    // Mounted, the value is the state's first: it loops from the next render on.
    render(1, true);
    expect(caught.error).toBeNull();
    render(2, true);
    // The guard's error, not React's "Too many re-renders": it was thrown first.
    expect(caught.error).toBeInstanceOf(RenderLoopError);
    expect((caught.error as RenderLoopError).label).toBe('useLastPresent test value');
    expect((caught.error as Error).message).toContain('useLastPresent test value');
  });

  it('lets a value that settles be set on every render, however many', () => {
    for (let value = 0; value < RENDER_LOOP_LIMIT * 3; value += 1) render(value, false);
    expect(caught.error).toBeNull();
    expect(host.textContent).toBe(String(RENDER_LOOP_LIMIT * 3 - 1));
  });

  it('writes a message crash reports send as it is', () => {
    const { message } = new RenderLoopError('useFoldPlacedPane flat scene');
    expect(redactSensitiveText(message)).toBe(message);
  });
});
