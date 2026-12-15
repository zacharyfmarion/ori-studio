/**
 * Add constraints… as the order review takes it
 * (`implementation-plans/fold-order-constraints.md`): the dialog opens on the
 * state the order previewed landed, and its Apply commits the order the
 * engine picked from the relations chosen, as Use this order commits one.
 */
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LayerOrderDialogOutcome } from '../../layer-order/dialog/layerOrderDialogGateway';
import type { FoldToolStep } from '../canvas/useFoldToolPreview';
import type { FoldCompletionChoice, FoldOp } from '../document/foldSequenceDocument';
import { foldStepInputKey } from '../session/foldSessionEngine';
import type { FoldSessionSurface } from '../session/useFoldSession';
import type { FoldOrderResolution } from './useFoldOrderResolution';

const dialog = vi.hoisted(() => ({
  outcome: null as LayerOrderDialogOutcome | null,
  open: vi.fn(),
}));
vi.mock('../../layer-order/dialog/layerOrderDialogGateway', () => ({
  openLayerOrderDialog: dialog.open,
  prefetchLayerOrderDialog: vi.fn(),
}));
vi.mock('./foldOrderConstraints', async (original) => ({
  ...(await original<typeof import('./foldOrderConstraints')>()),
  foldOrderRequest: () => ({ surface: 'fold_order' }),
}));

import { useFoldOrderConstraints, type FoldOrderConstraints } from './useFoldOrderConstraints';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The order previewed: an inside reverse fold, with one pair its completion left to choose. */
const SHOWN: FoldCompletionChoice = {
  faces: [
    [0.1, 0.2],
    [0.3, 0.4],
  ],
  orders: [[0, 1, 1]],
};
/** The order the engine picked from the relations chosen. */
const PICKED: FoldCompletionChoice = { faces: SHOWN.faces, orders: [[0, 1, -1]] };
const OP = { kind: 'inside-reverse' } as unknown as FoldOp;
const STEP: FoldToolStep = {
  op: OP,
  choices: { completion: SHOWN },
  key: foldStepInputKey({ op: OP, choices: { completion: SHOWN } }),
};
/** The state the preview landed, held by the session. */
const LANDED = { generation: 2, id: 11 };
const REVIEWING = { active: true } as FoldOrderResolution;

/** The engine, as `withState` runs it on a held state: its opening, then its pick. */
function engine() {
  return {
    foldOrderOpening: vi.fn(async () => ({
      status: 'ok',
      source: {},
      shown: {},
      look: {},
      fixed: [],
    })),
    foldOrderPick: vi.fn(async () => ({ status: 'ok', completion: PICKED })),
  };
}

function surface(fold: ReturnType<typeof engine>, landed = true): FoldSessionSurface {
  return {
    readOnly: false,
    pending: landed
      ? { status: 'landed', request: { op: OP, choices: STEP.choices }, state: LANDED }
      : { status: 'working', request: { op: OP, choices: STEP.choices } },
    withState: vi.fn(async (state: unknown, call: (e: unknown, at: number) => Promise<unknown>) => {
      expect(state).toBe(LANDED);
      return { status: 'answered', value: await call(fold, LANDED.id) };
    }),
  } as unknown as FoldSessionSurface;
}

let host: HTMLDivElement;
let root: Root;
let seen: FoldOrderConstraints | null = null;

function Probe(props: {
  session: FoldSessionSurface;
  accept: (completion: FoldCompletionChoice, key: string) => boolean;
  resolution?: FoldOrderResolution;
  placed?: boolean;
}) {
  const constrain = useFoldOrderConstraints(
    props.session,
    STEP,
    props.resolution ?? REVIEWING,
    props.placed ?? false,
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

/** Press Add constraints… and let the dialog answer `outcome`. */
async function press(
  outcome: LayerOrderDialogOutcome,
  fold = engine(),
  accept = vi.fn((_completion: FoldCompletionChoice, _key: string) => true)
) {
  dialog.outcome = outcome;
  await act(async () => root.render(<Probe session={surface(fold)} accept={accept} />));
  expect(seen?.offer).toBe('ready');
  let opened = false;
  await act(async () => {
    opened = seen!.open();
  });
  expect(opened).toBe(true);
  return { fold, accept };
}

describe('Add constraints…', () => {
  it('opens the dialog on the landed order and commits the order its Apply chose', async () => {
    const relations = Uint32Array.from([1, 0]);
    const { fold, accept } = await press({
      kind: 'applied',
      applied: { relations, source: { digest: 'cafe' } },
    } as unknown as LayerOrderDialogOutcome);
    expect(fold.foldOrderOpening).toHaveBeenCalledExactlyOnceWith(LANDED.id, SHOWN);
    expect(dialog.open).toHaveBeenCalledOnce();
    expect(fold.foldOrderPick).toHaveBeenCalledExactlyOnceWith(LANDED.id, SHOWN, 'cafe', relations);
    expect(accept).toHaveBeenCalledExactlyOnceWith(PICKED, STEP.key);
    expect(seen).toMatchObject({ busy: false, failed: null });
  });

  it('commits the order previewed when Apply changed nothing, and nothing when the dialog was cancelled', async () => {
    const unchanged = await press({ kind: 'unchanged' });
    expect(unchanged.fold.foldOrderPick).not.toHaveBeenCalled();
    expect(unchanged.accept).toHaveBeenCalledExactlyOnceWith(SHOWN, STEP.key);
    const cancelled = await press({ kind: 'cancelled' });
    expect(cancelled.accept).not.toHaveBeenCalled();
    expect(seen?.failed).toBeNull();
  });

  it('says so when the dialog cannot open on the order, or its choice cannot be added', async () => {
    const refused = engine();
    refused.foldOrderOpening.mockResolvedValueOnce({
      status: 'refused',
    } as unknown as Awaited<ReturnType<typeof refused.foldOrderOpening>>);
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

  it('waits for the order to land, and is not offered in 3D or outside a review', async () => {
    await act(async () =>
      root.render(<Probe session={surface(engine(), false)} accept={vi.fn(() => true)} />)
    );
    expect(seen?.offer).toBe('landing');
    expect(seen!.open()).toBe(false);
    await act(async () =>
      root.render(<Probe session={surface(engine())} accept={vi.fn(() => true)} placed />)
    );
    expect(seen).toBeNull();
    await act(async () =>
      root.render(
        <Probe
          session={surface(engine())}
          accept={vi.fn(() => true)}
          resolution={{ active: false } as FoldOrderResolution}
        />
      )
    );
    expect(seen).toBeNull();
  });
});
