import type { TFunction } from 'i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sequenceOf, step, valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldStepNode } from '../../fold/document/foldSequenceDocument';
import { foldNodeSentenceStep } from '../../fold/sequence/foldSentenceStep';
import { foldPathEntries } from '../../fold/sequence/foldSequencePath';
import type { FoldSession } from '../../fold/session/foldSession';
import { FOLD_PENDING_NODE, type FoldSessionNode } from '../../fold/session/foldSessionState';
import { capturedSpreadFailed } from '../capture/captureFolded';
import { DEFAULT_LAYER_SPREAD } from '../document/diagramDocument';
import { foldStepSource, scenePicture } from '../document/diagramSteps.fixtures';
import { foldSendTargets } from './foldBrowserActions';
import {
  captureFoldTarget,
  FOLD_PULL_RENDER,
  foldBrowserCards,
  foldPullRender,
  pullFoldTargets,
  sentFoldStep,
} from './foldPull';
import type { FoldStepCaptureRequest, FoldStepCaptureResult } from './foldStepCapture';

/** The session's captures, stubbed: each answers as the test says. */
const capture = vi.hoisted(() => ({
  calls: [] as FoldStepCaptureRequest[],
  answer: (_request: FoldStepCaptureRequest): Promise<FoldStepCaptureResult> =>
    Promise.reject(new Error('unset')),
}));
vi.mock('./foldStepCapture', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./foldStepCapture')>()),
  captureFoldStep: (_session: unknown, request: FoldStepCaptureRequest) => {
    capture.calls.push(request);
    return capture.answer(request);
  },
}));

const t = ((
  _key: string,
  fallback: string | Record<string, unknown>,
  options?: Record<string, unknown>
) => {
  const text = typeof fallback === 'string' ? fallback : String(fallback.defaultValue ?? _key);
  return text.replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
    String((options ?? (typeof fallback === 'object' ? fallback : {}))[name] ?? '')
  );
}) as unknown as TFunction;

const TURN: FoldStepNode = step('fstep-2', 'fstep-1', { kind: 'turn', axis: 'vertical' });
const NODES: FoldStepNode[] = [
  step('fstep-1', null, valleyAt(0.5)),
  TURN,
  step('fstep-3', 'fstep-2', valleyAt(0.25)),
  step('fstep-4', 'fstep-3', valleyAt(0.75)),
];
const SEQUENCE = sequenceOf(NODES);

const landed = (id: number): FoldSessionNode => ({
  status: 'ok',
  path: null,
  state: { generation: 0, id },
  fingerprint: `fs1:${id}`,
  summary: null,
  report: null,
  refusal: null,
});

const broken: FoldSessionNode = {
  ...FOLD_PENDING_NODE,
  status: 'broken',
  refusal: { at: 'fstep-4', code: 'no_fold' },
};

/** The path as the session has it: every step landed but the last — still folding, unless given. */
function view(last: boolean | FoldSessionNode = false, failed = false) {
  const nodes = new Map<string, FoldSessionNode>([
    ['fstep-1', landed(1)],
    ['fstep-2', landed(2)],
    ['fstep-3', landed(3)],
    ['fstep-4', last === true ? landed(4) : last === false ? FOLD_PENDING_NODE : last],
  ]);
  const entries = foldPathEntries(
    SEQUENCE,
    NODES.map((node) => node.id),
    landed(0),
    nodes,
    FOLD_PENDING_NODE
  );
  return {
    entries,
    frames: entries.map(() => null),
    document: SEQUENCE,
    words: entries.map((entry) =>
      entry.node
        ? foldNodeSentenceStep(entry.node, { parent: null, child: null, report: null })
        : { op: 'unknown' as const }
    ),
    failed,
  };
}

