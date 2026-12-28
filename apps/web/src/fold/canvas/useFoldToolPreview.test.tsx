import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tracked = vi.hoisted(() => ({ offered: vi.fn(), refused: vi.fn() }));
vi.mock('../../analytics', () => ({
  trackFoldChoiceOffered: tracked.offered,
  trackFoldRefused: tracked.refused,
}));

import i18n from '../../i18n';
import type { FoldAnalysis, FoldCrossSection, FoldFlap } from '../engine/foldEngineWire';
import { foldToolWindow } from '../tools/foldToolWindow';
import { foldTuckWindowView, foldWindowPreview } from './foldCanvasModel';
import { foldShownPreview, foldWindowShown } from './foldHeldPreview';
import type { FoldPendingAnalysis } from '../session/foldSessionState';
import type { FoldSessionSurface } from '../session/useFoldSession';
import { createFoldTools, FOLD_TOOL_INITIAL, type FoldToolState } from '../tools/foldToolState';
import { bookScene, flatSquareLandmarks, flatSquareScene } from './foldCanvas.fixtures';
import { foldPickIndex, type FoldPick } from './foldPicking';
import type { FoldStateView } from './useFoldStateView';
import { useFoldToolPreview, type FoldToolPreview } from './useFoldToolPreview';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PARENT = { generation: 1, id: 7 };
const FLAPS: FoldFlap[] = [
  { faces: [0], witness: [0.5, 0.75] },
  { faces: [1], witness: [0.5, 0.9] },
];
const SECTION = {
  line: { n: [0, 1], d: 0.5 },
  side: 'positive',
  from: { x: 0, y: 0.5 },
  to: { x: 1, y: 0.5 },
  intervals: [{ start: 0, end: 1, faces: [0, 1], rows: [0, 1] }],
  rows: [
    { faces: [0], spans: [[0, 1]], flap: 0 },
    { faces: [1], spans: [[0, 1]], flap: 1 },
  ],
  order: { kind: 'layered', unordered: [] },
  flaps: FLAPS,
  layers: 2,
  joins: [],
} as unknown as FoldCrossSection;

const analysisOf = (side: 'positive' | 'negative'): FoldAnalysis =>
  ({
    line: { n: [0, 1], d: 0.5 },
    side,
    snap: { kind: 'none' },
    direction: 'valley',
    flaps: FLAPS,
    picked: [0, 1],
    added: [],
    moving: [0, 1],
  }) as unknown as FoldAnalysis;

/** The compound question, of a tip whose flaps cannot open: what the reverse fold's tests ask. */
const tipCannotOpen = async (): Promise<unknown> => ({
  status: 'refused',
  refusal: { code: 'reverse_no_opening', faces: [0], cause: 'no_spine' },
  fixes: [],
});

const engine = {
  axiomCandidates: vi.fn(async () => ({
    status: 'ok',
    candidates: [
      { root: 0, line: { n: [1, 0], d: 0.5 }, side: null },
      { root: 1, line: { n: [0, 1], d: 0.5 }, side: null },
    ],
  })),
  crossSection: vi.fn(async () => ({ status: 'ok', section: SECTION })),
  // A 3D state's plane's section (`foldEnginePlaneCalls`): the flat call refuses a 3D state.
  planeCrossSection: vi.fn(async () => ({
    status: 'ok',
    section: SECTION,
    spatial: { plane: 0, flipped: false },
  })),
  action: vi.fn(async (): Promise<unknown> => ({ status: 'refused' })),
  stepAction: vi.fn(async (): Promise<unknown> => ({ status: 'ok', action: null })),
  scene: vi.fn(async () => TURNED),
  stepSummary: vi.fn(async () => ({ status: 'ok', summary: null })),
  compoundAnalysis: vi.fn(tipCannotOpen),
  orderSelection: vi.fn(async () => ({
    status: 'ok',
    count: { orders: 1, exact: true },
    index: 0,
    completion: null,
  })),
  // A crimp's and a tuck's own calls, which list the orders they leave.
  crimp: vi.fn(async (): Promise<unknown> => ({
    status: 'ok',
    outcome: 'landed',
    state: 40,
    stored: {},
  })),
  tuck: vi.fn(async (): Promise<unknown> => ({
    status: 'ok',
    outcome: 'landed',
    state: 41,
    stored: {},
  })),
  release: vi.fn(async () => 1),
  // The Fold angle row's reach (`foldReachQuery`): nothing in the way by default.
  reach: vi.fn(async (): Promise<unknown> => ({
    status: 'ok',
    valley: { status: 'refused' },
    mountain: { status: 'refused' },
  })),
};

let analysis: FoldPendingAnalysis = { status: 'idle' };
/** The session's pending step: idle unless a test lands one. */
let pending: unknown = { status: 'idle' };
/** What a query of a landed state answers: the turned scene a rotation's tests hand it. */
const TURNED = { view_transform: [0, -1, 1, 1, 0, 0], subfaces: [], creases: [] } as unknown;
const analyse = vi.fn(async () => undefined);
const verbs = {
  analyse,
  preview: vi.fn(async () => undefined),
  cancel: vi.fn(),
  withState: vi.fn(async () => ({ status: 'unavailable' })),
  withCursor: vi.fn(async (call: (e: unknown, at: unknown) => Promise<unknown>) => ({
    status: 'answered',
    value: await call(engine, PARENT),
  })),
  // A pure query, asked of the engine for the state it names (as `withCursor` names it here); nothing is held between asks.
  query: vi.fn(async (state: unknown, call: (e: unknown, at: unknown) => Promise<unknown>) => ({
    status: 'answered',
    value: await call(engine, state),
  })),
  peek: vi.fn(() => null),
  resolveOrders: vi.fn(async (...asked: unknown[]) => ({
    status: 'answered',
    value: await (engine.orderSelection as (...args: unknown[]) => Promise<unknown>)(
      PARENT,
      ...asked.filter((arg, k) => k < 3 || arg !== undefined)
    ),
  })),
  // A plain fold's placements are a search with a ticket, stopped when no longer wanted.
  cancelSearch: vi.fn(),
  // The roots alone: no layers come with them here, so the line's section is asked for.
  axiomRoots: vi.fn(async (line: unknown) => ({
    status: 'answered',
    value: await (engine.axiomCandidates as (...args: unknown[]) => Promise<unknown>)(PARENT, line),
  })),
};
/** The session as the hook reads it: stable verbs, a snapshot that is new each render. */
const session = (): FoldSessionSurface =>
  ({
    ...verbs,
    cursor: { state: PARENT },
    cursorId: 'fstep-1',
    analysis,
    pending,
  }) as unknown as FoldSessionSurface;

const view = {
  index: foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []),
} as unknown as FoldStateView;

let seen: FoldToolPreview | null = null;
/** Every preview a render put on screen, oldest first. */
let commits: FoldToolPreview[] = [];
/** Captured in an effect, which `act` flushes. */
function Probe({ tools, shownView = view }: { tools: FoldToolState; shownView?: FoldStateView }) {
  const preview = useFoldToolPreview(session(), shownView, tools);
  useEffect(() => {
    seen = preview;
    commits.push(preview);
  });
  return null;
}

