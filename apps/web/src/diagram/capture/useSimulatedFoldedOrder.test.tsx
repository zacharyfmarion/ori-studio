import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { FoldDocument } from '@treemaker/origami-simulator';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SheetFoldedOrder } from '../../simulator/foldedOrderMatch';
import type { StepFoldedOrder } from './stepFoldedOrder';
import { useSimulatedFoldedOrder, type SimulatedFoldedOrder } from './useSimulatedFoldedOrder';

/** The Folded layer order setting of Pose's simulator, against a stand-in view and pose controller. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** What came of a press, in order: the view drawn, the event counted, the step saved. */
const log = vi.hoisted(() => [] as unknown[]);
vi.mock('../../analytics', () => ({
  trackDiagramPicturePosed: (...args: unknown[]) => void log.push(args),
}));

const FLAT: FoldDocument = {
  edges_assignment: ['B', 'M', 'F'],
  edges_foldAngle: [0, -179.9999999, 0],
} as FoldDocument;
const ORDER: SheetFoldedOrder = { faces: [], width: 1, height: 1, pairs: Uint32Array.of(0, 1) };
const FOUND: StepFoldedOrder = { kind: 'order', order: ORDER };
const none = (why: 'spatial' | 'none' | 'unread'): StepFoldedOrder => ({ kind: 'no-order', why });

/** The times the controller was asked for the order, each answered by its test. */
let asked: { signal: AbortSignal; answer: (found: StepFoldedOrder | null) => Promise<void> }[] = [];
const read = (signal: AbortSignal) =>
  new Promise<StepFoldedOrder | null>((resolve) => {
    asked.push({ signal, answer: (found) => act(async () => resolve(found)) });
  });
const hostRef = {
  current: {
    draw: (order: SheetFoldedOrder | null) => void log.push(order ? 'in order' : 'by depth'),
    save: () => void log.push('saved'),
  },
};

let root: Root | null = null;
let shown: SimulatedFoldedOrder;
function Probe(props: Parameters<typeof useSimulatedFoldedOrder>[0]) {
  const order = useSimulatedFoldedOrder(props);
  useLayoutEffect(() => {
    shown = order;
  });
  return null;
}
function mount(props: Partial<Parameters<typeof useSimulatedFoldedOrder>[0]> = {}) {
  root ??= createRoot(document.createElement('div'));
  act(() =>
    root!.render(<Probe on={false} fold={FLAT} read={read} hostRef={hostRef} {...props} />)
  );
}
const press = (on: boolean) => act(() => shown.control.set(on));
/** What came since it was last asked. */
const since = () => log.splice(0);

