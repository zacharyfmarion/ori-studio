/**
 * A Fold step captured for the Diagram is worded by its kind
 * (`foldDiagramSentence`), from the strip's own reading of it (plan D17):
 * the capture reads the line a step folded along — a plain fold's report, or
 * a compound fold's — so an unfold the engine reported reads as one in both,
 * and the card the author picks says what the step it adds says.
 *
 * Over the session itself, its replay landing each step through a fake
 * engine as the bridge lands a compound fold: no plain report, the line in
 * the compound one.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import { folded3dSceneStyleKey } from '../../paper3d/folded3dScene';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_LAYER_SPREAD,
  type DiagramCpRender,
} from '../document/diagramDocument';
import { storedFoldStepSource } from '../document/diagramFile';
import { diagramPaperStyle } from '../pictures/diagramPaperStyle';
import { foldStateDiagramCamera } from './foldStep3dCamera';
import { initialFoldReaderState, withFoldCursor } from '../../fold/document/foldReaderState';
import { sequenceOf, step } from '../../fold/document/foldSequence.fixtures';
import type {
  FoldChoices,
  FoldCrimpOp,
  FoldModelLine,
  FoldOp,
  FoldPlainOp,
  FoldRepeatOp,
  FoldReverseOp,
  FoldStepNode,
} from '../../fold/document/foldSequenceDocument';
import type { FoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import {
  foldedLineOf,
  type FoldCompoundReport,
  type FoldCompoundReportBase,
} from '../../fold/engine/foldEngineCompoundWire';
import {
  isPlacedFoldScene,
  type FoldEngineOp,
  type FoldEngineOutcome,
  type FoldReport,
  type FoldPlacedScene,
  type FoldStateSummary,
  type FoldStepLanded,
} from '../../fold/engine/foldEngineWire';
import {
  diagonalHalfScene,
  diagonalStandingScene,
  squareScene,
} from '../../fold/sequence/foldScene.fixtures';
import { foldNodeSentenceStep } from '../../fold/sequence/foldSentenceStep';
import { foldStateFrame } from '../../fold/sequence/foldStateFrame';
import { createFoldSession, type FoldSession } from '../../fold/session/foldSession';
import {
  fakeFoldEngine,
  inProcessFoldRuntime,
  memoryFoldDocument,
  settle,
  type FakeFoldEngine,
} from '../../fold/session/foldSession.fixtures';
import { selectFoldNode } from '../../fold/session/foldSessionState';
import { foldStepSentence, type FoldSentenceStep } from '../../fold/stepSentence';
import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import {
  borrowFolded3dModel,
  folded3dSceneMesh,
} from '../../cp-workspace/folded/folded3dStoredScene';
import { foldDiagramSentence } from './foldDiagramSentence';
import { FOLD_PULL_RENDER } from './foldPull';
import { capturedSpreadFailed } from '../capture/captureFolded';
import {
  captureFoldStep,
  foldStepCapturedSentence,
  PLACED,
  readFoldStepCapture,
} from './foldStepCapture';
import { readFoldStep3dView } from './foldStep3dView';
import type { FoldStepPictureInput } from './foldStepPicture';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';

// A Default spread's solve, failing as one over its resource limit does: no step here is captured spread otherwise.
const spreadSolve = vi.hoisted(() => ({ released: 0 }));
vi.mock('../../layer-spread/prepareConnected', () => ({
  prepareConnected: () => {
    const promise = Promise.reject(new Error('Spread resource limit exceeded: overlap regions'));
    void promise.catch(() => {});
    return {
      promise,
      release: () => {
        spreadSolve.released += 1;
      },
    };
  },
}));

// The app's own i18next, started on the inline English defaults.
const t = i18n.t.bind(i18n);

const SQUARE: [number, number][] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

/**
 * O2 between the bottom-right corner and the top-left, listed in that order:
 * its line is the diagonal y = x, and the side the fold moves — the
 * negative one of this normal — holds the second input, the top-left corner.
 */
const AXIOM = {
  via: 'axiom',
  axiom: 2,
  inputs: [
    { kind: 'point', at: [1, 0] },
    { kind: 'point', at: [0, 1] },
  ],
} as const satisfies FoldReverseOp['line'];
const DIAGONAL: FoldModelLine = { n: [Math.SQRT1_2, -Math.SQRT1_2], d: 0 };
const SNAP = { clusters: 0, angle: 0, max_shift: 0 };

const REVERSE: FoldReverseOp = {
  kind: 'inside-reverse',
  line: AXIOM,
  moving: [0.1, 0.9],
  seed: { scope: 'all' },
};
const CRIMP: FoldCrimpOp = {
  kind: 'crimp',
  line: AXIOM,
  second: {
    via: 'free',
    through: [
      [0.2, 0],
      [1, 0.8],
    ],
  },
  crimp: 'inside',
  moving: [0.1, 0.9],
  seed: { scope: 'all' },
};