describe('the Fold browser’s cards (D17)', () => {
  it('lists every step after the sheet — a turn as a turn — then Finished, each with what it adds', () => {
    const cards = foldBrowserCards(t, view(true));
    expect(cards.map((card) => [card.index, card.kind, card.number])).toEqual([
      [0, 'fold', 1],
      [1, 'turn-over', null],
      [2, 'fold', 2],
      [3, 'fold', 3],
      [4, 'done', null],
    ]);
    expect(cards.map((card) => card.step)).toEqual([
      { kind: 'step', step: 'fstep-1', moment: 'before' },
      { kind: 'turn', turn: { kind: 'turn-over', axis: 'vertical' } },
      { kind: 'step', step: 'fstep-3', moment: 'before' },
      { kind: 'step', step: 'fstep-4', moment: 'before' },
      { kind: 'step', step: 'fstep-4', moment: 'after' },
    ]);
    expect(cards[1]!.sentence).toContain('Turn');
  });

  it('lists a step Fold has not landed, and offers nothing for it — nor Finished after it', () => {
    const cards = foldBrowserCards(t, view(false));
    expect(cards[3]!.step).toBeNull();
    expect(cards[4]!.step).toBeNull();
  });

  it('has the picture of a step still replaying on its way, not missing', () => {
    const cards = foldBrowserCards(t, view(false));
    expect(cards[3]!.picture).toEqual({ status: 'pending' });
    expect(cards[4]!.picture).toEqual({ status: 'pending' });
  });

  it('has no picture to wait for when nothing will land: the step broke, or the replay stopped short', () => {
    const brokenCards = foldBrowserCards(t, view(broken));
    expect(brokenCards[3]!.picture).toEqual({ status: 'none' });
    expect(brokenCards[4]!.picture).toEqual({ status: 'none' });
    const stopped = foldBrowserCards(t, view(false, true));
    expect(stopped[3]!.picture).toEqual({ status: 'none' });
    // What landed before the replay stopped is still pictured.
    expect(stopped[2]!.picture.status).toBe('landed');
  });

  it('pictures each landed card as the step it adds, in the render a pull gives it — a turn’s as the state it leaves', () => {
    const spread = { kind: 'depth' as const, amount: 0.06, toward: 'down-right' as const };
    const document = sequenceOf(
      NODES.map((node, index) => (index === 1 ? { ...node, spread } : node))
    );
    const cards = foldBrowserCards(t, { ...view(true), document });
    const pictured = cards.map((card) =>
      card.picture.status === 'landed' ? card.picture.preview : card.picture
    );
    expect(pictured.map((preview) => 'target' in preview && preview.target)).toEqual([
      { kind: 'step', step: 'fstep-1', moment: 'before' },
      { kind: 'step', step: 'fstep-2', moment: 'after' },
      { kind: 'step', step: 'fstep-3', moment: 'before' },
      { kind: 'step', step: 'fstep-4', moment: 'before' },
      { kind: 'step', step: 'fstep-4', moment: 'after' },
    ]);
    // Before the turn Fold shows no spread: the default. From the turn on, the turn's own.
    expect(pictured.map((preview) => 'render' in preview && preview.render.spread)).toEqual([
      DEFAULT_LAYER_SPREAD,
      spread,
      spread,
      spread,
      spread,
    ]);
    // Each named by its step, the moment and the state it waits for, whatever its engine handle.
    expect(
      pictured.map((preview) => 'key' in preview && preview.key.split('|').slice(0, 5).join('|'))
    ).toEqual([
      'fold-a|fstep-1||before|fs1:1',
      'fold-a|fstep-2||after|fs1:2',
      'fold-a|fstep-3||before|fs1:3',
      'fold-a|fstep-4||before|fs1:4',
      'fold-a|fstep-4||after|fs1:4',
    ]);
  });

  it('names a picture by the path to its state, once the replay has one', () => {
    const nodes = new Map<string, FoldSessionNode>([
      ['fstep-1', { ...landed(1), path: 'fh1:path-1' }],
      ['fstep-2', landed(2)],
      ['fstep-3', landed(3)],
      ['fstep-4', landed(4)],
    ]);
    const entries = foldPathEntries(
      SEQUENCE,
      NODES.map((node) => node.id),
      landed(0),
      nodes,
      FOLD_PENDING_NODE
    );
    const [first] = foldBrowserCards(t, { ...view(true), entries });
    expect(first!.picture.status === 'landed' && first!.picture.preview.key).toContain(
      '|fh1:path-1|'
    );
  });

  it('draws a merge as one card, the step it becomes: numbered first to last, the run’s picture, said for both sides', () => {
    const merges = [{ steps: ['fstep-3', 'fstep-4'], kind: 'mirror' as const }];
    const cards = foldBrowserCards(t, view(true), merges);
    expect(cards.map((card) => [card.index, card.kind, card.number, card.through])).toEqual([
      [0, 'fold', 1, undefined],
      [1, 'turn-over', null, undefined],
      [2, 'fold', 2, 3],
      [3, 'done', null, undefined],
    ]);
    expect(cards[2]!.step).toEqual({
      kind: 'step',
      step: 'fstep-3',
      through: 'fstep-4',
      moment: 'before',
    });
    // Pictured as the run is added, once its last step has landed, named by that step's state.
    const picture = cards[2]!.picture;
    expect(picture.status === 'landed' && picture.preview.target).toEqual(cards[2]!.step);
    expect(picture.status === 'landed' && picture.preview.key).toContain(
      'fold-a|fstep-3|fstep-4|before|fs1:4|'
    );
    expect(foldBrowserCards(t, view(false), merges)[2]!.picture).toEqual({ status: 'pending' });
    // The first step's kind, once, for both sides: the mirror's are not said again.
    const first = foldBrowserCards(t, view(true))[2]!.sentence;
    expect(first).toBe('Valley fold.');
    expect(cards[2]!.sentence).toBe('Valley fold on both sides.');
    // Added only once every step of it has landed.
    expect(foldBrowserCards(t, view(false), merges)[2]!.step).toBeNull();
  });

  it('draws a merge whose steps are not all on the path as its steps', () => {
    const cards = foldBrowserCards(t, view(true), [
      { steps: ['fstep-3', 'fstep-gone'], kind: 'mirror' },
    ]);
    expect(cards.map((card) => card.number)).toEqual([1, null, 2, 3, null]);
  });

  it('has no Finished for a path that only turns', () => {
    const turnOnly = sequenceOf([{ ...TURN, parent: null }]);
    const entries = foldPathEntries(
      turnOnly,
      ['fstep-2'],
      landed(0),
      new Map([['fstep-2', landed(2)]]),
      FOLD_PENDING_NODE
    );
    const cards = foldBrowserCards(t, {
      document: turnOnly,
      entries,
      frames: entries.map(() => null),
      words: entries.map(() => ({ op: 'unknown' as const })),
      failed: false,
    });
    expect(cards.map((card) => card.kind)).toEqual(['turn-over']);
  });
});