let root: Root | null = null;
beforeEach(() => {
  root = createRoot(document.createElement('div'));
  analysis = { status: 'idle' };
  pending = { status: 'idle' };
  seen = null;
  commits = [];
  vi.clearAllMocks();
  engine.orderSelection.mockImplementation(async () => ({
    status: 'ok',
    count: { orders: 1, exact: true },
    index: 0,
    completion: null,
  }));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

const render = async (tools: FoldToolState, shownView?: FoldStateView) => {
  await act(async () => root?.render(<Probe tools={tools} shownView={shownView} />));
  // The engine's answers, and the renders they make.
  for (let k = 0; k < 3; k += 1) await act(async () => {});
};

const free = (x: number, y: number): FoldPick => ({
  kind: 'free',
  pane: 'folded',
  scene: { x, y },
  sheet: [x, y],
});
const FREE_LINE: FoldToolState = {
  ...FOLD_TOOL_INITIAL,
  lineMode: 'free',
  picks: [free(0, 0.5), free(1, 0.5)],
};

/** The analysis slot answering the step the hook last asked about. */
function answer(status: 'working' | 'analysed', side: 'positive' | 'negative' = 'positive'): void {
  const op = (analyse.mock.calls.at(-1) as unknown as [never] | undefined)?.[0];
  if (!op) throw new Error('nothing asked');
  analysis =
    status === 'working'
      ? { status, op, parent: PARENT }
      : { status, op, parent: PARENT, analysis: analysisOf(side) };
}

/** The session's answer for the step the hook last asked to preview: landed, as the state `id`, or refused as too close to a point. */
function settle(outcome: 'landed' | 'refused', id = 9): void {
  const step = seen?.step;
  if (!step) throw new Error('no step');
  const request = step.choices ? { op: step.op, choices: step.choices } : { op: step.op };
  pending =
    outcome === 'landed'
      ? {
          status: 'landed',
          request,
          parent: PARENT,
          state: { generation: 1, id },
          summary: { step: 20 },
        }
      : {
          status: 'refused',
          request,
          parent: PARENT,
          refused: { refusal: { code: 'near_miss' }, fixes: [] },
        };
}

/** A 3D state's scene, as the engine answers it: a book fold's, with planes. */
const PLACED = {
  ...bookScene(),
  spatial: { render: { edge_fold_degrees: [] }, edge_ids: [] },
} as unknown;

/** The next layer orders the engine is asked for, answered when the test says. */
function deferredOrders(): () => void {
  let answerIt: () => void = () => {};
  engine.orderSelection.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answerIt = () =>
          resolve({
            status: 'ok',
            count: { orders: 1, exact: true },
            index: 0,
            completion: null,
          });
      })
  );
  return () => answerIt();
}

const point = (x: number, y: number): FoldPick => ({
  kind: 'point',
  provenance: 'vertex',
  sheet: [x, y],
  mark: null,
  scene: { x, y },
});

describe('the axiom’s roots', () => {
  it('are asked once per set of picks, and their choice counted once', async () => {
    let tools: FoldToolState = {
      ...FOLD_TOOL_INITIAL,
      lineMode: 'axiom-2',
      picks: [point(0, 0), point(1, 1)],
    };
    await render(tools);
    expect(engine.axiomCandidates).toHaveBeenCalledTimes(1);
    expect(tracked.offered).toHaveBeenCalledTimes(1);
    expect(tracked.offered).toHaveBeenCalledWith('axiom_root', 2);
    expect(seen?.candidates).toHaveLength(2);

    // Shift+→, a flap hovered and let go, Swap, the fold's kind: the same picks.
    for (const next of [
      { root: 1 },
      { hoveredFlap: 0 },
      { hoveredFlap: null },
      { swapped: true },
      { tool: 'mountain' as const },
    ]) {
      tools = { ...tools, ...next };
      await render(tools);
    }
    expect(engine.axiomCandidates).toHaveBeenCalledTimes(1);
    expect(tracked.offered).toHaveBeenCalledTimes(1);
    expect(seen?.candidates).toHaveLength(2);

    // Another pair of points is another line: asked, and offered, again.
    tools = { ...tools, picks: [point(1, 0), point(0, 1)] };
    await render(tools);
    expect(engine.axiomCandidates).toHaveBeenCalledTimes(2);
    expect(tracked.offered).toHaveBeenCalledTimes(2);
  });
});

describe('on a 3D state', () => {
  // Every pick on a 3D state says where it was made; the first names the fold's plane and the side seen (D4).
  const placed = { plane: 1, on: [0.7, 0.3] as [number, number], seen: 'back' as const };

  it('asks an axiom’s roots of the plane of the first pick', async () => {
    await render({
      ...FOLD_TOOL_INITIAL,
      lineMode: 'axiom-2',
      picks: [
        { ...point(0, 0), placed },
        { ...point(1, 1), placed },
      ],
    });
    expect(verbs.axiomRoots).toHaveBeenCalledWith(expect.anything(), null, placed.on);
    expect(seen?.candidates).toHaveLength(2);
  });

  it('reads the layers of an analysed reverse from its working plane and viewed side', async () => {
    // A replacement line gets its section from the analysis. Its plane can
    // be named by a different face than the one under the original picks.
    const reverse = (seen: 'front' | 'back'): FoldToolState => ({
      ...FREE_LINE,
      tool: 'inside-reverse',
      picks: FREE_LINE.picks.map((p) => ({ ...p, placed })),
      override: {
        op: {
          kind: 'inside-reverse',
          line: {
            via: 'free',
            through: [
              [0, 0.5],
              [1, 0.5],
            ],
          },
          moving: [0.5, 0.75],
          seed: { scope: 'all' },
          plane: { on: [0.2, 0.75], seen },
        },
      },
    });
    for (const side of ['front', 'back'] as const) {
      const tools = reverse(side);
      await render(tools);
      answer('analysed');
      await render(tools);
      expect(engine.planeCrossSection).toHaveBeenLastCalledWith(
        PARENT,
        [0.2, 0.75],
        { n: [0, 1], d: 0.5 },
        'positive',
        side
      );
      expect(seen?.section).toBe(SECTION);
    }
    expect(engine.crossSection).not.toHaveBeenCalled();
  });

  it('reads the layers at the line on the plane of the first pick, from the side it saw', async () => {
    await render({
      ...FREE_LINE,
      picks: [
        { ...free(0, 0.5), placed },
        { ...free(1, 0.5), placed },
      ],
    });
    expect(engine.planeCrossSection).toHaveBeenCalledWith(
      expect.anything(),
      placed.on,
      { n: [0, 1], d: 0.5 },
      expect.anything(),
      'back'
    );
    expect(engine.crossSection).not.toHaveBeenCalled();
    expect(seen?.section).toBe(SECTION);
  });

  describe('a fold that leaves the model flat off the table (D5)', () => {
    // The half on the table folded up flat onto a standing half: the crease set to 180°, read on that half.
    const onto = {
      kind: 'valley' as const,
      line: { via: 'crease' as const, at: [0.5, 0.5] as [number, number] },
      moving: [0.25, 0.5] as [number, number],
      seed: { scope: 'all' as const },
      landing: { kind: 'outer' as const },
      angle: 180,
      on: [0.25, 0.5] as [number, number],
    };
    const tools: FoldToolState = {
      ...FREE_LINE,
      picks: [
        { ...free(0, 0.5), placed },
        { ...free(1, 0.5), placed },
      ],
      override: { op: onto },
    };
    const NEEDS_UP = {
      status: 'refused',
      refusal: { code: 'needs_up' },
      fixes: [],
      faces: [],
      vertices: [],
    };
    const ONE_ORDER = {
      status: 'ok',
      count: { orders: 1, exact: true },
      index: 0,
      completion: null,
    };
    const asked = () =>
      engine.orderSelection.mock.calls.map((call) => (call as unknown[])[1] as { up?: string });

    it('is asked once more with up set to the side the first pick saw, and previews and commits that', async () => {
      engine.orderSelection.mockImplementation((async (_parent: unknown, op: { up?: string }) =>
        op.up === undefined ? NEEDS_UP : ONE_ORDER) as never);
      await render(tools);
      expect(asked().map((op) => op.up)).toEqual([undefined, 'back']);
      expect(seen?.step?.op).toEqual({ ...onto, up: 'back' });
      expect(seen?.refused).toBeNull();
      // The refusal it answered is never shown, nor counted.
      expect(tracked.refused).not.toHaveBeenCalled();
    });

    it('shows the retry’s own refusal, and asks no third time', async () => {
      engine.orderSelection.mockImplementation((async () => NEEDS_UP) as never);
      await render(tools);
      expect(asked().map((op) => op.up)).toEqual([undefined, 'back']);
      expect(seen?.refused?.refusal.code).toBe('needs_up');
      expect(tracked.refused).toHaveBeenCalledExactlyOnceWith('needs_up');
    });

    it('asks a fold on flat paper, which never needs up, once as it is', async () => {
      await render({
        ...tools,
        picks: [free(0, 0.5), free(1, 0.5)],
        override: { op: { ...onto, on: undefined } },
      });
      expect(asked()).toHaveLength(1);
      expect(seen?.step?.op.kind === 'valley' && seen.step.op.up).toBeFalsy();
    });
  });
});