const BASE: FoldCompoundReportBase = {
  moving: [0],
  blocks: [[0]],
  created: [4],
  unfolded: [],
  refolded: [],
  reversed: [],
  split: 1,
  motion: { kind: 'visual', legs: [] },
};

/** What the bridge lands each op with: a compound report folding along the diagonal, its top-left side moving. */
function reportOf(op: FoldEngineOp): FoldCompoundReport | null {
  switch (op.kind) {
    case 'inside-reverse':
      return {
        family: 'reverse',
        ...BASE,
        line: DIAGONAL,
        side: 'negative',
        snap: SNAP,
        kind: 'inside',
        openings: [],
        whole: [],
        stored: {},
      };
    case 'crimp':
      return {
        family: 'crimp',
        ...BASE,
        first: DIAGONAL,
        side: 'negative',
        snap: SNAP,
        second: { n: [Math.SQRT1_2, -Math.SQRT1_2], d: 0.2 * Math.SQRT1_2 },
        second_side: 'negative',
        second_snap: SNAP,
        kind: 'inside',
        openings: [],
        whole: [],
        stored: {},
      };
    default:
      return null;
  }
}

let sessions: FoldSession[] = [];
/** Every fake engine the sessions' runtimes made, the newest last. */
let fakes: FakeFoldEngine[] = [];

afterEach(() => {
  for (const session of sessions) session.dispose();
  sessions = [];
  fakes = [];
  vi.useRealTimers();
});

/**
 * A session showing a sequence of one step, `op`, folded from the flat square
 * to the square folded on its diagonal: held and replayed, or with `linger`,
 * held by nothing until a capture holds it.
 */
async function sessionOf(
  op: FoldOp,
  report?: Partial<FoldReport>,
  { linger }: { linger?: number } = {}
): Promise<FoldSession> {
  const document = sequenceOf([step('fstep-1', null, op)]);
  const runtime = inProcessFoldRuntime(() => {
    const fake = fakeFoldEngine({
      compound: reportOf,
      ...(report ? { report: () => report } : {}),
    });
    fakes.push(fake);
    const folded = (state: number) => (fake.trail(state)?.length ?? 0) > 1;
    return {
      ...fake,
      scene: (state: number) => (folded(state) ? diagonalHalfScene() : squareScene()),
      summary: (state: number) => ({ ...fake.summary(state), sheet: SQUARE }),
      stepAction: () => ({ status: 'ok' as const, action: null }),
    };
  });
  const source = memoryFoldDocument({
    held: { document, readOnlyRaw: null },
    reader: withFoldCursor(initialFoldReaderState(document.id), document, 'fstep-1'),
  });
  const session = createFoldSession({ document: source, runtime, linger });
  sessions.push(session);
  if (linger === undefined) session.retain();
  await settle();
  return session;
}

/** The step as Fold's strip reads it: from the states either side and the line it folded along. */
function stripWords(session: FoldSession, op: FoldOp): FoldSentenceStep {
  const node = selectFoldNode(session.store.getState(), 'fstep-1');
  if (!node) throw new Error('no node');
  return foldNodeSentenceStep(step('fstep-1', null, op), {
    parent: foldStateFrame(squareScene()),
    child: foldStateFrame(diagonalHalfScene()),
    report: foldedLineOf(node),
  });
}

async function capturedSentence(session: FoldSession): Promise<string | undefined> {
  const result = await captureFoldStep(
    session,
    { sequence: 'fold-a', step: 'fstep-1', moment: 'before', render: FOLD_PULL_RENDER },
    { t }
  );
  if (result.status !== 'captured') throw new Error(`not captured: ${JSON.stringify(result)}`);
  return result.source.sentence;
}

describe('a Fold step captured for the Diagram, worded by its kind (D17)', () => {
  it('words an inside reverse fold as the Diagram does, from the strip’s reading of its compound report', async () => {
    const session = await sessionOf(REVERSE);
    // The session holds the line in the compound report alone, as the bridge lands one.
    expect(selectFoldNode(session.store.getState(), 'fstep-1')).toMatchObject({
      status: 'ok',
      report: null,
      compound: { family: 'reverse' },
    });
    const sentence = await capturedSentence(session);
    expect(sentence).toBe('Inside reverse fold.');
    expect(sentence).toBe(foldDiagramSentence(t, stripWords(session, REVERSE)));
    // Fold's strip still names the corners it brings together; the Diagram's picture has no letters to name.
    expect(foldStepSentence(t, stripWords(session, REVERSE))).toContain(
      'bringing the top-left corner onto the bottom-right corner'
    );
  });

  it('words a crimp by its kind', async () => {
    const session = await sessionOf(CRIMP);
    const sentence = await capturedSentence(session);
    expect(sentence).toBe('Inside crimp.');
    expect(sentence).toBe(foldDiagramSentence(t, stripWords(session, CRIMP)));
  });

  it('says an unfold stored as a valley fold along a bend unfolds, as the engine reported', async () => {
    const UNFOLD: FoldOp = {
      kind: 'valley',
      landing: { kind: 'outer' },
      line: { via: 'crease', at: [0.5, 0.5] },
      seed: { scope: 'depth', at: [0.25, 0.75], layers: 1 },
    };
    const session = await sessionOf(UNFOLD, { created: [], unfolded: [4], refolded: [] });
    const sentence = await capturedSentence(session);
    expect(sentence).toBe('Unfold.');
    expect(sentence).toBe(foldDiagramSentence(t, stripWords(session, UNFOLD)));
  });
});