describe('a pulled step’s spread', () => {
  const depth = { kind: 'depth' as const, amount: 0.06, toward: 'down-right' as const };
  const spread = sequenceOf([
    step('fstep-1', null, valleyAt(0.5)),
    step('fstep-3', 'fstep-1', valleyAt(0.25), { spread: depth }),
    step('fstep-4', 'fstep-3', valleyAt(0.75), { spread: 'off' }),
  ]);
  const DEFAULT = { ...FOLD_PULL_RENDER, spread: DEFAULT_LAYER_SPREAD };

  it('is the spread Fold shows the state with: the parent’s before a step, the step’s own after it', () => {
    expect(foldPullRender(spread, 'fold-a', { step: 'fstep-4', moment: 'before' })).toEqual({
      ...FOLD_PULL_RENDER,
      spread: depth,
    });
    expect(foldPullRender(spread, 'fold-a', { step: 'fstep-3', moment: 'after' })).toEqual({
      ...FOLD_PULL_RENDER,
      spread: depth,
    });
  });

  it('is the default where Fold shows the state unspread: no setting, the sequence’s default off, or turned off', () => {
    // The first step folds from the sheet, with spread off by default.
    expect(foldPullRender(spread, 'fold-a', { step: 'fstep-1', moment: 'before' })).toEqual(
      DEFAULT
    );
    // Step 4 turns Fold's spread off; its state is spread all the same.
    expect(foldPullRender(spread, 'fold-a', { step: 'fstep-4', moment: 'after' })).toEqual(DEFAULT);
  });

  it('is the default for a sequence that is not the one asked for', () => {
    expect(foldPullRender(spread, 'fold-b', { step: 'fstep-4', moment: 'before' })).toEqual(
      DEFAULT
    );
    expect(foldPullRender(null, 'fold-a', { step: 'fstep-4', moment: 'before' })).toEqual(DEFAULT);
  });
});