describe('the layers at the line', () => {
  it('stay on show while a new seed of the same line is analysed', async () => {
    await render(FREE_LINE);
    answer('analysed');
    await render(FREE_LINE);
    expect(seen?.section).toBe(SECTION);

    // A flap left out: the same line and side, another step to analyse.
    const oneFlap: FoldToolState = { ...FREE_LINE, seed: { scope: 'flaps', flaps: [FLAPS[1]!] } };
    await render(oneFlap);
    expect(seen?.analysis).toBeNull();
    expect(seen?.section).toBe(SECTION);
    answer('working');
    await render(oneFlap);
    expect(seen?.section).toBe(SECTION);
    answer('analysed');
    await render(oneFlap);
    expect(seen?.section).toBe(SECTION);
    // The same line and side: nothing asked twice.
    expect(engine.crossSection).toHaveBeenCalledTimes(1);
  });

  it('stay on show for a reverse fold’s tip the engine refused, so its flaps can be narrowed there', async () => {
    const reverse: FoldToolState = { ...FREE_LINE, tool: 'inside-reverse' };
    await render(reverse);
    expect(engine.compoundAnalysis).toHaveBeenCalledTimes(1);
    expect(seen?.refused?.refusal.code).toBe('reverse_no_opening');
    // Refused, the tip is still a step: analysed like any other, its layers shown.
    expect(analyse).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'inside-reverse' }),
      undefined
    );
    answer('analysed');
    await render(reverse);
    expect(seen?.section).toBe(SECTION);
    expect(seen?.refused?.refusal.code).toBe('reverse_no_opening');
  });

  it('stay on show for a reverse fold that lands no way at its opening, analysed for its layers but never previewed', async () => {
    // The tip is described, but the fold lands no order: the order resolution refuses it, so there is no step.
    engine.compoundAnalysis.mockImplementation(async () => ({
      status: 'ok',
      family: 'reverse',
      analysis: { line: { n: [0, 1], d: 0.5 }, side: 'positive', snap: {}, tip: [0, 1], flaps: [] },
      kinds: ['inside'],
      opening: false,
      orders: [],
    }));
    engine.orderSelection.mockImplementation(
      async () =>
        ({
          status: 'refused',
          refusal: { code: 'reverse_kind_infeasible', kind: 'inside', faces: [0] },
          fixes: [],
        }) as never
    );
    try {
      const reverse: FoldToolState = { ...FREE_LINE, tool: 'inside-reverse' };
      await render(reverse);
      expect(seen?.step).toBeNull();
      expect(seen?.refused?.refusal.code).toBe('reverse_kind_infeasible');
      // Its base step is asked what it moves, for the layers alone: nothing previewed, nothing landed.
      expect(analyse).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: 'inside-reverse' }),
        undefined
      );
      expect(verbs.preview).not.toHaveBeenCalled();
      answer('analysed');
      await render(reverse);
      expect(seen?.section).toBe(SECTION);
      expect(seen?.landed).toBeNull();
      expect(seen?.refused?.refusal.code).toBe('reverse_kind_infeasible');
      // So the window keeps its Layers, and every flap can be picked there again.
      const shown = seen && foldWindowPreview(reverse, foldShownPreview(seen));
      const reverseView = {
        kind: 'inside' as const,
        kinds: ['inside' as const],
        known: true,
        ways: 0,
        way: 0,
        orders: 0,
        order: 0,
      };
      const model = foldToolWindow(
        i18n.t.bind(i18n),
        {
          tool: 'inside-reverse',
          lineMode: 'free',
          picks: 2,
          readOnly: null,
          preview: shown ?? null,
          reverse: reverseView,
        },
        {
          selectTool: vi.fn(),
          selectLineMode: vi.fn(),
          includeFlaps: vi.fn(),
          foldOtherWay: vi.fn(),
          pickFlap: vi.fn(),
          useLine: vi.fn(),
          swapSide: vi.fn(),
          toggleFlap: vi.fn(),
          cancel: vi.fn(),
          commit: vi.fn(),
        },
        { coarse: false, alt: 'Alt' }
      );
      expect(model?.layers?.chips.map((chip) => chip.flap)).toEqual([0, 1]);
    } finally {
      engine.compoundAnalysis.mockImplementation(tipCannotOpen);
    }
  });

  it('take a reverse fold along a fix’s line in place of the picks’, asked about and folded along it', async () => {
    const fixed = {
      kind: 'inside-reverse' as const,
      line: {
        via: 'free' as const,
        through: [
          [0.25, 0.5],
          [0.75, 0.5],
        ] as [[number, number], [number, number]],
      },
      moving: [0.5, 0.75] as [number, number],
      seed: { scope: 'all' as const },
    };
    const reverse: FoldToolState = {
      ...FOLD_TOOL_INITIAL,
      tool: 'inside-reverse',
      lineMode: 'axiom-2',
      picks: [point(0, 0), point(0, 1)],
      override: { op: fixed },
    };
    await render(reverse);
    // Asked about along the fix's line, not the axiom's.
    expect(engine.compoundAnalysis).toHaveBeenLastCalledWith(
      PARENT,
      expect.objectContaining({ line: fixed.line }),
      undefined
    );
    // Folded along it, with no root: a free line has none.
    expect(seen?.step?.op).toMatchObject({ kind: 'inside-reverse', line: fixed.line });
    expect(seen?.step?.choices?.root).toBeUndefined();
  });

  it('let the other side’s section go until it is asked for', async () => {
    await render(FREE_LINE);
    answer('analysed');
    await render(FREE_LINE);
    expect(seen?.section).toBe(SECTION);

    // The other side's section, asked as soon as the side is swapped, and not yet in.
    const other = deferredSection();
    const swapped: FoldToolState = { ...FREE_LINE, swapped: true };
    await render(swapped);
    expect(engine.crossSection).toHaveBeenLastCalledWith(PARENT, expect.anything(), 'positive');
    expect(seen?.section).toBeNull();
    other.resolve({ ...SECTION, side: 'positive' });
    await render(swapped);
    expect(seen?.section).toMatchObject({ side: 'positive' });
  });
});

/** The next cross-section the engine is asked for, answered when the test says. */
function deferredSection(): { resolve: (section: FoldCrossSection | null) => void } {
  let settleIt: (section: FoldCrossSection | null) => void = () => {};
  engine.crossSection.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        settleIt = (section) =>
          resolve(
            (section
              ? { status: 'ok', section }
              : {
                  status: 'refused',
                  refusal: { code: 'near_miss' },
                  fixes: [],
                  faces: [],
                  vertices: [],
                }) as never
          );
      })
  );
  return { resolve: (section) => settleIt(section) };
}