describe('a Fold step captured while the session lingers', () => {
  it('captures again from the states the last capture left, replaying nothing, until the linger runs out', async () => {
    const LINGER = 60_000;
    const session = await sessionOf(REVERSE, undefined, { linger: LINGER });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const replayed = () =>
      fakes
        .flatMap((fake) => fake.log)
        .filter((call) => call === 'sheet' || call.startsWith('step:'));

    expect(await capturedSentence(session)).toBe('Inside reverse fold.');
    expect(replayed()).toEqual(['sheet', 'step:inside-reverse']);
    // The capture let go; the engine lingers, and the next capture finds every state where it was.
    expect(session.store.getState().live).toBe(false);
    expect(await capturedSentence(session)).toBe('Inside reverse fold.');
    expect(replayed()).toEqual(['sheet', 'step:inside-reverse']);

    // Once it runs out, a capture replays into a fresh engine, as every capture did before.
    await vi.advanceTimersByTimeAsync(LINGER);
    expect(await capturedSentence(session)).toBe('Inside reverse fold.');
    expect(replayed()).toEqual(['sheet', 'step:inside-reverse', 'sheet', 'step:inside-reverse']);
  });
});

describe('a Fold step captured with a Default spread its layers can’t take', () => {
  beforeEach(() => {
    spreadSolve.released = 0;
  });
  it('refuses an explicit spacing update when the solver cannot produce its replacement picture', async () => {
    const session = await sessionOf(REVERSE);
    const render = {
      ...FOLD_PULL_RENDER,
      spread: { ...DEFAULT_CONNECTED_SPREAD, version: 3 as const },
    };
    await expect(
      captureFoldStep(
        session,
        {
          sequence: 'fold-a',
          step: 'fstep-1',
          moment: 'before',
          render,
          requireSpread: true,
        },
        { t }
      )
    ).rejects.toThrow();
    expect(spreadSolve.released).toBe(1);
  });

  it('is drawn unspread and marked so, its spread kept, rather than refused its picture', async () => {
    const session = await sessionOf(REVERSE);
    const asked = { ...FOLD_PULL_RENDER, spread: DEFAULT_CONNECTED_SPREAD };
    const result = await captureFoldStep(
      session,
      { sequence: 'fold-a', step: 'fstep-1', moment: 'before', render: asked },
      { t }
    );
    if (result.status !== 'captured') throw new Error(`not captured: ${JSON.stringify(result)}`);
    expect(capturedSpreadFailed(result.captured)).toBe(true);
    expect(result.source.render).toEqual(asked);
    expect(spreadSolve.released).toBe(1);
    // The picture is the fold unspread, as one asked with no spread draws it, which is not marked.
    const plain = await captureFoldStep(
      session,
      { sequence: 'fold-a', step: 'fstep-1', moment: 'before', render: FOLD_PULL_RENDER },
      { t }
    );
    if (plain.status !== 'captured') throw new Error(`not captured: ${JSON.stringify(plain)}`);
    expect(capturedSpreadFailed(plain.captured)).toBe(false);
    const keyOf = (captured: typeof plain.captured) =>
      captured.kind === 'picture' ? captured.picture.key : null;
    expect(keyOf(result.captured)).toBe(keyOf(plain.captured));
  });
});

/** The top-left half raised along the diagonal to stand at 90°, read on the half it raises. */
const RAISE: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0, 0],
      [1, 1],
    ],
  },
  moving: [0.1, 0.9],
  seed: { scope: 'all' },
  angle: 90,
  on: [0.1, 0.9],
};

/** The same crease set to 180°: the half laid flat, as folding it flat at once does. */
const LAY_FLAT: FoldPlainOp = {
  kind: 'valley',
  line: { via: 'crease', at: [0.5, 0.5] },
  moving: [0.1, 0.9],
  seed: { scope: 'all' },
  angle: 180,
  on: [0.1, 0.9],
};