/** The session a pull holds: the stubbed captures need nothing else of it. */
const session = {
  retain: () => () => undefined,
  store: { getState: () => ({ sequence: SEQUENCE }) },
} as unknown as FoldSession;

describe('a pull whose layers cannot all be spread', () => {
  /** A step as the capture draws it: unspread and marked so when its layers can't be spread (`captureFoldStep`). */
  const captured = (step: string, spreadFailed: boolean): FoldStepCaptureResult => ({
    status: 'captured',
    source: foldStepSource({ sequence: 'fold-a', step }),
    captured: {
      kind: 'picture',
      picture: {
        ...scenePicture(`scene-${step}`),
        ...(spreadFailed ? { spreadFailed: true as const } : {}),
      },
    },
    marks: [],
  });

  beforeEach(() => {
    capture.calls = [];
  });

  it('adds a step drawn unspread, counted apart from the steps it leaves out', async () => {
    capture.answer = (request) =>
      Promise.resolve(
        request.step === 'fstep-4'
          ? { status: 'missing' }
          : captured(request.step, request.step === 'fstep-1')
      );
    const pulled = await pullFoldTargets(
      session,
      'fold-a',
      [
        { kind: 'step', step: 'fstep-1', moment: 'before' },
        { kind: 'turn', turn: { kind: 'turn-over', axis: 'vertical' } },
        { kind: 'step', step: 'fstep-3', moment: 'before' },
        { kind: 'step', step: 'fstep-4', moment: 'before' },
      ],
      { t }
    );
    expect(pulled.spreadFailed).toBe(1);
    expect(pulled.failed).toBe(1);
    expect(pulled.sent).toHaveLength(3);
    // Each step captured once, at the default spread: Fold shows none of them spread.
    expect(capture.calls.map((request) => [request.step, request.render])).toEqual([
      ['fstep-1', { ...FOLD_PULL_RENDER, spread: DEFAULT_LAYER_SPREAD }],
      ['fstep-3', { ...FOLD_PULL_RENDER, spread: DEFAULT_LAYER_SPREAD }],
      ['fstep-4', { ...FOLD_PULL_RENDER, spread: DEFAULT_LAYER_SPREAD }],
    ]);
  });
});