describe('the top flap a fold takes by default (owner request, 2026-10-13)', () => {
  /** The ops the session was asked to preview, in order. */
  const previewed = () =>
    (verbs.preview.mock.calls as unknown as [Record<string, unknown>][]).map(([op]) => op);

  it('builds no step until the section at the line says which flap is on top, then folds that flap alone', async () => {
    const asked = deferredSection();
    await render(FREE_LINE);
    // The section is asked from the line and side the picks locate, before any step.
    expect(engine.crossSection).toHaveBeenCalledTimes(1);
    expect(engine.crossSection).toHaveBeenLastCalledWith(
      PARENT,
      expect.objectContaining({
        n: [expect.closeTo(0), expect.closeTo(1)],
        d: expect.closeTo(0.5),
      }),
      'negative'
    );
    expect(seen?.seed).toBeNull();
    expect(seen?.step).toBeNull();
    expect(verbs.preview).not.toHaveBeenCalled();
    expect(analyse).not.toHaveBeenCalled();

    asked.resolve(SECTION);
    await render(FREE_LINE);
    // The top row's flap, Flap 1: what the step folds, what is previewed and analysed.
    expect(seen?.seed).toEqual({ scope: 'flaps', flaps: [FLAPS[0]] });
    expect(seen?.step?.op).toMatchObject({
      kind: 'valley',
      seed: { scope: 'flaps', at: [FLAPS[0]!.witness] },
    });
    expect(seen?.step?.op).not.toHaveProperty('moving');
    expect(previewed()).toEqual([seen?.step?.op]);
    expect(analyse).toHaveBeenLastCalledWith(seen?.step?.op, undefined);
    // Shown from the line's own ask, whatever the analysis brings: never asked again.
    expect(seen?.section).toBe(SECTION);
    answer('analysed');
    await render(FREE_LINE);
    expect(engine.crossSection).toHaveBeenCalledTimes(1);
  });

  it('takes the same top flap for a mountain, the top as the front shows it, and for a precrease and a tuck', async () => {
    await render({ ...FREE_LINE, tool: 'mountain' });
    expect(seen?.step?.op).toMatchObject({
      kind: 'mountain',
      seed: { scope: 'flaps', at: [FLAPS[0]!.witness] },
    });
    await render({ ...FREE_LINE, tool: 'precrease' });
    expect(seen?.step?.op).toMatchObject({
      kind: 'precrease',
      seed: { scope: 'flaps', at: [FLAPS[0]!.witness] },
    });
  });

  it('folds every layer when the moving side is that one flap, as a fold always has', async () => {
    const one = { ...SECTION, flaps: [FLAPS[0]!], rows: [SECTION.rows[0]!] } as FoldCrossSection;
    engine.crossSection.mockImplementationOnce(async () => ({ status: 'ok', section: one }));
    await render(FREE_LINE);
    expect(seen?.seed).toEqual({ scope: 'all' });
    expect(seen?.step?.op).toMatchObject({
      kind: 'valley',
      seed: { scope: 'all' },
      moving: expect.any(Array),
    });
  });

  it('folds every layer when the engine refuses the section, so the fold is refused and worded as before', async () => {
    engine.crossSection.mockImplementationOnce(
      async () =>
        ({
          status: 'refused',
          refusal: { code: 'near_miss' },
          fixes: [],
          faces: [],
          vertices: [],
        }) as never
    );
    await render(FREE_LINE);
    expect(seen?.section).toBeNull();
    expect(seen?.step?.op).toMatchObject({ seed: { scope: 'all' } });
  });

  it('keeps the folder’s own seed, and reads a widened one off the section asked once', async () => {
    await render({ ...FREE_LINE, seed: { scope: 'all' } });
    expect(seen?.step?.op).toMatchObject({ seed: { scope: 'all' } });
    await render({ ...FREE_LINE, seed: { scope: 'flaps', flaps: [FLAPS[1]!] } });
    expect(seen?.step?.op).toMatchObject({ seed: { scope: 'flaps', at: [FLAPS[1]!.witness] } });
    expect(engine.crossSection).toHaveBeenCalledTimes(1);
  });

  it('asks the section first for a reverse fold drawn as a free line: it takes every layer on the stretch drawn', async () => {
    // The line runs on past the stretch drawn, from (0, 0.5) to (0.5, 0.5), over a second flap.
    const beyond = {
      ...SECTION,
      rows: [SECTION.rows[0]!, { faces: [1], spans: [[0.6, 1]], flap: 1 }],
    } as FoldCrossSection;
    engine.crossSection.mockImplementationOnce(async () => ({ status: 'ok', section: beyond }));
    await render({ ...FREE_LINE, tool: 'inside-reverse', picks: [free(0, 0.5), free(0.5, 0.5)] });
    expect(engine.crossSection).toHaveBeenCalledTimes(1);
    expect(seen?.seed).toEqual({ scope: 'flaps', flaps: [FLAPS[0]] });
    expect(engine.compoundAnalysis).toHaveBeenLastCalledWith(
      PARENT,
      expect.objectContaining({
        kind: 'inside-reverse',
        seed: { scope: 'flaps', at: [FLAPS[0]!.witness] },
      }),
      undefined
    );
  });

  it('takes every layer for a reverse fold whose stretch drawn crosses every flap', async () => {
    await render({ ...FREE_LINE, tool: 'inside-reverse' });
    expect(seen?.seed).toEqual({ scope: 'all' });
    expect(engine.compoundAnalysis).toHaveBeenLastCalledWith(
      PARENT,
      expect.objectContaining({ kind: 'inside-reverse', seed: { scope: 'all' } }),
      undefined
    );
  });
});

