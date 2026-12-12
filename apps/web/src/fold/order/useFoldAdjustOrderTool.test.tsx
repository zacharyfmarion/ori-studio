/**
 * Adjust order's Apply as the session takes it (`implementation-plans/fold-insert-step.md`,
 * D8): the order the Layer order dialog chose is landed by the engine and
 * added as landed — appended at the path's tip, put in before the next step
 * anywhere else, the steps after it folding again on top of it.
 */
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { FoldOp } from '../document/foldSequenceDocument';
import { FOLD_INSERT_IDLE, type FoldInsertOutcome } from '../session/foldSessionInsert';
import type { FoldSessionSurface } from '../session/useFoldSession';
import { FOLD_TOOL_INITIAL, foldTools, type FoldToolState } from '../tools/foldToolState';

/** The app's session as the tool adds its step through it: its snapshot, and its verbs, spied on. */
const app = vi.hoisted(() => ({ session: null as unknown }));
vi.mock('../../store/workspaceStore/foldSession', async (original) => ({
  ...(await original<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => app.session,
}));
/** The dialog, applied with an order: its relations are all the engine reads of it. */
vi.mock('../../layer-order/dialog/layerOrderDialogGateway', () => ({
  openLayerOrderDialog: vi.fn(async () => ({
    kind: 'applied',
    applied: { relations: new Uint32Array([1, 0]), source: { digest: 'faces' } },
  })),
}));
vi.mock('./adjustOrderRequest', async (original) => ({
  ...(await original<typeof import('./adjustOrderRequest')>()),
  foldAdjustOrderRequest: () => ({}),
}));
const tracked = vi.hoisted(() => ({ added: vi.fn() }));
vi.mock('../../analytics', async (original) => ({
  ...(await original<typeof import('../../analytics')>()),
  trackFoldStepAdded: tracked.added,
}));
vi.mock('../../analytics/trackFold', async (original) => ({
  ...(await original<typeof import('../../analytics/trackFold')>()),
  trackFoldInsertEnded: vi.fn(),
}));

import { useFoldAdjustOrderTool, type FoldAdjustOrderTool } from './useFoldAdjustOrderTool';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The step on screen, a, as the engine holds it. */
const ON_SCREEN = { generation: 1, id: 7 };
/** What the engine lands for the order chosen. */
const ORDERED: FoldOp = { kind: 'adjust-order', relations: [1, 0] } as unknown as FoldOp;
const PICKED = {
  status: 'ok' as const,
  state: 9,
  op: ORDERED,
  fingerprint: 'fs1:ordered',
  summary: { flat: true },
};
const INSERTED: FoldInsertOutcome = {
  status: 'inserted',
  stepId: 'fstep-x',
  fingerprint: 'fs1:ordered',
  report: {
    path: { broken: null, differs: [], unchecked: [], stopsAt: null },
    offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
    total: 1,
  },
};

/** The session with steps a and b on its path, the reader on `cursor`. */
function sessionOn(cursor: 'a' | 'b') {
  const store: StoreApi<Record<string, unknown>> = createStore(() => ({
    activePath: ['a', 'b'],
    cursor,
    insert: FOLD_INSERT_IDLE,
  }));
  const session = {
    store,
    // The engine's pick of the order chosen.
    withState: vi.fn(async () => ({ status: 'answered', value: PICKED })),
    commitLanded: vi.fn(async () => ({
      status: 'committed' as const,
      stepId: 'fstep-y',
      fingerprint: 'fs1:ordered',
    })),
    insertLanded: vi.fn(async () => INSERTED),
    commitStep: vi.fn(),
    insertStep: vi.fn(),
    cancelInsert: vi.fn(() => false),
  };
  app.session = session;
  return session;
}

/** The surface the tool is handed: the step on screen, opened onto the dialog's faces. */
function surface(cursor: 'a' | 'b'): FoldSessionSurface {
  return {
    cursor: { status: 'ok', state: ON_SCREEN },
    cursorId: cursor,
    readOnly: false,
    withState: vi.fn(async () => ({ status: 'answered', value: { status: 'ok' } })),
  } as unknown as FoldSessionSurface;
}

let host: HTMLDivElement;
let root: Root;
let seen: FoldAdjustOrderTool | null = null;

function Probe({ session, tools }: { session: FoldSessionSurface; tools: FoldToolState }) {
  const tool = useFoldAdjustOrderTool(session, tools);
  useEffect(() => {
    seen = tool;
  });
  return null;
}

beforeEach(() => {
  tracked.added.mockClear();
  seen = null;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  foldTools().store.setState({ ...FOLD_TOOL_INITIAL, tool: 'adjust-order' }, true);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  foldTools().store.setState(FOLD_TOOL_INITIAL, true);
  app.session = null;
});

/** Apply in the dialog from the step on screen: the tool's own verb, run until it has added its step or not. */
async function apply(cursor: 'a' | 'b') {
  const tools = { ...FOLD_TOOL_INITIAL, tool: 'adjust-order' as const };
  await act(async () => root.render(<Probe session={surface(cursor)} tools={tools} />));
  expect(seen?.view.checking).toBe(false);
  let opened = false;
  await act(async () => {
    opened = seen!.open();
  });
  expect(opened).toBe(true);
}

describe('Adjust order’s Apply', () => {
  it('appends the landed step at the path’s tip', async () => {
    const session = sessionOn('b');
    await apply('b');
    expect(session.commitLanded).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ parent: ON_SCREEN, op: ORDERED, state: { generation: 1, id: 9 } })
    );
    expect(session.insertLanded).not.toHaveBeenCalled();
    expect(tracked.added).toHaveBeenCalledExactlyOnceWith('adjust_order', undefined, 'append');
  });

  it('puts the landed step in before the next step part way, as landed (fold-insert-step D8)', async () => {
    const session = sessionOn('a');
    await apply('a');
    expect(session.insertLanded).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ parent: ON_SCREEN, op: ORDERED, state: { generation: 1, id: 9 } })
    );
    expect(session.commitLanded).not.toHaveBeenCalled();
    expect(tracked.added).toHaveBeenCalledExactlyOnceWith('adjust_order', undefined, 'insert');
    // Added, the tool is put down.
    expect(foldTools().store.getState().tool).not.toBe('adjust-order');
  });
});
