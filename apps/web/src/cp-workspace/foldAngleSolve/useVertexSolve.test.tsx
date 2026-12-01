import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  OristudioCpCommandPayload,
  OristudioCpCommandPreview,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { useVertexSolve, type VertexSolveController } from './useVertexSolve';

vi.mock('sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function segment(x: number): OristudioCpLineSegment {
  return {
    a: { x, y: 0 },
    b: { x, y: 10 },
    color: 'Red1',
    selected: false,
  } as unknown as OristudioCpLineSegment;
}

function previewOf(index: number): OristudioCpCommandPreview {
  return {
    segments: [segment(index)],
    circles: [],
    points: [{ x: index, y: 0 }],
    diagnostics: [],
    candidate_count: 2,
    candidate_is_current: true,
  };
}

function deferred() {
  let settle: (preview: OristudioCpCommandPreview | null) => void = () => {};
  const promise = new Promise<OristudioCpCommandPreview | null>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

function mount(
  preview: (payload: OristudioCpCommandPayload) => Promise<OristudioCpCommandPreview | null>
) {
  const executeCalls: OristudioCpCommandPayload[] = [];
  let latest: VertexSolveController | null = null;

  function Probe({ documentVersion }: { documentVersion: unknown }) {
    latest = useVertexSolve({
      preview: (_operationId, payload) => preview(payload),
      execute: async (_operationId, payload) => {
        executeCalls.push(payload);
        return true;
      },
      buildPayload: (payload) => payload,
      documentVersion,
    });
    return null;
  }

  act(() => root?.render(<Probe documentVersion="doc-1" />));

  return {
    controller: () => {
      if (!latest) throw new Error('hook not mounted');
      return latest;
    },
    setDocumentVersion: (documentVersion: unknown) => {
      act(() => root?.render(<Probe documentVersion={documentVersion} />));
    },
    executeCalls,
  };
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe('useVertexSolve', () => {
  it('does not show or apply the previous branch while the selected branch is pending', async () => {
    const next = deferred();
    const harness = mount((payload) =>
      payload.candidate_index === 1 ? next.promise : Promise.resolve(previewOf(0))
    );

    await act(async () => {
      await harness.controller().begin([3, 5, 7]);
    });
    expect(harness.controller().review?.index).toBe(0);
    expect(harness.controller().segments).toHaveLength(1);
    expect(harness.controller().replacedLineIds).toEqual([3, 5, 7]);
    expect(harness.controller().option?.index).toBe(0);

    act(() => harness.controller().step(1));
    expect(harness.controller().review?.index).toBe(1);
    expect(harness.controller().segments).toEqual([]);
    expect(harness.controller().replacedLineIds).toEqual([]);
    expect(harness.controller().option).toBeNull();

    await act(async () => {
      await harness.controller().apply();
    });
    expect(harness.executeCalls).toEqual([]);
    expect(harness.controller().review?.index).toBe(1);

    await act(async () => {
      next.settle(previewOf(1));
      await next.promise;
    });
    expect(harness.controller().segments).toHaveLength(1);
    expect(harness.controller().replacedLineIds).toEqual([3, 5, 7]);
    expect(harness.controller().option?.index).toBe(1);

    await act(async () => {
      await harness.controller().apply();
      expect(harness.executeCalls).toEqual([{ line_ids: [3, 5, 7], candidate_index: 1 }]);
    });
  });

  it('rejects an apply closure captured before a same-batch step', async () => {
    const harness = mount((payload) => Promise.resolve(previewOf(payload.candidate_index ?? 0)));
    await act(async () => {
      await harness.controller().begin([3, 5, 7]);
    });
    const staleApply = harness.controller().apply;

    await act(async () => {
      harness.controller().step(1);
      await staleApply();
    });

    expect(harness.executeCalls).toEqual([]);
    expect(harness.controller().review?.index).toBe(1);
  });

  it('rejects an apply closure captured before a same-batch begin', async () => {
    const pending = deferred();
    const harness = mount((payload) =>
      payload.line_ids?.[0] === 4 ? pending.promise : Promise.resolve(previewOf(0))
    );
    await act(async () => {
      await harness.controller().begin([3, 5, 7]);
    });
    const staleApply = harness.controller().apply;
    let newBegin!: Promise<boolean>;

    await act(async () => {
      newBegin = harness.controller().begin([4, 5, 6]);
      await staleApply();
    });

    expect(harness.executeCalls).toEqual([]);
    await act(async () => {
      pending.settle(previewOf(0));
      await newBegin;
    });
    expect(harness.controller().review?.lineIds).toEqual([4, 5, 6]);
  });

  it('does not let an older begin overwrite or auto-apply over a newer review', async () => {
    const older = deferred();
    const newer = deferred();
    const harness = mount((payload) =>
      payload.line_ids?.[0] === 1 ? older.promise : newer.promise
    );
    let olderBegin!: Promise<boolean>;
    let newerBegin!: Promise<boolean>;

    act(() => {
      olderBegin = harness.controller().begin([1, 2, 3]);
    });
    act(() => {
      newerBegin = harness.controller().begin([4, 5, 6]);
    });
    await act(async () => {
      newer.settle(previewOf(0));
      await newerBegin;
    });
    expect(harness.controller().review?.lineIds).toEqual([4, 5, 6]);

    await act(async () => {
      older.settle({ ...previewOf(1), candidate_count: 1, candidate_is_current: false });
      await olderBegin;
    });
    expect(harness.controller().review?.lineIds).toEqual([4, 5, 6]);
    expect(harness.controller().review?.index).toBe(0);
    expect(harness.executeCalls).toEqual([]);
  });

  it('does not reopen a review when a pending begin is cancelled', async () => {
    const pending = deferred();
    const harness = mount(() => pending.promise);
    let begin!: Promise<boolean>;

    act(() => {
      begin = harness.controller().begin([3, 5, 7]);
    });
    act(() => harness.controller().cancel());
    await act(async () => {
      pending.settle(previewOf(0));
      await begin;
    });

    expect(harness.controller().review).toBeNull();
    expect(harness.controller().segments).toEqual([]);
    expect(harness.controller().option).toBeNull();
    expect(harness.executeCalls).toEqual([]);
  });

  it('does not accept a pending begin from an older document', async () => {
    const pending = deferred();
    const harness = mount(() => pending.promise);
    let begin!: Promise<boolean>;

    act(() => {
      begin = harness.controller().begin([3, 5, 7]);
    });
    harness.setDocumentVersion('doc-2');
    await act(async () => {
      pending.settle({ ...previewOf(0), candidate_count: 1, candidate_is_current: false });
      await begin;
    });

    expect(harness.controller().review).toBeNull();
    expect(harness.controller().segments).toEqual([]);
    expect(harness.controller().option).toBeNull();
    expect(harness.executeCalls).toEqual([]);
  });

  it('clears the old drawing and refuses apply when the selected branch returns null', async () => {
    const next = deferred();
    const harness = mount((payload) =>
      payload.candidate_index === 1? next.promise : Promise.resolve(previewOf(0))
    );

    await act(async () => {
      await harness.controller().begin([3, 5, 7]);
    });
    expect(harness.controller().segments).toHaveLength(1);
    act(() => harness.controller().step(1));

    await act(async () => {
      next.settle(null);
      await next.promise;
    });
    expect(harness.controller().review?.index).toBe(1);
    expect(harness.controller().segments).toEqual([]);
    expect(harness.controller().replacedLineIds).toEqual([]);
    expect(harness.controller().option).toBeNull();

    await act(async () => {
      await harness.controller().apply();
    });
    expect(harness.executeCalls).toEqual([]);
    expect(harness.controller().review?.index).toBe(1);
  });
});
