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

function mount(preview: (payload: OristudioCpCommandPayload) => Promise<OristudioCpCommandPreview | null>) {
  const executeCalls: OristudioCpCommandPayload[] = [];
  let latest: VertexSolveController | null = null;

  function Probe() {
    latest = useVertexSolve({
      preview: (_operationId, payload) => preview(payload),
      execute: async (_operationId, payload) => {
        executeCalls.push(payload);
        return true;
      },
      buildPayload: (payload) => payload,
      documentVersion: 'doc-1',
    });
    return null;
  }

  act(() => root?.render(<Probe />));
  return {
    controller: () => {
      if (!latest) throw new Error('hook not mounted');
      return latest;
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

    // Stepping changes the commit identity immediately. The old drawing must
    // not remain visible, and even a direct Apply call must not commit it.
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
    });
    expect(harness.executeCalls).toEqual([{ line_ids: [3, 5, 7], candidate_index: 1 }]);
  });
});
