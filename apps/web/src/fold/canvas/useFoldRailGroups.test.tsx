/**
 * The rail's groups as the session drives them (`implementation-plans/fold-3d-folds.md`,
 * D6): on a 3D step the tools that need flat paper are greyed out, saying why,
 * and picking one there does nothing; the step on screen landing flat again
 * brings them back in the same mount, with no reload.
 */
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';

const toasts = vi.hoisted(() => ({ info: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

/** The app's session, as the rail and its gate read it: a store a test sets. */
const held = vi.hoisted(() => ({ store: null as unknown }));
vi.mock('../../store/workspaceStore/foldSession', () => ({
  foldSession: () => ({ store: held.store }),
}));

import '../../i18n';
import { precreaseAt, sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldOp } from '../document/foldSequenceDocument';
import type { FoldStateSummary } from '../engine/foldEngineWire';
import { FOLD_PENDING_NODE, type FoldSessionNode } from '../session/foldSessionState';
import type { FoldRailGroup, FoldRailItem } from '../tools/foldRailGroups';
import { foldTools } from '../tools/foldToolState';
import { useFoldRailGroups } from './useFoldRailGroups';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NEEDS_FLAT = 'Needs flat paper. Fold or unfold every flap until the model lies flat.';

/** A landed step, 3D or flat by its summary. */
function landed(spatial: boolean): FoldSessionNode {
  const summary = { step: 1, ...(spatial ? { spatial: true } : {}) } as unknown as FoldStateSummary;
  return { ...FOLD_PENDING_NODE, status: 'ok', state: { generation: 1, id: 1 }, summary };
}

/** The session with step `a` on screen, landed 3D or flat: the path's tip, unless `b` follows it. */
function onStep(spatial: boolean, followed = false, first: FoldOp = valleyAt(0.5)) {
  return {
    readOnly: false,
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

const NOT_AT_TIP =
  'Only a precrease can go in part way through. Go to the last step to add this step.';
const REPEAT_NOT_AT_TIP =
  'Only a repeat of precreases can go in part way through, and no precrease comes before this step. Go to the last step to repeat steps.';

let host: HTMLDivElement;
let root: Root;
let session: StoreApi<ReturnType<typeof onStep>>;
let groups: readonly FoldRailGroup[] = [];

function Probe() {
  const shown = useFoldRailGroups();
  useEffect(() => {
    groups = shown;
  });
  return null;
}

/** The rail's item for `id`, as last rendered. */
function item(id: string): FoldRailItem {
  const found = groups.flatMap((group) => group.items).find((each) => each.id === id);
  if (!found) throw new Error(`no rail item ${id}`);
  return found;
}

beforeEach(() => {
  session = createStore(() => onStep(true));
  held.store = session;
  host = document.createElement('div');
  root = createRoot(host);
  act(() => foldTools().selectTool('valley'));
});

afterEach(() => {
  act(() => root.unmount());
  act(() => foldTools().selectTool('valley'));
  toasts.info.mockReset();
});

describe('useFoldRailGroups on a 3D state', () => {
  it('greys out the tools that need flat paper while the step on screen is 3D, and brings them back once it is flat', () => {
    act(() => root.render(<Probe />));
    for (const id of ['adjust-order', 'collapse']) {
      expect(item(id)).toMatchObject({ available: false, reason: NEEDS_FLAT });
    }
    // Repeat works there, as Mountain does (fold-3d-repeat R1).
    for (const id of ['petal', 'inside-reverse', 'mountain', 'repeat'])
      expect(item(id)).toMatchObject({ available: true, reason: null });
    // Picking a greyed tool on the rail does nothing, and says why.
    act(() => item('adjust-order').select());
    expect(foldTools().store.getState().tool).toBe('valley');
    expect(toasts.info).toHaveBeenCalledExactlyOnceWith(NEEDS_FLAT);
    // The step on screen lands flat: the same mount offers them again, and takes one.
    act(() => session.setState(onStep(false)));
    expect(item('squash')).toMatchObject({ available: true, reason: null });
    expect(item('adjust-order').available).toBe(true);
    act(() => item('squash').select());
    expect(foldTools().store.getState().tool).toBe('squash');
    expect(toasts.info).toHaveBeenCalledTimes(1);
  });

  it('greys out Precrease while a fold that stands is located, its crease made already, and offers it again once let go', () => {
    act(() => root.render(<Probe />));
    expect(item('precrease')).toMatchObject({ available: true, reason: null });
    const tools = foldTools();
    act(() => {
      tools.selectLineMode('crease');
      tools.pick({
        kind: 'segment',
        edge: 3,
        segment: 'bend',
        sheet: [
          [0.5, 0],
          [0.5, 1],
        ],
        scene: [
          { x: 0.5, y: 0 },
          { x: 0.5, y: 1 },
        ],
        placed: { plane: 1, on: [0.75, 0.5], seen: 'front' },
      });
    });
    expect(item('precrease')).toMatchObject({
      available: false,
      reason: 'The crease is made already',
    });
    expect(item('mountain').available).toBe(true);
    // Picked on the rail anyway, it is not taken, and says why.
    act(() => item('precrease').select());
    expect(tools.store.getState()).toMatchObject({ tool: 'valley', lineMode: 'crease' });
    expect(tools.store.getState().picks).toHaveLength(1);
    expect(toasts.info).toHaveBeenCalledExactlyOnceWith('The crease is made already');
    // Let go, Precrease is offered again.
    act(() => tools.clear());
    expect(item('precrease')).toMatchObject({ available: true, reason: null });
    act(() => tools.selectLineMode('free'));
  });
});

describe('useFoldRailGroups at a step that is not the tip (fold-insert-step D7)', () => {
  it('greys out the tools held for a step that never goes in part way, saying why, and offers them at the tip', () => {
    act(() => session.setState(onStep(false, true, precreaseAt(0.5))));
    act(() => root.render(<Probe />));
    for (const id of ['rotate', 'adjust-order', 'collapse', 'unfold-to'])
      expect(item(id)).toMatchObject({ available: false, reason: NOT_AT_TIP });
    // A fold's tool can make a precrease, and Repeat can repeat the precrease on screen: their windows say the rest.
    for (const id of ['valley', 'mountain', 'precrease', 'squash', 'repeat'])
      expect(item(id)).toMatchObject({ available: true, reason: null });
    act(() => item('unfold-to').select());
    expect(foldTools().store.getState().tool).toBe('valley');
    expect(toasts.info).toHaveBeenCalledExactlyOnceWith(NOT_AT_TIP);
    // At the tip, they are offered again.
    act(() => session.setState({ ...onStep(false, true), cursor: 'b' }));
    for (const id of ['rotate', 'adjust-order', 'collapse', 'unfold-to'])
      expect(item(id)).toMatchObject({ available: true, reason: null });
  });

  it('greys out Repeat where only folds come at or before the step on screen, saying why, and offers it at the tip', () => {
    act(() => session.setState(onStep(false, true)));
    act(() => root.render(<Probe />));
    expect(item('repeat')).toMatchObject({ available: false, reason: REPEAT_NOT_AT_TIP });
    act(() => item('repeat').select());
    expect(foldTools().store.getState().tool).toBe('valley');
    expect(toasts.info).toHaveBeenCalledExactlyOnceWith(REPEAT_NOT_AT_TIP);
    act(() => session.setState({ ...onStep(false, true), cursor: 'b' }));
    expect(item('repeat')).toMatchObject({ available: true, reason: null });
  });
});
