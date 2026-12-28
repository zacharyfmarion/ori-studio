import { foldPickIndex, foldPickData } from './foldPicking';
import { prepareFoldSheetBindings } from './foldPickPreparation';
/**
 * The state view the canvas paints from: the step on screen's own scene once
 * it is in; while the next step loads, the last picture stays up — so the
 * panes never blank — but nothing can be picked on it; a step that can have
 * no picture (broken) shows none.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({
  session: null as import('../session/foldSession').FoldSession | null,
}));
vi.mock('../../store/workspaceStore/foldSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => {
    if (!app.session) throw new Error('no session');
    return app.session;
  },
}));

// What the canvas and the session's queries report as a crash.
const monitoring = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../monitoring')>()),
  reportError: monitoring.reportError,
}));

import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldPlainOp } from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type {
  FoldEngineOp,
  FoldEngineOutcome,
  FoldStateSummary,
  FoldStepLanded,
} from '../engine/foldEngineWire';
import {
  diagonalHalfScene,
  diagonalStandingScene,
  squareScene,
} from '../sequence/foldScene.fixtures';
import { createFoldSession } from '../session/foldSession';
import {
  fakeFoldEngine,
  inProcessFoldRuntime,
  memoryFoldDocument,
  settle,
  type InProcessFoldRuntime,
  type MemoryFoldDocument,
} from '../session/foldSession.fixtures';
import { foldTools } from '../tools/foldToolState';
import { useFoldStateView, type FoldStateView } from './useFoldStateView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A fold raised part way, to 90°, read on the half it raises: it lands a 3D state. */
const RAISE: FoldPlainOp = { ...valleyAt(0.5), angle: 90, on: [0.5, 0.75] };

/**
 * sheet → a → b, b's sibling c, which no longer folds, and d, which stands out
 * of flat; after d, e, which the fake engine lands flat, and f, which no longer
 * folds.
 */
const document = sequenceOf([
  step('a', null, valleyAt(0.5)),
  step('b', 'a', valleyAt(0.25)),
  step('c', 'a', { ...valleyAt(0.75), kind: 'mountain' }),
  step('d', 'a', RAISE),
  step('e', 'd', valleyAt(0.2)),
  step('f', 'd', { ...valleyAt(0.8), kind: 'mountain' }),
]);

/** Every landmarks call the engine answers. */
const landmarks = vi.fn(() => ({ points: [], lines: [], segments: [] }));

/** Every landmarks call of a 3D state, which the engine throws as the bridge does. */
const placedLandmarks = vi.fn();

const isPartial = (op: FoldEngineOp) =>
  (op.kind === 'valley' || op.kind === 'mountain') && op.angle !== undefined;

/**
 * A scene per state, each its own object: the sheet's flat, every fold's a
 * half. A fold with an angle lands a 3D state, as the bridge lands one short
 * of flat: its summary says so, its scene is 3D, and its landmarks throw
 * `placed_parent`.
 */
function engine(): FoldEngineCalls {
  const fake = fakeFoldEngine({ refuse: (op) => (op.kind === 'mountain' ? 'layer_order' : null) });
  const placed = new Set<number>();
  const spatial = (summary: FoldStateSummary): FoldStateSummary => ({
    ...summary,
    spatial: true,
    open: { mountain: 0, valley: 1, planes: 2 },
  });
  const raised = <T extends FoldStepLanded>(
    op: FoldEngineOp,
    landed: FoldEngineOutcome<T>
  ): FoldEngineOutcome<T> => {
    if (landed.status !== 'ok' || !isPartial(op)) return landed;
    placed.add(landed.state);
    return { ...landed, summary: spatial(landed.summary) };
  };
  return {
    ...fake,
    apply: (state, op, choices) => raised(op, fake.apply(state, op, choices)),
    step: (state, op, choices) => raised(op, fake.step(state, op, choices)),
    // A return to a 3D state lands a 3D state, as the bridge's does.
    returnTo: (current, target, history) => {
      const landed = fake.returnTo(current, target, history);
      if (landed.status !== 'ok' || !placed.has(target)) return landed;
      placed.add(landed.state);
      return { ...landed, summary: spatial(landed.summary) };
    },
    summary: (state) => (placed.has(state) ? spatial(fake.summary(state)) : fake.summary(state)),
    scene: (state) =>
      placed.has(state)
        ? diagonalStandingScene()
        : fake.trail(state)?.length === 1
          ? squareScene()
          : diagonalHalfScene(),
    landmarks: (state, marks) => {
      if (!placed.has(state)) return landmarks();
      placedLandmarks(state, marks);
      throw {
        code: 'placed_parent',
        message: `state ${state} is 3D, and landmarks needs flat paper`,
      };
    },
  };
}

