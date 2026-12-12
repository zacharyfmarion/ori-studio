/**
 * The tools' gate on a 3D state (`implementation-plans/fold-3d-folds.md`,
 * D6): a key or the rail taking a tool that needs flat paper does nothing and
 * says why; every other tool, and every tool on flat paper, is taken in hand.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const toasts = vi.hoisted(() => ({ info: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

/** The app's session, as the gate reads it by default: a snapshot a test sets. */
const held = vi.hoisted(() => ({ snapshot: null as unknown }));
vi.mock('../../store/workspaceStore/foldSession', () => ({
  foldSession: () => ({ store: { getState: () => held.snapshot } }),
}));

import i18n from '../../i18n';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldOp } from '../document/foldSequenceDocument';
import type { FoldStateSummary } from '../engine/foldEngineWire';
import { FOLD_PENDING_NODE, type FoldSessionNode } from '../session/foldSessionState';
import { createFoldTools } from '../tools/foldToolState';
import { refuseFoldStep, selectFoldTool } from './foldToolGate';

const t = i18n.t.bind(i18n);
const NEEDS_FLAT = 'Needs flat paper. Fold or unfold every flap until the model lies flat.';

/** A landed step, 3D or flat by its summary. */
function landed(spatial: boolean): FoldSessionNode {
  const summary = { step: 1, ...(spatial ? { spatial: true } : {}) } as unknown as FoldStateSummary;
  return { ...FOLD_PENDING_NODE, status: 'ok', state: { generation: 1, id: 1 }, summary };
}

/** The session with step `a` on screen, landed 3D or flat: the path's tip, unless `b` follows it. */
function onStep(spatial: boolean, followed = false, first: FoldOp = valleyAt(0.5)) {
  held.snapshot = {
    sequence: sequenceOf([
      step('a', null, first),
      ...(followed ? [step('b', 'a', valleyAt(0.25))] : []),
    ]),
    activePath: followed ? ['a', 'b'] : ['a'],
    cursor: 'a',
    sheet: landed(false),
    nodes: new Map([
      ['a', landed(spatial)],
      ['b', landed(false)],
    ]),
  };
}

afterEach(() => {
  toasts.info.mockReset();
  held.snapshot = null;
});

describe('selectFoldTool', () => {
  it('takes no tool that needs flat paper on a 3D step, saying why, and leaves the tool in hand', () => {
    onStep(true);
    const tools = createFoldTools();
    for (const id of ['adjust-order', 'collapse'] as const) {
      expect(selectFoldTool(tools, id)).toBe(false);
      expect(tools.store.getState().tool).toBe('valley');
    }
    expect(toasts.info).toHaveBeenCalledTimes(2);
    expect(toasts.info).toHaveBeenLastCalledWith(NEEDS_FLAT);
  });

  it('takes the tools that work on a 3D step in hand there', () => {
    onStep(true);
    const tools = createFoldTools();
    for (const id of [
      'mountain',
      'precrease',
      'divide-line',
      'pleat',
      'squash',
      'inside-reverse',
      'crimp',
      'tuck',
      'open-sink',
      'closed-sink',
      'unsink',
      'petal',
      'rabbit-ear',
      'swivel',
      'valley',
    ] as const) {
      expect(selectFoldTool(tools, id)).toBe(true);
      expect(tools.store.getState().tool).toBe(id);
    }
    // One-step tools are put down again before the next.
    expect(selectFoldTool(tools, 'rotate')).toBe(true);
    expect(tools.store.getState().tool).toBe('rotate');
    tools.putDown();
    expect(selectFoldTool(tools, 'unfold-to')).toBe(true);
    tools.putDown();
    // Repeat mirrors a range wherever Valley and Mountain fold (fold-3d-repeat R1).
    expect(selectFoldTool(tools, 'repeat')).toBe(true);
    expect(tools.store.getState().tool).toBe('repeat');
    expect(toasts.info).not.toHaveBeenCalled();
  });

  it('takes every tool on a flat step, and on the sheet', () => {
    onStep(false);
    const tools = createFoldTools();
    expect(selectFoldTool(tools, 'repeat')).toBe(true);
    expect(selectFoldTool(tools, 'squash')).toBe(true);
    expect(tools.store.getState().tool).toBe('squash');
    held.snapshot = { ...(held.snapshot as object), cursor: null };
    expect(selectFoldTool(tools, 'mountain')).toBe(true);
    expect(selectFoldTool(tools, 'repeat')).toBe(true);
    expect(toasts.info).not.toHaveBeenCalled();
  });

  it('takes what it is told about the step on screen, and says why through what it is handed', () => {
    const refused = vi.fn();
    const tools = { selectTool: vi.fn() };
    expect(selectFoldTool(tools, 'collapse', { placed: true, t, refused })).toBe(false);
    expect(refused).toHaveBeenCalledExactlyOnceWith(NEEDS_FLAT);
    expect(selectFoldTool(tools, 'collapse', { placed: false, t, refused })).toBe(true);
    expect(tools.selectTool).toHaveBeenCalledExactlyOnceWith('collapse');
  });
});

describe('selectFoldTool at a step that is not the tip (fold-insert-step D8)', () => {
  it('takes every tool in hand, as at the tip: any one step tries the insert there', () => {
    onStep(false, true);
    const tools = createFoldTools();
    for (const id of [
      'rotate',
      'adjust-order',
      'collapse',
      'unfold-to',
      'repeat',
      'mountain',
      'precrease',
      'squash',
    ] as const) {
      expect(selectFoldTool(tools, id)).toBe(true);
      expect(tools.store.getState().tool).toBe(id);
      tools.putDown();
    }
    expect(toasts.info).not.toHaveBeenCalled();
  });

  it('takes the tool a saved step is rebuilt with in place, which replaces its step and adds none', () => {
    onStep(false, true);
    const tools = createFoldTools();
    tools.store.setState({
      rebuild: {
        tool: 'unfold-to',
        id: 'b',
        parent: 'a',
        expected: { kind: 'unfold-to' } as never,
      },
    });
    expect(selectFoldTool(tools, 'unfold-to')).toBe(true);
    expect(toasts.info).not.toHaveBeenCalled();
  });
});

describe('refuseFoldStep', () => {
  it('says why nothing goes in where it cannot: under a newer build’s step, or in a read-only sequence', () => {
    refuseFoldStep('locked', { t });
    expect(toasts.info).toHaveBeenLastCalledWith(
      'A later step is from a newer Ori Studio, so nothing can go in before it.'
    );
    const refused = vi.fn();
    refuseFoldStep('read_only', { t, refused });
    expect(refused).toHaveBeenCalledOnce();
    expect(toasts.info).toHaveBeenCalledOnce();
  });
});
