/**
 * `useLayerOrderDialog` over the fake engine (U10's review): Apply carries
 * out the model's own D16 verdict, whatever the session first opened on, and
 * a save that is refused leaves the session as it was.
 */
import { act, createElement, type MutableRefObject } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { LayerOrderRecord } from '../../lib/layerOrder/layerOrderRecord';
import type { LayerOrderRequest } from '../../lib/layerOrder/layerOrderRequest';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { PAPER_STYLE_POLICIES } from '../../lib/paper/paperStyleResolve';
import {
  FAKE_LAYER_ORDER_FIGURE,
  FAKE_LAYER_ORDER_SOURCE,
  FakeLayerOrderWorker,
  createFakeLayerOrderBackend,
  fakeLayerOrderScene,
  type FakeLayerOrderBackend,
} from '../engine/layerOrderEngine.fixtures';
import { layerOrderReducer } from '../model/layerOrderReducer';
import { rowKeyOf } from '../model/layerOrderRowGroups';
import { applyState } from '../model/layerOrderSelectors';
import { engineSideOf, sideSeen } from '../panes/layerPaneMarks';
import {
  beginLayerOrderDialog,
  registerLayerOrderDialogMount,
  resetLayerOrderDialogStoreForTest,
  type LayerOrderDialogOpening,
} from './layerOrderDialogStore';
import { useLayerOrderDialog, type LayerOrderDialogBinding } from './useLayerOrderDialog';
import { useLayerOrderSession } from './useLayerOrderSession';
import { useLayerOrderSettle } from './useLayerOrderSettle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

vi.mock('../../monitoring', () => ({ reportError: vi.fn() }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('../../analytics/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics/runtime')>()),
  track: analytics.track,
}));

const pt = (k: number) => ({ at: FAKE_LAYER_ORDER_FIGURE.facePoints[k]!, area: 100 });
/** D over C: the toy figure's first order has to move for it, so a search with no nodes runs out. */
const RECORD: LayerOrderRecord = { faces: [pt(3), pt(2)], constraints: [[0, 1, 1]], order: [] };

const REQUEST: LayerOrderRequest = {
  source: FAKE_LAYER_ORDER_SOURCE,
  record: RECORD,
  look: {
    style: DEFAULT_PAPER_STYLE,
    policy: PAPER_STYLE_POLICIES['folded-flat'],
    turnDeg: 0,
    side: 'front',
    xray: false,
    lineStyle: 'color',
    lineWidth: 1,
    foldAngleDisplay: 'opacity',
  },
  shown: fakeLayerOrderScene(FAKE_LAYER_ORDER_FIGURE, [0, 1, 2, 3], 'front'),
};

async function mount(request: LayerOrderRequest, makeBackend: () => FakeLayerOrderBackend) {
  resetLayerOrderDialogStoreForTest();
  const leave = registerLayerOrderDialogMount();
  const begun = beginLayerOrderDialog(request);
  if (!('opening' in begun)) throw new Error('no opening');
  const out: MutableRefObject<LayerOrderDialogBinding | null> = { current: null };
  const spawn = () => new FakeLayerOrderWorker(makeBackend()) as unknown as Worker;
  function Harness({ opening }: { opening: LayerOrderDialogOpening }) {
    const session = useLayerOrderSession(opening.request, { spawn });
    const settle = useLayerOrderSettle(opening, session);
    out.current = useLayerOrderDialog(opening, session, settle);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(createElement(Harness, { opening: begun.opening })));
  return {
    out,
    outcome: begun.outcome,
    done: async () => {
      await act(async () => root.unmount());
      leave();
    },
  };
}