/** A Repeat after `fstep-1`, on the flat paper it lands, that raises paper to 90°: it lands 3D. */
const REPEAT: FoldRepeatOp = {
  kind: 'repeat',
  source: { first: 'fstep-1', last: 'fstep-1', revision: 'fstep-1' },
  parentState: 'fstep-1',
  axis: DIAGONAL,
  steps: [{ op: RAISE, expect: 'raised', sourceStep: 'fstep-1' }],
};

/** Two faces at 90° about one hinge: the kernel's own payload (`paper3d/__fixtures__`), so a 3D picture has paper to draw. */
const HINGE = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      'paper3d',
      '__fixtures__',
      'hinge_90.rendermodel.json'
    ),
    'utf8'
  )
) as OristudioCpFolded3dRenderModel;

/** The diagonal standing at 90°, its 3D picture the hinge's. */
function standingScene(): FoldPlacedScene {
  const scene = diagonalStandingScene();
  return {
    ...scene,
    spatial: { ...scene.spatial, render: HINGE, face_ids: [0, 1], edge_ids: [0, 1, 2, 3, 4] },
  };
}

/** A fold short of flat, or a Repeat of one, which the bridge lands as a 3D state; or a 3D turn, which only a 3D state takes. */
const standsOut = (op: FoldEngineOp): boolean =>
  op.kind === 'rotate-3d' ||
  (op.kind === 'repeat'
    ? op.steps.some((entry) => standsOut(entry.op))
    : (op.kind === 'valley' || op.kind === 'mountain') &&
      op.angle !== undefined &&
      op.angle > 0 &&
      op.angle < 180);

/** Each state the standing sessions' engines were asked the scene of, in order, and each it was asked its step's action. */
const asked = { scenes: [] as number[], actions: [] as number[] };

/**
 * A session showing `steps`, the step on screen the last, over a fake engine
 * that lands a fold short of flat as a 3D state, as the bridge does: its
 * scene a 3D state's, its summary saying so. Every other fold lands the
 * square folded on its diagonal. `calls` stand in for the fake's own.
 */
async function standingSessionOf(
  steps: readonly FoldStepNode[],
  calls: Partial<FoldEngineCalls> = {}
): Promise<FoldSession> {
  const document = sequenceOf(steps);
  const runtime = inProcessFoldRuntime(() => {
    const fake = fakeFoldEngine();
    fakes.push(fake);
    const placed = new Set<number>();
    const summaryOf = (state: number, summary: FoldStateSummary): FoldStateSummary => ({
      ...summary,
      sheet: SQUARE,
      ...(placed.has(state)
        ? { spatial: true as const, open: { mountain: 0, valley: 1, planes: 2 } }
        : {}),
    });
    const landed = <T extends FoldStepLanded>(
      op: FoldEngineOp,
      outcome: FoldEngineOutcome<T>
    ): FoldEngineOutcome<T> => {
      if (outcome.status !== 'ok') return outcome;
      if (standsOut(op)) placed.add(outcome.state);
      return { ...outcome, summary: summaryOf(outcome.state, outcome.summary) };
    };
    return {
      ...fake,
      apply: (state: number, op: FoldEngineOp, choices?: FoldChoices) =>
        landed(op, fake.apply(state, op, choices)),
      step: (state: number, op: FoldEngineOp, choices?: FoldChoices) =>
        landed(op, fake.step(state, op, choices)),
      scene: (state: number) => {
        asked.scenes.push(state);
        return placed.has(state)
          ? standingScene()
          : (fake.trail(state)?.length ?? 0) > 1
            ? diagonalHalfScene()
            : squareScene();
      },
      summary: (state: number) => summaryOf(state, fake.summary(state)),
      stepAction: (state: number) => {
        asked.actions.push(state);
        return { status: 'ok' as const, action: null };
      },
      ...calls,
    };
  });
  const source = memoryFoldDocument({
    held: { document, readOnlyRaw: null },
    reader: withFoldCursor(initialFoldReaderState(document.id), document, steps.at(-1)?.id ?? null),
  });
  const session = createFoldSession({ document: source, runtime });
  sessions.push(session);
  session.retain();
  await settle();
  return session;
}