let host: HTMLDivElement;
let root: Root;
let runtime: InProcessFoldRuntime;
let source: MemoryFoldDocument;
let seen: FoldStateView[];

function Probe() {
  const view = useFoldStateView();
  seen.push(view);
  return null;
}

const view = () => seen[seen.length - 1]!;
const moveTo = (cursor: string | null) =>
  source.set({ reader: withFoldCursor(source.read().reader!, document, cursor) });

// The same plain-data boundary as the worker, with asynchronous delivery.
let preparationCount = 0;
class PickingWorker {
  constructor() {
    preparationCount++;
  }
  onmessage: ((event: { data: unknown }) => void) | null = null;
  stopped = false;
  terminate() {
    this.stopped = true;
  }
  async postMessage(data: import('./useFoldPickPreparation').FoldPickingRequest) {
    await Promise.resolve();
    if (!this.stopped)
      this.onmessage?.({
        data: {
          kind: 'ready',
          index: foldPickData(foldPickIndex(data.scene, data.landmarks, data.marks)),
          bindings: prepareFoldSheetBindings(data.scene, data.landmarks),
        },
      });
  }
}
beforeEach(async () => {
  vi.stubGlobal('Worker', PickingWorker);
  seen = [];
  runtime = inProcessFoldRuntime(engine);
  source = memoryFoldDocument({
    held: { document, readOnlyRaw: null },
    reader: withFoldCursor(initialFoldReaderState(document.id), document, 'a'),
  });
  app.session = createFoldSession({ document: source, runtime });
  app.session.retain();
  await settle();
  host = document_().createElement('div');
  document_().body.append(host);
  root = createRoot(host);
  act(() => root.render(<Probe />));
  await act(async () => settle());
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  app.session?.dispose();
  app.session = null;
});

/** The DOM's document; `document` here is the Fold sequence. */
function document_(): Document {
  return globalThis.document;
}