describe('a step whose spread picture is too detailed to keep as a drawing', () => {
  const SPREAD = { ...FOLD_PULL_RENDER, spread: DEFAULT_LAYER_SPREAD };
  const TARGET = { kind: 'step', step: 'fstep-1', moment: 'before' } as const;
  const OVER_BUDGET = {
    kind: 'over-budget',
    scene: { bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, items: [] } as never,
    paperScale: 1,
  } as const;
  /** Too detailed spread; unspread, a drawing unless `dense`. Its source in the render asked for, as a capture's is. */
  const answering =
    (dense: boolean) =>
    (request: FoldStepCaptureRequest): Promise<FoldStepCaptureResult> =>
      Promise.resolve({
        status: 'captured',
        source: foldStepSource({ sequence: 'fold-a', step: request.step, render: request.render }),
        captured:
          dense || (request.render.mode === 'folded-flat' && request.render.spread)
            ? OVER_BUDGET
            : { kind: 'picture', picture: scenePicture(`scene-${request.step}`) },
        marks: [],
      });

  beforeEach(() => {
    capture.calls = [];
  });

  it('is captured again unspread and added, its spread kept and marked as one its layers can’t take', async () => {
    capture.answer = answering(false);
    const result = await captureFoldTarget(session, 'fold-a', TARGET, SPREAD, { t });
    expect(capture.calls.map((request) => request.render)).toEqual([SPREAD, FOLD_PULL_RENDER]);
    if (result.status !== 'captured') throw new Error(`not captured: ${JSON.stringify(result)}`);
    expect(capturedSpreadFailed(result.captured)).toBe(true);
    expect(result.source.render).toEqual(SPREAD);
    // A pull adds it, and counts it with the steps whose layers couldn't be spread: the same toast says so.
    const pulled = await pullFoldTargets(session, 'fold-a', [TARGET], { t });
    expect(pulled).toMatchObject({ failed: 0, spreadFailed: 1 });
    expect(pulled.sent).toHaveLength(1);
  });

  it('is left out, and counted as not captured, when it is too detailed unspread as well', async () => {
    capture.answer = answering(true);
    const pulled = await pullFoldTargets(session, 'fold-a', [TARGET], { t });
    expect(pulled).toEqual({ sent: [], failed: 1, spreadFailed: 0, placed: [] });
    expect(capture.calls.map((request) => request.render)).toEqual([SPREAD, FOLD_PULL_RENDER]);
  });

  it('is left out as before when the spread is Fold’s own Affine or Depth, which marks no failed spread', async () => {
    capture.answer = answering(false);
    const depth = {
      ...FOLD_PULL_RENDER,
      spread: { kind: 'depth' as const, amount: 0.06, toward: 'down-right' as const },
    };
    expect(
      sentFoldStep(await captureFoldTarget(session, 'fold-a', TARGET, depth, { t }))
    ).toBeNull();
    expect(capture.calls).toHaveLength(1);
  });

  it('is left out, never redrawn flat, when its state is drawn in 3D and too detailed to keep as a drawing', async () => {
    const spatial = {
      mode: 'folded-3d',
      side: 'front',
      camera: { yaw: 0, pitch: 0, zoom: 1 },
    } as const;
    capture.answer = (request) =>
      Promise.resolve({
        status: 'captured',
        source: foldStepSource({ sequence: 'fold-a', step: request.step, render: spatial }),
        captured: OVER_BUDGET,
        marks: [],
      });
    const result = await captureFoldTarget(session, 'fold-a', TARGET, SPREAD, { t });
    // One capture: a 3D picture has no flat spread to drop, and its render stays the 3D one it was drawn in.
    expect(capture.calls).toHaveLength(1);
    expect(result).toMatchObject({
      status: 'captured',
      source: { render: spatial },
      captured: OVER_BUDGET,
    });
    expect(sentFoldStep(result)).toBeNull();
  });
});

describe('a pull through paper standing out of flat', () => {
  beforeEach(() => {
    capture.calls = [];
  });

  it('names the steps the Diagram cannot picture, counted among those left out', async () => {
    const captured = (step: string): FoldStepCaptureResult => ({
      status: 'captured',
      source: foldStepSource({ sequence: 'fold-a', step }),
      captured: { kind: 'picture', picture: scenePicture(`scene-${step}`) },
      marks: [],
    });
    capture.answer = (request) =>
      Promise.resolve(
        request.step === 'fstep-3' ? { status: 'unknown', why: 'placed' } : captured(request.step)
      );
    const pulled = await pullFoldTargets(
      session,
      'fold-a',
      [
        { kind: 'step', step: 'fstep-1', moment: 'before' },
        { kind: 'step', step: 'fstep-3', through: 'fstep-4', moment: 'before' },
        { kind: 'step', step: 'fstep-4', moment: 'after' },
      ],
      { t }
    );
    // The run, first step to last, for the notice to name it whole.
    expect(pulled.placed).toEqual([
      { kind: 'step', step: 'fstep-3', through: 'fstep-4', moment: 'before' },
    ]);
    expect(pulled.failed).toBe(1);
    expect(pulled.sent).toHaveLength(2);
  });
});

describe('Send to Diagram from Fold (D17)', () => {
  const path = [NODES[0]!, NODES[1]!, NODES[2]!];

  it('sends the step on screen alone: the state before it, or a turn as a turn', () => {
    expect(foldSendTargets(path, 'step')).toEqual([
      { kind: 'step', step: 'fstep-3', moment: 'before' },
    ]);
    expect(foldSendTargets(path.slice(0, 2), 'step')).toEqual([
      { kind: 'turn', turn: { kind: 'turn-over', axis: 'vertical' } },
    ]);
  });

  it('sends every step to it, then Finished: the state it leaves', () => {
    expect(foldSendTargets(path, 'path')).toEqual([
      { kind: 'step', step: 'fstep-1', moment: 'before' },
      { kind: 'turn', turn: { kind: 'turn-over', axis: 'vertical' } },
      { kind: 'step', step: 'fstep-3', moment: 'before' },
      { kind: 'step', step: 'fstep-3', moment: 'after' },
    ]);
  });

  it('sends nothing from the flat sheet', () => {
    expect(foldSendTargets([], 'step')).toEqual([]);
    expect(foldSendTargets([], 'path')).toEqual([]);
  });
});

