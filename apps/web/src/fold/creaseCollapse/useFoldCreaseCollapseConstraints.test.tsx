/**
 * Edit layer order… as a Collapse's window and its review take it
 * (`implementation-plans/fold-order-constraints.md`,
 * `implementation-plans/fold-keep-still-layers.md`): the dialog opens on the
 * held Collapse's order on screen, and its Apply commits the Collapse's op
 * the engine built from the relations chosen, as Collapse, or Use this
 * order, commits the order on screen.
 */
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LayerOrderDialogOutcome } from '../../layer-order/dialog/layerOrderDialogGateway';
import type { FoldCollapseOp, FoldOp } from '../document/foldSequenceDocument';
import type { FoldOrderResolution } from '../orders/useFoldOrderResolution';
import { foldStepInputKey } from '../session/foldSessionEngine';
import type { FoldSessionSurface } from '../session/useFoldSession';
import type { FoldCreaseCollapseTool } from './useFoldCreaseCollapseTool';

const dialog = vi.hoisted(() => ({
  outcome: null as LayerOrderDialogOutcome | null,
  open: vi.fn(),
}));
vi.mock('../../layer-order/dialog/layerOrderDialogGateway', () => ({
  openLayerOrderDialog: dialog.open,
  prefetchLayerOrderDialog: vi.fn(),
}));
vi.mock('./creaseCollapseLayerOrder', async (original) => ({
  ...(await original<typeof import('./creaseCollapseLayerOrder')>()),
  collapseLayerOrderRequest: () => ({ surface: 'fold_collapse' }),
}));

import {
  useFoldCreaseCollapseConstraints,
  type FoldCollapseConstraints,
} from './useFoldCreaseCollapseConstraints';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The Collapse's op for the order on screen, and the one the engine built from the relations chosen. */
const SHOWN = { kind: 'collapse', creases: [], orderJson: 'shown' } as unknown as FoldCollapseOp;
const PICKED = { kind: 'collapse', creases: [], orderJson: 'picked' } as unknown as FoldCollapseOp;
const STEP_KEY = foldStepInputKey({ op: SHOWN });
/** The held Collapse, and the order on screen as the engine names it. */
const IMPORT = 7;
const CHOICE = [2];
/** The step on screen, whose state the Collapse is opened after. */
const CURSOR = { generation: 2, id: 11 };

function collapseTool(over: Partial<FoldCreaseCollapseTool> = {}): FoldCreaseCollapseTool {
  return {
    resolution: { active: true } as FoldOrderResolution,
    orderShown: { import: IMPORT, choice: CHOICE },
    step: { op: SHOWN, key: STEP_KEY },
    ...over,
  } as unknown as FoldCreaseCollapseTool;
}

/** The engine, as `withState` runs it on the step on screen: its opening, then its pick. */
function engine() {
  return {
    collapseLayerOpening: vi.fn(async () => ({
      status: 'ok',
      source: {},
      shown: {},
      look: {},
    })),
    collapsePickLayerOrder: vi.fn(async () => ({ status: 'ok', op: PICKED })),
  };
}

function surface(fold: ReturnType<typeof engine>, landed = true): FoldSessionSurface {
  const request = { op: SHOWN as FoldOp };
  return {
    readOnly: false,
    cursor: { state: CURSOR },
    pending: landed
      ? { status: 'landed', request, state: { generation: 2, id: 12 } }
      : { status: 'working', request },
    withState: vi.fn(async (state: unknown, call: (e: unknown, at: number) => Promise<unknown>) => {
      expect(state).toBe(CURSOR);
      return { status: 'answered', value: await call(fold, CURSOR.id) };
    }),
  } as unknown as FoldSessionSurface;
}

let host: HTMLDivElement;
let root: Root;
let seen: FoldCollapseConstraints | null = null;

function Probe(props: {
  session: FoldSessionSurface;
  accept: (op: FoldCollapseOp, key: string) => boolean;
  collapse?: FoldCreaseCollapseTool | null;
}) {
  const constrain = useFoldCreaseCollapseConstraints(
    props.session,
    props.collapse === undefined ? collapseTool() : props.collapse,
    props.accept
  );
  useEffect(() => {
    seen = constrain;
  });
  return null;
}

