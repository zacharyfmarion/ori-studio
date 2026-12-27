import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldCollapseOp } from '../document/foldSequenceDocument';
import type { FoldCollapseHeld } from '../engine/foldEngineIoWire';
import { FOLD_IDLE, type FoldPendingStep } from '../session/foldSessionState';
import type { FoldSessionSurface } from '../session/useFoldSession';
import { createFoldTools, type FoldToolState } from '../tools/foldToolState';
import { bookScene } from './creaseCollapse.fixtures';
import type { FoldCollapsePieceIndex } from './creaseCollapsePieces';
import type { FoldCollapsePick } from './creaseCollapsePicks';
import {
  CREASE_COLLAPSE_DELAY_MS,
  useFoldCreaseCollapseTool,
  type FoldCreaseCollapseTool,
} from './useFoldCreaseCollapseTool';

/**
 * A click changes what a Collapse sets, and it has no step until the engine
 * has answered for the creases set and built the op of the order shown:
 * meanwhile its next step is `coming`, and the panes keep the Collapse landed
 * before (`useFoldToolPreview`). A refusal, or an op that does not come back,
 * ends the wait. What it holds still is read only once its own step has
 * landed (`implementation-plans/fold-collapse-fold-angles.md`, D8), so the
 * pieces of one answer are never lit on the picture landed for another.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../analytics', () => ({ trackFoldRefused: vi.fn() }));
const monitoring = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('../../monitoring', () => ({ reportError: monitoring.reportError }));
/** The step on screen, and the paper the folded pane shows: the square folded like a book. */
const book = bookScene();
vi.mock('../session/useFoldSession', () => ({ useFoldStateQuery: () => book }));
/** One piece, the crease set: what a click set is checked against (`picksOn`). */
const index = {
  pieces: [
    {
      sheet: [
        [0.5, 0],
        [0.5, 1],
      ],
    },
  ],
  images: [],
  imagesOf: [[]],
  creasePattern: null,
  folded: null,
} as unknown as FoldCollapsePieceIndex;
vi.mock('./creaseCollapsePieces', () => ({
  collapsePieceIndex: () => index,
  collapsePieceAt: () => null,
}));

const pick: FoldCollapsePick = {
  a: [0.5, 0],
  b: [0.5, 1],
  to: 'mountain',
  was: 'valley',
  letter: 'valley',
};
/** The book's halves as the engine names the paper that moves as one: the left half held. */
const HELD: FoldCollapseHeld = {
  at: [0.25, 0.5],
  pieces: [[[0.25, 0.5]], [[0.75, 0.5]]],
  piece: 0,
  root: 0,
};
const OP: FoldCollapseOp = {
  kind: 'collapse',
  creases: [{ a: [0.5, 0], b: [0.5, 1], to: 'mountain' }],
  heldAt: [0.25, 0.5],
  orderJson: '{"faces":[],"orders":[]}',
};
const OPENED = {
  status: 'ok',
  import: 7,
  summary: {},
  paper: null,
  count: { orders: 1, exact: true },
  components: [],
  nodes: 0,
  held: HELD,
};
const REFUSED = { status: 'refused', refusal: { code: 'import_no_order' } };

/** What the engine answers: Collapse's open, and the op it builds, unless that throws. */
const engine = {
  collapseOpen: vi.fn((): unknown => OPENED),
  collapseOp: vi.fn((): unknown => ({ status: 'ok', op: OP })),
  releaseImports: vi.fn(() => 0),
};
const withState = vi.fn(
  async (_state: unknown, call: (engine: unknown, state: number) => unknown) => ({
    status: 'answered',
    value: await call(engine, 1),
  })
);
/** The session as the tool reads it, its preview `pending`. */
const surface = (pending: FoldPendingStep) =>
  ({
    cursor: { state: { generation: 1, id: 1 } },
    pending,
    withState,
  }) as unknown as FoldSessionSurface;
/** A preview of `op` landed: the session's, as the state view shows it. */
const landed = (op: FoldCollapseOp) =>
  ({
    status: 'landed',
    request: { op },
    parent: { generation: 1, id: 1 },
    state: { generation: 1, id: 2 },
  }) as unknown as FoldPendingStep;

let found: FoldCreaseCollapseTool | null = null;
function Probe({ session, tools }: { session: FoldSessionSurface; tools: FoldToolState }) {
  const collapse = useFoldCreaseCollapseTool(session, tools, book);
  useEffect(() => {
    found = collapse;
  });
  return null;
}