describe('the crimp and the tuck', () => {
  afterEach(() => {
    engine.compoundAnalysis.mockImplementation(tipCannotOpen);
  });

  const ORDER = (k: number) => ({
    faces: [[0.1 * k, 0.1] as [number, number]],
    orders: [[0, 1, 1] as [number, number, 1]],
  });
  const target = (face: number, feasible: boolean | null) => ({
    face,
    at: [face / 10, 0.2] as [number, number],
    feasible,
  });
  /** A tuck's listing; `turnedOver`, as the engine answers a valley tuck on a view turned over: in the model frame. */
  const tuckListing =
    (targets: ReturnType<typeof target>[], turnedOver = false) =>
    async (): Promise<unknown> => ({
      status: 'ok',
      family: 'tuck',
      analysis: {
        line: { n: [0, 1], d: 0.5 },
        side: 'positive',
        snap: { clusters: 0, angle: 0, max_shift: 0 },
        direction: turnedOver ? 'mountain' : 'valley',
        placement: turnedOver ? 'over' : 'under',
        moving: [0],
        targets,
      },
    });
  const TUCK: FoldToolState = { ...FREE_LINE, tool: 'tuck' };

  it('builds a crimp once its tip, its kinds and its orders are in, the first order taken and the choice counted', async () => {
    engine.compoundAnalysis.mockImplementation(async () => ({
      status: 'ok',
      family: 'crimp',
      analysis: {
        tip: {
          line: { n: [0, 1], d: 0.5 },
          side: 'positive',
          snap: {},
          tip: [0, 1],
          flaps: [{ index: 0, flap: FLAPS[0], openings: [], truncated: false }],
        },
        second: { n: [0, 1], d: 0.8 },
        second_side: 'positive',
        second_snap: {},
        beyond: [0, 1],
      },
      kinds: ['inside', 'outside'],
    }));
    engine.orderSelection.mockImplementation(
      async () =>
        ({
          status: 'ok',
          count: { orders: 2, exact: true },
          index: 0,
          completion: ORDER(1),
        }) as never
    );
    engine.crimp.mockImplementationOnce(async () => ({
      status: 'ok',
      outcome: 'choose_order',
      orders: 2,
      exact: true,
      candidates: [
        { state: 50, stored: { completion: ORDER(1) } },
        { state: 51, stored: { completion: ORDER(2) } },
      ],
    }));
    const crimp: FoldToolState = {
      ...FREE_LINE,
      tool: 'crimp',
      picks: [...FREE_LINE.picks, free(0, 0.8), free(1, 0.8)],
    };
    await render(crimp);
    // Its orders asked of its own call with the kind taken, every state that call landed let go.
    expect(engine.crimp).toHaveBeenCalledWith(
      PARENT,
      expect.objectContaining({ kind: 'crimp', crimp: 'inside' }),
      undefined
    );
    expect(engine.release).toHaveBeenCalledWith([50, 51]);
    expect(seen?.crimp).toMatchObject({
      kind: 'inside',
      kinds: ['inside', 'outside'],
      orders: [ORDER(1), ORDER(2)],
    });
    expect(seen?.step?.op).toMatchObject({
      kind: 'crimp',
      crimp: 'inside',
      second: { via: 'free' },
    });
    expect(seen?.step?.choices).toEqual({ completion: ORDER(1) });
    expect(tracked.offered).toHaveBeenCalledWith('order', 2);
    // Both lines across the paper, for the folded pane.
    expect(seen?.crimp?.lines.second).not.toBeNull();

    // The outside kind chosen: its orders asked again, and the step folds it.
    engine.orderSelection.mockImplementation(async () => ({
      status: 'ok',
      count: { orders: 1, exact: true },
      index: 0,
      completion: null,
    }));
    const outside = { ...crimp, compound: { ...crimp.compound, reverseKind: 'outside' as const } };
    await render(outside);
    expect(engine.crimp).toHaveBeenLastCalledWith(
      PARENT,
      expect.objectContaining({ crimp: 'outside' }),
      undefined
    );
    expect(seen?.step?.op).toMatchObject({ crimp: 'outside' });
    expect(seen?.step?.choices).toBeUndefined();
  });

  it('builds a tuck against the first layer listed as taking it, and steps to another by its face', async () => {
    engine.compoundAnalysis.mockImplementation(
      tuckListing([target(2, false), target(3, true), target(4, null)])
    );
    await render(TUCK);
    expect(engine.compoundAnalysis).toHaveBeenCalledWith(
      PARENT,
      expect.objectContaining({ kind: 'tuck' }),
      undefined
    );
    // Only the layers that take it, never the one that does not.
    expect(seen?.tuck?.targets.map((each) => each.face)).toEqual([3, 4]);
    expect(tracked.offered).toHaveBeenCalledWith('tuck_target', 2);
    expect(engine.tuck).toHaveBeenCalledWith(
      PARENT,
      expect.objectContaining({ target: [0.3, 0.2] }),
      undefined
    );
    expect(engine.release).toHaveBeenCalledWith([41]);
    expect(seen?.step?.op).toMatchObject({ kind: 'tuck', direction: 'valley', target: [0.3, 0.2] });
    expect(seen?.refused).toBeNull();

    await render({ ...TUCK, compound: { ...TUCK.compound, tuckTarget: 4 } });
    expect(seen?.tuck?.target?.face).toBe(4);
    expect(seen?.step?.op).toMatchObject({ target: [0.4, 0.2] });
  });

  it('refuses a tuck no layer takes, with no step, its layers asked of the plain fold along its line', async () => {
    engine.compoundAnalysis.mockImplementation(tuckListing([target(2, false)]));
    await render(TUCK);
    expect(seen?.step).toBeNull();
    expect(seen?.refused?.refusal).toEqual({
      code: 'tuck_infeasible',
      target: null,
      placement: 'under',
      faces: [],
    });
    // No flap is offered before the layers are in.
    expect(seen?.refused?.fixes).toEqual([]);
    expect(engine.tuck).not.toHaveBeenCalled();
    expect(verbs.preview).not.toHaveBeenCalled();
    // The picker's layers: the plain valley fold along the same line, side and seed, asked for its analysis alone.
    expect(analyse).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'valley', line: expect.anything() }),
      undefined
    );
    answer('analysed');
    await render(TUCK);
    expect(seen?.section).toBe(SECTION);
    expect(seen?.analysis).not.toBeNull();
    expect(seen?.refused?.refusal.code).toBe('tuck_infeasible');
    // Its layers in, the plain fold's two flaps are offered one at a time, as the engine offers them when nothing stays.
    expect(seen?.refused?.fixes).toEqual([{ fix: 'pick_flap', flaps: FLAPS }]);
  });

  it('words a valley tuck on a view turned over as going under, though the engine places it over in its frame', async () => {
    const window = () =>
      foldToolWindow(
        i18n.t.bind(i18n),
        {
          tool: 'tuck',
          lineMode: 'free',
          readOnly: null,
          picks: 2,
          preview: {
            section: null,
            interval: null,
            seed: 'all',
            added: [],
            refused: seen?.refused ?? null,
            landing: false,
          },
          tuck: foldTuckWindowView(TUCK, seen!),
        },
        {
          selectTool: vi.fn(),
          selectLineMode: vi.fn(),
          includeFlaps: vi.fn(),
          foldOtherWay: vi.fn(),
          pickFlap: vi.fn(),
          useLine: vi.fn(),
          swapSide: vi.fn(),
          toggleFlap: vi.fn(),
          cancel: vi.fn(),
          commit: vi.fn(),
          stepTuckTarget: vi.fn(),
        },
        { coarse: false, alt: 'Alt' }
      );
    engine.compoundAnalysis.mockImplementation(
      tuckListing([target(3, true), target(4, true)], true)
    );
    await render(TUCK);
    expect(window()?.tuck?.target?.label).toBe('Tuck under');
    expect(window()?.tuck?.note).toBe(
      '2 layers here take the tuck under them: the folded paper lights each.'
    );

    // None takes it: refused here, under as the viewer sees it.
    engine.compoundAnalysis.mockImplementation(tuckListing([target(3, false)], true));
    await render({ ...TUCK, picks: [free(0, 0.4), free(1, 0.4)] });
    expect(seen?.refused?.refusal.code).toBe('tuck_infeasible');
    expect(window()?.refusal?.text).toBe(
      'No layer that stays can take the flap under it here. Fold it the other way, swap the moving side, or locate another line.'
    );
  });
});

