/**
 * A sequence read for a video over the real engine, beside the strip showing
 * the same one: each step says what its card says, whatever the paper on
 * either side of it, has a time for each fold the engine makes of it, and
 * shows what it folds on its crease pattern.
 *
 * The engine's motion is stood in for: what is checked is what is asked of it.
 * Skipped when the bridge has not been built; CI builds it first.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { precreaseAt, sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type {
  FoldDirection,
  FoldPlainOp,
  FoldSequenceDocument,
  SheetPoint,
} from '../document/foldSequenceDocument';
import { readFoldSequences } from '../document/foldSequenceFile';
import { createFoldEngineCalls, type FoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import { createFoldEngineMotionCalls } from '../engine/foldEngineMotionCalls';
import { useFoldSequenceView, type FoldSequenceView } from '../sequence/useFoldSequenceView';
import { clearFoldStateFrames } from '../sequence/useFoldStateFrames';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import { inProcessFoldRuntime, settle } from '../session/foldSession.fixtures';
import type { FoldSentenceStep } from '../stepSentence';
import type { FoldVideoReading, FoldVideoStepRead } from './foldVideo';
import { legOf, stillOf } from './foldVideoPaper.fixtures';
import { foldVideoReader } from './foldVideoSource';

let session: FoldSession;
vi.mock('../../store/workspaceStore/foldSession', async (original) => ({
  ...(await original<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => session,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);

/** A saved sequence, by its file under `tests/fixtures`. */
function saved(file: string): FoldSequenceDocument {
  const text = readFileSync(resolve(process.cwd(), '../../tests/fixtures', file), 'utf8');
  const [held] = readFoldSequences(parseNativeProjectFile(text).workspace.foldSequences);
  if (!held) throw new Error(`${file}: no sequence`);
  return held.document;
}

/** A fold along a drawn line that leaves the paper at `point` standing. */
function raising(
  kind: FoldDirection,
  through: [SheetPoint, SheetPoint],
  point: SheetPoint,
  angle = 90
): FoldPlainOp {
  return {
    kind,
    line: { via: 'free', through },
    moving: point,
    seed: { scope: 'all' },
    landing: { kind: 'outer' },
    angle,
    on: point,
  };
}
const MIDDLE: [SheetPoint, SheetPoint] = [
  [0.5, 0],
  [0.5, 1],
];

/** The sheet turned over and half of it raised, then a corner of the half on the table, which shows its back. */
const BACK_UP = sequenceOf([
  step('turn', null, { kind: 'turn', axis: 'vertical' }),
  step('raise', 'turn', raising('mountain', MIDDLE, [0.75, 0.5])),
  step(
    'corner',
    'raise',
    raising(
      'mountain',
      [
        [0, 0.25],
        [0.25, 0],
      ],
      [0.05, 0.05]
    )
  ),
]);

/** Half the sheet raised past standing, the model tipped a little, then a corner of that half: seen from its front at the state's default view, and from its back at the view the turn's card is drawn at. */
const TIPPED = sequenceOf([
  step('raise', null, raising('valley', MIDDLE, [0.75, 0.5], 105)),
  step('tip', 'raise', { kind: 'rotate-3d', turn: { frontBack: 10, leftRight: 0, spin: 0 } }),
  step(
    'corner',
    'tip',
    raising(
      'valley',
      [
        [0.75, 0],
        [1, 0.25],
      ],
      [0.95, 0.05]
    )
  ),
]);

/** Creased along part of a line, then folded. */
const PINCHED = sequenceOf([
  step('pinch', null, {
    ...precreaseAt(0.5),
    extent: { kind: 'pinch', at: { kind: 'point', at: [0.5, 0.5] }, length: 1 / 16 },
  }),
  step('fold', 'pinch', valleyAt(0.75)),
]);

const SEQUENCES: [string, () => FoldSequenceDocument][] = [
  ['a pinch', () => PINCHED],
  ['a turn between folds', () => saved('fold-examples/chain-tuck-turn-fold.osf')],
  ['precreases and compound folds', () => saved('fold-examples/petal-fold.osf')],
  ['a Repeat of precreases', () => saved('fold-regressions/repeat-behind-diagonal.osf')],
  ['a Repeat of a pleat', () => saved('fold-regressions/repeat-big-side-pleat.osf')],
  ['an import, and back past it', () => saved('fold-regressions/unfold-to-after-import.osf')],
  ['folds on standing paper', () => saved('fold-examples/compound-folds-on-standing-paper.osf')],
];