let root: Root;
let tools: FoldToolState;
const render = (pending: FoldPendingStep = FOLD_IDLE) => {
  act(() => root.render(<Probe session={surface(pending)} tools={tools} />));
  return found!;
};
/** The moment Collapse waits after a click, and the engine's answers after it. */
const answered = () => act(() => vi.advanceTimersByTimeAsync(CREASE_COLLAPSE_DELAY_MS));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  engine.collapseOpen.mockImplementation(() => OPENED);
  engine.collapseOp.mockImplementation(() => ({ status: 'ok', op: OP }));
  found = null;
  const store = createFoldTools();
  store.selectTool('collapse');
  store.setCollapsePicks([pick]);
  tools = store.store.getState();
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe('Collapse while its next step is on its way', () => {
  it('is coming from a click until its answer and the op of the order shown are in', async () => {
    const asked = render();
    expect(asked.coming).toBe(true);
    expect(asked.step).toBeNull();
    expect(asked.view.status).toBe('working');
    await answered();
    const built = render();
    expect(engine.collapseOp).toHaveBeenCalledTimes(1);
    expect(built.step?.op).toEqual(OP);
    expect(built.coming).toBe(false);
    expect(built.view.status).toBe('landed');
    expect(built.resolution).toMatchObject({ waiting: false, failed: false });
  });

  it('is coming no more once refused, nor once its op does not come back, which it says failed', async () => {
    engine.collapseOpen.mockImplementation(() => REFUSED);
    render();
    await answered();
    const refused = render();
    expect(refused.coming).toBe(false);
    expect(refused.view.status).toBe('refused');

    engine.collapseOpen.mockImplementation(() => OPENED);
    engine.collapseOp.mockImplementation(() => {
      throw new Error('no op');
    });
    act(() => {
      tools = { ...tools, collapsePicks: [{ ...pick, to: 'valley' }] };
    });
    expect(render().coming).toBe(true);
    await answered();
    const failed = render();
    expect(failed.step).toBeNull();
    expect(failed.coming).toBe(false);
    expect(failed.view.status).toBe('failed');
    // Nor is its order waited on: a commit queued meanwhile does not wait for it for ever.
    expect(failed.resolution).toMatchObject({ waiting: false, failed: true });
    expect(monitoring.reportError).toHaveBeenCalledWith(expect.any(Error), {
      surface: 'fold:collapse-op',
    });
  });

  it('reads what it holds still only on the picture its own step landed', async () => {
    render();
    await answered();
    expect(render().step?.op).toEqual(OP);
    // Nothing previewed yet, or the Collapse landed before still on show: nothing read on it.
    expect(render(FOLD_IDLE).held).toBeNull();
    expect(render(landed({ ...OP, heldAt: [0.75, 0.5] })).held).toBeNull();
    // Its own landing: the book's halves, face by face, the left one held.
    const shown = render(landed(OP)).held;
    expect(shown).toMatchObject({ faces: [[0], [1]], held: 0, heldFace: 0 });
  });
});

describe('the layer orders a Collapse lists', () => {
  const answers = async (over: Record<string, unknown>) => {
    engine.collapseOpen.mockImplementation(() => ({ ...OPENED, ...over }));
    render();
    await answered();
    return render();
  };

  it('asks for the orders that keep the layers of the paper that did not move', async () => {
    await answers({});
    // Its last argument, after the state, what it names, no limits and nothing held.
    expect(engine.collapseOpen).toHaveBeenCalledExactlyOnceWith(
      1,
      expect.objectContaining({ creases: [expect.objectContaining({ to: 'mountain' })] }),
      undefined,
      null,
      true
    );
  });

  it.each<[string, Record<string, unknown>, boolean, boolean]>([
    ['one order, the only one', {}, false, false],
    ['one order that keeps them, and others that do not', { others: true }, false, true],
    ['several', { count: { orders: 4, exact: true }, components: [{ orders: 4 }] }, true, true],
    ['one, of a search cut short', { count: { orders: 1, exact: false } }, true, true],
    ['its one order in 3D', { spatial: { order: 'kept', others: true } }, false, false],
  ])(
    'with %s, asks before it adds the step only among several, and says when there is another to choose',
    async (_listed, opened, asks, another) => {
      const shown = await answers(opened);
      expect(shown.view.status).toBe('landed');
      expect(shown.resolution?.required).toBe(asks);
      expect(shown.orderShown !== null).toBe(another);
      if (another) expect(shown.orderShown?.import).toBe(7);
    }
  );
});
