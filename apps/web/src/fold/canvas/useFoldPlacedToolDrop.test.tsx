/**
 * A tool that needs flat paper, in hand when a 3D state lands on screen
 * (`implementation-plans/fold-3d-folds.md`, D6): put down, saying which and
 * why, whichever way the step on screen turned 3D — but its own step, a
 * Collapse short of flat landing while the canvas commits it, without a word.
 * A step still landing is not put down for, and a tool that works on a 3D
 * state stays in hand.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';

const toasts = vi.hoisted(() => ({ info: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

/** The app's session, as the hook reads it: a store a test sets. */
const held = vi.hoisted(() => ({ store: null as unknown }));
vi.mock('../../store/workspaceStore/foldSession', () => ({
  foldSession: () => ({ store: held.store }),
}));

import '../../i18n';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldStateSummary } from '../engine/foldEngineWire';
import { FOLD_PENDING_NODE, type FoldSessionNode } from '../session/foldSessionState';
import { createFoldTools, type FoldTools } from '../tools/foldToolState';
import { foldPlacedToolDrop } from './foldToolGate';
import { useFoldPlacedToolDrop } from './useFoldPlacedToolDrop';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A landed step, 3D or flat by its summary. */
function landed(spatial: boolean): FoldSessionNode {
  const summary = { step: 1, ...(spatial ? { spatial: true } : {}) } as unknown as FoldStateSummary;
  return { ...FOLD_PENDING_NODE, status: 'ok', state: { generation: 1, id: 1 }, summary };
}

/** The session with `node` on screen, at step `a` or `b`; the sheet with none. */
function snapshot(node: FoldSessionNode | null, cursor: 'a' | 'b' = 'a') {
  return {
    sequence: sequenceOf([step('a', null, valleyAt(0.5)), step('b', 'a', valleyAt(0.25))]),
    cursor: node ? cursor : null,
    sheet: landed(false),
    nodes: new Map(node ? [[cursor, node]] : []),
  };
}

let host: HTMLDivElement;
let root: Root;
let session: StoreApi<ReturnType<typeof snapshot>>;

/** Whether the canvas is committing a step, as its verbs answer (`FoldCanvasVerbBinding.committing`). */
let committing = false;
const isCommitting = () => committing;

function Probe({ tools }: { tools: FoldTools }) {
  useFoldPlacedToolDrop(tools, isCommitting);
  return null;
}

beforeEach(() => {
  session = createStore(() => snapshot(landed(false)));
  held.store = session;
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  toasts.info.mockReset();
  committing = false;
});

describe('useFoldPlacedToolDrop', () => {
  it('puts down a tool that needs flat paper once the step on screen lands 3D, saying which and why', () => {
    const tools = createFoldTools();
    tools.selectTool('collapse');
    act(() => root.render(<Probe tools={tools} />));
    // Flat: Collapse stays in hand.
    expect(tools.store.getState().tool).toBe('collapse');
    // A strip card to a 3D step: still landing, its path not known 3D yet, nothing changes.
    act(() => session.setState(snapshot(FOLD_PENDING_NODE, 'b')));
    expect(tools.store.getState().tool).toBe('collapse');
    // Landed 3D: Collapse goes down, Valley in hand, and a toast says why.
    act(() => session.setState(snapshot(landed(true), 'b')));
    expect(tools.store.getState().tool).toBe('valley');
    expect(toasts.info).toHaveBeenCalledExactlyOnceWith(
      'Collapse needs flat paper, so it was put down.'
    );
    // Flat again: nothing more is put down or said, and the rail takes it back.
    act(() => session.setState(snapshot(landed(false))));
    tools.selectTool('collapse');
    act(() => session.setState(snapshot(landed(false), 'b')));
    expect(tools.store.getState().tool).toBe('collapse');
    expect(toasts.info).toHaveBeenCalledTimes(1);
  });

  it('puts Collapse down without a word when the 3D state is its own step being committed', () => {
    const tools = createFoldTools();
    tools.selectTool('mountain');
    tools.selectTool('collapse');
    act(() => root.render(<Probe tools={tools} />));
    // The commit of a Collapse short of flat: its step lands 3D before the commit puts it down.
    committing = true;
    act(() => session.setState(snapshot(landed(true), 'b')));
    // Down all the same, the tool it was taken up from back in hand, and nothing said.
    expect(tools.store.getState().tool).toBe('mountain');
    expect(toasts.info).not.toHaveBeenCalled();
    // The commit done, a 3D state reached any other way still says why.
    committing = false;
    act(() => session.setState(snapshot(landed(false))));
    tools.selectTool('collapse');
    act(() => session.setState(snapshot(landed(true), 'b')));
    expect(tools.store.getState().tool).toBe('mountain');
    expect(toasts.info).toHaveBeenCalledExactlyOnceWith(
      'Collapse needs flat paper, so it was put down.'
    );
  });

  it('puts down a tool taken up on a 3D state by any way round the gate', () => {
    session.setState(snapshot(landed(true)));
    const tools = createFoldTools();
    act(() => root.render(<Probe tools={tools} />));
    expect(toasts.info).not.toHaveBeenCalled();
    act(() => tools.selectTool('adjust-order'));
    expect(tools.store.getState().tool).toBe('valley');
    expect(toasts.info).toHaveBeenCalledExactlyOnceWith(
      'Adjust order needs flat paper, so it was put down.'
    );
  });

  it('keeps a tool that works on a 3D state, and keeps every tool on flat paper and the sheet', () => {
    const tools = createFoldTools();
    tools.selectTool('mountain');
    session.setState(snapshot(landed(true)));
    act(() => root.render(<Probe tools={tools} />));
    expect(tools.store.getState().tool).toBe('mountain');
    // Repeat among them (fold-3d-repeat R1).
    for (const tool of [
      'precrease',
      'pleat',
      'squash',
      'divide-line',
      'rotate',
      'repeat',
    ] as const) {
      act(() => tools.selectTool(tool));
      expect(tools.store.getState().tool).toBe(tool);
    }
    act(() => session.setState(snapshot(null)));
    act(() => tools.selectTool('repeat'));
    expect(tools.store.getState().tool).toBe('repeat');
    expect(toasts.info).not.toHaveBeenCalled();
  });
});

describe('foldPlacedToolDrop', () => {
  it('gives back the tool a one-step tool was taken up from when it works on a 3D state, else Valley', () => {
    expect(foldPlacedToolDrop({ tool: 'adjust-order', resume: 'mountain' }, true)).toBe('mountain');
    expect(foldPlacedToolDrop({ tool: 'adjust-order', resume: 'petal' }, true)).toBe('petal');
    expect(foldPlacedToolDrop({ tool: 'collapse', resume: 'rotate' }, true)).toBe('valley');
    expect(foldPlacedToolDrop({ tool: 'crimp', resume: 'mountain' }, true)).toBeNull();
    expect(foldPlacedToolDrop({ tool: 'precrease', resume: 'valley' }, true)).toBeNull();
    expect(foldPlacedToolDrop({ tool: 'petal', resume: 'valley' }, false)).toBeNull();
    // Repeat works on a 3D state, so it stays in hand (fold-3d-repeat R1).
    expect(foldPlacedToolDrop({ tool: 'repeat', resume: 'petal' }, true)).toBeNull();
  });
});