beforeEach(() => {
  asked = [];
  log.length = 0;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

describe('useSimulatedFoldedOrder', () => {
  it('has the model of a step with it on wait for the order it is drawn in, and saves nothing of that', async () => {
    mount({ on: true, fold: null });
    // No model yet to have an order.
    expect(asked).toHaveLength(0);
    expect(shown.waiting).toBe(false);
    mount({ on: true });
    expect(shown.waiting).toBe(true);
    expect(shown.control).toMatchObject({ on: true, why: null });
    await asked[0]!.answer(FOUND);
    expect(shown.waiting).toBe(false);
    expect(since()).toEqual(['in order']);
    expect(asked).toHaveLength(1);
  });

  it('asks again as the step is given another order, drawn as it was until that is in', async () => {
    const other: SheetFoldedOrder = { ...ORDER, pairs: Uint32Array.of(1, 0) };
    mount({ on: true, foldKey: 'first' });
    await asked[0]!.answer(FOUND);
    expect(shown.drawnIn()).toBe(ORDER);
    since();
    mount({ on: true, foldKey: 'chosen' });
    expect(asked).toHaveLength(2);
    // The model stays up, and a save meanwhile says which order it is drawn in.
    expect(shown.waiting).toBe(false);
    expect(shown.control).toMatchObject({ on: true, why: null });
    expect(shown.drawnIn()).toBe(ORDER);
    expect(since()).toEqual([]);
    await asked[1]!.answer({ kind: 'order', order: other });
    expect(shown.drawnIn()).toBe(other);
    // Drawn, and nothing pressed: neither counted nor saved.
    expect(since()).toEqual(['in order']);
    // Switched off, the order is not asked for however it changes.
    press(false);
    expect(shown.drawnIn()).toBeNull();
    mount({ on: false, foldKey: 'another' });
    expect(asked).toHaveLength(2);
  });

  it('draws by depth with the setting kept, and says why, where such a step has no order', async () => {
    mount({ on: true });
    await asked[0]!.answer(none('none'));
    expect(shown.waiting).toBe(false);
    expect(shown.drawn()).toBe(true);
    expect(shown.control).toMatchObject({ on: true, why: 'none' });
    expect(since()).toEqual(['by depth']);
  });

  it('is off, in the switch and in a save, where such a step’s order could not be read, and the step’s own still on', async () => {
    mount({ on: true });
    await asked[0]!.answer(none('unread'));
    expect(shown.waiting).toBe(false);
    expect(shown.control).toMatchObject({ on: false, why: 'unread' });
    // What a save of the view by depth says, and what makes leaving it untouched save nothing.
    expect(shown.drawn()).toBe(false);
    expect(shown.kept()).toBe(true);
    expect(since()).toEqual(['by depth']);
    // Off already: nothing to do.
    press(false);
    expect(since()).toEqual([]);
  });

  it('shows the switch on from the press, and draws, counts and saves once the order is in', async () => {
    mount();
    expect(asked).toHaveLength(0);
    press(true);
    expect(shown.control).toMatchObject({ on: true, why: null });
    // The model is up and stays as it is; a save meanwhile is of the step as it was.
    expect(shown.waiting).toBe(false);
    expect(shown.drawn()).toBe(false);
    expect(since()).toEqual([]);
    await asked[0]!.answer(FOUND);
    expect(shown.drawn()).toBe(true);
    expect(since()).toEqual(['in order', ['layer_order_on', 'simulated'], 'saved']);
  });

  it('goes back off and says why where a press finds no order', async () => {
    mount();
    press(true);
    await asked[0]!.answer(none('none'));
    expect(shown.control).toMatchObject({ on: false, why: 'none' });
    expect(shown.drawn()).toBe(false);
    expect(since()).toEqual(['by depth']);
  });

  it('lets go of the order when switched off before it is in, with nothing to save', async () => {
    mount();
    press(true);
    press(false);
    expect(asked[0]!.signal.aborted).toBe(true);
    await asked[0]!.answer(FOUND);
    expect(shown.control).toMatchObject({ on: false, why: null });
    expect(since()).toEqual([]);
  });

  it('goes off and on again without reading the order twice', async () => {
    mount({ on: true });
    await asked[0]!.answer(FOUND);
    since();
    press(false);
    expect(shown.control.on).toBe(false);
    expect(since()).toEqual(['by depth', ['layer_order_off', 'simulated'], 'saved']);
    press(true);
    expect(since()).toEqual(['in order', ['layer_order_on', 'simulated'], 'saved']);
    // On already: nothing to do.
    press(true);
    expect(since()).toEqual([]);
    expect(asked).toHaveLength(1);
  });

  it('reads the order again when switched on for another model than it was read for', async () => {
    mount({ on: true });
    await asked[0]!.answer(FOUND);
    press(false);
    mount({ fold: { ...FLAT } });
    since();
    press(true);
    expect(since()).toEqual([]);
    await asked[1]!.answer(FOUND);
    expect(since()).toEqual(['in order', ['layer_order_on', 'simulated'], 'saved']);
  });

  it('asks again on a press after an order it could not read', async () => {
    mount();
    press(true);
    await asked[0]!.answer(none('unread'));
    expect(shown.control).toMatchObject({ on: false, why: 'unread' });
    press(true);
    expect(shown.control).toMatchObject({ on: true, why: null });
    await asked[1]!.answer(FOUND);
    expect(shown.control).toMatchObject({ on: true, why: null });
  });

  it('asks again so for a step with it on too, its model staying up, and is switched off or on by that press alone', async () => {
    mount({ on: true });
    await asked[0]!.answer(none('unread'));
    since();
    press(true);
    expect(shown.control).toMatchObject({ on: true, why: null });
    // Drawn by depth until the order is in, and saved as that is.
    expect(shown.waiting).toBe(false);
    expect(shown.drawn()).toBe(false);
    await asked[1]!.answer(FOUND);
    expect(shown.drawn()).toBe(true);
    expect(since()).toEqual(['in order', ['layer_order_on', 'simulated'], 'saved']);

    mount({ on: true, fold: { ...FLAT } });
    await asked[2]!.answer(none('unread'));
    press(true);
    since();
    // Off before the order is in: the step’s own goes off with it.
    press(false);
    expect(shown.kept()).toBe(false);
    expect(since()).toEqual(['by depth', ['layer_order_off', 'simulated'], 'saved']);
    await asked[3]!.answer(FOUND);
    expect(since()).toEqual([]);
  });

  it('asks again when an undo goes back to a step with it on, its order not read the last time', async () => {
    mount({ on: true });
    await asked[0]!.answer(none('unread'));
    // Its save by depth is undone.
    act(() => shown.follow(true));
    expect(shown.waiting).toBe(true);
    await asked[1]!.answer(FOUND);
    expect(shown.control).toMatchObject({ on: true, why: null });
    expect(since().at(-1)).toBe('in order');
  });

  it('follows an undo either way, neither counted nor saved', async () => {
    mount();
    act(() => shown.follow(true));
    // Its order was never read: the model waits for it.
    expect(shown.waiting).toBe(true);
    await asked[0]!.answer(FOUND);
    expect(shown.waiting).toBe(false);
    expect(since().at(-1)).toBe('in order');
    act(() => shown.follow(false));
    expect(shown.control.on).toBe(false);
    act(() => shown.follow(true));
    expect(shown.waiting).toBe(false);
    expect(since()).toEqual(['by depth', 'in order']);
  });

  it('lets go of a press when an undo comes before its order is in', async () => {
    mount();
    press(true);
    act(() => shown.follow(false));
    await asked[0]!.answer(FOUND);
    expect(shown.control.on).toBe(false);
    expect(since()).toEqual(['by depth']);
  });

  it('says from the start that creases folding in 3D leave none to ask for', () => {
    mount({ fold: { edges_assignment: ['V'], edges_foldAngle: [90] } as FoldDocument });
    expect(shown.control).toMatchObject({ on: false, why: 'spatial' });
    expect(asked).toHaveLength(0);
  });

  it('reads the order again for another model, letting go of the one before', async () => {
    mount({ on: true });
    const other = { ...FLAT };
    mount({ on: true, fold: other });
    expect(asked.map(({ signal }) => signal.aborted)).toEqual([true, false]);
    await asked[1]!.answer(FOUND);
    expect(shown.waiting).toBe(false);
    mount({ on: true, fold: { ...FLAT } });
    expect(shown.waiting).toBe(true);
    act(() => root!.unmount());
    root = null;
    expect(asked[2]!.signal.aborted).toBe(true);
  });

  it('cannot read one with no pose controller to ask', async () => {
    mount({ on: true, read: undefined });
    await act(async () => {});
    expect(shown.control).toMatchObject({ on: false, why: 'unread' });
  });
});