describe('a vertex fold’s step', () => {
  const CANDIDATES: [number, number][] = [
    [1, 0],
    [-0.8824, -0.4706],
    [0.8824, -0.4706],
  ];
  /** The compound question of a rabbit ear: three candidates, the first not landing, no orders. */
  const fanAnswer = (op: { emergent: [number, number] }) => ({
    status: 'ok',
    family: 'vertex',
    analysis: {
      kind: 'rabbit-ear',
      center: [0.7, 0.7],
      given: [
        [-0.92, 0.38],
        [0.71, 0.71],
        [0.38, -0.92],
      ],
      candidates: [op.emergent, ...CANDIDATES.slice(1)],
      // The engine names the candidate nearest the ray asked for.
      emergent: 0,
      layers: [0],
    },
    emergents: [true, true, true],
    orders: null,
  });
  const EAR: FoldToolState = {
    ...FOLD_TOOL_INITIAL,
    tool: 'rabbit-ear',
    picks: [point(0, 1), point(1, 1), point(1, 0), free(0.3, 0.3)],
  };
  const RIDGES: [number, number][] = [
    [0, -1],
    [0.5, -0.5],
  ];
  /** The compound question of a swivel by its edge: its two ridges, as `emergents` says each lands. */
  const swivelAnswer = (op: { ridge?: [number, number] }, emergents: boolean[]) => ({
    status: 'ok',
    family: 'vertex',
    analysis: {
      kind: 'swivel-by-edge',
      pivot: [0.8, 0.3],
      vertex: [0.8, 0.33],
      meet: [0, 0],
      edge: [
        [0, 0],
        [1, 0],
      ],
      edge_faces: [0],
      foot: [0.8, 0],
      target: { n: [1, 0], d: 0 },
      rotation: 0.78,
      landed: [],
      creases: [],
      ridges: RIDGES,
      // The engine names the ridge nearest the one asked for: the foot's when none is.
      ridge: op.ridge ? 1 : 0,
      layers: [0],
      regions: [],
    },
    emergents,
    orders: null,
  });
  const edges = view.index!.folded.segments;
  const SWIVEL: FoldToolState = {
    ...FOLD_TOOL_INITIAL,
    tool: 'swivel',
    swivelInput: 'edge',
    // The pivot, the bottom edge, the left edge it lands on.
    picks: [
      point(0.8, 0.3),
      edges.find((edge) => edge.edge === 0)!,
      edges.find((edge) => edge.edge === 3)!,
    ],
  };

  const reverseTip = engine.compoundAnalysis.getMockImplementation();
  const unpictured = engine.action.getMockImplementation();
  afterEach(() => {
    if (reverseTip) engine.compoundAnalysis.mockImplementation(reverseTip);
    if (unpictured) engine.action.mockImplementation(unpictured);
  });

  it('automatically changes the stationary anchor while keeping the selected hinge', async () => {
    let picked: string | null = null;
    engine.compoundAnalysis.mockImplementation((async (
      _at: unknown,
      op: { emergent: [number, number]; stayer: [number, number] }
    ) => {
      const stayer = op.stayer.join();
      picked ??= stayer;
      // None lands with the paper picked; one does with other paper staying.
      return {
        ...fanAnswer(op),
        emergents: stayer === picked ? [false, true, true] : [true, false, false],
      };
    }) as never);
    await render(EAR);
    for (let k = 0; k < 3; k += 1) await render(EAR);
    expect(seen?.step).not.toBeNull();
    expect(seen?.refused).toBeNull();
    expect(seen?.vertex).toMatchObject({ emergent: 0, fourths: [0], elsewhere: null });
    expect(verbs.preview).toHaveBeenCalled();
    const rays = engine.compoundAnalysis.mock.calls.map(
      (call) => (call as unknown as [unknown, { emergent: number[] }])[1].emergent
    );
    expect(rays[1]).toEqual(rays[0]);
    // The fan, then another region as the paper that stays — the first that has one is enough.
    const stayers = engine.compoundAnalysis.mock.calls.map((call) =>
      (call as unknown as [unknown, { stayer: number[] }])[1].stayer.join()
    );
    expect(stayers).toHaveLength(2);
    expect(stayers[1]).not.toBe(stayers[0]);
    expect(tracked.refused).not.toHaveBeenCalled();
  });

  it('previews the selected hinge after one analysis when its first anchor works', async () => {
    engine.compoundAnalysis.mockImplementation((async (
      _at: unknown,
      op: { emergent: [number, number] }
    ) => fanAnswer(op)) as never);
    const PICTURE = {
      kind: 'fold',
      direction: 'valley',
      line: [
        { x: 0.5, y: 0.3 },
        { x: 0.5, y: 1 },
      ],
      spans: [],
      moving: [0],
      grip: null,
    };
    engine.action.mockImplementation((async () => ({ status: 'ok', action: PICTURE })) as never);
    await render(EAR);
    for (let k = 0; k < 3; k += 1) await render(EAR);
    expect(engine.compoundAnalysis).toHaveBeenCalledTimes(1);
    const asked = (
      engine.compoundAnalysis.mock.calls[0] as unknown as [unknown, { emergent: number[] }]
    )[1].emergent;
    expect(seen?.step?.op).toMatchObject({
      kind: 'rabbit-ear',
      emergent: asked,
      seed: { scope: 'all' },
    });
    expect(seen?.vertex).toMatchObject({ emergent: 0, fourths: [0], layers: 1, orders: [] });
    // Previewed through the session and pictured; a vertex fold has no line to analyse.
    expect(verbs.preview).toHaveBeenCalledWith(seen?.step?.op, undefined);
    expect(analyse).not.toHaveBeenCalled();
    expect(engine.action).toHaveBeenLastCalledWith(PARENT, seen?.step?.op, undefined);
    expect(seen?.action).toEqual(PICTURE);
    expect(tracked.offered).not.toHaveBeenCalled();
    expect(seen?.refused).toBeNull();
  });

  it('never substitutes a different hinge when both anchors reject the selected region', async () => {
    engine.compoundAnalysis.mockImplementation((async (
      _at: unknown,
      op: { emergent: [number, number] }
    ) => ({ ...fanAnswer(op), emergents: [false, true, true] })) as never);
    await render(EAR);
    for (let k = 0; k < 3; k += 1) await render(EAR);
    expect(engine.compoundAnalysis).toHaveBeenCalledTimes(2);
    expect(seen?.step).toBeNull();
    expect(seen?.vertex?.fourths).toEqual([]);
    expect(verbs.preview).not.toHaveBeenCalled();
  });

  it('asks a swivel by its edge, takes the foot’s ridge by storing none, and still folds its own when no ridge lands', async () => {
    let lands = [true, true];
    engine.compoundAnalysis.mockImplementation((async (
      _at: unknown,
      op: { ridge?: [number, number] }
    ) => swivelAnswer(op, lands)) as never);
    await render(SWIVEL);
    for (let k = 0; k < 3; k += 1) await render(SWIVEL);
    // Asked once: the foot's ridge is the one asked with.
    expect(engine.compoundAnalysis).toHaveBeenCalledTimes(1);
    expect(
      (engine.compoundAnalysis.mock.calls[0] as unknown as [unknown, unknown] | undefined)?.[1]
    ).toMatchObject({
      kind: 'swivel',
      via: 'edge',
      pivot: [0.8, 0.3],
      edge: [0.5, 0],
      target: { via: 'crease', at: [0, 0.5] },
      seed: { scope: 'all' },
    });
    expect(seen?.step?.op).not.toHaveProperty('ridge');
    expect(seen?.vertex).toMatchObject({ emergent: 0, fourths: [0, 1], layers: 0 });
    expect(tracked.offered).toHaveBeenCalledWith('ridge', 2);
    // The other ridge taken: stored as its direction, asked again.
    await render({ ...SWIVEL, compound: { ...SWIVEL.compound, emergent: 1 } });
    for (let k = 0; k < 3; k += 1)
      await render({ ...SWIVEL, compound: { ...SWIVEL.compound, emergent: 1 } });
    expect(seen?.step?.op).toMatchObject({ ridge: RIDGES[1] });
    // Neither lands: the step is the foot's, previewed, so the engine's refusal says why.
    lands = [false, false];
    const other = { ...SWIVEL, vertexDirection: 'mountain' as const };
    await render(other);
    for (let k = 0; k < 3; k += 1) await render(other);
    expect(seen?.vertex).toMatchObject({ emergent: 0, fourths: [] });
    expect(seen?.step?.op).toMatchObject({ kind: 'swivel', via: 'edge', direction: 'mountain' });
    expect(verbs.preview).toHaveBeenLastCalledWith(seen?.step?.op, undefined);
  });

  it('says why before the engine is asked: a click that names no paper', async () => {
    const off: FoldToolState = { ...FOLD_TOOL_INITIAL, tool: 'squash', picks: [free(1.5, 0.5)] };
    await render(off);
    expect(engine.compoundAnalysis).not.toHaveBeenCalled();
    expect(seen?.step).toBeNull();
    expect(seen?.refused).toMatchObject({ refusal: { code: 'point_off_paper' } });
    expect(tracked.refused).toHaveBeenCalledWith('point_off_paper');
  });

  it('counts a refusal with no step each time it is shown anew, and once while it stays', async () => {
    const squash: FoldToolState = { ...FOLD_TOOL_INITIAL, tool: 'squash', picks: [free(1.5, 0.5)] };
    await render(squash);
    await render({ ...squash, hoveredFlap: 1 });
    expect(tracked.refused).toHaveBeenCalledTimes(1);
    // Escape lets it go; the same click shows it again, and another click off the paper is another refusal.
    await render({ ...squash, picks: [] });
    await render(squash);
    expect(tracked.refused).toHaveBeenCalledTimes(2);
    await render({ ...squash, picks: [free(1.6, 0.5)] });
    expect(tracked.refused).toHaveBeenCalledTimes(3);
    expect(tracked.refused.mock.calls.every(([code]) => code === 'point_off_paper')).toBe(true);
  });
});

describe('Rotate’s turn', () => {
  const rotating = (rotation: FoldToolState['rotation']): FoldToolState => ({
    ...FOLD_TOOL_INITIAL,
    tool: 'rotate',
    rotation,
  });

  it('is previewed through the session from the moment Rotate is in hand, with nothing analysed or pictured', async () => {
    const thirty = { amount: 'degrees', degrees: 30, direction: 'cw' } as const;
    await render(rotating(thirty));
    const op = { kind: 'rotate', rotate: thirty };
    expect(seen?.step?.op).toEqual(op);
    expect(verbs.preview).toHaveBeenCalledWith(op, undefined);
    // A rotation moves no paper: no layers to find, no line or arrow to draw.
    expect(analyse).not.toHaveBeenCalled();
    expect(engine.action).not.toHaveBeenCalled();
    expect(seen?.landing).toBe(true);
    expect(seen?.turned).toBeNull();

    // Another amount is another turn, previewed in its place.
    await render(rotating({ amount: 'half', direction: 'ccw' }));
    expect(verbs.preview).toHaveBeenLastCalledWith(
      { kind: 'rotate', rotate: { amount: 'half', direction: 'ccw' } },
      undefined
    );
  });

  it('shows the model turned on the folded pane once it lands, and leaves the crease pattern front up', async () => {
    const thirty = { amount: 'degrees', degrees: 30, direction: 'ccw' } as const;
    const op = { kind: 'rotate', rotate: thirty };
    pending = {
      status: 'landed',
      request: { op },
      parent: PARENT,
      state: { generation: 1, id: 8 },
      summary: { step: 1 },
    };
    await render(rotating(thirty));
    expect(seen?.landing).toBe(false);
    expect(seen?.turned).toBe(TURNED);
    // The crease pattern does not turn: no landed state for its pane.
    expect(seen?.landed).toBeNull();
  });
});