describe('the Fold canvas’s state view', () => {
  it('keeps picking and material bindings across presentation-only edits', async () => {
    const before = view(),
      count = preparationCount;
    const doc = source.read().held!.document;
    await act(async () => {
      source.set({
        held: {
          document: { ...doc, steps: doc.steps.map((step) => ({ ...step, note: 'New note' })) },
          readOnlyRaw: null,
        },
      });
      await settle();
    });
    expect(view().index).toBe(before.index);
    expect(view().markPoints).toBe(before.markPoints);
    expect(preparationCount).toBe(count);
  });

  it('keeps the last picture up while the next step’s scene is on its way, with nothing to pick on it', async () => {
    const atA = view();
    expect(atA.scene).not.toBeNull();
    expect(atA.index).not.toBeNull();
    expect(atA.summary?.step).toBe(1);

    // b's scene is asked of an engine that is busy: the panes keep a's picture.
    const from = seen.length;
    runtime.hold();
    await act(async () => {
      moveTo('b');
      await settle();
    });
    expect(view().cursorId).toBe('b');
    expect(view().scene).toBe(atA.scene);
    expect(view().summary).toBe(atA.summary);
    expect(view().index).toBeNull();

    await act(async () => {
      await runtime.open();
    });
    // Never blank on the way.
    expect(seen.slice(from).some((shown) => shown.scene === null)).toBe(false);
    expect(view().scene).not.toBe(atA.scene);
    expect(view().summary?.step).toBe(2);
    expect(view().index).not.toBeNull();
  });

  it('asks a landed preview’s landmarks while it shows, so the step a commit makes of it can be picked on at once', async () => {
    const session = app.session!;
    // At b, a tip of the path, where a commit adds a step (fold-insert-step D7).
    await act(async () => {
      moveTo('b');
      await settle();
    });
    await act(async () => {
      await session.preview(valleyAt(0.1));
      await settle();
    });
    const asked = landmarks.mock.calls.length;
    const from = seen.length;
    // Committed: the step is on screen with its landmarks in hand, and none asked for it.
    runtime.hold();
    await act(async () => {
      await session.commitStep(valleyAt(0.1));
    });
    const committed = seen.slice(from).find((shown) => shown.cursorId !== 'b');
    expect(committed?.landmarks).not.toBeNull();
    expect(committed?.pickingStatus).toBe('preparing');
    expect(committed?.index).toBeNull();
    expect(view().index).not.toBeNull();
    await act(async () => {
      await runtime.open();
    });
    expect(landmarks.mock.calls.length).toBe(asked);
  });

  it('shows no picture for a step that cannot have one', async () => {
    await act(async () => {
      moveTo('c');
      await settle();
    });
    expect(view()).toMatchObject({ cursorId: 'c', scene: null, index: null });
  });

  it('draws nothing flat of a 3D step and has nothing to pick on it, reporting nothing', async () => {
    monitoring.reportError.mockClear();
    const asked = placedLandmarks.mock.calls.length;
    await act(async () => {
      moveTo('d');
      await settle();
    });
    expect(view().cursorId).toBe('d');
    expect(view().summary?.spatial).toBe(true);
    // The engine was asked, and has no landmarks for 3D paper: that is the answer, not a crash.
    expect(placedLandmarks.mock.calls.length).toBeGreaterThan(asked);
    expect(view()).toMatchObject({ scene: null, landmarks: null, index: null });
    expect(monitoring.reportError).not.toHaveBeenCalled();
  });

  it('is not 3D on a step that cannot have a picture, though its path holds an angle: no last 3D picture stays up', async () => {
    await act(async () => {
      moveTo('d');
      await settle();
    });
    expect(view()).toMatchObject({ placed: true, placedShown: true, pictureless: false });
    expect(view().placedScene).not.toBeNull();
    await act(async () => {
      moveTo('f');
      await settle();
    });
    expect(view()).toMatchObject({
      cursorId: 'f',
      placed: false,
      placedScene: null,
      scene: null,
      pictureless: true,
    });
  });

  describe('Unfold to step’s preview (a sequence tool’s, shown in the step’s place)', () => {
    const unfoldTo = (target: string | null) => {
      const { nodes, cursor, sheet } = app.session!.store.getState();
      const source = nodes.get(cursor!)!;
      const targetNode = target === null ? sheet : nodes.get(target)!;
      return {
        kind: 'unfold-to' as const,
        target,
        source: {
          path: source.path!,
          state: source.fingerprint!,
          targetState: targetNode.fingerprint!,
        },
      };
    };
    const preview = async (target: string | null) => {
      await act(async () => {
        const landed = await app.session!.preview(unfoldTo(target));
        expect(landed.status).toBe('landed');
        await settle();
      });
    };

    beforeEach(() => {
      foldTools().store.setState({ tool: 'unfold-to' });
    });
    afterEach(() => {
      foldTools().store.setState({ tool: 'valley' });
    });

    it('goes flat when the preview from a 3D step lands flat: the step on screen being 3D never holds the pane', async () => {
      await act(async () => {
        moveTo('d');
        await settle();
      });
      expect(view().placed).toBe(true);
      const from = seen.length;
      await preview(null);
      expect(view().shown?.preview?.op.kind).toBe('unfold-to');
      expect(view()).toMatchObject({ placed: false, flatShown: true });
      // While the preview was on its way the pane still showed the 3D step, and was 3D.
      expect(seen.slice(from).some((shown) => shown.placed === true)).toBe(true);
    });

    it('keeps the last target on show while the next is on its way from the same step: never 3D between two flat targets', async () => {
      await act(async () => {
        moveTo('d');
        await settle();
      });
      await preview('a');
      expect(view()).toMatchObject({ placed: false, flatShown: true });
      const target = view().scene;
      // The next target is folded by a busy engine: on its way, the last one stays on show, flat.
      const from = seen.length;
      runtime.hold();
      let next: Promise<unknown> = Promise.resolve();
      await act(async () => {
        next = app.session!.preview(unfoldTo(null));
        await settle();
      });
      expect(app.session!.store.getState().pending.status).toBe('working');
      expect(view()).toMatchObject({ placed: false, flatShown: true });
      expect(view().scene).toBe(target);
      await act(async () => {
        await runtime.open();
        await next;
        await settle();
      });
      expect(view().shown?.preview?.op).toMatchObject({ kind: 'unfold-to', target: null });
      expect(view()).toMatchObject({ placed: false, flatShown: true });
      expect(seen.slice(from).every((shown) => shown.placed === false)).toBe(true);
      // Once the tool lets go, nothing is kept: a new preview is on its way from the step on screen, 3D.
      await act(async () => {
        app.session!.cancel();
        await settle();
      });
      runtime.hold();
      await act(async () => {
        next = app.session!.preview(unfoldTo('a'));
        await settle();
      });
      expect(view()).toMatchObject({ placed: true, shown: { preview: null } });
      await act(async () => {
        await runtime.open();
        await next;
        await settle();
      });
      expect(view()).toMatchObject({ placed: false, flatShown: true });
    });

    it('says the target it keeps on show while the next is on its way is let go, and no state it shows otherwise', async () => {
      await act(async () => {
        moveTo('d');
        await settle();
      });
      expect(view().shownLetGo).toBe(false);
      await preview('a');
      // Landed: the session holds it.
      expect(view().shownLetGo).toBe(false);
      const kept = view().shownState;
      // On its way: the last target stays on show, which the session let go when it asked for the next.
      runtime.hold();
      let next: Promise<unknown> = Promise.resolve();
      await act(async () => {
        next = app.session!.preview(unfoldTo(null));
        await settle();
      });
      expect(app.session!.store.getState().pending.status).toBe('working');
      expect(view().shownState).toBe(kept);
      expect(view().shownLetGo).toBe(true);
      await act(async () => {
        await runtime.open();
        await next;
        await settle();
      });
      expect(view().shownLetGo).toBe(false);
      // From the step on screen nothing is kept: that step is shown while the preview is on its way, and held.
      await act(async () => {
        app.session!.cancel();
        await settle();
      });
      runtime.hold();
      await act(async () => {
        next = app.session!.preview(unfoldTo('a'));
        await settle();
      });
      expect(view()).toMatchObject({ shown: { preview: null }, shownLetGo: false });
      await act(async () => {
        await runtime.open();
        await next;
        await settle();
      });
    });

    it('is 3D exactly while the preview it shows is: a 3D preview, then a flat one, then 3D again (no latch)', async () => {
      await act(async () => {
        moveTo('e');
        await settle();
      });
      expect(view().placed).toBe(false);
      await preview('d');
      expect(view()).toMatchObject({ placed: true, placedShown: true });
      await preview(null);
      // The flat answer is shown, flat: nothing holds the pane 3D past what it shows.
      expect(view()).toMatchObject({ placed: false, flatShown: true });
      await preview('d');
      expect(view()).toMatchObject({ placed: true, placedShown: true });
      await act(async () => {
        app.session!.cancel();
        await settle();
      });
      expect(view()).toMatchObject({ placed: false, flatShown: true });
    });
  });

  it('asks a landed 3D preview’s landmarks ahead as any preview’s, reporting nothing', async () => {
    monitoring.reportError.mockClear();
    const session = app.session!;
    const asked = placedLandmarks.mock.calls.length;
    await act(async () => {
      await session.preview(RAISE);
      await settle();
    });
    expect(session.store.getState().pending).toMatchObject({
      status: 'landed',
      summary: { spatial: true },
    });
    expect(placedLandmarks.mock.calls.length).toBeGreaterThan(asked);
    expect(monitoring.reportError).not.toHaveBeenCalled();
  });
});
