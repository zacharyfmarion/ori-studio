/**
 * The Repeat tool over the real engine and the session (plan
 * `fold-sequence-tools`): it previews as every tool does — prepared as soon
 * as the range and the axis settle, prepared anew when either changes — and
 * Enter adds what it previews; its axis is chosen, remembered from one repeat
 * to the next, or drawn as a free line through the view it was drawn on and
 * accepted only when it is a verified axis; Escape stops a preparation in the
 * engine, every trial state let go and nothing added, then lets go of a line
 * drawn, then puts Repeat down.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, useEffect, useMemo } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { sceneLineOf } from '../canvas/foldCanvasGeometry';
import {
  foldPickIndex,
  sheetToScene,
  type FoldPick,
  type FoldPickIndex,
  type FoldPickPlaced,
} from '../canvas/foldPicking';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import type {
  FoldModelLine,
  FoldOp,
  FoldSequenceDocument,
  SheetPoint,
} from '../document/foldSequenceDocument';
import { createFoldEngineCalls, type FoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import { flatScene } from '../engine/foldFlatScenes.fixtures';
import { createFoldSearchRunner, type FoldSearchTicket } from '../engine/foldSearch';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import { inProcessFoldRuntime, settle } from '../session/foldSession.fixtures';
import { selectFoldCursorNode, selectFoldNode } from '../session/foldSessionState';
import { useFoldSession } from '../session/useFoldSession';
import { foldTools, useFoldTools } from '../tools/foldToolState';
import type { RepeatSymmetry } from './repeatGeometry';
import {
  prepareRepeatSearch,
  repeatAxesAt,
  REPEAT_PREPARATION_MS,
  type RepeatRequest,
} from './repeatPreparation';
import { landedPreviewOf } from '../canvas/useFoldToolPreview';
import { FOLD_SCENE_QUERY, FOLD_STEP_SUMMARY_QUERY } from '../session/foldStateQueries';
import { repeatPreviewCreases } from './repeatCanvas';
import { sameRepeatLine } from './repeatRange';
import {
  REPEAT_PREPARE_DELAY_MS,
  useFoldRepeatTool,
  type FoldRepeatPlaced,
} from './useFoldRepeatTool';
import i18n from '../../i18n';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { isLockedStep } from '../document/foldSequenceDocument';
import { readFoldSequences } from '../document/foldSequenceFile';
import {
  foldToolWindow,
  type FoldToolWindowVerbs,
  type FoldToolWindowView,
} from '../tools/foldToolWindow';

let session: FoldSession;
vi.mock('../../store/workspaceStore/foldSession', async (original) => ({
  ...(await original<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => session,
}));

/** What the tool tells analytics, as it calls it: each step it adds, each refusal it shows. */
const analytics = vi.hoisted(() => ({ added: [] as unknown[][], refused: [] as unknown[][] }));
vi.mock('../../analytics', async (original) => ({
  ...(await original<typeof import('../../analytics')>()),
  trackFoldStepAdded: (...args: unknown[]) => analytics.added.push(args),
  trackFoldRefused: (...args: unknown[]) => analytics.refused.push(args),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);

/** A precrease then a corner fold on the right half: what Repeat mirrors across x = 1/2. */
const ops: FoldOp[] = [
  {
    kind: 'precrease',
    direction: 'valley',
    line: {
      via: 'free',
      through: [
        [0.75, 0],
        [0.75, 1],
      ],
    },
    moving: [0.9, 0.5],
    seed: { scope: 'all' },
  },
  {
    kind: 'valley',
    line: {
      via: 'free',
      through: [
        [0.6, 1],
        [1, 0.6],
      ],
    },
    moving: [0.95, 0.95],
    seed: { scope: 'all' },
  },
];
const document: FoldSequenceDocument = {
  formatVersion: 1,
  id: 'repeat-stop',
  title: '',
  paper: { shape: { kind: 'square' }, startSide: 'front' },
  steps: ops.map((op, i) => ({ id: `s${i}`, parent: i ? `s${i - 1}` : null, op })),
};

/** The sheet's vertical middle, as a sheet line: the axis the corner fold mirrors across. */
const MIDDLE: FoldModelLine = { n: [1, 0], d: 0.5 };
const isMiddle = (axis: RepeatSymmetry) => sameRepeatLine(axis.sheet, MIDDLE);

/** What the folded pane picks on: the step on screen's scene, indexed once it has landed. */
let picking: FoldPickIndex | null = null;

/**
 * The worker's calls in-process, its searches run by a runner that pauses
 * between slices while `paused`, for the test to stop one in the middle; the
 * axes it last found, as the tool was told them.
 */
async function bridge() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  let paused = false;
  let resume: (() => void) | null = null;
  let found: readonly RepeatSymmetry[] | null = null;
  const runner = createFoldSearchRunner({
    sliceMs: 0,
    yieldTask: () => (paused ? new Promise<void>((done) => (resume = done)) : Promise.resolve()),
  });
  const calls = { ...createFoldEngineCalls(raw), ...createFoldEngineCompoundCalls(raw) };
  const worker = Object.assign(calls, {
    // The worker's own `repeatAxes` (`workers/foldSequenceWorker.ts`), which answers a 3D state too.
    repeatAxes: (state: number) => (found = repeatAxesAt(calls, state)),
    prepareRepeat: (request: RepeatRequest, ticket?: FoldSearchTicket) =>
      runner.run(prepareRepeatSearch(calls, request), REPEAT_PREPARATION_MS, ticket),
    cancelSearch: (id: number) => runner.cancel(id),
  });
  const runtime = inProcessFoldRuntime((): FoldEngineCalls => worker, wasm.fold_engine_version());
  return {
    runtime,
    live: () => raw.live(),
    scene: (state: number) => flatScene(calls.scene(state)),
    axes: () => found,
    pause: (on: boolean) => (paused = on),
    /** The search is waiting between two slices. */
    waiting: () => resume !== null,
    resume: () => {
      const go = resume;
      resume = null;
      go?.();
    },
  };
}

/** Wait, in real time — Repeat prepares after a pause (`REPEAT_PREPARE_DELAY_MS`) — for `ready` to hold. */
async function until<T>(ready: () => T | null | undefined | false, what: string): Promise<T> {
  const end = Date.now() + 10_000;
  while (Date.now() < end) {
    const value = ready();
    if (value) return value;
    await act(async () => settle(2));
  }
  throw new Error(`timed out waiting for ${what}`);
}

let seen: ReturnType<typeof useFoldRepeatTool> | null = null;
function Probe() {
  const surface = useFoldSession();
  const tools = useFoldTools((state) => state);
  const repeat = useFoldRepeatTool(surface, tools, picking);
  useEffect(() => {
    seen = repeat;
  });
  return null;
}

/** On a 3D picture, what it shows (`FoldRepeatPlaced`): null for a flat one. */
let placedFor: FoldRepeatPlaced | null = null;
/** Each axiom's roots the tool asked of the engine, as it asked them. */
let rootsAsked: unknown[][] = [];

/** {@link Probe} on the picture `placedFor` shows, the engine's root calls recorded on their way. */
function PlacedProbe() {
  const surface = useFoldSession();
  const tools = useFoldTools((state) => state);
  const { withState } = surface;
  const recorded = useMemo<typeof withState>(
    () => (state, call) =>
      withState(state, (engine, at) =>
        call(
          new Proxy(engine, {
            get: (target, key, receiver) =>
              key === 'axiomRoots'
                ? (...args: unknown[]) => {
                    rootsAsked.push(args);
                    return (target.axiomRoots as (...given: unknown[]) => unknown)(...args);
                  }
                : Reflect.get(target, key, receiver),
          }),
          at
        )
      ),
    [withState]
  );
  const repeat = useFoldRepeatTool({ ...surface, withState: recorded }, tools, picking, placedFor);
  useEffect(() => {
    seen = repeat;
  });
  return null;
}

let root: Root;
let engine: Awaited<ReturnType<typeof bridge>>;

beforeEach(async () => {
  analytics.added.length = 0;
  analytics.refused.length = 0;
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  engine = await bridge();
  session = createFoldSession({
    document: foldSessionDocumentSource(useWorkspaceStore),
    runtime: engine.runtime,
  });
  session.retain();
  useWorkspaceStore
    .getState()
    .installFoldSequences(
      [{ document, readOnlyRaw: null }],
      withFoldCursor(initialFoldReaderState(document.id), document, 's1')
    );
  await until(
    () =>
      session.store.getState().cursor === 's1' &&
      selectFoldCursorNode(session.store.getState()).status === 'ok',
    'the replay'
  );
  const onScreen = selectFoldCursorNode(session.store.getState()).state;
  picking = onScreen ? foldPickIndex(engine.scene(onScreen.id), null, []) : null;
  root = createRoot(window.document.createElement('div'));
  seen = null;
  placedFor = null;
  rootsAsked = [];
  act(() => {
    foldTools().selectTool('valley');
    // No axis remembered from another test.
    foldTools().store.setState({ repeatAxis: null, repeatIndividual: false });
  });
});

afterEach(() => {
  act(() => root.unmount());
  act(() => foldTools().selectTool('valley'));
  session.dispose();
});

/** Repeat in hand on both steps, the axis remembered `remembered`, its axes found. */
async function taken(remembered: FoldModelLine | null = null): Promise<readonly RepeatSymmetry[]> {
  act(() => {
    if (remembered) foldTools().setRepeatAxis(remembered);
    foldTools().selectTool('repeat');
  });
  await act(async () => root.render(<Probe />));
  // A start chosen is the end too, until a later end is chosen.
  act(() => {
    foldTools().setRepeatFirst('s0');
    foldTools().setRepeatLast('s1');
  });
  // The sheet before the range, whose axes are asked.
  await until(
    () =>
      seen &&
      seen.view.range?.first === 's0' &&
      seen.view.range.last === 's1' &&
      seen.view.axes !== null,
    'the axes'
  );
  const axes = engine.axes();
  expect(axes?.length).toBeGreaterThan(1);
  return axes!;
}

/** Let the paused preparation go from slice to slice until it holds a trial state: the middle of it. */
function untilHolding(live: number) {
  return until(() => {
    if (!engine.waiting()) return false;
    if (engine.live() > live) return true;
    engine.resume();
    return false;
  }, 'a preparation holding a trial state');
}

/** The steps the store holds. */
const steps = () => useWorkspaceStore.getState().foldSequences[0]!.document.steps;

/** A precrease along y = ¼, across both halves: a step after s1 that no repeat here makes or crosses along. */
const LATER_PRECREASE: FoldOp = {
  kind: 'precrease',
  direction: 'valley',
  line: {
    via: 'free',
    through: [
      [0, 0.25],
      [1, 0.25],
    ],
  },
  moving: [0.5, 0.1],
  seed: { scope: 'all' },
};

/** The document with `op` as s2 after s1, the step on screen still s1: s1 is no longer the path's tip. */
async function withAfterS1(op: FoldOp) {
  const longer: FoldSequenceDocument = {
    ...document,
    steps: [...document.steps, { id: 's2', parent: 's1', op }],
  };
  act(() => {
    useWorkspaceStore
      .getState()
      .installFoldSequences(
        [{ document: longer, readOnlyRaw: null }],
        withFoldCursor(initialFoldReaderState(longer.id), longer, 's1')
      );
  });
  await until(
    () =>
      session.store.getState().cursor === 's1' &&
      session.store.getState().activePath.length === 3 &&
      selectFoldCursorNode(session.store.getState()).status === 'ok',
    's1 on screen, s2 after it'
  );
}

/** The repeat the session previews, once it has landed. */
const previewed = () => {
  const pending = session.store.getState().pending;
  return pending.status === 'landed' && pending.request.op.kind === 'repeat'
    ? pending.request.op
    : null;
};

/** A free line clicked on the folded pane through two scene points, Locate line set to Free line (Repeat stays in hand). */
function draw(a: { x: number; y: number }, b: { x: number; y: number }) {
  act(() => foldTools().selectLineMode('free'));
  expect(foldTools().store.getState().tool).toBe('repeat');
  for (const scene of [a, b]) {
    const pick: FoldPick = { kind: 'free', pane: 'folded', scene, sheet: null };
    act(() => {
      foldTools().pick(pick);
    });
  }
}

/** Two points on a scene line, a little way either side of its foot. */
function along(line: FoldModelLine): [{ x: number; y: number }, { x: number; y: number }] {
  const foot = { x: line.n[0] * line.d, y: line.n[1] * line.d };
  const direction = { x: -line.n[1], y: line.n[0] };
  return [
    { x: foot.x - 0.3 * direction.x, y: foot.y - 0.3 * direction.y },
    { x: foot.x + 0.3 * direction.x, y: foot.y + 0.3 * direction.y },
  ];
}

describe('the Repeat tool', () => {
  it('previews the repeat as soon as the range and the axis are set, and adds it on Enter, then is put down', async () => {
    await taken(MIDDLE);
    // Nothing pressed: the preview comes of its own accord, its step the session's to show.
    const op = await until(() => seen?.view.phase.kind === 'ready' && previewed(), 'the preview');
    expect(sameRepeatLine(op.axis, MIDDLE)).toBe(true);
    expect(seen!.step?.op).toEqual(op);
    // What the canvas draws of it: the creases it adds — the engine keeps no step summary for a repeat, so
    // the ones made after the step it is folded from — each in the letter the folder makes it with, valley, on
    // the paper it folds; the corner fold's on the folded edge too, where its flap shows the paper's back.
    const pending = session.store.getState().pending;
    if (pending.status !== 'landed') throw new Error('no landed preview');
    const cursor = selectFoldCursorNode(session.store.getState());
    const [scene, summary, before] = await act(async () =>
      Promise.all([
        session.query(pending.state, FOLD_SCENE_QUERY),
        session.query(pending.state, FOLD_STEP_SUMMARY_QUERY),
        session.query(cursor.state!, FOLD_SCENE_QUERY),
      ])
    );
    if (scene.status !== 'answered' || before.status !== 'answered') throw new Error('no scenes');
    expect(summary.status === 'answered' ? summary.value.summary : null).toBeNull();
    const landed = landedPreviewOf(
      pending.summary,
      flatScene(scene.value),
      null,
      cursor.summary!.step
    );
    // The mirrored precrease and corner fold, each in two where the other crosses it: the precrease's made
    // a step before the corner fold's, as the engine counts the repeat's operations one by one.
    expect(landed.added.size).toBe(4);
    const made = scene.value.creases
      .filter((crease) => landed.added.has(crease.id))
      .map((crease) => crease.made_at);
    expect(new Set(made).size).toBe(2);
    const creases = repeatPreviewCreases(landed.scene, landed.added, flatScene(before.value));
    expect(creases.folded.map((line) => line.letter)).toEqual([
      'valley',
      'valley',
      'valley',
      'valley',
    ]);
    act(() => {
      expect(seen!.primary()).toBe(true);
    });
    await until(
      () => useWorkspaceStore.getState().foldSequences[0]!.document.steps.length === 3,
      'the added repeat'
    );
    const added = useWorkspaceStore.getState().foldSequences[0]!.document.steps[2]!;
    expect(added.op?.kind).toBe('repeat');
    expect(foldTools().store.getState().tool).toBe('valley');
    // The step added says the paper it folds (R19): every state it reads lies flat. Added
    // after the path's tip, it is appended.
    expect(analytics.added).toEqual([
      ['repeat', { repeat: expect.objectContaining({ mode: 'grouped', paper: 'flat' }) }, 'append'],
    ]);
  });

  it('at a step before the path’s tip, repeats the precrease before it, and puts the repeat in before the next step (fold-insert-step D7, D8)', async () => {
    // A precrease along y = ¼ after s1, the step on screen still s1, the corner fold. The range is the
    // precrease, s0, alone; mirrored across the middle, its crease goes in before s2.
    await withAfterS1(LATER_PRECREASE);
    act(() => {
      foldTools().setRepeatAxis(MIDDLE);
      foldTools().selectTool('repeat');
    });
    // Watched before the surface binds the session's verbs.
    const insertStep = vi.spyOn(session, 'insertStep');
    await act(async () => root.render(<Probe />));
    act(() => {
      foldTools().setRepeatFirst('s0');
      foldTools().setRepeatLast('s0');
    });
    await until(
      () =>
        seen?.view.range?.first === 's0' &&
        seen.view.range.last === 's0' &&
        seen.view.axes !== null,
      'the range part way'
    );
    // Part way, the range is any steps up to the step on screen, as at the tip (D8).
    expect(seen!.view.range!.ends.map((each) => each.id)).toEqual(['s0', 's1']);
    expect(seen!.view.range!.starts.map((each) => each.id)).toEqual(['s0', 's1']);
    expect(seen!.view.partWay).toBe(true);
    const op = await until(() => seen?.view.phase.kind === 'ready' && previewed(), 'the preview');
    expect(op.source).toMatchObject({ first: 's0', last: 's0' });
    expect(op.steps.map((entry) => entry.op.kind)).toEqual(['precrease']);
    act(() => {
      expect(seen!.primary()).toBe(true);
    });
    await until(() => steps().length === 4, 'the inserted repeat');
    expect(insertStep).toHaveBeenCalledOnce();
    const inserted = steps().find((each) => !['s0', 's1', 's2'].includes(each.id))!;
    expect(inserted).toMatchObject({ parent: 's1', op: { kind: 'repeat', steps: op.steps } });
    expect(steps().find((each) => each.id === 's2')?.parent).toBe(inserted.id);
    await until(() => session.store.getState().cursor === inserted.id, 'the cursor on it');
    expect(session.store.getState().activePath).toEqual(['s0', 's1', inserted.id, 's2']);
    expect(foldTools().store.getState().tool).toBe('valley');
    // One step goes in, grouped: counted as an insert, never a branch.
    expect(analytics.added).toEqual([
      ['repeat', { repeat: expect.objectContaining({ mode: 'grouped', count: 1 }) }, 'insert'],
    ]);
  });

  it('at a step before the path’s tip, repeats a range that holds a fold, and puts it in before the next step (fold-insert-step D8)', async () => {
    // The precrease and the corner fold, mirrored across the middle, go in before s2, a precrease
    // along y = ¼ that neither corner reaches: s2 folds as it did on top of them.
    await withAfterS1(LATER_PRECREASE);
    act(() => {
      foldTools().setRepeatAxis(MIDDLE);
      foldTools().selectTool('repeat');
    });
    const insertStep = vi.spyOn(session, 'insertStep');
    await act(async () => root.render(<Probe />));
    act(() => {
      foldTools().setRepeatFirst('s0');
      foldTools().setRepeatLast('s1');
    });
    const op = await until(
      () => seen?.view.range?.last === 's1' && seen.view.phase.kind === 'ready' && previewed(),
      'the preview'
    );
    expect(op.steps.map((entry) => entry.op.kind)).toEqual(['precrease', 'valley']);
    act(() => {
      expect(seen!.primary()).toBe(true);
    });
    await until(() => steps().length === 4, 'the inserted repeat');
    expect(insertStep).toHaveBeenCalledOnce();
    const inserted = steps().find((each) => !['s0', 's1', 's2'].includes(each.id))!;
    expect(inserted).toMatchObject({ parent: 's1', op: { kind: 'repeat', steps: op.steps } });
    expect(steps().find((each) => each.id === 's2')?.parent).toBe(inserted.id);
    await until(
      () => selectFoldNode(session.store.getState(), 's2')?.status === 'ok',
      's2 folded again'
    );
    expect(analytics.added).toEqual([
      ['repeat', { repeat: expect.objectContaining({ mode: 'grouped', count: 2 }) }, 'insert'],
    ]);
  });

  it('says the step it adds folds 3D paper where its range raises the paper (R19, T1)', async () => {
    // T1: the right flap raised along x = ¾ to 90°, and that raise repeated across the middle.
    const raise: FoldOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0.75, 0],
          [0.75, 1],
        ],
      },
      moving: [0.9, 0.5],
      seed: { scope: 'all' },
      angle: 90,
      on: [0.9, 0.5],
    };
    const raised: FoldSequenceDocument = {
      ...document,
      id: 'repeat-raised',
      steps: [{ id: 'r0', parent: null, op: raise }],
    };
    act(() => {
      useWorkspaceStore
        .getState()
        .installFoldSequences(
          [{ document: raised, readOnlyRaw: null }],
          withFoldCursor(initialFoldReaderState(raised.id), raised, 'r0')
        );
    });
    await until(
      () =>
        session.store.getState().cursor === 'r0' &&
        selectFoldCursorNode(session.store.getState()).status === 'ok',
      'the raise'
    );
    act(() => {
      foldTools().setRepeatAxis(MIDDLE);
      foldTools().selectTool('repeat');
    });
    await act(async () => root.render(<Probe />));
    // The range is the raise on screen.
    await until(
      () => seen?.view.range?.first === 'r0' && seen.view.phase.kind === 'ready' && previewed(),
      'the repeat of the raise'
    );
    act(() => {
      expect(seen!.primary()).toBe(true);
    });
    await until(() => analytics.added.length > 0, 'the added repeat');
    expect(analytics.added).toEqual([
      ['repeat', { repeat: expect.objectContaining({ mode: 'grouped', paper: '3d' }) }, 'append'],
    ]);
  });

  it('prepares anew when the axis changes, letting the last preview go', async () => {
    const axes = await taken(MIDDLE);
    await until(() => seen?.view.phase.kind === 'ready' && previewed(), 'the first preview');
    const other = axes.findIndex((axis) => !isMiddle(axis));
    act(() => seen!.verbs.setAxis(other));
    await until(() => seen?.view.axis === other, 'the other axis');
    // At once: the last preview let go, and the new one on its way.
    expect(seen!.view.phase.kind).toBe('preparing');
    expect(seen!.step).toBeNull();
    expect(previewed()).toBeNull();
    // Whatever that axis makes of the range, it is the one prepared.
    await until(() => seen && seen.view.phase.kind !== 'preparing', 'the new preparation');
    const op = previewed();
    if (op) expect(sameRepeatLine(op.axis, axes[other]!.sheet)).toBe(true);
  });

  it('takes the axis last chosen from one repeat to the next', async () => {
    const axes = await taken();
    // Before any is chosen, the first verified axis whose repeat lands: here the first.
    await until(
      () => seen?.view.states?.every((state) => state.kind !== 'unknown'),
      'every axis prepared'
    );
    expect(seen!.view.axis).toBe(0);
    // Another axis whose repeat lands.
    const other = seen!.view.states!.findIndex((state, k) => k > 0 && state.kind === 'lands');
    expect(other).toBeGreaterThan(0);
    act(() => seen!.verbs.setAxis(other));
    await until(() => seen?.view.axis === other, 'the axis chosen');
    const chosen = axes[other]!.sheet;
    // Put down and taken up again: the axis chosen is taken again, the range back to the step on screen.
    act(() => {
      foldTools().putDown();
    });
    act(() => foldTools().selectTool('repeat'));
    await until(
      () => seen?.view.range?.first === 's1' && seen.view.axes !== null,
      'the axes of the range of one'
    );
    // Whether or not that range has the axis, it stays the one remembered.
    expect(foldTools().store.getState().repeatAxis).toEqual(chosen);
    act(() => {
      foldTools().setRepeatFirst('s0');
      foldTools().setRepeatLast('s1');
    });
    await until(
      () =>
        seen?.view.range?.first === 's0' &&
        seen.view.range.last === 's1' &&
        seen.view.axes !== null,
      'the axes again'
    );
    expect(seen!.view.axis).toBe(other);
  });

  it('takes a line drawn along a verified axis, read on the top layer under it, and refuses one that is none', async () => {
    const axes = await taken();
    const middle = axes.findIndex(isMiddle);
    const other = axes.findIndex((axis) => !isMiddle(axis));
    act(() => seen!.verbs.setAxis(other));
    await until(() => seen?.view.axis === other, 'another axis');
    expect(foldTools().store.getState().repeatAxisSource).toBe('listed');
    // Along the middle axis, as the folded pane shows it: taken, drawn on the folded pane, and the line let go.
    const shown = sceneLineOf(picking!.scene.view_transform, MIDDLE);
    draw(...along(shown));
    await until(
      () => seen?.view.axis === middle && foldTools().store.getState().picks.length === 0,
      'the drawn axis'
    );
    expect(foldTools().store.getState().repeatAxisSource).toBe('drawn_folded');
    expect(seen!.view.drawn).toBeNull();
    expect(seen!.marks?.drawn).toBeNull();
    // A degree off the middle: no axis, so refused, and the middle offered in its place.
    const tilt = Math.PI / 180;
    const tilted: FoldModelLine = {
      n: [
        shown.n[0] * Math.cos(tilt) - shown.n[1] * Math.sin(tilt),
        shown.n[0] * Math.sin(tilt) + shown.n[1] * Math.cos(tilt),
      ],
      d: shown.d,
    };
    draw(...along(tilted));
    await until(() => seen?.view.drawn, 'the refusal');
    expect(seen!.view.drawn).toEqual({ nearest: middle, line: true });
    // The canvas draws the refused line where it was drawn; the axis taken stays.
    expect(seen!.marks?.drawn?.pane).toBe('folded');
    expect(seen!.view.axis).toBe(middle);
    // Counted as refused, with the paper the repeat would fold (R19).
    expect(analytics.refused).toContainEqual(['repeat_axis_drawn', 'repeat', 'flat']);
  });

  it('asks a line drawn on a 3D picture for its roots in the state the picture shows, by its first pick’s face (fold-3d-repeat §6)', async () => {
    // The picture shows a state other than the step on screen (s1), as a tool's landed preview does: here s0's.
    const shown = selectFoldNode(session.store.getState(), 's0')?.state;
    const onScreen = selectFoldCursorNode(session.store.getState()).state;
    if (!shown || !onScreen) throw new Error('no states');
    expect(shown.id).not.toBe(onScreen.id);
    placedFor = { map: null, state: shown };
    act(() => foldTools().selectTool('repeat'));
    await act(async () => root.render(<PlacedProbe />));
    // Axiom 1 through two points of the 3D pane, the first made on a face of the plane at `on`.
    const on: SheetPoint = [0.3, 0.6];
    const point = (sheet: SheetPoint, placed?: FoldPickPlaced): FoldPick => ({
      kind: 'point',
      pane: 'folded',
      provenance: 'vertex',
      sheet,
      mark: null,
      scene: { x: sheet[0], y: sheet[1] },
      ...(placed ? { placed } : {}),
    });
    act(() =>
      foldTools().store.setState({
        lineMode: 'axiom-1',
        picks: [point([0, 0], { plane: 0, on, seen: 'front' }), point([1, 1])],
      })
    );
    const [state, line, hint, given] = await until(() => rootsAsked[0], 'the roots asked');
    expect(state).toBe(shown.id);
    expect(line).toEqual({
      via: 'axiom',
      axiom: 1,
      inputs: [
        { kind: 'point', at: [0, 0] },
        { kind: 'point', at: [1, 1] },
      ],
    });
    expect(hint).toBeNull();
    expect(given).toEqual(on);
    // The answer read inside act, before the next test.
    await act(async () => settle(5));
  });

  it('previews an axis under the pointer in the taken one’s place, and takes it back when the pointer leaves', async () => {
    const axes = await taken(MIDDLE);
    const middle = axes.findIndex(isMiddle);
    const other = axes.findIndex((axis) => !isMiddle(axis));
    const first = await until(
      () => seen?.view.phase.kind === 'ready' && previewed(),
      'the preview of the middle'
    );
    expect(sameRepeatLine(first.axis, MIDDLE)).toBe(true);
    act(() => seen!.verbs.hoverAxis(other));
    expect(seen!.view.hovered).toBe(other);
    expect(seen!.marks).toMatchObject({ taken: middle, hovered: other });
    const hovered = await until(
      () => previewed() && !sameRepeatLine(previewed()!.axis, MIDDLE) && previewed(),
      'the hovered preview'
    );
    expect(sameRepeatLine(hovered.axis, axes[other]!.sheet)).toBe(true);
    // The axis taken stays the one chosen.
    expect(seen!.view.axis).toBe(middle);
    act(() => seen!.verbs.hoverAxis(null));
    await until(() => previewed() && sameRepeatLine(previewed()!.axis, MIDDLE), 'the middle again');
  });

  it('on Escape stops the preparation in the engine, then lets go of a line drawn, then is put down', async () => {
    const live = engine.live();
    const history = useWorkspaceStore.getState().foldHistory.past.length;
    engine.pause(true);
    await taken(MIDDLE);
    // In the middle of the preparation it began of its own accord: paused between engine calls, holding a trial state.
    await untilHolding(live);
    expect(seen?.view.phase.kind).toBe('preparing');
    // A line drawn while it prepares, that is no axis.
    draw({ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.3 });
    await until(() => seen?.view.drawn, 'the refused line');

    act(() => {
      expect(seen!.cancel()).toBe(true);
    });
    engine.pause(false);
    engine.resume();
    await until(() => seen?.view.phase.kind === 'stopped', 'the stop');
    expect(engine.live()).toBe(live);
    expect(useWorkspaceStore.getState().foldHistory.past).toHaveLength(history);
    expect(useWorkspaceStore.getState().foldSequences[0]!.document.steps).toHaveLength(2);
    expect(session.store.getState().pending.status).toBe('idle');
    // Stopped, it is not prepared again until asked.
    await act(async () => settle(20));
    expect(seen?.view.phase.kind).toBe('stopped');
    expect(foldTools().store.getState()).toMatchObject({ tool: 'repeat' });
    expect(foldTools().store.getState().picks).toHaveLength(2);

    // Then the line drawn goes, Repeat still in hand.
    act(() => {
      expect(seen!.cancel()).toBe(true);
    });
    expect(foldTools().store.getState()).toMatchObject({ tool: 'repeat', picks: [] });
    // Nothing is under way now: Escape puts Repeat down.
    act(() => {
      seen!.cancel();
    });
    expect(foldTools().store.getState().tool).toBe('valley');
  });

  it('stops on Escape while the axes are still being prepared, as the window shows it preparing', async () => {
    const live = engine.live();
    engine.pause(true);
    await taken(MIDDLE);
    // The axes prepared up front, the remembered one first, held between engine calls: shown as preparing,
    // and stopped by Escape, not put down.
    expect(seen!.view.phase.kind).toBe('preparing');
    act(() => {
      expect(seen!.cancel()).toBe(true);
    });
    expect(seen!.view.phase.kind).toBe('stopped');
    expect(foldTools().store.getState().tool).toBe('repeat');
    engine.pause(false);
    engine.resume();
    // Past the pause: nothing prepared, nothing previewed, every trial state let go.
    await act(async () => new Promise((done) => setTimeout(done, 2 * REPEAT_PREPARE_DELAY_MS)));
    expect(seen!.view.phase.kind).toBe('stopped');
    expect(previewed()).toBeNull();
    await until(() => engine.live() === live, 'the trial states to go');
  });

  it('prepares again on Enter once stopped', async () => {
    const live = engine.live();
    engine.pause(true);
    await taken(MIDDLE);
    await untilHolding(live);
    act(() => {
      seen!.cancel();
    });
    engine.pause(false);
    engine.resume();
    await until(() => seen?.view.phase.kind === 'stopped', 'the stop');
    act(() => {
      expect(seen!.primary()).toBe(true);
    });
    await until(() => seen?.view.phase.kind === 'ready' && previewed(), 'the preview');
  });

  it('stops the preparation in the engine when Repeat is put down under it', async () => {
    const live = engine.live();
    engine.pause(true);
    await taken(MIDDLE);
    await untilHolding(live);
    act(() => foldTools().selectTool('mountain'));
    engine.pause(false);
    engine.resume();
    await until(() => engine.live() === live, 'the trial states to go');
    expect(seen).toBeNull();
  });

  it('opens on the one axis whose repeat lands — behind — the other offered disabled, with why, on the list and the panes', async () => {
    // The repeat-behind regression: a preliminary base, the front flap's kites and petal fold. Across the
    // other diagonal the range mirrors the front flap onto itself, and is refused at its first operation.
    const project = parseNativeProjectFile(
      readFileSync(
        resolve(process.cwd(), '../../tests/fixtures/fold-regressions/repeat-behind-diagonal.osf'),
        'utf8'
      )
    );
    const saved = readFoldSequences(project.workspace.foldSequences)[0]!.document;
    const bird: FoldSequenceDocument = {
      ...saved,
      steps: saved.steps.filter((step) => !isLockedStep(step) && step.op.kind !== 'repeat'),
    };
    const petal = bird.steps.at(-1)!.id;
    act(() => {
      useWorkspaceStore
        .getState()
        .installFoldSequences(
          [{ document: bird, readOnlyRaw: null }],
          withFoldCursor(initialFoldReaderState(bird.id), bird, petal)
        );
    });
    await until(
      () =>
        session.store.getState().cursor === petal &&
        selectFoldCursorNode(session.store.getState()).status === 'ok',
      'the bird base replay'
    );
    // The same-side axis remembered from before: it is not the one taken, since its repeat does not land.
    act(() => {
      foldTools().setRepeatAxis({ n: [Math.SQRT1_2, Math.SQRT1_2], d: Math.SQRT1_2 });
      foldTools().selectTool('repeat');
    });
    await act(async () => root.render(<Probe />));
    act(() => {
      foldTools().setRepeatFirst(bird.steps.at(-3)!.id);
      foldTools().setRepeatLast(petal);
    });
    await until(
      () =>
        seen?.view.range?.count === 3 &&
        seen.view.states?.length === 2 &&
        seen.view.states.every((state) => state.kind !== 'unknown'),
      'both axes prepared'
    );
    const behind = seen!.view.axes!.findIndex((axis) => axis.side === 'behind');
    const same = 1 - behind;
    expect(seen!.view.states![behind]!.kind).toBe('lands');
    expect(seen!.view.states![same]!).toMatchObject({ kind: 'refused', step: 0 });
    expect(seen!.view.axis).toBe(behind);
    await until(
      () => seen?.view.phase.kind === 'ready' && previewed(),
      'the repeat behind previewed'
    );
    expect(previewed()!.side).toBe('behind');
    // The window: the axis taken is the one that lands, the other there but disabled, with its reason.
    const view: FoldToolWindowView = {
      tool: 'repeat',
      lineMode: 'crease',
      readOnly: null,
      picks: 0,
      preview: null,
      freeLineSnap: false,
      repeat: seen!.view,
    };
    const model = foldToolWindow(
      i18n.t.bind(i18n),
      view,
      { repeat: seen!.verbs } as unknown as FoldToolWindowVerbs,
      { coarse: false, alt: 'Option' }
    )!;
    expect(model.repeat?.axis.value).toBe(String(behind));
    // Each named as the folded pane shows it. The base was turned over on its way (step 4), so the sheet's
    // diagonal from the bottom left corner to the top right, the axis behind, runs from top left to bottom right.
    expect(seen!.view.foldedView).toMatchObject({ flipped: true });
    expect(seen!.view.axes![behind]!.sheet.n[0] + seen!.view.axes![behind]!.sheet.n[1]).toBeCloseTo(
      0
    );
    expect(model.repeat?.axis.options[behind]).toEqual({
      id: String(behind),
      label: 'Diagonal, top left to bottom right',
    });
    expect(model.repeat?.axis.options[same]).toMatchObject({
      id: String(same),
      label: 'Diagonal, bottom left to top right',
      disabled: true,
    });
    expect(model.repeat?.axis.options[same]!.description).toMatch(/^Stops at operation 1: /);
    expect(model.footer?.commit.label).toBe('Repeat behind');
    expect(model.refusal).toBeNull();
    // Taking the refused axis does nothing; on the panes it is drawn dimmer, and never under the pointer.
    act(() => seen!.verbs.setAxis(same));
    expect(seen!.view.axis).toBe(behind);
    expect(seen!.marks).toMatchObject({ taken: behind, refused: [same] });
  });

  it('offers a range on a flat step folded from a 3D state, the 3D step among its starts and ends (fold-3d-repeat R1)', async () => {
    // The right half raised to 90°, then the left half folded flat onto it: a flat step whose state before it is 3D.
    const project = parseNativeProjectFile(
      readFileSync(
        resolve(process.cwd(), '../../tests/fixtures/fold-examples/raise-flap-3d.osf'),
        'utf8'
      )
    );
    const raised = readFoldSequences(project.workspace.foldSequences)[0]!.document;
    const [raise, flat] = [raised.steps[0]!.id, raised.steps[1]!.id];
    act(() => {
      useWorkspaceStore
        .getState()
        .installFoldSequences(
          [{ document: raised, readOnlyRaw: null }],
          withFoldCursor(initialFoldReaderState(raised.id), raised, flat)
        );
    });
    const landedFlat = () => {
      const snapshot = session.store.getState();
      return snapshot.cursor === flat &&
        snapshot.nodes.get(raise)?.summary &&
        snapshot.nodes.get(flat)?.summary
        ? snapshot
        : null;
    };
    const snapshot = await until(landedFlat, 'the raised and the flat step');
    expect(snapshot.nodes.get(raise)!.summary!.spatial).toBeTruthy();
    expect(snapshot.nodes.get(flat)!.summary!.spatial).toBeFalsy();
    act(() => foldTools().selectTool('repeat'));
    await act(async () => root.render(<Probe />));
    await act(async () => settle(2));
    // By default the range is the step on screen, its axes found on the raise before it; either step may start it.
    // Whether an axis is found there, and lands, is the preparation's to say, not the range's.
    expect(seen!.view.range).toMatchObject({ first: flat, last: flat, count: 1 });
    expect(seen!.view.range!.starts.map((entry) => entry.id)).toEqual([raise, flat]);
    expect(seen!.view.phase.kind).not.toBe('unavailable');
    /** The phase a range ends in, once its axes are found and each is prepared; null until then. */
    const ended = () => {
      const view = seen?.view;
      if (!view?.axes || view.states?.some((state) => state.kind === 'unknown')) return null;
      const { phase } = view;
      return phase.kind === 'blocked' ||
        phase.kind === 'failed' ||
        (phase.kind === 'ready' && !phase.busy) ||
        (phase.kind === 'choosing' && !phase.waiting)
        ? phase
        : null;
    };
    // The raise's axes are asked as the app's worker asks them (`repeatAxesAt`): whether it finds any is its to
    // say, but the range's source is read, never unavailable.
    const byDefault = await until(ended, 'the default range prepared');
    expect(byDefault.kind === 'failed' ? byDefault.stop.code : null).not.toBe('repeat_unavailable');
    const shown = () => {
      const view: FoldToolWindowView = {
        tool: 'repeat',
        lineMode: 'crease',
        readOnly: null,
        picks: 0,
        preview: null,
        freeLineSnap: false,
        repeat: seen!.view,
      };
      return foldToolWindow(
        i18n.t.bind(i18n),
        view,
        { repeat: seen!.verbs } as unknown as FoldToolWindowVerbs,
        { coarse: false, alt: 'Option' }
      )!;
    };
    // The window offers both as starts, the 3D one as the flat one, and its range is set from the start.
    expect(shown().steps).toMatchObject({ value: flat, disabled: false });
    expect(shown().steps!.options).toEqual([
      { id: raise, label: expect.any(String) },
      { id: flat, label: expect.any(String) },
    ]);
    expect(shown().instructions.current).toBeGreaterThan(0);
    // The raise taken as the start ends the range too, from the flat sheet; it may end at the flat step instead.
    act(() => seen!.verbs.setFirst(raise));
    await until(
      () => seen?.view.range?.first === raise && seen.view.range.last === raise,
      'the range from the raise'
    );
    expect(seen!.view.range!.ends.map((entry) => entry.id)).toEqual([raise, flat]);
    act(() => seen!.verbs.setLast(flat));
    await until(
      () => seen?.view.range?.last === flat,
      'the range from the raise through the flat step'
    );
    expect(seen!.view.range!.count).toBe(2);
    expect(shown().repeat?.end).toMatchObject({ value: flat, disabled: false });
    // Whether it lands across each of the sheet's axes is the preparation's to say: whatever it says, let it say it.
    await until(ended, 'every axis of the range prepared');
  });

  it('repeats a range that ends before the step on screen, after it: the corner fold again, across the other center line', async () => {
    // The corner fold repeated across the vertical middle, added as step 3.
    await taken(MIDDLE);
    await until(() => seen?.view.phase.kind === 'ready' && previewed(), 'the first repeat');
    act(() => {
      expect(seen!.primary()).toBe(true);
    });
    await until(() => steps().length === 3, 'the first repeat added');
    const first = steps()[2]!;
    await until(
      () =>
        session.store.getState().cursor === first.id &&
        selectFoldCursorNode(session.store.getState()).status === 'ok',
      'the first repeat on screen'
    );
    // Repeat again: with a Repeat on screen, the range is the one it repeated, s0 through s1 — never the Repeat itself.
    const horizontal: FoldModelLine = { n: [0, 1], d: 0.5 };
    act(() => {
      foldTools().setRepeatAxis(horizontal);
      foldTools().selectTool('repeat');
    });
    await until(
      () => seen?.view.range?.first === 's0' && seen.view.range.last === 's1',
      'the range the repeat on screen repeated'
    );
    // The corner fold alone — the range s1 through s1, two steps before the one on screen — across the horizontal
    // middle, to the bottom right corner: the start chosen, which is the end too.
    act(() => foldTools().setRepeatFirst('s1'));
    await until(
      () =>
        seen?.view.range?.first === 's1' &&
        seen.view.range.last === 's1' &&
        seen.view.axes !== null,
      'the range s1 through s1'
    );
    // It may end at its first step, or at any after it through the step on screen.
    expect(seen!.view.range!.ends.map((entry) => entry.id)).toEqual(['s1', first.id]);
    expect(seen!.view.range!.count).toBe(1);
    const op = await until(
      () => seen?.view.phase.kind === 'ready' && previewed(),
      'the second repeat'
    );
    expect(sameRepeatLine(op.axis, horizontal)).toBe(true);
    expect(op.steps).toHaveLength(1);
    // Its source is the range — whose revision is the last step's path — and it is folded from the step on screen.
    const nodes = session.store.getState().nodes;
    expect(op.source).toEqual({ first: 's1', last: 's1', revision: nodes.get('s1')!.path });
    expect(op.parentState).toBe(nodes.get(first.id)!.fingerprint);
    act(() => {
      expect(seen!.primary()).toBe(true);
    });
    await until(() => steps().length === 4, 'the second repeat added');
    expect(steps()[3]).toMatchObject({
      parent: first.id,
      op: { kind: 'repeat', source: { first: 's1', last: 's1' } },
    });
  });

  it('on a Repeat, repeats the range it repeated across an axis that lands, and again on the Repeat that adds', async () => {
    // The repeat-after-repeat regression: the diagonals precreased, the bottom right corner folded onto the center,
    // and that fold repeated across the diagonal y = x, to the top left corner. On that Repeat, Repeat took the
    // Repeat itself as its range, which it never mirrors, so the corners left could not be folded alike.
    const project = parseNativeProjectFile(
      readFileSync(
        resolve(process.cwd(), '../../tests/fixtures/fold-regressions/repeat-after-repeat.osf'),
        'utf8'
      )
    );
    const blintz = readFoldSequences(project.workspace.foldSequences)[0]!.document;
    const [, , corner, repeated] = blintz.steps.map((step) => step.id);
    act(() => {
      useWorkspaceStore
        .getState()
        .installFoldSequences(
          [{ document: blintz, readOnlyRaw: null }],
          withFoldCursor(initialFoldReaderState(blintz.id), blintz, repeated!)
        );
    });
    const onScreen = async (id: string, what: string) => {
      await until(
        () =>
          session.store.getState().cursor === id &&
          selectFoldCursorNode(session.store.getState()).status === 'ok',
        what
      );
      return selectFoldCursorNode(session.store.getState()).state!.id;
    };
    await onScreen(repeated!, 'the replay');
    const vertical = MIDDLE;
    const horizontal: FoldModelLine = { n: [0, 1], d: 0.5 };
    const axisOf = (line: FoldModelLine) =>
      seen!.view.axes!.findIndex((axis) => sameRepeatLine(axis.sheet, line));
    const prepared = () =>
      seen?.view.range &&
      seen.view.states?.length === 4 &&
      seen.view.states.every((state) => state.kind !== 'unknown');
    // The diagonal the corner fold was just repeated across, remembered: its repeat lands nowhere now.
    act(() => {
      foldTools().setRepeatAxis({ n: [-Math.SQRT1_2, Math.SQRT1_2], d: 0 });
      foldTools().selectTool('repeat');
    });
    await act(async () => root.render(<Probe />));
    await until(prepared, 'every axis prepared');
    // The corner fold alone, from the precreased square. Across a center line it folds a corner still flat onto the
    // center; across a diagonal, a corner already folded, refused. The one taken lands: the vertical middle, listed first.
    expect(seen!.view.range).toMatchObject({ first: corner, last: corner, count: 1 });
    const lands = seen!.view.states!.flatMap((state, k) => (state.kind === 'lands' ? [k] : []));
    expect(lands).toEqual([axisOf(vertical), axisOf(horizontal)].sort((a, b) => a - b));
    expect(seen!.view.axis).toBe(axisOf(vertical));
    const across = await until(
      () => seen?.view.phase.kind === 'ready' && previewed(),
      'the repeat across the vertical middle'
    );
    expect(across.source).toMatchObject({ first: corner, last: corner });
    expect(sameRepeatLine(across.axis, vertical)).toBe(true);
    act(() => {
      expect(seen!.primary()).toBe(true);
    });
    await until(() => steps().length === 5, 'the repeat across the vertical middle added');
    await onScreen(steps()[4]!.id, 'that repeat on screen');
    // On the Repeat just added: the corner fold again, and the one corner left, across the horizontal middle.
    act(() => foldTools().selectTool('repeat'));
    await until(
      () => prepared() && seen!.view.range!.first === corner,
      'every axis prepared again'
    );
    expect(seen!.view.range).toMatchObject({ first: corner, last: corner, count: 1 });
    expect(seen!.view.axis).toBe(axisOf(horizontal));
    await until(
      () => seen?.view.phase.kind === 'ready' && previewed(),
      'the repeat across the horizontal middle'
    );
    act(() => {
      expect(seen!.primary()).toBe(true);
    });
    await until(() => steps().length === 6, 'the repeat across the horizontal middle added');
    const last = await onScreen(steps()[5]!.id, 'the last repeat on screen');
    // Every corner on the center.
    const scene = engine.scene(last);
    const center = sheetToScene(scene, [0.5, 0.5])!;
    for (const at of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      const folded = sheetToScene(scene, at)!;
      expect(
        Math.hypot(folded.x - center.x, folded.y - center.y),
        `${at.join(', ')} on the center`
      ).toBeLessThan(1e-9);
    }
  });
});