describe('a fold that lands on 3D paper', () => {
  it('gives the crease pattern no landed state of any tool but Repeat: its 3D preview is its own (fold-3d-repeat §6)', async () => {
    await render(FREE_LINE);
    answer('analysed');
    // Landed flat: the crease pattern draws what it adds.
    settle('landed');
    await render(FREE_LINE);
    expect(seen?.landed).not.toBeNull();
    expect(seen?.landedPlaced ?? null).toBeNull();
    // Landed 3D: its scene asked as a flat landing's is, and nothing kept of it, flat or 3D.
    engine.scene.mockImplementation(async () => PLACED);
    try {
      settle('landed', 10);
      await render(FREE_LINE);
      expect(engine.scene).toHaveBeenLastCalledWith({ generation: 1, id: 10 });
      expect(seen?.landed).toBeNull();
      expect(seen?.landedPlaced ?? null).toBeNull();
    } finally {
      engine.scene.mockImplementation(async () => TURNED);
    }
  });
});

describe('a flap picked or unpicked on a fold already answered (owner report, 2026-10-21)', () => {
  /** The window the shown preview draws: its layers and refusal, as the folder sees them. */
  const windowOf = (tools: FoldToolState) =>
    foldToolWindow(
      i18n.t.bind(i18n),
      {
        tool: 'valley',
        lineMode: 'free',
        readOnly: null,
        picks: 2,
        preview: foldWindowPreview(tools, foldWindowShown(foldShownPreview(seen!))),
      },
      {
        selectTool: vi.fn(),
        selectLineMode: vi.fn(),
        includeFlaps: vi.fn(),
        foldOtherWay: vi.fn(),
        pickFlap: vi.fn(),
        useLine: vi.fn(),
        swapSide: vi.fn(),
        toggleFlap: vi.fn(),
        cancel: vi.fn(),
        commit: vi.fn(),
      },
      { coarse: false, alt: 'Alt' }
    );

  const BOTH: FoldToolState = {
    ...FREE_LINE,
    seed: { scope: 'flaps', flaps: [FLAPS[0]!, FLAPS[1]!] },
  };

  it('keeps the last fold on show, and with the session, until the new seed’s lands', async () => {
    await render(FREE_LINE);
    answer('analysed');
    settle('landed');
    await render(FREE_LINE);
    const last = seen!;
    expect(last.landed).not.toBeNull();
    expect(last.held).toBeNull();

    // Flap 2 picked: its orders are asked, and not in yet. No step, but one coming.
    const orders = deferredOrders();
    await render(BOTH);
    expect(seen?.step).toBeNull();
    // The session keeps the last preview, for the strip and the panes, until the next supersedes it.
    expect(verbs.cancel).not.toHaveBeenCalled();
    const shown = foldShownPreview(seen!);
    expect(shown.landed).toBe(last.landed);
    expect(shown.analysis).toBe(last.analysis);
    expect(shown.section).toBe(SECTION);
    expect(shown.action).toBe(last.action);
    // Nothing to commit until it has its own answer.
    expect(shown.landing).toBe(true);
    // The chips say what was pressed at once; the layers stay where they were.
    expect(windowOf(BOTH)?.layers?.chips.map((chip) => chip.pressed)).toEqual([true, true]);
    expect(windowOf(BOTH)?.held).toBe(true);

    // Its orders in: the new step is previewed, and the last fold stands in while it lands.
    orders();
    await render(BOTH);
    expect(seen?.step?.op).toMatchObject({
      seed: { scope: 'flaps', at: [FLAPS[0]!.witness, FLAPS[1]!.witness] },
    });
    expect(verbs.preview).toHaveBeenLastCalledWith(seen?.step?.op, seen?.step?.choices);
    expect(foldShownPreview(seen!).landed).toBe(last.landed);

    // Landed: its own fold, nothing held.
    settle('landed');
    await render(BOTH);
    expect(seen?.held).toBeNull();
    expect(seen?.landing).toBe(false);
    expect(foldShownPreview(seen!)).toBe(seen);
  });

  it('keeps a refusal in its place, dimmed, until the new seed’s answer replaces it', async () => {
    await render(FREE_LINE);
    answer('analysed');
    settle('refused');
    await render(FREE_LINE);
    expect(windowOf(FREE_LINE)?.refusal?.title).toBe('Too close to a point');

    const orders = deferredOrders();
    await render(BOTH);
    // Not this seed's refusal yet, so the commit waits for it (`queuedCommit`), but it keeps its slot in the window.
    expect(seen?.refused).toBeNull();
    const held = windowOf(BOTH);
    expect(held?.refusal?.title).toBe('Too close to a point');
    expect(held?.held).toBe(true);
    expect(held?.layers?.picker).not.toBeNull();
    expect(held?.footer?.commit.disabled).toBe(true);

    orders();
    await render(BOTH);
    settle('landed');
    await render(BOTH);
    expect(windowOf(BOTH)?.refusal).toBeNull();
    expect(windowOf(BOTH)?.held).toBeUndefined();
  });

  it('keeps a refused line’s refusal in its place, dimmed, while the point clicked in its last one’s place is answered (owner decision, 2026-12-03)', async () => {
    const tools = createFoldTools(FREE_LINE);
    await render(tools.store.getState());
    answer('analysed');
    settle('refused');
    await render(tools.store.getState());
    expect(windowOf(FREE_LINE)?.refusal?.title).toBe('Too close to a point');

    // Under the refusal, how to try again: the point clicked last, another in its place.
    const retry = 'Click another point to use it instead of the last one. Esc clears the picks.';
    expect(windowOf(FREE_LINE)?.refusal?.retry).toBe(retry);

    // Another point in the refused one's place, its line's section still being asked: no step yet.
    const asked = deferredSection();
    expect(tools.retake(free(1, 0.25))).toBe(true);
    const retaken = tools.store.getState();
    await render(retaken);
    expect(seen?.step).toBeNull();
    expect(seen?.refused).toBeNull();
    // The refused line's answer is the window's alone: the panes draw the new line, and ink no refusal but its own.
    expect(seen?.held).toBeNull();
    expect(seen?.retaken?.refused?.refusal.code).toBe('near_miss');
    expect(foldShownPreview(seen!).refused).toBeNull();
    // The refusal keeps its slot, dimmed, its fixes not this line's, the hint under it; nothing can be committed.
    const waiting = windowOf(retaken);
    expect(waiting?.refusal?.title).toBe('Too close to a point');
    expect(waiting?.refusal?.retry).toBe(retry);
    expect(waiting?.refusal?.actions.every((action) => action.disabled)).toBe(true);
    expect(waiting?.held).toBe(true);
    expect(waiting?.footer?.commit.disabled).toBe(true);

    // Its section in, its step asked of the engine: still the refusal, until the answer.
    asked.resolve(SECTION);
    await render(retaken);
    expect(seen?.step).not.toBeNull();
    expect(windowOf(retaken)?.held).toBe(true);

    // Its own answer replaces it.
    settle('landed');
    await render(retaken);
    expect(seen?.held).toBeNull();
    expect(seen?.retaken).toBeNull();
    expect(windowOf(retaken)?.refusal).toBeNull();
  });

  it('lets a refused crease’s refusal go once the crease in its place stands at its own angle: nothing is coming for it', async () => {
    // The book's fold on a 3D state, seen from its back (so the valley stores a mountain), standing at 90°; set to 45°.
    const book = { index: foldPickIndex(bookScene(), null, []) } as unknown as FoldStateView;
    const crease: FoldPick = {
      kind: 'segment',
      edge: 6,
      segment: 'bend',
      sheet: [
        [0.5, 0],
        [0.5, 1],
      ],
      scene: [
        { x: 0.5, y: 0 },
        { x: 0.5, y: 1 },
      ],
      placed: { plane: 0, on: [0.75, 0.5], seen: 'back', face: 1 },
    };
    engine.reach.mockImplementation(async () => ({
      status: 'ok',
      standing: { kind: 'mountain', angle: 90 },
      valley: {
        status: 'ok',
        extent: 0,
        limit: 0,
        stop: null,
        to: { extent: { kind: 'valley', angle: 180 }, limit: { kind: 'valley', angle: 180 } },
      },
      mountain: {
        status: 'ok',
        extent: 0,
        limit: 0,
        stop: null,
        to: { extent: { kind: 'mountain', angle: 180 }, limit: { kind: 'mountain', angle: 180 } },
      },
    }));
    const tools = createFoldTools({
      ...FOLD_TOOL_INITIAL,
      tool: 'valley',
      lineMode: 'crease',
      picks: [crease],
      angle: 45,
    });
    await render(tools.store.getState(), book);
    expect(seen?.step).not.toBeNull();
    answer('analysed');
    settle('refused');
    await render(tools.store.getState(), book);
    expect(seen?.refused).not.toBeNull();

    // A crease clicked in its place takes no angle with it: left where it stands, it has nothing to fold.
    expect(tools.retake(crease)).toBe(true);
    commits = [];
    await render(tools.store.getState(), book);
    expect(seen?.step).toBeNull();
    expect(seen?.angle?.hinge?.unchanged).toBe(true);
    // So the refusal is let go: nothing is coming to replace it, and the window says what this crease is.
    expect(seen?.retaken).toBeNull();
    expect(seen?.held).toBeNull();
    // Not one render holds it once the crease is known to stand where it is.
    const known = commits.findIndex((preview) => preview.angle?.hinge?.unchanged === true);
    expect(known).toBeGreaterThanOrEqual(0);
    expect(commits.slice(known).filter((preview) => preview.retaken !== null)).toEqual([]);
  });

  it('lets the last fold go when the line itself changes', async () => {
    await render(FREE_LINE);
    answer('analysed');
    settle('landed');
    await render(FREE_LINE);

    // Another line, its section still being asked: no step, and nothing of the last line's held.
    deferredSection();
    const other: FoldToolState = { ...FREE_LINE, picks: [free(0, 0.25), free(1, 0.25)] };
    await render(other);
    expect(seen?.step).toBeNull();
    expect(seen?.held).toBeNull();
    expect(verbs.cancel).toHaveBeenCalled();
  });
});