/**
 * A 3D turn (`rotate-3d`) as the Diagram draws it (`implementation-plans/fold-3d-hold-still.md`,
 * L19, L28): a turn, unnumbered, ending any merge as Turn over and Rotate do;
 * one that is a 2D turn draws that turn's symbol, and any other its own
 * state, with its words.
 */
describe('a 3D turn’s card', () => {
  // Stage 4's {0, 0, 180} and {20, 0, −30}, re-expressed in the table's axes (section 15): the same rotations.
  const PURE = step('fstep-2', 'fstep-1', {
    kind: 'rotate-3d',
    turn: { frontBack: 0, leftRight: 180, spin: 0 },
  });
  const TILT = step('fstep-4', 'fstep-3', {
    kind: 'rotate-3d',
    turn: { frontBack: 20, leftRight: -30, spin: 0 },
  });
  const TURNED = [step('fstep-1', null, valleyAt(0.5)), PURE, step('fstep-3', 'fstep-2'), TILT];
  const turned = sequenceOf(TURNED);

  function turnedView(nodes: readonly FoldStepNode[] = TURNED) {
    const entries = foldPathEntries(
      turned,
      nodes.map((node) => node.id),
      landed(0),
      new Map(nodes.map((node, at) => [node.id, landed(at + 1)])),
      FOLD_PENDING_NODE
    );
    return {
      entries,
      frames: entries.map(() => null),
      document: turned,
      words: entries.map((entry) =>
        entry.node
          ? foldNodeSentenceStep(entry.node, { parent: null, child: null, report: null })
          : { op: 'unknown' as const }
      ),
      failed: false,
    };
  }

  it('is a turn: a 2D one’s symbol, any other its state after it in words — and no Finished after that', () => {
    const cards = foldBrowserCards(t, turnedView());
    expect(cards.map((card) => [card.kind, card.number, card.step])).toEqual([
      ['fold', 1, { kind: 'step', step: 'fstep-1', moment: 'before' }],
      ['turn-over', null, { kind: 'turn', turn: { kind: 'turn-over', axis: 'vertical' } }],
      ['fold', 2, { kind: 'step', step: 'fstep-3', moment: 'before' }],
      ['turn-over', null, { kind: 'step', step: 'fstep-4', moment: 'after' }],
    ]);
    expect(cards[1]!.sentence).toBe('Turn over, side to side');
    expect(cards[3]!.sentence).toBe('Rotate: tilt 20° toward the front, 30° toward the left.');
  });

  it('still ends a path that folds after it with Finished', () => {
    const cards = foldBrowserCards(t, turnedView(TURNED.slice(0, 3)));
    expect(cards.map((card) => [card.kind, card.step])).toEqual([
      ['fold', { kind: 'step', step: 'fstep-1', moment: 'before' }],
      ['turn-over', { kind: 'turn', turn: { kind: 'turn-over', axis: 'vertical' } }],
      ['fold', { kind: 'step', step: 'fstep-3', moment: 'before' }],
      ['done', { kind: 'step', step: 'fstep-3', moment: 'after' }],
    ]);
  });

  it('is sent to the Diagram as the pull draws it, with no second card for the same state', () => {
    expect(foldSendTargets(TURNED.slice(0, 2), 'step')).toEqual([
      { kind: 'turn', turn: { kind: 'turn-over', axis: 'vertical' } },
    ]);
    expect(foldSendTargets(TURNED, 'step')).toEqual([
      { kind: 'step', step: 'fstep-4', moment: 'after' },
    ]);
    expect(foldSendTargets(TURNED, 'path')).toEqual([
      { kind: 'step', step: 'fstep-1', moment: 'before' },
      { kind: 'turn', turn: { kind: 'turn-over', axis: 'vertical' } },
      { kind: 'step', step: 'fstep-3', moment: 'before' },
      { kind: 'step', step: 'fstep-4', moment: 'after' },
    ]);
  });
});