describe('a Fold step whose paper stands out of flat, captured for the Diagram', () => {
  const read = (
    session: FoldSession,
    request: { step: string; through?: string; moment: 'before' | 'after' }
  ) => readFoldStepCapture(session, { sequence: 'fold-a', ...request }, t);
  const capture = (
    session: FoldSession,
    request: { step: string; moment: 'before' | 'after' },
    render: DiagramCpRender = FOLD_PULL_RENDER
  ) => captureFoldStep(session, { sequence: 'fold-a', ...request, render }, { t });

  it('pictures a fold short of flat on the flat paper it folds from, its words saying where it stops', async () => {
    const session = await standingSessionOf([step('fstep-1', null, RAISE)]);
    expect(selectFoldNode(session.store.getState(), 'fstep-1')).toMatchObject({
      status: 'ok',
      summary: { spatial: true },
    });
    const before = await read(session, { step: 'fstep-1', moment: 'before' });
    if (before.status !== 'ready') throw new Error(`not ready: ${JSON.stringify(before)}`);
    expect(before.input.picture.shown.spatial).toBeUndefined();
    // Its own state is 3D: its crease pattern and thumbnail are read off its creases all the same.
    expect(before.input.picture.own.scene.spatial).toBeDefined();
    expect(before.input.sentence).toBe('Valley fold to 90°.');
    const captured = await capture(session, { step: 'fstep-1', moment: 'before' });
    if (captured.status !== 'captured')
      throw new Error(`not captured: ${JSON.stringify(captured)}`);
    // Flat, as a flat fold's picture is: the asked render, no light of its own.
    expect(captured.source.render).toEqual(FOLD_PULL_RENDER);
    expect(captured.captured).toMatchObject({
      kind: 'picture',
      picture: { kind: 'scene', styleKey: null },
    });
    expect(captured.source.thumbnail.strokes.some((stroke) => stroke.role === 'valley')).toBe(true);
  });

  it('pictures the state it lands in 3D, at the state’s default view, in the diagram’s light, with no marks', async () => {
    const session = await standingSessionOf([step('fstep-1', null, RAISE)]);
    const after = await read(session, { step: 'fstep-1', moment: 'after' });
    if (after.status !== 'ready') throw new Error('not ready');
    const shown = after.input.picture.shown;
    if (!shown.spatial) throw new Error('not 3D');
    const captured = await capture(session, { step: 'fstep-1', moment: 'after' });
    if (captured.status !== 'captured')
      throw new Error(`not captured: ${JSON.stringify(captured)}`);
    // Asked flat, drawn in 3D: the render follows the state (`foldStepRenderFor`).
    expect(captured.source.render).toEqual({
      mode: 'folded-3d',
      side: 'front',
      camera: foldStateDiagramCamera(shown),
    });
    expect(captured.captured).toMatchObject({
      kind: 'picture',
      picture: {
        kind: 'scene',
        paperScale: null,
        styleKey: folded3dSceneStyleKey(diagramPaperStyle(DEFAULT_DIAGRAM_STYLE)),
      },
    });
    expect(captured.marks).toEqual([]);
    // The file reads it back as it was captured: a 3D Fold step is this build's.
    expect(storedFoldStepSource(captured.source)).toEqual(captured.source);
  });

  it('pictures a step folded from standing paper in 3D, on the paper it folds from, though it lies flat itself', async () => {
    const session = await standingSessionOf([
      step('fstep-1', null, RAISE),
      step('fstep-2', 'fstep-1', LAY_FLAT),
    ]);
    expect(selectFoldNode(session.store.getState(), 'fstep-2')?.summary?.spatial).toBeUndefined();
    const before = await read(session, { step: 'fstep-2', moment: 'before' });
    if (before.status !== 'ready') throw new Error('not ready');
    expect(before.input.picture.shown.spatial).toBeDefined();
    // The engine pictures no fold of a 3D parent: no line and arrow to lift.
    expect(before.input.picture.action).toBeNull();
    const captured = await capture(session, { step: 'fstep-2', moment: 'before' });
    expect(captured).toMatchObject({
      status: 'captured',
      source: { render: { mode: 'folded-3d', side: 'front' } },
      marks: [],
    });
    // Its state after lies flat: asked in 3D, it is drawn flat, spread as a pull spreads it.
    const flat = await capture(
      session,
      { step: 'fstep-2', moment: 'after' },
      { mode: 'folded-3d', side: 'back', camera: { yaw: 0, pitch: 0, zoom: 1 } }
    );
    expect(flat).toMatchObject({
      status: 'captured',
      source: {
        render: {
          mode: 'folded-flat',
          side: 'back',
          rotationDeg: 0,
          foldCase: 1,
          spread: DEFAULT_LAYER_SPREAD,
        },
      },
    });
  });

  it('turns a 3D picture to a view the state names, from the render’s side', async () => {
    const session = await standingSessionOf([step('fstep-1', null, RAISE)]);
    const after = await read(session, { step: 'fstep-1', moment: 'after' });
    if (after.status !== 'ready' || !after.input.picture.shown.spatial) throw new Error('not 3D');
    const shown = after.input.picture.shown;
    const posed: DiagramCpRender = {
      mode: 'folded-3d',
      side: 'back',
      camera: { yaw: 0.3, pitch: -0.2, zoom: 1.5 },
    };
    const top = await captureFoldStep(
      session,
      { sequence: 'fold-a', step: 'fstep-1', moment: 'after', render: posed, view: 'top' },
      { t }
    );
    expect(top).toMatchObject({
      status: 'captured',
      source: { render: { side: 'back', camera: foldStateDiagramCamera(shown, 'top', 'back') } },
    });
    // Without a view, the render's own camera: an orbit the author made is kept.
    const kept = await captureFoldStep(
      session,
      { sequence: 'fold-a', step: 'fstep-1', moment: 'after', render: posed },
      { t }
    );
    expect(kept).toMatchObject({ status: 'captured', source: { render: posed } });
  });

  it('pictures a 3D turn’s state at the turn view, in the turn’s words, and the fold after it there too (L19, L28)', async () => {
    // Stage 4's {20, 0, 30}, re-expressed in the table's axes (section 15): the same rotation.
    const TURN_3D: FoldOp = {
      kind: 'rotate-3d',
      turn: { frontBack: 20, leftRight: 30, spin: 0 },
    };
    const session = await standingSessionOf([
      step('fstep-1', null, RAISE),
      step('fstep-2', 'fstep-1', TURN_3D),
      step('fstep-3', 'fstep-2', LAY_FLAT),
    ]);
    const turned = await read(session, { step: 'fstep-2', moment: 'after' });
    if (turned.status !== 'ready' || !turned.input.picture.shown.spatial) throw new Error('not 3D');
    const shown = turned.input.picture.shown;
    expect(turned.input.home).toBe('turn');
    expect(turned.input.sentence).toBe('Rotate: tilt 20° toward the front, 30° toward the right.');
    const turnView = foldStateDiagramCamera(shown, 'turn');
    expect(await capture(session, { step: 'fstep-2', moment: 'after' })).toMatchObject({
      status: 'captured',
      source: {
        render: { mode: 'folded-3d', side: 'front', camera: turnView },
        sentence: 'Rotate: tilt 20° toward the front, 30° toward the right.',
      },
    });
    // The fold after it starts on the state the turn left, at the turn view, its letters read there already;
    // a card posed from above reads them there.
    const next = await read(session, { step: 'fstep-3', moment: 'before' });
    if (next.status !== 'ready') throw new Error('not ready');
    expect(next.input.home).toBe('turn');
    expect(next.input.fromAboveSentence).toBeDefined();
    expect(await capture(session, { step: 'fstep-3', moment: 'before' })).toMatchObject({
      status: 'captured',
      source: { render: { mode: 'folded-3d', camera: turnView } },
    });
    // Its Pose's Reset returns there too.
    expect(
      await readFoldStep3dView(
        session,
        { sequence: 'fold-a', step: 'fstep-3', moment: 'before' },
        t
      )
    ).toMatchObject({ home: turnView });
  });

  it('reads a 3D parent’s letters at its default view, and from above as well for a card posed so (L20)', async () => {
    const session = await standingSessionOf([
      step('fstep-1', null, RAISE),
      step('fstep-2', 'fstep-1', LAY_FLAT),
    ]);
    const before = await read(session, { step: 'fstep-2', moment: 'before' });
    if (before.status !== 'ready') throw new Error('not ready');
    expect(before.input.home).toBe('default');
    expect(before.input.fromAboveSentence).toBeDefined();

    // Which a capture keeps: the words from above for a card posed from above, from either side.
    const shown = standingScene();
    const input = {
      picture: { shown } as unknown as FoldStepPictureInput,
      sentence: 'At its default view.',
      fromAboveSentence: 'From above.',
    };
    const drawn = (camera: FoldedFigureCamera, side: 'front' | 'back' = 'front') =>
      foldStepCapturedSentence(input, { mode: 'folded-3d', side, camera });
    expect(drawn(foldStateDiagramCamera(shown, 'top'))).toBe('From above.');
    expect(drawn({ ...foldStateDiagramCamera(shown, 'top'), zoom: 2 })).toBe('From above.');
    expect(drawn(foldStateDiagramCamera(shown, 'top', 'back'), 'back')).toBe('From above.');
    expect(drawn(foldStateDiagramCamera(shown))).toBe('At its default view.');
    expect(drawn(foldStateDiagramCamera(shown, 'turn'))).toBe('At its default view.');
    expect(drawn({ yaw: 0.3, pitch: -0.2, zoom: 1 })).toBe('At its default view.');
    expect(foldStepCapturedSentence(input, FOLD_PULL_RENDER)).toBe('At its default view.');
  });

  it('pictures a Repeat from flat paper that lands 3D without its callout when the creases it changed cannot be read', async () => {
    // The square folded on its diagonal, then a Repeat that raises paper to 90°, landing 3D. The engine loses
    // the states its poses are asked of, where the creases the Repeat changed are read (`changedCreases`).
    const lost = () => {
      throw { code: 'fold_state_lost', message: 'The state was let go.' };
    };
    const session = await standingSessionOf(
      [step('fstep-1', null), step('fstep-2', 'fstep-1', REPEAT)],
      { poses: lost }
    );
    expect(selectFoldNode(session.store.getState(), 'fstep-2')).toMatchObject({
      status: 'ok',
      summary: { spatial: true },
    });
    const before = await read(session, { step: 'fstep-2', moment: 'before' });
    if (before.status !== 'ready') throw new Error(`not ready: ${JSON.stringify(before)}`);
    expect(before.input.picture.shown.spatial).toBeUndefined();
    expect(before.input.picture.repeat).toBeUndefined();
    // Pictured all the same, on the flat paper it folds from, as a mark the engine cannot give is left off.
    const captured = await capture(session, { step: 'fstep-2', moment: 'before' });
    expect(captured).toMatchObject({
      status: 'captured',
      source: { render: FOLD_PULL_RENDER },
      marks: [],
    });
  });

  it('reads the poses a Repeat landing 3D points its callout from only for the picture before it, as the state before it is', async () => {
    const posed: number[] = [];
    const lost = (state: number) => {
      posed.push(state);
      throw { code: 'fold_state_lost', message: 'The state was let go.' };
    };
    const session = await standingSessionOf(
      [step('fstep-1', null), step('fstep-2', 'fstep-1', REPEAT)],
      { poses: lost }
    );
    const parent = selectFoldNode(session.store.getState(), 'fstep-1');
    const own = selectFoldNode(session.store.getState(), 'fstep-2');
    if (!parent?.state || !own?.state) throw new Error('not landed');
    asked.scenes = [];
    // The picture after the Repeat draws no callout: it reads no scene of the state before it, and no poses.
    const after = await read(session, { step: 'fstep-2', moment: 'after' });
    if (after.status !== 'ready') throw new Error(`not ready: ${JSON.stringify(after)}`);
    expect(asked.scenes).toEqual([own.state.id]);
    expect(posed).toEqual([]);
    // The picture before it reads the state before it, and both states' poses for its callout.
    const before = await read(session, { step: 'fstep-2', moment: 'before' });
    if (before.status !== 'ready') throw new Error(`not ready: ${JSON.stringify(before)}`);
    expect(asked.scenes).toEqual([own.state.id, parent.state.id]);
    expect([...posed].sort()).toEqual([parent.state.id, own.state.id].sort());
  });

  it('reads each state’s scene once, through the session’s answers: every capture and Pose view of it gets one model object', async () => {
    const session = await standingSessionOf([step('fstep-1', null, RAISE)]);
    const node = selectFoldNode(session.store.getState(), 'fstep-1');
    if (!node?.state) throw new Error('not landed');
    asked.scenes = [];
    asked.actions = [];
    const first = await read(session, { step: 'fstep-1', moment: 'after' });
    const again = await read(session, { step: 'fstep-1', moment: 'after' });
    if (first.status !== 'ready' || again.status !== 'ready') throw new Error('not ready');
    const shown = first.input.picture.shown;
    if (!isPlacedFoldScene(shown)) throw new Error('not 3D');
    // One ask of the engine, for the state shown: the picture after the step reads no scene of the state before
    // it, and no line and arrow, which only a picture of that state draws.
    expect(asked.scenes).toEqual([node.state.id]);
    expect(asked.actions).toEqual([]);
    expect(again.input.picture.shown).toBe(shown);
    // A capture and Pose's live view read the same: the model the per-model caches are keyed on is one object.
    const captured = await capture(session, { step: 'fstep-1', moment: 'after' });
    expect(captured.status).toBe('captured');
    const view = await readFoldStep3dView(
      session,
      { sequence: 'fold-a', step: 'fstep-1', moment: 'after' },
      t
    );
    expect(view?.view.model).toBe(shown.spatial.render);
    expect(view?.view.aux).toBe(shown.spatial.aux_lines);
    expect(asked.scenes).toEqual([node.state.id]);
  });

  it('keeps a state’s mesh while it is among the few drawn from last, not for as long as the session keeps its scene', async () => {
    const session = await standingSessionOf([step('fstep-1', null, RAISE)]);
    const first = await read(session, { step: 'fstep-1', moment: 'after' });
    if (first.status !== 'ready' || !isPlacedFoldScene(first.input.picture.shown))
      throw new Error('not 3D');
    const { render, aux_lines: aux } = first.input.picture.shown.spatial;
    const mesh = folded3dSceneMesh(render, aux);
    expect(folded3dSceneMesh(render, aux)).toBe(mesh);
    // Four other states drawn from since, as the Diagram draws them: this one lets its mesh go.
    for (let drawn = 0; drawn < 4; drawn += 1) {
      const other = structuredClone(render);
      borrowFolded3dModel(other);
      folded3dSceneMesh(other, aux);
    }
    const again = await read(session, { step: 'fstep-1', moment: 'after' });
    if (again.status !== 'ready' || !isPlacedFoldScene(again.input.picture.shown))
      throw new Error('not 3D');
    // The session still keeps the state's scene, the same model; its mesh is built again, the same mesh.
    expect(again.input.picture.shown.spatial.render).toBe(render);
    const rebuilt = folded3dSceneMesh(render, aux);
    expect(rebuilt).not.toBe(mesh);
    expect(rebuilt).toEqual(mesh);
  });

  it('reads the state before a step, and its line and arrow, for a picture of that state', async () => {
    const session = await standingSessionOf([
      step('fstep-1', null, RAISE),
      step('fstep-2', 'fstep-1', LAY_FLAT),
    ]);
    const parent = selectFoldNode(session.store.getState(), 'fstep-1');
    const own = selectFoldNode(session.store.getState(), 'fstep-2');
    if (!parent?.state || !own?.state) throw new Error('not landed');
    asked.scenes = [];
    asked.actions = [];
    const before = await read(session, { step: 'fstep-2', moment: 'before' });
    if (before.status !== 'ready') throw new Error('not ready');
    expect([...asked.scenes].sort()).toEqual([parent.state.id, own.state.id].sort());
    expect(asked.actions).toEqual([own.state.id]);
    // The same scenes again, from the session's answers.
    const after = await read(session, { step: 'fstep-2', moment: 'after' });
    if (after.status !== 'ready') throw new Error('not ready');
    expect(after.input.picture.own.scene).toBe(before.input.picture.own.scene);
    expect(asked.scenes).toHaveLength(2);
  });

  it('stops a capture its signal aborted, with an AbortError, once the state is read', async () => {
    const session = await standingSessionOf([step('fstep-1', null, RAISE)]);
    const stopped = new AbortController();
    stopped.abort();
    await expect(
      captureFoldStep(
        session,
        { sequence: 'fold-a', step: 'fstep-1', moment: 'after', render: FOLD_PULL_RENDER },
        { t, signal: stopped.signal }
      )
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('leaves out a run of steps drawn as one when a state of the run stands out of flat', async () => {
    // The top-left half raised, then the other half raised to meet it: two
    // plain folds, which a run may draw as one (`foldRunCapture.ts`).
    const OTHER: FoldPlainOp = { ...RAISE, moving: [0.9, 0.1], on: [0.9, 0.1] };
    const session = await standingSessionOf([
      step('fstep-1', null, RAISE),
      step('fstep-2', 'fstep-1', OTHER),
    ]);
    expect(await read(session, { step: 'fstep-1', through: 'fstep-2', moment: 'before' })).toEqual(
      PLACED
    );
  });
});

describe('a collapse captured for the Diagram', () => {
  it.each<[string, FoldOp]>([
    ['an imported pattern', { kind: 'cp-jump', cpJson: '{}', orderJson: '[]', origin: 'cp' }],
    [
      'the Collapse tool',
      { kind: 'collapse', creases: [{ a: [0.5, 0.5], b: [1, 0], to: 'valley' }], orderJson: '{}' },
    ],
  ])('dates the creases of a collapse by what it folds: %s', async (_label, op) => {
    // The square folded on its diagonal, then a second fold, both dated as the second step's.
    const collapsed = diagonalHalfScene();
    const diagonal = collapsed.creases.find((crease) => crease.kind === 'fold')!;
    collapsed.creases = [
      ...collapsed.creases.filter((crease) => crease !== diagonal),
      { ...diagonal, made_at: 2 },
      { ...diagonal, id: 5, from: { x: 0.5, y: 0.5 }, to: { x: 1, y: 0 }, made_at: 2 },
    ];
    const states = [squareScene(), diagonalHalfScene(), collapsed];
    const session = await standingSessionOf(
      [step('fstep-1', null), step('fstep-2', 'fstep-1', op)],
      {
        scene: (state) => states[fakes.at(-1)!.trail(state)!.length - 1]!,
      }
    );
    const creasesOf = async (stepId: string, moment: 'before' | 'after') => {
      const result = await readFoldStepCapture(
        session,
        { sequence: 'fold-a', step: stepId, moment },
        t
      );
      if (result.status !== 'ready') throw new Error(`not ready: ${JSON.stringify(result)}`);
      const { own } = result.input.picture;
      return own.creases
        ?.filter(({ kind }) => kind === 'fold')
        .map(({ id, made_at }) => [id, made_at]);
    };
    expect(await creasesOf('fstep-2', 'before')).toEqual([
      [4, 1],
      [5, 2],
    ]);
    // Once folded it has no instruction to tell apart, and the engine's dates say what a fold of one line made.
    expect(await creasesOf('fstep-2', 'after')).toBeUndefined();
    expect(await creasesOf('fstep-1', 'before')).toBeUndefined();
  });
});
