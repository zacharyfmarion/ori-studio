/**
 * Unfold to step's commit as the session takes it (`implementation-plans/fold-insert-step.md`,
 * D8): the step that returns the step on screen to an earlier one is
 * appended at the path's tip, and put in before the next step anywhere
 * else, the steps after it folding again on top of it.
 */
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldReturnOp } from '../document/foldSequenceDocument';
import { FOLD_INSERT_IDLE, type FoldInsertOutcome } from '../session/foldSessionInsert';
import { FOLD_PENDING_NODE, type FoldSessionNode } from '../session/foldSessionState';
import type { FoldSessionSurface } from '../session/useFoldSession';
import { FOLD_TOOL_INITIAL, foldTools, type FoldToolState } from '../tools/foldToolState';

/** The app's session as the tool reads its path and adds its step: a snapshot the test sets. */
const app = vi.hoisted(() => ({ store: null as unknown }));
vi.mock('../../store/workspaceStore/foldSession', async (original) => ({
  ...(await original<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => ({ store: app.store }),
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

import { useFoldUnfoldTool, type FoldUnfoldTool } from './useFoldUnfoldTool';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A step that landed, at state `id`. */
const landed = (id: number): FoldSessionNode => ({
  ...FOLD_PENDING_NODE,
  status: 'ok',
  state: { generation: 1, id },
  fingerprint: `fs1:${id}`,
  path: `fh1:${id}`,
});

/** Steps a, b and c, the reader on `cursor`. */
function snapshotOn(cursor: 'b' | 'c') {
  return {
    loadId: 1,
    readOnly: false,
    sequence: sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.75)),
    ]),
    activePath: ['a', 'b', 'c'],
    cursor,
    sheet: landed(1),
    nodes: new Map([
      ['a', landed(2)],
      ['b', landed(3)],
      ['c', landed(4)],
    ]),
    insert: FOLD_INSERT_IDLE,
  };
}

/** The step the tool builds on `cursor`: back to the step before it. */
const unfoldFrom = (cursor: 'b' | 'c'): FoldReturnOp =>
  cursor === 'b'
    ? {
        kind: 'unfold-to',
        target: 'a',
        source: { path: 'fh1:3', state: 'fs1:3', targetState: 'fs1:2' },
      }
    : {
        kind: 'unfold-to',
        target: 'b',
        source: { path: 'fh1:4', state: 'fs1:4', targetState: 'fs1:3' },
      };

const INSERTED: FoldInsertOutcome = {
  status: 'inserted',
  stepId: 'fstep-x',
  fingerprint: 'fs1:x',
  report: {
    path: { broken: null, differs: [], unchecked: [], stopsAt: null },
    offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
    total: 1,
  },
};

/** The surface the tool is handed: its step previewed and landed, at a pose other than the one on screen. */
function surfaceOn(cursor: 'b' | 'c') {
  return {
    cursorId: cursor,
    readOnly: false,
    pending: {
      status: 'landed',
      request: { op: unfoldFrom(cursor) },
      state: { generation: 1, id: 20 },
    },
    withState: vi.fn(async () => ({ status: 'answered', value: 'fs1:unfolded' })),
    commitStep: vi.fn(async () => ({
      status: 'committed' as const,
      stepId: 'fstep-y',
      fingerprint: 'fs1:unfolded',
    })),
    insertStep: vi.fn(async () => INSERTED),
    commitLanded: vi.fn(),
    insertLanded: vi.fn(),
    cancelInsert: vi.fn(() => false),
    cancel: vi.fn(),
  } as unknown as FoldSessionSurface;
}

let host: HTMLDivElement;
let root: Root;
let seen: FoldUnfoldTool | null = null;

function Probe({ session, tools }: { session: FoldSessionSurface; tools: FoldToolState }) {
  const tool = useFoldUnfoldTool(session, tools);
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
  foldTools().store.setState({ ...FOLD_TOOL_INITIAL, tool: 'unfold-to' }, true);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  foldTools().store.setState(FOLD_TOOL_INITIAL, true);
  app.store = null;
});

/** Unfold to step in hand on `cursor`, its step landed: its commit, run until it has added the step or not. */
async function commitOn(
  cursor: 'b' | 'c',
  session: FoldSessionSurface = surfaceOn(cursor)
): Promise<FoldSessionSurface> {
  app.store = createStore(() => snapshotOn(cursor)) as StoreApi<unknown>;
  const tools = { ...FOLD_TOOL_INITIAL, tool: 'unfold-to' as const };
  await act(async () => root.render(<Probe session={session} tools={tools} />));
  expect(seen?.step?.op).toEqual(unfoldFrom(cursor));
  let committed = false;
  await act(async () => {
    committed = seen!.commit();
  });
  expect(committed).toBe(true);
  return session;
}

describe('Unfold to step’s commit', () => {
  it('appends its step at the path’s tip', async () => {
    const session = await commitOn('c');
    expect(session.commitStep).toHaveBeenCalledExactlyOnceWith(unfoldFrom('c'), undefined);
    expect(session.insertStep).not.toHaveBeenCalled();
    expect(tracked.added).toHaveBeenCalledExactlyOnceWith('unfold_to', undefined, 'append');
  });

  it('puts its step in before the next step part way (fold-insert-step D8)', async () => {
    const session = await commitOn('b');
    expect(session.insertStep).toHaveBeenCalledExactlyOnceWith(unfoldFrom('b'), undefined);
    expect(session.commitStep).not.toHaveBeenCalled();
    expect(tracked.added).toHaveBeenCalledExactlyOnceWith('unfold_to', undefined, 'insert');
    // Added, the tool is put down.
    expect(foldTools().store.getState().tool).not.toBe('unfold-to');
  });

  it('holds the tools while its insert runs: a tool picked past it stops the insert, which asks in no other tool’s window (D8)', async () => {
    const session = surfaceOn('b');
    let finish: (outcome: FoldInsertOutcome) => void = () => undefined;
    vi.mocked(session.insertStep).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    await commitOn('b', session);
    expect(session.insertStep).toHaveBeenCalledOnce();
    expect(session.cancelInsert).not.toHaveBeenCalled();

    // A tool taken from the rail or a menu, past the verbs, while the insert asks.
    act(() => foldTools().selectTool('valley'));
    expect(session.cancelInsert).toHaveBeenCalledOnce();
    await act(async () => finish({ status: 'cancelled', by: 'user', during: 'review' }));
    expect(tracked.added).not.toHaveBeenCalled();
  });
});