describe('what the arrows of the step previewed are drawn from', () => {
  /** The step's picture, as asked before it is made, and as landed. */
  const ASKED = { kind: 'fold', direction: 'valley', grip: null };
  const MADE = { ...ASKED, grip: { hidden_image: null } };
  const stepOf = (over: object) => ({
    parent: view.index?.scene,
    child: TURNED,
    op: seen?.step?.op,
    action: MADE,
    follows: 'fstep-1',
    ...over,
  });
  /** Every answer put on screen since `commits` was last emptied, once each. */
  const shownSteps = () => [
    ...new Set(commits.map((preview) => foldShownPreview(preview).arrowStep)),
  ];

  beforeEach(() => {
    engine.action.mockImplementation(async () => ({ status: 'ok', action: ASKED }));
    engine.stepAction.mockImplementation(async () => ({ status: 'ok', action: MADE }));
  });
  afterEach(() => {
    engine.action.mockImplementation(async () => ({ status: 'refused' }));
    engine.stepAction.mockImplementation(async () => ({ status: 'ok', action: null }));
    engine.scene.mockImplementation(async () => TURNED);
  });

  it('is the step as it landed, and nothing until then, though its picture as asked is in', async () => {
    await render(FREE_LINE);
    answer('analysed');
    await render(FREE_LINE);
    expect(seen?.action).toMatchObject(ASKED);
    expect(shownSteps()).toEqual([null]);
    settle('landed');
    await render(FREE_LINE);
    expect(seen?.arrowStep).toEqual(stepOf({}));
    // Drawn once: no arrow of the step as asked came first.
    expect(shownSteps()).toEqual([null, seen?.arrowStep]);
  });

  it('is the step as asked where it was refused, and has no flat state where it landed 3D', async () => {
    await render(FREE_LINE);
    answer('analysed');
    settle('refused');
    await render(FREE_LINE);
    expect(seen?.arrowStep).toEqual(stepOf({ child: null, action: ASKED }));
    engine.scene.mockImplementation(async () => PLACED);
    settle('landed', 10);
    await render(FREE_LINE);
    expect(seen?.arrowStep).toEqual(stepOf({ child: null }));
  });

  it('stays the last seed’s until the new one’s lands, so no arrow goes and comes back', async () => {
    await render(FREE_LINE);
    answer('analysed');
    settle('landed');
    await render(FREE_LINE);
    const last = seen?.arrowStep;
    commits = [];
    const orders = deferredOrders();
    const both: FoldToolState = {
      ...FREE_LINE,
      seed: { scope: 'flaps', flaps: [FLAPS[0]!, FLAPS[1]!] },
    };
    await render(both);
    orders();
    await render(both);
    expect(shownSteps()).toEqual([last]);
    settle('landed', 11);
    await render(both);
    expect(seen?.arrowStep).toEqual(stepOf({}));
    expect(seen?.arrowStep).not.toEqual(last);
  });

  it('is nothing on a 3D state, and for a step with no picture', async () => {
    await render(FREE_LINE, { ...view, placed: true } as unknown as FoldStateView);
    answer('analysed');
    settle('landed');
    await render(FREE_LINE, { ...view, placed: true } as unknown as FoldStateView);
    expect(seen?.landing).toBe(false);
    expect(seen?.arrowStep).toBeNull();
    engine.stepAction.mockClear();
    const rotating: FoldToolState = {
      ...FOLD_TOOL_INITIAL,
      tool: 'rotate',
      rotation: { amount: 'half', direction: 'cw' },
    };
    await render(rotating);
    settle('landed');
    await render(rotating);
    expect(seen?.landing).toBe(false);
    expect(seen?.arrowStep).toBeNull();
    expect(engine.stepAction).not.toHaveBeenCalled();
  });
});

describe('the Fold angle along a crease', () => {
  // The book's fold, picked in the existing-crease mode: a bend, which the row unfolds by default.
  const book = { index: foldPickIndex(bookScene(), null, []) } as unknown as FoldStateView;
  const bend: FoldPick = {
    kind: 'segment',
    edge: 6,
    segment: 'bend',
    sheet: [
      [0.5, 0],
      [0.5, 1],
    ],
    scene: [
      { x: 0.5, y: 0 },
      { x: 0.5, y: 1 },
    ],
  };
  const ALONG_BEND: FoldToolState = {
    ...FOLD_TOOL_INITIAL,
    tool: 'valley',
    lineMode: 'crease',
    picks: [bend],
  };
  /** A crease standing at 90° with the letter the reach is asked with, as the engine says on a 3D state; each way reaching flat. */
  const standingAt = (kind: 'valley' | 'mountain', angle: number) => ({
    status: 'ok',
    standing: { kind, angle },
    valley: {
      status: 'ok',
      extent: 0,
      limit: 0,
      stop: null,
      to: { extent: { kind: 'valley', angle: 180 }, limit: { kind: 'valley', angle: 180 } },
    },
    mountain: {
      status: 'ok',
      extent: 0,
      limit: 0,
      stop: null,
      to: { extent: { kind: 'mountain', angle: 180 }, limit: { kind: 'mountain', angle: 180 } },
    },
  });

  it('starts a crease that stands at the angle it stands at, as the reach says, and a bend folded flat at 0°', async () => {
    // The reach is asked with the op's stored letter: the book's right half shows its back, so the valley as seen stores a mountain.
    engine.reach.mockImplementation(async () => standingAt('mountain', 90));
    await render(ALONG_BEND, book);
    expect(engine.reach).toHaveBeenCalled();
    expect(seen?.angle).toMatchObject({ along: 'bend', value: 90, reach: { standing: 90 } });
    // Folded flat, it stands at no angle in between: the bend unfolds, as today.
    engine.reach.mockImplementation(async () => standingAt('mountain', 180));
    act(() => root?.unmount());
    root = createRoot(document.createElement('div'));
    await render(ALONG_BEND, book);
    expect(seen?.angle).toMatchObject({ along: 'bend', value: 0 });
  });
});