describe('useLayerOrderDialog', () => {
  it('D16 after Keep trying a restore that ran out: an untouched Apply answers unchanged, as the model says', async () => {
    const backend = () => {
      const base = createFakeLayerOrderBackend();
      return {
        ...base,
        // The dialog's first restore runs out (no nodes); Keep trying's, on the open session, does not.
        restore: (source, record, limits) =>
          base.restore(source, record, { ...limits, maxNodes: 0 }),
        // As the real engine says of a restore that applied every row on the order it saved: held.
        restoreRecord: async (record, limits) => {
          const out = await base.restoreRecord(record, limits);
          return out.status === 'ok' ? { ...out, opened_on: { kind: 'held', ignored: 0 } } : out;
        },
      } as FakeLayerOrderBackend;
    };
    const h = await mount(REQUEST, backend);
    await vi.waitFor(() => expect(h.out.current?.state.phase.kind).toBe('open'));
    expect(h.out.current!.state.settle.kind).toBe('timed_out');
    await act(async () => h.out.current!.dispatch({ type: 'keep_trying' }));
    await vi.waitFor(() => expect(h.out.current?.state.settle.kind).toBe('settled'));
    const asked = layerOrderReducer(h.out.current!.state, { type: 'apply', at: 0 }).effects.find(
      (e) => e.type === 'apply'
    );
    expect(asked).toMatchObject({ result: { kind: 'no_change' } });
    analytics.track.mockClear();
    await act(async () => h.out.current!.apply());
    const outcome = await h.outcome;
    await h.done();
    expect(outcome.kind).toBe('unchanged');
    expect(analytics.track).toHaveBeenCalledWith(
      'layer order dialog closed',
      expect.objectContaining({ outcome: 'unchanged' })
    );
  });

  it('Rotate alone: Apply answers unchanged with the host’s new turn, and says it was rotated', async () => {
    const turned = { ...REQUEST, record: null, look: { ...REQUEST.look, turnDeg: 90 } };
    const h = await mount(turned, () => createFakeLayerOrderBackend());
    await vi.waitFor(() => expect(h.out.current?.state.phase.kind).toBe('open'));
    expect(h.out.current!.view.turnDeg).toBe(90);
    await act(async () => h.out.current!.events.onTurn?.('right'));
    await act(async () => h.out.current!.events.onTurn?.('right'));
    expect(h.out.current!.view.turnDeg).toBe(120);
    expect(applyState(h.out.current!.state)).toEqual({ enabled: true });
    analytics.track.mockClear();
    await act(async () => h.out.current!.apply());
    const outcome = await h.outcome;
    await h.done();
    expect(outcome).toEqual({ kind: 'unchanged', turnDeg: 120 });
    expect(analytics.track).toHaveBeenCalledWith(
      'layer order dialog closed',
      expect.objectContaining({ outcome: 'unchanged', rotated: true })
    );
  });

  it('Side alone: Apply answers unchanged with the side the folded pane showed (`fold-import-dialog-side.md`)', async () => {
    const h = await mount({ ...REQUEST, record: null }, () => createFakeLayerOrderBackend());
    await vi.waitFor(() => expect(h.out.current?.state.phase.kind).toBe('open'));
    // The title row's Side control.
    await act(async () => h.out.current!.setView({ ...h.out.current!.view, side: 'back' }));
    expect(sideSeen(h.out.current!.view)).toBe('back');
    await act(async () => h.out.current!.apply());
    const outcome = await h.outcome;
    await h.done();
    expect(outcome).toEqual({ kind: 'unchanged', side: 'back' });
  });

  it('a host that never stores a turn asks for no Rotate: the panes get no listener, and no answer carries a turn', async () => {
    const still = {
      ...REQUEST,
      record: null,
      rotate: false,
      look: { ...REQUEST.look, turnDeg: 90 },
    };
    const h = await mount(still, () => createFakeLayerOrderBackend());
    await vi.waitFor(() => expect(h.out.current?.state.phase.kind).toBe('open'));
    expect(h.out.current!.events.onTurn).toBeUndefined();
    // Side stays a way to look at the paper.
    expect(h.out.current!.events.onFacePicked).toBeTypeOf('function');
    await act(async () => h.out.current!.cancel());
    const outcome = await h.outcome;
    await h.done();
    expect(outcome).toEqual({ kind: 'cancelled' });
  });

  it('a carried row removed, an Apply refused, the removal undone: the next Apply writes the row back', async () => {
    let refuse = true;
    const saves: (readonly number[] | undefined)[] = [];
    const backend = () => {
      const base = createFakeLayerOrderBackend();
      return {
        ...base,
        save: async (keep?: readonly number[]) => {
          saves.push(keep);
          return refuse
            ? { status: 'refused', refusal: { code: 'record_over_budget', bytes: 2, budget: 1 } }
            : base.save(keep);
        },
      } as FakeLayerOrderBackend;
    };
    const off = { at: [9_999, 9_999] as [number, number], area: 1 };
    const gone: LayerOrderRecord = {
      faces: [off, pt(0), pt(1)],
      constraints: [
        [0, 1, 1],
        [0, 2, 1],
      ],
      order: [],
    };
    const h = await mount({ ...REQUEST, record: gone }, backend);
    await vi.waitFor(() => expect(h.out.current?.state.phase.kind).toBe('open'));
    const carried = h.out.current!.state.rows.carried;
    expect(carried.map((row) => row.facts.index)).toEqual([0, 1]);
    const key = rowKeyOf(carried[0]!, h.out.current!.state.figure);
    await act(async () => h.out.current!.dispatch({ type: 'row_removed', key }));
    await act(async () => h.out.current!.apply());
    await vi.waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]).toEqual([1]);
    // The refusal lands after the save answers.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(h.out.current!.state.phase.kind).toBe('open');
    await act(async () => h.out.current!.history.undo());
    expect(h.out.current!.state.rows.carried.map((row) => row.facts.index)).toEqual([0, 1]);
    refuse = false;
    await act(async () => h.out.current!.apply());
    const outcome = await h.outcome;
    await h.done();
    if (outcome.kind !== 'applied') throw new Error(outcome.kind);
    expect(saves[1]).toEqual([0, 1]);
    expect(outcome.applied.record.constraints).toHaveLength(2);
  });

  describe('the Hold still pin (`LayerOrderRequest.held`)', () => {
    /** An Edit host's request: its fold holds face 1 (from 1), by no saved spot. */
    const pinned: LayerOrderRequest = {
      ...REQUEST,
      record: null,
      source: { ...FAKE_LAYER_ORDER_SOURCE, startingFaceId: 1 },
      held: { spot: null, restTurnDeg: 0 },
    };

    it('is offered to a host that asks: pressed, a face pointed at previews, a pick holds it, and Apply answers applied with it', async () => {
      const h = await mount(pinned, () => createFakeLayerOrderBackend());
      await vi.waitFor(() => expect(h.out.current?.hold).toEqual({ armed: false, enabled: true }));
      expect(h.out.current!.held).toEqual({ face: 0 });
      await act(async () => h.out.current!.events.onHoldToggle?.());
      expect(h.out.current!.hold?.armed).toBe(true);
      // While pressed, the panes show the pick alone: every face on offer.
      expect(h.out.current!.marks).toMatchObject({
        picking: 'hold',
        pickable: [0, 1, 2, 3],
        subject: null,
      });
      await act(async () =>
        h.out.current!.events.onFaceHovered?.({ face: 2, origin: 'pattern', input: 'pointer' })
      );
      expect(h.out.current!.state.hold?.preview).toBe(2);
      await act(async () =>
        h.out.current!.events.onFacePicked?.({
          face: 2,
          origin: 'pattern',
          input: 'pointer',
          shift: false,
        })
      );
      expect(h.out.current!.hold?.armed).toBe(false);
      // The face's middle on the crease pattern holds it, and the pane dots that face.
      expect(h.out.current!.state.hold?.held.spot).toEqual({ x: 10, y: 30 });
      expect(h.out.current!.held).toEqual({ face: 2 });
      expect(h.out.current!.state.sentence.subject).toBeNull();
      analytics.track.mockClear();
      await act(async () => h.out.current!.apply());
      const outcome = await h.outcome;
      await h.done();
      if (outcome.kind !== 'applied') throw new Error(outcome.kind);
      expect(outcome.held).toEqual({
        spot: { x: 10, y: 30 },
        startingFaceId: 3,
        sideChanged: false,
        relations: outcome.applied.relations,
      });
      expect(outcome.turnDeg).toBe(0);
      expect(outcome.side).toBeUndefined();
      expect(analytics.track).toHaveBeenCalledWith(
        'layer order dialog closed',
        expect.objectContaining({ outcome: 'applied' })
      );
    });

    it('a pick, then Side: Apply answers applied with the held face and the side, in the new fold’s terms', async () => {
      const h = await mount(pinned, () => createFakeLayerOrderBackend());
      await vi.waitFor(() => expect(h.out.current?.hold?.enabled).toBe(true));
      await act(async () => h.out.current!.events.onHoldToggle?.());
      await act(async () =>
        h.out.current!.events.onFacePicked?.({
          face: 2,
          origin: 'pattern',
          input: 'pointer',
          shift: false,
        })
      );
      expect(sideSeen(h.out.current!.view)).toBe('front');
      // The Side control reads the held face's side, and sets the session's.
      const view = h.out.current!.view;
      await act(async () => h.out.current!.setView({ ...view, side: engineSideOf(view, 'back') }));
      expect(sideSeen(h.out.current!.view)).toBe('back');
      await act(async () => h.out.current!.apply());
      const outcome = await h.outcome;
      await h.done();
      if (outcome.kind !== 'applied') throw new Error(outcome.kind);
      expect(outcome.held).toMatchObject({ startingFaceId: 3, sideChanged: false });
      expect(outcome.turnDeg).toBe(0);
      expect(outcome.side).toBe('back');
    });

    it('pressed again, it lets go; an Apply with the hold where it was answers as without a pin', async () => {
      const h = await mount(pinned, () => createFakeLayerOrderBackend());
      await vi.waitFor(() => expect(h.out.current?.hold?.enabled).toBe(true));
      await act(async () => h.out.current!.events.onHoldToggle?.());
      await act(async () => h.out.current!.events.onHoldToggle?.());
      expect(h.out.current!.hold?.armed).toBe(false);
      await act(async () => h.out.current!.apply());
      const outcome = await h.outcome;
      await h.done();
      expect(outcome).toEqual({ kind: 'unchanged' });
    });

    it('a host that shows a fold held anew from its back: the pick reads Back, and Apply hands back the turn from there (P1)', async () => {
      // Fold's sequence from the back: the host shows the sheet from its back at 30°, as any face held there.
      const fromBack: LayerOrderRequest = {
        ...pinned,
        look: { ...pinned.look, side: 'back', turnDeg: 30 },
        held: { spot: null, restTurnDeg: 30, restSide: 'back' },
      };
      const h = await mount(fromBack, () => createFakeLayerOrderBackend());
      await vi.waitFor(() => expect(h.out.current?.hold?.enabled).toBe(true));
      await act(async () => h.out.current!.events.onHoldToggle?.());
      await act(async () =>
        h.out.current!.events.onFacePicked?.({
          face: 2,
          origin: 'pattern',
          input: 'pointer',
          shift: false,
        })
      );
      expect(h.out.current!.held).toEqual({ face: 2 });
      // The held face's back toward you, at the rest turn: Side reads Back.
      expect(sideSeen(h.out.current!.view)).toBe('back');
      expect(h.out.current!.view.turnDeg).toBe(30);
      // Right, as the pane shows the face's back: a step clockwise from the rest turn, in the back's terms.
      await act(async () => h.out.current!.events.onTurn?.('right'));
      await act(async () => h.out.current!.apply());
      const outcome = await h.outcome;
      await h.done();
      if (outcome.kind !== 'applied') throw new Error(outcome.kind);
      expect(outcome.held).toMatchObject({ startingFaceId: 3, sideChanged: false });
      expect(outcome.turnDeg).toBe(45);
    });

    it('opens pressed for a host that asks, once the session can offer it, with nothing to undo (P2)', async () => {
      const h = await mount({ ...pinned, held: { spot: null, restTurnDeg: 0, armed: true } }, () =>
        createFakeLayerOrderBackend()
      );
      await vi.waitFor(() => expect(h.out.current?.hold).toEqual({ armed: true, enabled: true }));
      expect(h.out.current!.history.canUndo()).toBe(false);
      expect(h.out.current!.marks).toMatchObject({ picking: 'hold', pickable: [0, 1, 2, 3] });
      // A pick holds the face, as after a press of the pin.
      await act(async () =>
        h.out.current!.events.onFacePicked?.({
          face: 2,
          origin: 'pattern',
          input: 'pointer',
          shift: false,
        })
      );
      expect(h.out.current!.hold?.armed).toBe(false);
      expect(h.out.current!.held).toEqual({ face: 2 });
      expect(h.out.current!.history.canUndo()).toBe(true);
      await act(async () => h.out.current!.cancel());
      await h.outcome;
      await h.done();
    });

    it('is not offered to a host that asks for none', async () => {
      const h = await mount({ ...pinned, held: undefined }, () => createFakeLayerOrderBackend());
      await vi.waitFor(() => expect(h.out.current?.state.phase.kind).toBe('open'));
      expect(h.out.current!.events.onHoldToggle).toBeUndefined();
      expect(h.out.current!.hold).toBeNull();
      expect(h.out.current!.held).toBeNull();
      await act(async () => h.out.current!.cancel());
      await h.outcome;
      await h.done();
    });
  });

  describe('its init, read from the request (`layerOrderRequestInit`)', () => {
    /** The record restored whole, on the order the host shows: what an untouched Apply leaves alone (D16). */
    const restoredWhole = () => {
      const base = createFakeLayerOrderBackend();
      return {
        ...base,
        restore: async (source, record, limits) => {
          const out = await base.restore(source, record, limits);
          return out.status === 'ok' ? { ...out, opened_on: { kind: 'held', ignored: 0 } } : out;
        },
      } as FakeLayerOrderBackend;
    };

    async function untouchedApply(request: LayerOrderRequest) {
      const h = await mount(request, restoredWhole);
      // Settled, and the solutions' count quiet: Apply can go.
      await vi.waitFor(() =>
        expect(h.out.current && applyState(h.out.current.state).enabled).toBe(true)
      );
      const review = h.out.current!.state.review;
      await act(async () => h.out.current!.apply());
      const outcome = await h.outcome;
      await h.done();
      return { kind: outcome.kind, review };
    }

    it('writes on an untouched Apply over a stale host’s record, so the host’s refold happens (D12)', async () => {
      expect(await untouchedApply(REQUEST)).toEqual({ kind: 'unchanged', review: false });
      expect((await untouchedApply({ ...REQUEST, applyRefolds: true })).kind).toBe('applied');
    });

    it('opens from Review… as a review (D14)', async () => {
      expect((await untouchedApply({ ...REQUEST, review: true })).review).toBe(true);
    });
  });
});