/** The paper's motion as the engine will give it, leg for leg: a precrease, which leaves creases and folds none of them, goes there and back. */
function motionOver(calls: FoldEngineCalls) {
  const legsTo = (state: number) => {
    const { step } = calls.summary(state);
    const { creases, crease_marks = [] } = calls.scene(state);
    const made = creases.filter((crease) => crease.made_at === step);
    const left = made.length > 0 || crease_marks.some((mark) => mark.made_at === step);
    const precrease = left && made.every((crease) => crease.kind === 'flat');
    return precrease ? [legOf(), legOf()] : [legOf()];
  };
  return createFoldEngineMotionCalls(
    { still: () => stillOf([]), motion: (_from, to) => legsTo(to) },
    calls.foldsMade
  );
}

let strip: FoldSequenceView | null = null;
function Strip() {
  const view = useFoldSequenceView();
  useEffect(() => {
    strip = view;
  });
  return null;
}

/** Opens a sequence at its last step, and reads it for a video while the strip shows it. */
async function readBesideStrip(document: FoldSequenceDocument) {
  const last = document.steps.at(-1)!.id;
  act(() =>
    useWorkspaceStore
      .getState()
      .installFoldSequences(
        [{ document, readOnlyRaw: null }],
        withFoldCursor(initialFoldReaderState(document.id), document, last)
      )
  );
  const said: FoldSentenceStep[] = [];
  const steps: FoldVideoStepRead[] = [];
  const readings: FoldVideoReading[] = [];
  await act(() =>
    foldVideoReader({
      session,
      t: i18n.t.bind(i18n),
      sentence: (_t, words) => {
        said.push(words);
        return '';
      },
    })({
      studio: {
        open: async () => true,
        addStep: async (_step, read) => void steps.push(read),
        spans: async () => [],
        addDrawing: async () => undefined,
        canRecord: async () => true,
        draw: async () => null,
        record: async () => null,
        stop: async () => undefined,
      },
      signal: new AbortController().signal,
      onOpen: (reading) => readings.push(reading),
      onStep: () => {},
    })
  );
  await act(() => settle(10));
  return { said, steps, reading: readings[0]!, strip: strip! };
}

let root: Root;

describe.skipIf(!existsSync(WASM))('a sequence read for a video, beside the strip', () => {
  beforeEach(async () => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    clearFoldStateFrames();
    const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
    wasm.initSync({ module: readFileSync(WASM) });
    session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime: inProcessFoldRuntime(() => {
        const raw = new wasm.FoldEngine();
        const calls = createFoldEngineCalls(raw);
        return { ...calls, ...createFoldEngineCompoundCalls(raw), ...motionOver(calls) };
      }, wasm.fold_engine_version()),
    });
    // As the panel the strip is in holds it.
    session.retain();
    strip = null;
    root = createRoot(window.document.createElement('div'));
    act(() => root.render(<Strip />));
  });

  afterEach(() => {
    act(() => root.unmount());
    session.dispose();
  });

  it.each(SEQUENCES)('says and numbers what the strip does: %s', async (_name, sequence) => {
    const { said, steps, reading, strip } = await readBesideStrip(sequence());
    expect(reading.shown).toBe(strip.cursor - 1);
    expect(said).toEqual(strip.words.slice(1));
    expect(reading.script.steps.map((each) => each.number)).toEqual(
      strip.entries.slice(1).map((entry) => entry.number)
    );
    expect(reading.script.steps.map((each) => each.folds.length)).toEqual(
      steps.map((read) => read.legs.length)
    );
  });

  it.each([
    ['every fold a Repeat makes', 'fold-regressions/repeat-behind-diagonal.osf', 6],
    ['no more than an import folds', 'fold-regressions/collapse-person-step-28.osf', 17],
  ])('has for a step’s own on its crease pattern %s', async (_name, file, own) => {
    const { steps } = await readBesideStrip(saved(file));
    const lines = steps.at(-1)!.pattern!.items.filter((item) => item.kind === 'line');
    expect(lines.filter((line) => line.role.startsWith('diagram-'))).toHaveLength(own);
  });

  it.each([
    ['whose back shows', BACK_UP, 'valley'],
    ['a 3D turn has tipped', TIPPED, 'mountain'],
  ] as const)(
    'says a fold of paper %s by the side its card shows, as the strip does',
    async (_name, sequence, direction) => {
      const { said, strip } = await readBesideStrip(sequence);
      expect(said.at(-1)).toMatchObject({ op: 'fold', direction });
      expect(said).toEqual(strip.words.slice(1));
    }
  );
});
