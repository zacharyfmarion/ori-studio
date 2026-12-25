// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CpEditorOutcome,
  CpEditorPattern,
  CpEditorRequest,
} from '../../cp-editor/cpEditorGateway';
import type { CpClient } from '../../engines/cpTaskSession';
import type { LayerOrderDialogOutcome } from '../../layer-order/dialog/layerOrderDialogGateway';
import type { LayerOrderRequest } from '../../lib/layerOrder/layerOrderRequest';
import type { FoldSession } from '../session/foldSession';

/**
 * Draw pattern… in Fold, over both real engines, the app's Fold session and its
 * store: what the window is asked for, and what comes of what is drawn in it.
 * The window and the Layer order dialog are stood in for. Skipped when the
 * bridges have not been built.
 */
const app = vi.hoisted(() => ({
  request: null as CpEditorRequest | null,
  close: (_outcome: CpEditorOutcome): void => undefined,
  chooseOrder: vi.fn<(request: LayerOrderRequest) => LayerOrderDialogOutcome>(),
  session: null as unknown as FoldSession,
  track: vi.fn<(event: string, properties?: Record<string, unknown>) => void>(),
  toast: { info: vi.fn(), error: vi.fn() },
}));
vi.mock('../../cp-editor/cpEditorGateway', () => ({
  openCpEditor: (request: CpEditorRequest) =>
    new Promise<CpEditorOutcome>((resolve) => {
      app.request = request;
      app.close = resolve;
    }),
}));
vi.mock('../../layer-order/dialog/layerOrderDialogGateway', () => ({
  openLayerOrderDialog: async (request: LayerOrderRequest) => app.chooseOrder(request),
  prefetchLayerOrderDialog: () => undefined,
}));
vi.mock('../../store/workspaceStore/foldSession', async (original) => ({
  ...(await original<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => app.session,
}));
vi.mock('../../analytics/runtime', async (original) => ({
  ...(await original<typeof import('../../analytics/runtime')>()),
  track: app.track,
}));
vi.mock('sonner', () => ({ toast: app.toast }));

import { layerOrderSceneRelations } from '../../layer-order/engine/layerOrderSceneRelations';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldOp, FoldStep } from '../document/foldSequenceDocument';
import type { FoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import { createFoldSession } from '../session/foldSession';
import { inProcessFoldRuntime, type InProcessFoldRuntime } from '../session/foldSession.fixtures';
import { drawFoldPattern } from './drawFoldPattern';
import {
  drawOn,
  enginesAvailable,
  startCpClient,
  startFoldEngine,
  type Drawing,
} from './drawing.testSupport';

type FoldEngines = Awaited<ReturnType<typeof startFoldEngine>>;

let engines: FoldEngines;
let client: CpClient;
let runtime: InProcessFoldRuntime;

const store = () => useWorkspaceStore.getState();
const steps = () => (store().foldSequences[0]?.document.steps ?? []) as readonly FoldStep[];
const cursor = () => store().foldReader?.cursor ?? null;
const nodes = () => app.session.store.getState().nodes;
const tracked = (event: string) =>
  app.track.mock.calls.flatMap(([name, properties]) => (name === event ? [properties] : []));

/** Open Fold on an empty sequence. `otherwise` is what its engine does otherwise than the real one. */
async function start(otherwise: Partial<FoldEngineIoCalls> = {}): Promise<void> {
  app.session?.dispose();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  runtime = inProcessFoldRuntime(() => ({ ...engines.make(), ...otherwise }), engines.version);
  app.session = createFoldSession({
    document: foldSessionDocumentSource(useWorkspaceStore),
    runtime,
  });
  app.session.retain();
  await vi.waitFor(() => expect(app.session.store.getState().sheet.state).toBeTruthy());
}

/** Open a sequence of `ops`, each on the last, with the step at `at` on screen. */
async function sequence(ops: readonly FoldOp[], at = ops.length): Promise<void> {
  const ids = ops.map((_, index) => `s${index + 1}`);
  const document = sequenceOf(
    ops.map((op, index) => step(ids[index]!, ids[index - 1] ?? null, op))
  );
  const reader = withFoldCursor(
    withFoldCursor(initialFoldReaderState(document.id), document, ids.at(-1) ?? null),
    document,
    ids[at - 1] ?? null
  );
  store().installFoldSequences([{ document, readOnlyRaw: null }], reader);
  await vi.waitFor(() => {
    for (const id of ids) expect(nodes().get(id)?.state).toBeTruthy();
  });
}

interface Window {
  readonly request: CpEditorRequest;
  readonly pattern: CpEditorPattern;
  readonly drawing: Drawing;
  /** Press Add step. */
  press(
    from?: 'start' | 'file' | 'blank',
    options?: PressOptions
  ): ReturnType<CpEditorRequest['commit']>;
  /** Why Add step is off, or null. */
  off(from?: 'start' | 'file' | 'blank'): Promise<string | null>;
  close(outcome: CpEditorOutcome): Promise<void>;
}
interface PressOptions {
  readonly instead?: boolean;
  readonly signal?: AbortSignal;
}

/** Ask for Draw pattern…, and take what its window opens on. */
async function open(opener: HTMLElement | null = null): Promise<Window> {
  const done = drawFoldPattern(opener);
  const request = app.request!;
  const { start } = request;
  if (!('find' in start)) throw new Error('It opens on a step’s pattern');
  const pattern = (await start.find((work) => work(client)))!;
  const drawing = await drawOn(client, pattern.document);
  return {
    request,
    pattern,
    drawing,
    press: async (from, { instead = false, signal = new AbortController().signal } = {}) =>
      request.commit(await drawing.draft(from), signal, instead),
    off: async (from) => request.gate.condition!(await drawing.draft(from)),
    close: (outcome) => {
      app.close(outcome);
      return done;
    },
  };
}

/** A letter fold: either flap can lie over the other. */
async function letterFold(drawing: Drawing): Promise<void> {
  await drawing.line('Blue2', [1 / 3, 0], [1 / 3, 1]);
  await drawing.line('Blue2', [2 / 3, 0], [2 / 3, 1]);
}

/** `relations`, upper and lower by turns, with the two flaps of a letter fold the other way up. Its middle is face 1. */
function flapsSwapped(relations: Uint32Array): Uint32Array {
  const swapped = Uint32Array.from(relations);
  for (let i = 0; i < relations.length; i += 2) {
    const [upper, lower] = [relations[i]!, relations[i + 1]!];
    if (upper !== 1 && lower !== 1) swapped.set([lower, upper], i);
  }
  return swapped;
}

describe.skipIf(!enginesAvailable)('Draw pattern… in Fold', () => {
  beforeAll(async () => {
    [engines, client] = await Promise.all([startFoldEngine(), startCpClient()]);
  });
  beforeEach(async () => {
    app.request = null;
    app.chooseOrder.mockReset();
    app.track.mockClear();
    app.toast.info.mockClear();
    await start();
  });
  afterAll(() => app.session.dispose());

  it('opens on the step on screen, and adds what is drawn as a Collapse', async () => {
    const first = await open();
    expect(first.request).toMatchObject({
      surface: 'fold',
      title: 'Draw pattern',
      subject: 'Step 1',
      commitLabel: 'Add step',
    });
    expect(first.pattern.byline).toBe('from the flat sheet');
    await first.drawing.line('Blue2', [0, 0], [1, 1]);
    expect(await first.press()).toEqual({ status: 'committed' });
    await first.close('committed');

    expect(steps()).toHaveLength(1);
    expect(steps()[0]!.op).toMatchObject({ kind: 'collapse', creases: [] });
    expect(cursor()).toBe(steps()[0]!.id);
    expect(tracked('fold step added')).toEqual([
      expect.objectContaining({
        op_kind: 'collapse',
        drawn_on: 'pattern_editor',
        placement: 'append',
      }),
    ]);

    const second = await open();
    expect(second.request.subject).toBe('Step 2');
    expect(second.pattern.byline).toBe('from step 1');
    expect(
      second.pattern.document.crease_pattern.line_segments.filter(({ color }) => color === 'Blue2')
    ).toHaveLength(1);
    await second.drawing.erase([0.5, 0.5]);
    expect(await second.press()).toEqual({ status: 'committed' });
    await second.close('committed');
    expect(steps()[1]!.op).toMatchObject({
      kind: 'collapse',
      creases: [expect.objectContaining({ to: 'open' })],
    });

    expect(store().undoFold()).toBe(true);
    expect(steps()).toHaveLength(1);
  });

  it('goes in before the next step part way through, and the later steps fold again', async () => {
    await sequence([valleyAt(0.5), { kind: 'turn', axis: 'vertical' }], 0);
    const window = await open();
    expect(window.request.subject).toBe('Step 1');
    expect(window.pattern.byline).toBe('from the flat sheet; later steps fold again');
    await window.drawing.line('Blue2', [0, 0], [1, 1]);

    // What changes is asked about, and Cancel there goes back to the drawing.
    const answer = (say: () => void) => {
      const stop = app.session.store.subscribe(({ insert }) => {
        if (insert.status !== 'review') return;
        stop();
        queueMicrotask(say);
      });
    };
    answer(() => app.session.cancelInsert());
    expect(await window.press()).toEqual({ status: 'stopped' });
    expect(steps().map(({ id }) => id)).toEqual(['s1', 's2']);

    answer(() => app.session.confirmInsert());
    expect(await window.press()).toEqual({ status: 'committed' });
    await window.close('committed');
    expect(steps()).toHaveLength(3);
    const drawn = steps().find(({ op }) => op.kind === 'collapse')!;
    expect(drawn).toMatchObject({ parent: null, op: { creases: [], newCreases: [{}] } });
    expect(steps().find(({ id }) => id === 's1')!.parent).toBe(drawn.id);
    expect(tracked('fold step added')).toEqual([expect.objectContaining({ placement: 'insert' })]);
  });

  it('keeps Add step off, and says why', async () => {
    await sequence([valleyAt(0.5)]);
    const window = await open();
    expect(await window.off()).toBe('Nothing has changed yet');
    await window.drawing.line('Cyan3', [0, 0], [1, 1]);
    expect(await window.off()).toBeNull();
    await window.drawing.erase([0.5, 0]);
    expect(await window.off()).toBe('The paper’s edge has changed: undo that to add the step');
    // Another pattern only has to be of one sheet.
    expect(await window.off('file')).toBe(
      'No sheet of paper was found: the pattern needs a closed border'
    );
  });

  it('does not count the errors the step already has', async () => {
    const odd = await drawOn(client, (await open()).pattern.document);
    await odd.line('Red1', [0.5, 0.5], [0, 0]);
    const handle = await client.loadDocument(await odd.document());
    const { sheets } = await odd.draft();
    const text = await client.exportFoldLines(handle, [...sheets.lines(0)]);
    await start({ sendToEdit: () => ({ text }) });
    const { request } = await open();
    expect(request.gate.known!()).toEqual([
      expect.objectContaining({ point: expect.objectContaining({ x: 0, y: 0 }) }),
    ]);
  });

  describe('with several layer orders', () => {
    it('goes back to the drawing when the choice is cancelled', async () => {
      const window = await open();
      await letterFold(window.drawing);
      app.chooseOrder.mockReturnValue({ kind: 'cancelled' });
      expect(await window.press()).toEqual({ status: 'stopped' });
      expect(app.chooseOrder.mock.calls[0]![0].surface).toBe('fold_collapse');
      expect(steps()).toHaveLength(0);
    });

    type Choose = (request: LayerOrderRequest) => LayerOrderDialogOutcome;
    const asShown: Choose = () => ({ kind: 'unchanged' }) as LayerOrderDialogOutcome;
    const flapsTheOtherWay: Choose = ({ source, shown }) =>
      ({
        kind: 'applied',
        applied: { source, relations: flapsSwapped(layerOrderSceneRelations(shown!)) },
      }) as unknown as LayerOrderDialogOutcome;

    /** Add a letter fold, its layers as `choose` says. */
    const foldLetter = async (choose: Choose) => {
      const window = await open();
      await letterFold(window.drawing);
      app.chooseOrder.mockImplementation(choose);
      expect(await window.press()).toEqual({ status: 'committed' });
      await window.close('committed');
    };
    const orders = () => steps().map(({ op }) => op.kind === 'collapse' && op.orderJson);

    it('lands in the one chosen', async () => {
      await foldLetter(asShown);
      const [shown] = orders();
      expect(store().undoFold()).toBe(true);
      await foldLetter(flapsTheOtherWay);
      expect(shown).toBeTruthy();
      expect(orders()).not.toContain(shown);
    });

    it.each([
      ['first found', asShown],
      ['other', flapsTheOtherWay],
    ])('keeps the model’s, and asks nothing, where no layer moves (the %s)', async (_, choose) => {
      await foldLetter(choose);
      app.chooseOrder.mockClear();
      const window = await open();
      await window.drawing.line('Cyan3', [0, 0.5], [1, 0.5]);
      expect(await window.press()).toEqual({ status: 'committed' });
      await window.close('committed');
      expect(app.chooseOrder).not.toHaveBeenCalled();
      expect(steps()[1]!.op).toMatchObject({ creases: [], newMarks: [{}] });
      expect(orders()[1]).toEqual(orders()[0]);
    });
  });

  describe('where a Collapse cannot hold the drawing', () => {
    it('imports the whole pattern on a model that stands in 3D', async () => {
      const raised = await open();
      await raised.drawing.line('Blue2', [0.5, 0], [0.5, 1], 90);
      expect(await raised.press()).toEqual({ status: 'committed' });
      await raised.close('committed');
      expect(steps()[0]!.op).toMatchObject({ kind: 'collapse', newCreases: [{ angle: 90 }] });

      const window = await open();
      expect(await window.off()).toBe('Nothing has changed yet');
      await window.drawing.setAngle(180, [0.5, 0.5]);
      expect(await window.off()).toBeNull();
      expect(await window.press()).toEqual({ status: 'committed' });
      await window.close('committed');
      expect(steps()[1]!.op).toMatchObject({ kind: 'cp-jump', origin: 'project_cp' });
      expect(tracked('fold cp imported')).toHaveLength(1);
    });

    it('imports a pattern put in its place', async () => {
      const window = await open();
      await window.drawing.line('Blue2', [0, 0], [1, 1]);
      expect(await window.off('blank')).toBeNull();
      expect(await window.press('blank')).toEqual({ status: 'committed' });
      await window.close('committed');
      expect(steps()[0]!.op.kind).toBe('cp-jump');
    });

    it('makes unassigned lines mountain or valley where the others leave no choice', async () => {
      const window = await open();
      const { drawing } = window;
      await drawing.line('None', [0.5, 0.5], [0.5, 1]);
      expect(await window.off()).toBeNull();
      expect(await window.press()).toMatchObject({ status: 'refused' });
      await drawing.line('Blue2', [0, 0.5], [0.5, 0.5]);
      await drawing.line('Blue2', [0.5, 0.5], [1, 0.5]);
      await drawing.line('Blue2', [0.5, 0], [0.5, 0.5]);
      expect(await window.press()).toEqual({ status: 'committed' });
      await window.close('committed');
      expect(steps()[0]!.op.kind).toBe('cp-jump');
    });

    it('asks for mountain or valley where unassigned lines could be either', async () => {
      const window = await open();
      await window.drawing.line('None', [0, 0], [1, 1]);
      expect(await window.press()).toEqual({
        status: 'refused',
        title: 'Couldn’t add this step',
        detail:
          'It folds in several ways. Make the unassigned lines mountain or valley to say which.',
      });
      expect(steps()).toHaveLength(0);
    });
  });

  describe('when the engine turns it down', () => {
    /** Two long flaps over a short middle: each would have to pass through the other. */
    const blocked = async (drawing: Drawing) => {
      await drawing.line('Blue2', [0.4, 0], [0.4, 1]);
      await drawing.line('Blue2', [0.6, 0], [0.6, 1]);
    };

    it.each(['start', 'blank'] as const)('says why, and adds nothing (%s)', async (from) => {
      const window = await open();
      await blocked(window.drawing);
      expect(await window.press(from)).toEqual({
        status: 'refused',
        title: 'No layer order fits',
        detail:
          'The layers cannot be stacked without passing through each other, given the pattern’s mountains and valleys.',
      });
      expect(steps()).toHaveLength(0);
      expect(tracked('fold refused')).toEqual([
        expect.objectContaining({ code: 'import_no_order' }),
      ]);
    });

    it('offers to search longer when the search ran out', async () => {
      const real = engines.make();
      const searches: (number | undefined)[] = [];
      await start({
        ...real,
        collapseOpen: (state, named, limits, ...asked) => {
          searches.push(limits?.maxNodes);
          return real.collapseOpen(state, named, limits ?? { maxNodes: 1 }, ...asked);
        },
      });
      const window = await open();
      await letterFold(window.drawing);
      app.chooseOrder.mockReturnValue({ kind: 'unchanged' } as LayerOrderDialogOutcome);
      let ending = await window.press();
      while (ending.status === 'refused') {
        expect(ending).toMatchObject({ title: 'The search ran long', instead: 'Search longer' });
        ending = await window.press('start', { instead: true });
      }
      expect(ending).toEqual({ status: 'committed' });
      expect(searches[0]).toBeUndefined();
      expect(searches.at(-1)).toBeGreaterThanOrEqual(8);
      await window.close('committed');
    });

    it.each(['start', 'blank'] as const)('says so when it stops instead (%s)', async (from) => {
      const stops = (): never => {
        runtime.lose('crashed');
        throw new Error('gone');
      };
      await start({ collapseOpen: stops, importCp: stops });
      const window = await open();
      await window.drawing.line('Blue2', [0, 0], [1, 1]);
      expect(await window.press(from)).toEqual({
        status: 'refused',
        title: 'Couldn’t add this step',
        detail: 'The fold engine stopped before it finished. Try again.',
      });
      expect(steps()).toHaveLength(0);
    });
  });

  it('adds nothing to a sequence that has changed since', async () => {
    await sequence([valleyAt(0.5)]);
    const window = await open();
    await window.drawing.line('Cyan3', [0, 0], [1, 1]);
    store().moveFoldCursor(null);
    expect(await window.press()).toEqual({
      status: 'refused',
      title: 'Couldn’t add this step',
      detail: 'The folding sequence has changed since this window opened.',
    });
    expect(steps()).toHaveLength(1);
  });

  it.each([
    ['at the end', 1, 'start'],
    ['part way through', 0, 'start'],
    ['as an import', 1, 'blank'],
  ] as const)('adds nothing once it is called off %s', async (_, at, from) => {
    await sequence([valleyAt(0.5)], at);
    const window = await open();
    await window.drawing.line('Blue2', [0, 0.25], [1, 0.25]);
    // Called off at each thing it waits for, until it runs to its end.
    let calledOff = 0;
    for (;;) {
      const controller = new AbortController();
      let waits = 0;
      let tooLate = true;
      const wait = () => {
        if (waits++ !== calledOff) return;
        tooLate = steps().length > 1;
        controller.abort();
      };
      const { withState } = app.session;
      const spy = vi.spyOn(app.session, 'withState').mockImplementation((...asked) => {
        wait();
        return withState(...asked);
      });
      const stop = app.session.store.subscribe(({ insert }, { insert: was }) => {
        if (insert.status !== 'review' || was.status === 'review') return;
        queueMicrotask(() => {
          wait();
          app.session.confirmInsert();
        });
      });
      await window.press(from, { signal: controller.signal });
      spy.mockRestore();
      stop();
      if (steps().length > 1) {
        expect(tooLate).toBe(true);
        break;
      }
      calledOff += 1;
    }
    expect(calledOff).toBeGreaterThan(1);
  });

  it('says why there is no drawing on a step that does not fold', async () => {
    await sequence([valleyAt(0.5)]);
    const { document } = store().foldSequences[0]!;
    store().installFoldSequences([{ document, readOnlyRaw: {} }], store().foldReader);
    await drawFoldPattern(null);
    expect(app.request).toBeNull();
    expect(app.toast.info).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('newer'));
  });

  it('gives focus back to what opened it, and to the new step’s card after Add step', async () => {
    document.body.innerHTML =
      '<button id="verb"></button><div data-fold-strip=""><button aria-current="step" id="card"></button></div>';
    const verb = document.getElementById('verb')!;
    const card = document.getElementById('card')!;
    const window = await open(verb);
    expect(window.request.returnFocus()).toBe(verb);
    await window.drawing.line('Blue2', [0, 0], [1, 1]);
    await window.press();
    expect(window.request.returnFocus()).toBe(card);
    await window.close('committed');

    // A card's context menu is gone by then.
    const again = await open(null);
    expect(again.request.returnFocus()).toBe(card);
    await again.close('cancelled');
  });
});