beforeEach(() => {
  seen = null;
  dialog.outcome = null;
  dialog.open.mockReset();
  dialog.open.mockImplementation(async () => dialog.outcome);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** Press Edit layer order… and let the dialog answer `outcome`. */
async function press(
  outcome: LayerOrderDialogOutcome,
  fold = engine(),
  accept = vi.fn((_op: FoldCollapseOp, _key: string) => true)
) {
  dialog.outcome = outcome;
  await act(async () => root.render(<Probe session={surface(fold)} accept={accept} />));
  expect(seen?.ready).toBe(true);
  let opened = false;
  await act(async () => {
    opened = seen!.open();
  });
  expect(opened).toBe(true);
  return { fold, accept };
}

describe('Edit layer order… on a Collapse', () => {
  it('opens the dialog on the order on screen and commits the op of the order its Apply chose', async () => {
    const relations = Uint32Array.from([1, 0]);
    const { fold, accept } = await press({
      kind: 'applied',
      applied: { relations, source: { digest: 'cafe' } },
    } as unknown as LayerOrderDialogOutcome);
    expect(fold.collapseLayerOpening).toHaveBeenCalledExactlyOnceWith(IMPORT, CHOICE);
    expect(dialog.open).toHaveBeenCalledOnce();
    expect(fold.collapsePickLayerOrder).toHaveBeenCalledExactlyOnceWith(
      IMPORT,
      CHOICE,
      'cafe',
      relations
    );
    expect(accept).toHaveBeenCalledExactlyOnceWith(PICKED, STEP_KEY);
    expect(seen).toMatchObject({ busy: false, failed: null });
  });

  it('commits the order on screen when Apply changed nothing, and nothing when the dialog was cancelled', async () => {
    const unchanged = await press({ kind: 'unchanged' });
    expect(unchanged.fold.collapsePickLayerOrder).not.toHaveBeenCalled();
    expect(unchanged.accept).toHaveBeenCalledExactlyOnceWith(SHOWN, STEP_KEY);
    const cancelled = await press({ kind: 'cancelled' });
    expect(cancelled.accept).not.toHaveBeenCalled();
    expect(seen?.failed).toBeNull();
  });

  it('says so when the dialog cannot open on the order, or its choice cannot be added', async () => {
    const refused = engine();
    refused.collapseLayerOpening.mockResolvedValueOnce({
      status: 'refused',
    } as unknown as Awaited<ReturnType<typeof refused.collapseLayerOpening>>);
    await press({ kind: 'unchanged' }, refused);
    expect(dialog.open).not.toHaveBeenCalled();
    expect(seen?.failed).toBe('open');
    await press(
      { kind: 'unchanged' },
      engine(),
      vi.fn(() => false)
    );
    expect(seen?.failed).toBe('apply');
  });

  it('forgets a press that failed once the creases are let go, or another order is on screen', async () => {
    const session = surface(engine());
    const refuse = vi.fn(() => false);
    const show = (collapse: FoldCreaseCollapseTool | null) =>
      act(async () => root.render(<Probe session={session} accept={refuse} collapse={collapse} />));
    dialog.outcome = { kind: 'unchanged' };
    for (const between of [null, collapseTool({ step: { op: PICKED, key: 'another' } })]) {
      await show(collapseTool());
      expect(seen?.failed).toBeNull();
      await act(async () => {
        expect(seen!.open()).toBe(true);
      });
      expect(seen?.failed).toBe('apply');
      await show(between);
      await show(collapseTool());
      expect(seen?.failed).toBeNull();
    }
  });

  it('waits for the order on screen to land, and is null while there is no other to choose', async () => {
    const accept = vi.fn(() => true);
    await act(async () =>
      root.render(<Probe session={surface(engine(), false)} accept={accept} />)
    );
    expect(seen?.ready).toBe(false);
    expect(seen!.open()).toBe(false);
    // No Collapse in hand, one order only, or one in 3D.
    for (const collapse of [null, collapseTool({ orderShown: null })]) {
      await act(async () =>
        root.render(<Probe session={surface(engine())} accept={accept} collapse={collapse} />)
      );
      expect(seen).toBeNull();
    }
    expect(accept).not.toHaveBeenCalled();
  });

  const inWindow = (over: Partial<FoldCreaseCollapseTool> = {}) =>
    collapseTool({ resolution: { active: false } as FoldOrderResolution, ...over });

  it('opens from Collapse’s window as from its review', async () => {
    const accept = vi.fn(() => true);
    dialog.outcome = { kind: 'unchanged' };
    await act(async () =>
      root.render(<Probe session={surface(engine())} accept={accept} collapse={inWindow()} />)
    );
    expect(seen?.ready).toBe(true);
    await act(async () => {
      expect(seen!.open()).toBe(true);
    });
    expect(dialog.open).toHaveBeenCalledOnce();
    expect(accept).toHaveBeenCalledExactlyOnceWith(SHOWN, STEP_KEY);
  });

  it.each<[string, FoldCreaseCollapseTool | null]>([
    ['another order is on screen', inWindow({ step: { op: PICKED, key: 'another' } })],
    ['the creases set are being worked out again', inWindow({ step: null, orderShown: null })],
    ['its orders are reviewed', collapseTool()],
    ['the tool is put down', null],
  ])('withdraws the dialog once %s, and commits nothing', async (_when, next) => {
    const accept = vi.fn(() => true);
    let answer: (outcome: LayerOrderDialogOutcome) => void = () => {};
    dialog.open.mockImplementation(
      () => new Promise((resolve) => void (answer = resolve as typeof answer))
    );
    const session = surface(engine());
    const show = (collapse: FoldCreaseCollapseTool | null) =>
      act(async () => root.render(<Probe session={session} accept={accept} collapse={collapse} />));
    await show(inWindow());
    await act(async () => {
      expect(seen!.open()).toBe(true);
    });
    const { signal } = dialog.open.mock.lastCall![1] as { signal: AbortSignal };
    // Drawn again as it was, the dialog stays.
    await show(inWindow());
    expect(signal.aborted).toBe(false);
    await show(next);
    expect(signal.aborted).toBe(true);
    await act(async () => answer({ kind: 'unchanged' }));
    expect(accept).not.toHaveBeenCalled();
  });
});
