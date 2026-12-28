import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  reportError: vi.fn(),
  snapshot: { sequence: null as { steps: readonly unknown[] } | null },
}));
vi.mock('../../monitoring', () => ({ reportError: mocks.reportError }));
vi.mock('../session/useFoldSession', () => ({
  useFoldSessionState: (selector: (snapshot: unknown) => unknown) => selector(mocks.snapshot),
}));

import {
  FoldPreviewArrowsContext,
  type FoldPreviewArrows,
  type FoldPreviewStep,
  type LayFoldPreviewArrows,
} from './foldPreviewArrows';
import { useFoldPreviewArrows } from './useFoldPreviewArrows';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STEP = { follows: 'fstep-1' } as unknown as FoldPreviewStep;
const LAID = {} as FoldPreviewArrows;

let root: Root;
let seen: FoldPreviewArrows | null | undefined;
function Probe({ step }: { step: FoldPreviewStep | null }) {
  const arrows = useFoldPreviewArrows(step);
  useEffect(() => {
    seen = arrows;
  });
  return null;
}
const show = (lay: LayFoldPreviewArrows | null, step: FoldPreviewStep | null) =>
  act(() =>
    root.render(
      <FoldPreviewArrowsContext value={lay}>
        <Probe step={step} />
      </FoldPreviewArrowsContext>
    )
  );

beforeEach(() => {
  root = createRoot(document.createElement('div'));
  seen = undefined;
  mocks.reportError.mockClear();
  mocks.snapshot.sequence = null;
});
afterEach(() => act(() => root.unmount()));

describe('the arrows of the step previewed', () => {
  it('are laid once for each step, among the steps of the sequence on screen', () => {
    const lay = vi.fn(() => LAID);
    show(lay, STEP);
    expect(seen).toBe(LAID);
    show(lay, STEP);
    expect(lay.mock.calls).toEqual([[STEP, []]]);
    const steps = [{ id: 'fstep-1' }];
    mocks.snapshot.sequence = { steps };
    const next = { ...STEP };
    show(lay, next);
    show(lay, next);
    expect(lay.mock.calls.slice(1)).toEqual([[next, steps]]);
  });

  it('are none with no step, and with nothing to lay them', () => {
    const lay = vi.fn(() => LAID);
    show(lay, null);
    expect(seen).toBeNull();
    expect(lay).not.toHaveBeenCalled();
    show(null, STEP);
    expect(seen).toBeNull();
  });

  it('are none, and the failure reported, for a step whose arrows cannot be laid', () => {
    const failure = new Error('no picture');
    show(() => {
      throw failure;
    }, STEP);
    expect(seen).toBeNull();
    expect(mocks.reportError).toHaveBeenCalledWith(failure, { surface: 'fold:preview-arrows' });
  });
});
