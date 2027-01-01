/**
 * A diagram read into a video's studio, over the session and a fake engine that
 * is lost and refuses as the real one can. The studio only takes notes. Where a
 * step is seen from and what is drawn of it are made up here: they are for
 * `diagramVideoPose.ts` and `diagramVideoDrawing.ts` to work out, as what a step
 * drawn from a crease pattern did is for the engine to. How the paper of one step
 * becomes the next one's: `diagramVideoReader.wasm.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMat3, type Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import { initialFoldReaderState } from '../../fold/document/foldReaderState';
import { precreaseAt, sequenceOf, step, valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldSequenceDocument } from '../../fold/document/foldSequenceDocument';
import { foldStepTree, pathTo } from '../../fold/document/foldStepTree';
import type { FoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import type { FoldEngineMotionCalls } from '../../fold/engine/foldEngineMotionCalls';
import type { FoldMotionLeg, FoldStill } from '../../fold/engine/foldEngineMotionWire';
import type { FoldEngineRecogniseCalls } from '../../fold/engine/foldEngineRecogniseCalls';
import type { FoldRecognised } from '../../fold/engine/foldEngineRecogniseWire';
import type { FoldStateScene, FoldView } from '../../fold/engine/foldEngineWire';
import { diagonalHalfScene, squareScene } from '../../fold/sequence/foldScene.fixtures';
import { createFoldSession, MAX_RESTARTS, type FoldSession } from '../../fold/session/foldSession';
import {
  fakeFoldEngine,
  fakeFoldFingerprintIn,
  foldOpLabel,
  inProcessFoldRuntime,
  memoryFoldDocument,
} from '../../fold/session/foldSession.fixtures';
import type {
  FoldVideoDrawing,
  FoldVideoPose,
  FoldVideoReading,
  FoldVideoStepFound,
  FoldVideoStepRead,
  FoldVideoStudio,
} from '../../fold/video/foldVideo';
import { FOLD_VIDEO_NO_MOTION } from '../../fold/video/foldVideoPace';
import { FOLD_VIDEO_BETWEEN_MS } from '../../fold/video/foldVideoPlan';
import {
  BACK,
  legOf,
  marksOf,
  paperOf,
  poseOf,
  stillOf,
  windowOf,
} from '../../fold/video/foldVideoPaper.fixtures';
import i18n from '../../i18n';
import { builtInPaperPreset } from '../../lib/paper/paperPresets';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import type { TurnKind } from '../../lib/steps/turn';
import type { PaperFacesBackfill } from '../capture/stepPaperFaces';
import {
  createDiagram,
  createStep,
  createTurn,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramFoldStepSource,
  type DiagramStep,
} from '../document/diagramDocument';
import { cpStep, foldStepStep, linkedNow, referencesStep } from '../document/diagramSteps.fixtures';
import {
  BOOK,
  FLAT,
  foldedStep,
  patternStep,
  SHEET,
  sheetSource,
  strip,
  type Drawn,
} from '../foldLines/foldLines.fixtures';
import { capturedDiagram } from '../recognise/patternSteps.fixtures';
import { diagramVideoDrawing } from './diagramVideoDrawing';
import { diagramVideoPose } from './diagramVideoPose';
import { diagramVideoReaders } from './diagramVideoReader';

vi.mock('./diagramVideoPose', async (original) => ({
  ...(await original<typeof import('./diagramVideoPose')>()),
  diagramVideoPose: vi.fn(),
}));
vi.mock('./diagramVideoDrawing', () => ({ diagramVideoDrawing: vi.fn() }));
const poseFor = vi.mocked(diagramVideoPose);
const drawingFor = vi.mocked(diagramVideoDrawing);

/** Folded from one another in turn, the model turned over halfway, and an imported pattern last. */
const SEQUENCE = sequenceOf([
  step('a', null, valleyAt(0.1)),
  step('b', 'a', valleyAt(0.2)),
  step('t', 'b', { kind: 'turn', axis: 'vertical' }),
  step('c', 't', valleyAt(0.3)),
  step('d', 'c', precreaseAt(0.4)),
  step('i', 'd', { kind: 'cp-jump', cpJson: '', orderJson: '', origin: 'cp' }),
]);

/** Pictures of the sequence as it is, before a step folds or a run of steps, and after one has. */
const taken = (id: string, link: Partial<DiagramFoldStepSource>) =>
  linkedNow(
    [foldStepStep(id, { sequence: SEQUENCE.id, ...link })],
    SEQUENCE,
    fakeFoldFingerprintIn(SEQUENCE)
  )[0]!;
const before = (step: string, through?: string) =>
  taken(`before ${step}`, { step, moment: 'before', ...(through && { through }) });
const after = (step: string) => taken(`after ${step}`, { step, moment: 'after' });
const picture = (id = 'picture') => cpStep(id);
const turn = (kind: TurnKind, id: string) => createTurn(kind, () => id);
const over = (id = 'over') => turn({ kind: 'turn-over', axis: 'vertical' }, id);
const clockwise = (id = 'clockwise') =>
  turn({ kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } }, id);

/** Pictures of crease patterns, each with one crease more than the last: the engine tells them by how many. The fourth is of a design of its own. */
const DRAWN = ['one', 'two', 'three', 'other'];
const CREASES = [-0.25, 0, 0.25].map((at): Drawn => ['aux', [-0.5, at], [0.5, at]]);
const OTHER = [-0.3, -0.1, 0.1, 0.3].map((at): Drawn => ['valley', [at, -0.5], [at, 0.5]]);
const DIAGRAM = capturedDiagram(
  [
    ...['one', 'two', 'three'].map((name) => patternStep(name, name)),
    foldedStep('other', 'other', [{ paper: strip(-0.5, 0.5) }]),
  ],
  {
    one: CREASES.slice(0, 1),
    two: CREASES.slice(0, 2),
    three: CREASES,
    other: OTHER,
  }
);
const [one, two, three, other] = DIAGRAM.steps as [
  DiagramStep,
  DiagramStep,
  DiagramStep,
  DiagramStep,
];
const drawnIn = ({ lines }: { lines: Float64Array }) => DRAWN[lines.length / 4 - 5]!;

/** One of each for every state, so that what the studio is given can be named. */
const SCENES: Record<string, FoldStateScene> = {};
const STILLS: Record<string, FoldStill> = {};
const PAPERS: Record<string, FoldMotionLeg['paper']> = {};
for (const name of ['sheet', ...DRAWN, ...SEQUENCE.steps.map(({ id }) => id)]) {
  SCENES[name] = name === 'sheet' || DRAWN.includes(name) ? squareScene() : diagonalHalfScene();
  STILLS[name] = stillOf([]);
  PAPERS[name] = paperOf([[[0, 0, 0]]]);
}
SCENES.t = { ...diagonalHalfScene(), view: { flipped: true, rotation: 0 } };
// Step d makes a crease and leaves it flat, and the import folds nothing more, with every crease dated as its own.
const CREASED: FoldStateScene['creases'] = [
  ...diagonalHalfScene().creases,
  {
    id: 5,
    vertices: [4, 5],
    from: { x: 0, y: 0.4 },
    to: { x: 1, y: 0.4 },
    kind: 'flat',
    letter: 'valley',
    made_at: 5,
  },
];
SCENES.d = { ...diagonalHalfScene(), creases: CREASED };
SCENES.i = {
  ...diagonalHalfScene(),
  creases: CREASED.map((crease) => ({ ...crease, made_at: 6 })),
};
const nameIn = <T>(named: Record<string, T>, one: T) =>
  Object.keys(named).find((name) => named[name] === one) ?? null;

interface Reading {
  entries: DiagramEntry[];
  document?: Partial<DiagramDocument>;
  sequence?: FoldSequenceDocument | null;
  selected?: string;
  /** Steps of the sequence that no longer fold. */
  broken?: string[];
  /** Hears what the engine is asked before it answers: `still a`, `motion b`, `recognise two from one`. */
  onAsked?: (question: string) => void;
  /** What the motion to a state is, where it is not that of its folds. */
  motion?: Record<string, Partial<FoldMotionLeg>>;
  /** What the pictures of crease patterns did, where that is not one fold. */
  done?: Record<string, FoldRecognised['done']>;
  /** The steps that older pictures get the faces of their paper from. */
  faced?: readonly DiagramStep[];
  studio?: Partial<FoldVideoStudio>;
  onTold?: (line: string) => void;
}

let sessions: FoldSession[] = [];
beforeEach(() => {
  poseFor.mockReset().mockImplementation(() => poseOf());
  drawingFor.mockReset().mockImplementation(async () => marksOf());
});
afterEach(() => {
  for (const session of sessions) session.dispose();
  sessions = [];
});

function readerOf({
  entries,
  sequence = SEQUENCE,
  broken = [],
  motion = {},
  done = {},
  faced = [],
  ...rest
}: Reading) {
  /** What the engine was asked, and what the studio was given and the window told, each in order. */
  const asked: string[] = [];
  /** How the paper lay before each picture of a crease pattern, as the engine was told. */
  const lying: (FoldView | null)[] = [];
  const told: string[] = [];
  const reads: FoldVideoStepRead[] = [];
  const found: FoldVideoStepFound[] = [];
  const drawings: FoldVideoDrawing[] = [];
  const readings: FoldVideoReading[] = [];
  const unanswered: unknown[] = [];
  const tell = (line: string) => {
    told.push(line);
    rest.onTold?.(line);
  };

  const steps = sequence?.steps ?? [];
  const pathOf = (id: string) => pathTo(foldStepTree(steps), id)!.map(({ op }) => foldOpLabel(op!));
  const names = new Map(steps.map(({ id }) => [pathOf(id).join(), id]));
  const nameOf = (path: readonly string[]) => names.get(path.join()) ?? 'sheet';
  const runtime = inProcessFoldRuntime(() => {
    const base = fakeFoldEngine({
      refuse: (op, [, ...parent]) =>
        broken.includes(nameOf([...parent, foldOpLabel(op)])) ? 'near_miss' : null,
    });
    const drawn = new Map<number, string>();
    const stateOf = (state: number) => drawn.get(state) ?? nameOf(base.trail(state)!.slice(1));
    const heard = (question: string) => {
      asked.push(question);
      rest.onAsked?.(question);
    };
    /** What a picture of a crease pattern shows, as a state and how one lands. */
    const landed = (name: string) => {
      const sheet = base.sheet(SEQUENCE.paper);
      if (sheet.status !== 'ok') throw new Error('a sheet that does not land');
      drawn.set(sheet.state, name);
      return { state: sheet.state, report: null, summary: sheet.summary };
    };
    const engine: FoldEngineCalls & FoldEngineMotionCalls & FoldEngineRecogniseCalls = {
      ...base,
      scene: (state) => SCENES[stateOf(state)]!,
      still: (state) => {
        heard(`still ${stateOf(state)}`);
        return STILLS[stateOf(state)]!;
      },
      motion: (state) => {
        const name = stateOf(state);
        heard(`motion ${name}`);
        const leg = legOf({ paper: PAPERS[name]!, ...motion[name] });
        return name === 'd' || done[name] === 'creased' ? [leg, leg] : [leg];
      },
      motionBetween: (from, to) => {
        const name = stateOf(to);
        heard(`motion from ${stateOf(from)} to ${name}`);
        return legOf({ paper: PAPERS[name]!, ...motion[name] });
      },
      recognise: (from, step, before) => {
        lying.push(before);
        const name = drawnIn(step);
        heard(`recognise ${name}${from === null ? '' : ` from ${stateOf(from)}`}`);
        const did = from === null ? 'nothing' : (done[name] ?? 'folded');
        const op = { folded: valleyAt(0.5), creased: precreaseAt(0.4) }[did as string];
        return {
          status: 'ok',
          done: did,
          start: null,
          folds: op ? [{ op, choices: {}, ...landed(name) }] : [],
          state: landed(name).state,
          // The pattern's middle on the sheet's, y up.
          laid: [1 / SHEET, 0, 0.5, 0, -1 / SHEET, 0.5],
        };
      },
    };
    return engine;
  });
  const held = memoryFoldDocument(
    sequence
      ? {
          held: { document: sequence, readOnlyRaw: null },
          reader: initialFoldReaderState(sequence.id),
        }
      : {}
  );
  const session = vi.fn(() => {
    const made = createFoldSession({ document: held, runtime });
    sessions.push(made);
    return made;
  });

  const studio: FoldVideoStudio = {
    open: async () => {
      told.push('studio opens');
      return true;
    },
    addStep: async (at, read) => {
      told.push(`studio takes ${at}`);
      reads[at] = read;
    },
    spans: async () => reads.map((_, at) => at + 1),
    addDrawing: async (at, drawing) => {
      told.push(`studio takes the drawing of ${at}`);
      drawings[at] = drawing;
    },
    canRecord: async () => true,
    draw: async () => null,
    record: async () => null,
    stop: async () => undefined,
    ...rest.studio,
  };
  const controller = new AbortController();
  const { signal } = controller;
  const editPattern = vi.fn(async () => ({ document: null, sheets: null, heldSpots: [] }));
  const paperFaces = vi.fn<PaperFacesBackfill>(
    async () => new Map(faced.map((step) => [step.id, step]))
  );
  const readers = diagramVideoReaders({
    document: { ...createDiagram(), assets: DIAGRAM.assets, ...rest.document, steps: entries },
    sequence,
    selected: rest.selected ?? null,
    session,
    runtime,
    editPattern,
    paperFaces,
    t: i18n.t.bind(i18n),
    onUnanswered: (cause) => unanswered.push(cause),
  });
  return {
    asked,
    lying,
    told,
    reads,
    found,
    drawings,
    readings,
    unanswered,
    runtime,
    session,
    editPattern,
    paperFaces,
    /** Fold shows another sequence. */
    swap: (document: FoldSequenceDocument) => held.set({ held: { document, readOnlyRaw: null } }),
    /** The paper each step brings: a state's name, null for none, `—` where it goes on. */
    openings: () =>
      reads.map(({ opening }) =>
        opening === undefined ? '—' : opening && nameIn(STILLS, opening)
      ),
    /** The steps of the sequence whose paper each step moves; `still` for one with nothing to play. */
    played: () =>
      reads.map(({ legs }) =>
        legs.map((leg) => (leg === FOLD_VIDEO_NO_MOTION ? 'still' : nameIn(PAPERS, leg.paper)))
      ),
    /** The pens of each step's crease pattern, but for the paper's edges; null for one without. */
    pens: () =>
      reads.map(({ pattern }) =>
        pattern
          ? pattern.items.flatMap((item) =>
              item.kind === 'line' && item.role !== 'edge' ? [item.role] : []
            )
          : null
      ),
    stop: () => controller.abort(),
    read: () =>
      readers.read({
        studio,
        signal,
        onOpen: (reading) => {
          readings.push(reading);
          tell('open');
        },
        onStep: (at, learned) => {
          found[at] = learned;
          tell(`${at} is in`);
        },
      }),
    readDrawings: (all: boolean) =>
      readers.readDrawings({
        studio,
        signal,
        style: DEFAULT_PAPER_STYLE,
        all,
        onStep: (at, marked) => tell(marked ? `${at} is drawn` : `${at} has nothing drawn`),
      }),
  };
}

/** A promise settled from outside. */
function gate() {
  let open = () => {};
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { passed, open };
}

/** Lets everything that is ready run. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Where a point is seen from a pose, from the point the pose is about. */
const seen = ({ rotation, origin }: FoldVideoPose, [x, y, z]: Vec3) =>
  applyMat3(rotation, [x - origin[0], y - origin[1], z - origin[2]]).map(
    (length) => Math.round(length * 1e9) / 1e9 + 0
  );

describe('reading a diagram for a video', () => {
  it('opens the studio, then hands it each step in order and says so', async () => {
    const reading = readerOf({ entries: [before('a'), over(), before('b'), picture()] });
    await reading.read();
    expect(reading.told).toEqual([
      'studio opens',
      'open',
      ...[0, 1, 2, 3].flatMap((at) => [`studio takes ${at}`, `${at} is in`]),
    ]);
  });

  it('tells what the video is of, and which of its steps is selected', async () => {
    const { style } = builtInPaperPreset('default');
    const document = { style: { preset: 'default', style } };
    const entries = [createStep(() => 'empty'), before('a'), over(), before('b')];
    const reading = readerOf({ entries, document, selected: 'over' });
    await reading.read();
    expect(reading.readings).toEqual([
      {
        script: {
          steps: [
            { number: 2, folds: [840] },
            { number: null, folds: [1120] },
            { number: 3, folds: [840] },
          ],
        },
        style: { preset: 'default', style },
        shown: 1,
        posed: true,
        draws: true,
      },
    ]);
    for (const selected of [undefined, 'empty']) {
      const other = readerOf({ entries, selected });
      await other.read();
      expect(other.readings[0]!.shown).toBeNull();
    }
  });

  it('starts a step on what the one before it left, and one that starts anew on paper of its own', async () => {
    const reading = readerOf({
      entries: [before('a'), before('b'), picture(), after('b'), before('d')],
    });
    await reading.read();
    expect(reading.openings()).toEqual(['sheet', '—', null, 'b', '—']);
    expect(reading.played()).toEqual([['a'], ['b'], ['still'], ['c'], ['d', 'd']]);
    expect(reading.found).toEqual([
      { folds: [840], cut: null },
      { folds: [840], cut: null, recognised: false },
      { folds: [], cut: null, apart: true, recognised: false },
      { folds: [840], cut: null, apart: true },
      { folds: [760, 760], cut: null },
    ]);
  });

  it('has only the picture of a step that Fold has other paper for by now', async () => {
    const old = foldStepStep('old', { sequence: SEQUENCE.id, step: 'b', moment: 'before' });
    const reading = readerOf({ entries: [before('a'), old, before('c')] });
    await reading.read();
    expect(reading.openings()).toEqual(['sheet', null, 't']);
    expect(reading.played()).toEqual([['a'], ['still'], ['c']]);
    expect(reading.asked).not.toContain('motion b');
    expect(reading.readings[0]!.script.steps).toEqual([
      { number: 1, folds: [840] },
      { number: 2, folds: [], outdated: true },
      { number: 3, folds: [840] },
    ]);
  });

  it('plays all the folds on the way in one step, but not what only turns the model', async () => {
    const reading = readerOf({
      entries: [before('a'), after('d')],
      motion: { b: { goal_view: BACK }, c: { cut: 'strain' } },
    });
    await reading.read();
    expect(reading.asked).not.toContain('motion t');
    expect(reading.played()).toEqual([['a', 'b', 'c', 'd', 'd'], ['still']]);
    expect(reading.openings()).toEqual(['sheet', '—']);
    // The fold with no motion to follow stays longer.
    expect(reading.found).toEqual([
      { folds: [840, 840, 1760, 760, 760], cut: 'strain' },
      { folds: [], cut: null },
    ]);
  });

  it('quickens the folds of a long step by how long they turn out to take', async () => {
    const jumps = { cut: 'strain' } as const;
    const reading = readerOf({
      entries: [before('a', 'd')],
      motion: { a: jumps, b: jumps, c: jumps },
    });
    await reading.read();
    const { folds } = reading.found[0]!;
    // Eight seconds, the four gaps between them included.
    expect(folds.reduce((sum, length) => sum + length, 4 * FOLD_VIDEO_BETWEEN_MS)).toBeCloseTo(
      6400
    );
  });

  it('stands still where no paper moves in the end', async () => {
    const reading = readerOf({
      entries: [before('a'), before('t'), before('d')],
      motion: { a: { paper: null }, b: { paper: null }, c: { paper: null } },
    });
    await reading.read();
    expect(reading.played()).toEqual([['still'], ['still'], ['d', 'd']]);
    expect(reading.found.map(({ folds }) => folds)).toEqual([[], [], [760, 760]]);
    expect(reading.openings()).toEqual(['sheet', '—', '—']);
  });

  it('says a step in the author’s words, on one line, and a turn as the strip says it', async () => {
    const texts = ['Fold in half.\n\nUnfold.  \r\nTurn over.', ''];
    const [first, second] = [before('a'), before('b')].map((entry, k): DiagramStep => ({
      ...entry,
      text: texts[k]!,
    }));
    const reading = readerOf({ entries: [first!, over(), second!, clockwise()] });
    await reading.read();
    expect(reading.reads.map(({ words }) => words)).toEqual([
      'Fold in half. Unfold. Turn over.',
      'Turn over, side to side.',
      '',
      'Rotate 1/4 turn clockwise.',
    ]);
  });

  it('gives each step the crease pattern of what it folds to, or the one its picture was drawn from', async () => {
    const reading = readerOf({
      entries: [over(), before('a'), after('a'), over('first'), picture(), over('second')],
    });
    await reading.read();
    expect(reading.pens()).toEqual([
      null,
      ['diagram-valley'],
      ['valley'],
      ['valley'],
      ['mountain', 'diagram-mountain'],
      ['mountain'],
    ]);
  });

  it('takes no crease for an imported step’s own that it does not fold', async () => {
    const reading = readerOf({ entries: [before('i')] });
    await reading.read();
    expect(reading.pens()).toEqual([['aux', 'valley']]);
  });

  it('knows a step’s own creases from those an import adds, where it plays the import as well', async () => {
    const reading = readerOf({ entries: [before('c', 'i')] });
    await reading.read();
    expect(reading.played()).toEqual([['c', 'd', 'd', 'i']]);
    expect(reading.pens()).toEqual([['valley', 'diagram-valley']]);
  });

  it('sees a step as its picture shows the paper, in the light it was drawn in', async () => {
    const light = { ...DEFAULT_PAPER_STYLE.light, azimuth: 1 };
    const pose = poseOf({ origin: [0.5, 0.25, 0], window: windowOf() });
    poseFor.mockReturnValue(pose);
    const reading = readerOf({ entries: [{ ...before('b'), light }, after('b'), picture()] });
    await reading.read();
    expect(
      poseFor.mock.calls.map(([{ id }, , shown]) => [id, shown && nameIn(SCENES, shown.scene)])
    ).toEqual([
      ['before b', 'a'],
      ['after b', 'b'],
      ['picture', null],
    ]);
    expect(reading.reads.map((read) => read.pose)).toEqual([pose, pose, pose]);
    expect(reading.reads.map((read) => read.light)).toEqual([light, undefined, undefined]);
  });

  it('sees a step that has no picture the way its paper lies in Fold', async () => {
    poseFor.mockReturnValue(null);
    const entries = [before('a'), before('c')].map((entry) => ({ ...entry, picture: null }));
    const reading = readerOf({ entries });
    await reading.read();
    const [first, turned] = reading.reads.map(({ pose }) => pose!);
    expect(first).toMatchObject({ radius: null, window: null });
    expect(seen(first!, [1, 2, 0])).toEqual([1, 2, 0]);
    expect(seen(turned!, [1, 2, 0])).toEqual([-1, 2, 0]);
  });
});

describe('pictures of crease patterns', () => {
  it('go on from one another as the engine makes out what they did', async () => {
    const reading = readerOf({ entries: [one, two, three], sequence: null });
    await reading.read();
    expect(reading.session).not.toHaveBeenCalled();
    expect(reading.asked).toEqual([
      'recognise one',
      'still one',
      'recognise two from one',
      'motion from one to two',
      'recognise three from two',
      'motion from two to three',
    ]);
    expect(reading.openings()).toEqual(['one', '—', '—']);
    expect(reading.played()).toEqual([['two'], ['three'], ['still']]);
    expect(reading.found).toEqual([
      { folds: [840], cut: null, recognised: true },
      { folds: [840], cut: null, recognised: true },
      { folds: [], cut: null },
    ]);
  });

  it('have the creases they add come up where a sequence has just folded the paper', async () => {
    const reading = readerOf({ entries: [before('a'), one, two], done: { one: 'creased' } });
    await reading.read();
    expect(reading.asked).toContain('motion from a to one');
    expect(reading.played()).toEqual([['a', 'one'], ['two'], ['still']]);
    expect(reading.found[0]!.folds).toEqual([840, 1000 / 30]);

    // They are folded and unfolded where nothing else is done.
    const alone = readerOf({ entries: [before('t'), one], done: { one: 'creased' } });
    await alone.read();
    expect(alone.asked).toContain('motion one');
    expect(alone.played()).toEqual([['one', 'one'], ['still']]);
    expect(alone.found[0]!.folds).toEqual([760, 760]);
  });

  it('go on from the paper a sequence has come to, and it from theirs', async () => {
    const reading = readerOf({ entries: [before('a'), one, after('b'), over(), two] });
    await reading.read();
    expect(reading.openings()).toEqual(['sheet', '—', '—', '—', '—']);
    expect(reading.played()).toEqual([['a', 'one'], ['b'], ['two'], ['still'], ['still']]);
    expect(reading.asked).toContain('recognise one from a');
    expect(reading.asked).toContain('motion from one to b');
    // Of a step linked to Fold only the folds that the sequence tells are its own; a picture's are
    // whatever takes the paper on.
    expect(reading.pens()).toEqual([
      ['diagram-valley'],
      ['valley', 'diagram-valley'],
      ['valley'],
      ['mountain'],
      ['aux', 'aux'],
    ]);
  });

  it('leave a turn after them their paper to turn', async () => {
    const reading = readerOf({ entries: [one, over(), two, clockwise()], sequence: null });
    await reading.read();
    expect(reading.openings()).toEqual(['one', '—', '—', '—']);
    expect(reading.found.map(({ folds }) => folds)).toEqual([[840], [1120], [], [1120]]);
  });

  it('are read as the step before them and the turns since have the paper lying', async () => {
    const entries = [one, over(), two, clockwise(), over('again'), three];
    const reading = readerOf({ entries, sequence: null });
    await reading.read();
    const [first, ...later] = reading.lying;
    expect(first).toBeNull();
    // A quarter turn clockwise, then over: as over, then a quarter turn the other way.
    expect(later).toEqual([
      { flipped: true, rotation: expect.closeTo(0) },
      { flipped: true, rotation: expect.closeTo(Math.PI / 2) },
    ]);
  });

  it('have paper only where something is done with it', async () => {
    const reading = readerOf({ entries: [other, three, picture(), one], sequence: null });
    await reading.read();
    expect(reading.asked).toEqual([]);
    expect(reading.openings()).toEqual([null, null, null, null]);

    const turned = readerOf({ entries: [other, over(), three], sequence: null });
    await turned.read();
    expect(turned.asked).toEqual(['recognise other', 'still other']);
    expect(turned.openings()).toEqual(['other', '—', null]);
  });

  it('are seen on the paper as their pictures lie on it', async () => {
    const reading = readerOf({ entries: [one, two], sequence: null });
    await reading.read();
    expect(poseFor.mock.calls.map(([, , shown]) => shown?.picture?.origin)).toEqual([
      [0.5, 0.5, 0],
      [0.5, 0.5, 0],
    ]);
  });

  it('stand still where the engine cannot tell how the next came about', async () => {
    const reading = readerOf({
      entries: [before('a'), one, before('c'), two, three],
      done: { one: 'unknown', three: 'unknown' },
      motion: { one: { cut: 'no_path' }, t: { cut: 'crossing' }, three: { cut: 'no_path' } },
    });
    await reading.read();
    // Of a sequence nothing says that it is the same paper; of the last two, their patterns do.
    expect(reading.openings()).toEqual(['sheet', 'one', 't', '—', '—']);
    expect(reading.played()).toEqual([['a'], ['still'], ['c', 'two'], ['three'], ['still']]);
    expect(reading.found.map(({ cut }) => cut)).toEqual([null, null, null, 'no_path', null]);
    // The last has no picture after it that it could lead to.
    const recognised = reading.found.map((step) => step.recognised);
    expect(recognised).toEqual([false, false, true, true, undefined]);
  });

  it('are told of as not made out where nothing is known of their paper, too', async () => {
    const gone = cpStep('gone');
    const reading = readerOf({ entries: [gone, over(), one, two, referencesStep('card')] });
    await reading.read();
    expect(reading.found.map((step) => step.recognised)).toEqual([
      false,
      undefined,
      true,
      // A card shows no paper to go on to.
      undefined,
      undefined,
    ]);

    const refused = readerOf({
      entries: [one, two, before('a'), before('b')],
      onAsked: (question) => {
        if (question.startsWith('recognise')) refused.runtime.lose('crashed');
      },
    });
    await refused.read();
    expect(refused.openings().slice(0, 2)).toEqual([null, null]);
    // From Fold to Fold there is nothing to make out.
    expect(refused.found.map((step) => step.recognised)).toEqual([
      false,
      false,
      undefined,
      undefined,
    ]);
  });

  it('are first given the faces of their paper where they are too old to have them', async () => {
    const older = (id: string) => ({
      ...foldedStep(id, 'any', BOOK, { stored: false }),
      source: sheetSource(undefined, FLAT),
    });
    const reading = readerOf({
      entries: [one, older('two'), over(), older('four'), three],
      sequence: null,
      faced: [two],
    });
    await reading.read();
    expect(reading.paperFaces.mock.calls.map(([steps]) => steps.map(({ id }) => id))).toEqual([
      ['two', 'four'],
    ]);
    expect(reading.openings()).toEqual(['one', '—', '—', null, null]);
    expect(reading.editPattern).toHaveBeenCalledTimes(1);

    const current = readerOf({ entries: [one, two], sequence: null });
    await current.read();
    expect(current.paperFaces).not.toHaveBeenCalled();
    expect(current.editPattern).not.toHaveBeenCalled();
  });

  it('leave no state behind in an engine that goes on for others', async () => {
    const reading = readerOf({ entries: [before('a'), one, two, before('b'), three] });
    reading.runtime.retain();
    await reading.read();
    await settled();
    expect(reading.runtime.engine().live()).toBe(0);
    expect(reading.runtime.holders()).toBe(1);
  });

  it('cost a step its motion when the engine goes away, and the next starts anew', async () => {
    const lost = new Set(['recognise two from one']);
    const reading = readerOf({
      entries: [one, two, three],
      sequence: null,
      onAsked: (question) => lost.delete(question) && reading.runtime.lose('crashed'),
    });
    await reading.read();
    expect(reading.openings()).toEqual(['one', 'two', '—']);
    expect(reading.played()).toEqual([['still'], ['three'], ['still']]);
    expect(reading.runtime.holders()).toBe(0);
  });

  it('are given up where the engine goes away at each, and the steps from Fold are not', async () => {
    const reading = readerOf({
      entries: [one, two, three, before('a'), before('b')],
      onAsked: (question) => {
        if (question.startsWith('recognise')) reading.runtime.lose('crashed');
      },
    });
    await reading.read();
    expect(reading.asked.filter((question) => question.startsWith('recognise'))).toHaveLength(2);
    expect(reading.openings()).toEqual([null, null, null, 'sheet', '—']);
    expect(reading.played().slice(3)).toEqual([['a'], ['b']]);
  });
});

describe('a turn between two steps', () => {
  /** What takes the paper of a step into the frame of the next: round by a quarter, and along. */
  const LANDING: FoldMotionLeg['landing'] = {
    r: [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    t: [1, 0, 0],
  };
  const landed = ([x, y, z]: Vec3): Vec3 => [1 - y, x, z];
  const FROM_BEHIND = poseOf({ rotation: [-1, 0, 0, 0, 1, 0, 0, 0, -1], origin: [0.25, 0.5, 0.1] });
  const POINTS: Vec3[] = [
    [0, 0, 0],
    [1, 0.25, 0],
    [0.5, 1, 0.75],
  ];

  it('starts where the step before it left the model, and ends where the one after it is seen from', async () => {
    const next = poseOf({ rotation: [0, 1, 0, -1, 0, 0, 0, 0, 1] });
    poseFor.mockImplementation(({ id }) => (id === 'before a' ? FROM_BEHIND : next));
    // Of the two folds of the first step both leave the paper in another frame.
    const reading = readerOf({
      entries: [before('a', 'b'), over(), after('b')],
      motion: { a: { landing: LANDING }, b: { landing: LANDING } },
    });
    await reading.read();
    const pose = reading.reads[1]!.pose!;
    for (const point of POINTS)
      expect(seen(pose, landed(landed(point)))).toEqual(seen(FROM_BEHIND, point));
    expect(pose.turned).toEqual(next.rotation);
    expect(reading.openings()).toEqual(['sheet', '—', '—']);
  });

  it('turns the model by itself where no step goes on from it, and again from there', async () => {
    const reading = readerOf({
      entries: [before('a'), over(), clockwise(), picture(), before('b')],
    });
    await reading.read();
    const [flipped, round] = [1, 2].map((at) => reading.reads[at]!.pose!);
    const to = (pose: FoldVideoPose) => ({ ...pose, rotation: pose.turned! });
    // Over side to side, what was on the right is on the left; and clockwise from there it is on top.
    expect(seen(flipped!, [1, 0, 0])).toEqual([1, 0, 0]);
    expect(seen(to(flipped!), [1, 0, 0])).toEqual([-1, 0, 0]);
    expect(seen(round!, [1, 0, 0])).toEqual([-1, 0, 0]);
    expect(seen(to(round!), [1, 0, 0])).toEqual([0, 1, 0]);
    expect(reading.found.map(({ folds }) => folds)).toEqual([[840], [1120], [1120], [], [840]]);
  });

  it('shows all of a model that was zoomed in on, in the light it was in', async () => {
    const light = { ...DEFAULT_PAPER_STYLE.light, azimuth: 1 };
    poseFor.mockReturnValue(poseOf({ window: windowOf() }));
    const reading = readerOf({ entries: [{ ...before('a'), light }, over(), before('b')] });
    await reading.read();
    expect(reading.reads[1]).toMatchObject({ light, pose: { window: null } });
  });

  it('stands still with no paper to turn', async () => {
    const reading = readerOf({ entries: [over('first'), picture(), over('second')] });
    await reading.read();
    expect(reading.openings()).toEqual([null, null, null]);
    expect(reading.played()).toEqual([['still'], ['still'], ['still']]);
    expect(reading.found.map(({ folds }) => folds)).toEqual([[], [], []]);
    expect(reading.reads[0]!.pose!.turned).toBeUndefined();
  });
});

describe('the engine and the studio at work together', () => {
  it('has the engine on the next step while the studio takes one, and no further ahead', async () => {
    const taking = gate();
    const reading = readerOf({
      entries: [before('a'), before('b'), before('d')],
      studio: { addStep: () => taking.passed },
    });
    const done = reading.read();
    await settled();
    expect(reading.asked).toEqual(['still sheet', 'motion a', 'motion b', 'motion c']);
    expect(reading.told).toEqual(['studio opens', 'open']);
    taking.open();
    await done;
    expect(reading.told.at(-1)).toBe('2 is in');
  });

  it('holds the engine for as long as it reads, and no longer', async () => {
    const taking = gate();
    const reading = readerOf({
      entries: [before('a')],
      studio: { addStep: () => taking.passed },
    });
    const done = reading.read();
    await settled();
    expect(reading.runtime.holders()).toBe(1);
    taking.open();
    await done;
    expect(reading.runtime.holders()).toBe(0);
  });

  it.each<[string, Reading]>([
    ['with no step from Fold', { entries: [picture(), over()] }],
    [
      'of a crease pattern that has changed since',
      { entries: [patternStep('one', 'one')], sequence: null },
    ],
    ['of a sequence Fold no longer has', { entries: [before('a')], sequence: null }],
    ['of steps that are gone from it', { entries: [before('gone')] }],
  ])('leaves the engine alone for a diagram %s', async (_name, options) => {
    const reading = readerOf(options);
    const started = vi.spyOn(reading.runtime, 'retain');
    await reading.read();
    expect(reading.session).not.toHaveBeenCalled();
    expect(started).not.toHaveBeenCalled();
    expect(reading.openings()).toEqual(options.entries.map(() => null));
  });

  it('asks for Edit’s crease pattern only where a picture is linked to it', async () => {
    const [linked, not] = [[before('a'), picture()], [before('a')]].map((entries) =>
      readerOf({ entries })
    );
    await Promise.all([linked!.read(), not!.read()]);
    expect(linked!.editPattern).toHaveBeenCalledTimes(1);
    expect(not!.editPattern).not.toHaveBeenCalled();
  });
});

describe('an engine that has no answer', () => {
  it('is waited for when it goes away, and the reading goes on from the step it had come to', async () => {
    const lost = new Set(['motion b', 'still c']);
    const reading = readerOf({
      entries: [before('a'), before('b'), picture(), after('c')],
      onAsked: (question) => {
        if (lost.delete(question)) reading.runtime.lose('crashed');
      },
    });
    await reading.read();
    expect(reading.openings()).toEqual(['sheet', '—', null, 'c']);
    expect(reading.played()).toEqual([['a'], ['b'], ['still'], ['still']]);
    expect(reading.unanswered).toEqual([]);
    expect(reading.runtime.holders()).toBe(0);
  });

  it('costs a step its folds and no more: the next starts on paper of its own', async () => {
    const error = { code: 'internal', message: 'no motion today' };
    const reading = readerOf({
      entries: [before('a'), before('b'), over(), before('c')],
      onAsked: (question) => {
        if (question === 'motion b') throw error;
      },
    });
    await reading.read();
    expect(reading.played()).toEqual([['a'], ['still'], ['still'], ['c']]);
    expect(reading.openings()).toEqual(['sheet', '—', '—', 't']);
    expect(reading.found[1]).toEqual({ folds: [], cut: null });
    expect(reading.unanswered).toEqual([error]);
  });

  it('costs a step its paper where that is what it cannot say: its picture stands alone', async () => {
    const error = { code: 'internal', message: 'no paper today' };
    const reading = readerOf({
      entries: [picture(), before('b'), over(), after('b')],
      onAsked: (question) => {
        if (question === 'still a') throw error;
      },
    });
    await reading.read();
    expect(reading.openings()).toEqual([null, null, null, 'b']);
    expect(reading.asked).not.toContain('motion b');
    expect(poseFor.mock.calls.map(([, , shown]) => shown && nameIn(SCENES, shown.scene))).toEqual([
      null,
      null,
      'b',
    ]);
    expect(reading.unanswered).toEqual([error]);
  });

  it('that goes away twice at one step is not asked about it again', async () => {
    let left = 2;
    const reading = readerOf({
      entries: [before('a'), before('b'), before('t')],
      onAsked: (question) => {
        if (question !== 'motion a' || left === 0) return;
        left -= 1;
        reading.runtime.lose('crashed');
      },
    });
    await reading.read();
    expect(reading.played()).toEqual([['still'], ['b'], ['still']]);
    expect(reading.openings()).toEqual(['sheet', 'a', '—']);
    expect(reading.unanswered).toMatchObject([{ why: 'unavailable' }]);
  });

  it('that goes away at every step ends the reading', async () => {
    const reading = readerOf({
      entries: [before('a'), before('b'), before('t')],
      onAsked: (question) => {
        if (question.startsWith('motion')) reading.runtime.lose('crashed');
      },
    });
    await expect(reading.read()).rejects.toMatchObject({ why: 'unavailable' });
    expect(reading.runtime.holders()).toBe(0);
  });

  it('that never gets to fold the sequence ends it before the studio is opened', async () => {
    const reading = readerOf({ entries: [before('a'), before('b')] });
    reading.runtime.hold();
    const done = reading.read();
    for (let crash = 0; crash <= MAX_RESTARTS; crash += 1) {
      await settled();
      reading.runtime.lose('crashed');
    }
    await expect(done).rejects.toMatchObject({ why: 'unavailable' });
    expect(reading.told).toEqual([]);
    expect(reading.runtime.holders()).toBe(0);
  });

  it('ends the reading where Fold shows another sequence by now', async () => {
    const reading = readerOf({
      entries: [before('a'), before('b'), before('d')],
      onTold: (line) => line === '0 is in' && reading.swap(sequenceOf([step('b', null)])),
    });
    await expect(reading.read()).rejects.toMatchObject({ why: 'unavailable' });
    expect(reading.unanswered).toEqual([]);
  });

  it('leaves the steps from one that no longer folds their pictures, and the others their folds', async () => {
    const reading = readerOf({
      entries: [before('a'), before('c'), before('d'), after('b')],
      broken: ['c'],
    });
    await reading.read();
    expect(reading.openings()).toEqual(['sheet', '—', null, 'b']);
    expect(reading.played()).toEqual([['a', 'b'], ['still'], ['still'], ['still']]);
    expect(reading.unanswered).toEqual([]);
  });
});

describe('stopping', () => {
  const ENTRIES = [before('a'), before('b'), over(), before('c')];

  it.each<[string, Partial<Reading>, string[]]>([
    [
      'while the studio has a step',
      { studio: { addStep: () => new Promise(() => {}) } },
      ['studio opens', 'open'],
    ],
    [
      'before the studio is open',
      { studio: { open: () => new Promise(() => {}), addStep: () => new Promise(() => {}) } },
      [],
    ],
  ])('ends quietly %s, and lets go of the engine', async (_name, options, told) => {
    const reading = readerOf({ entries: ENTRIES, ...options });
    const done = reading.read();
    await settled();
    reading.stop();
    await expect(done).resolves.toBeUndefined();
    expect(reading.runtime.holders()).toBe(0);
    await settled();
    expect(reading.told).toEqual(told);
    expect(reading.unanswered).toEqual([]);
  });

  it('ends quietly while the engine is at work', async () => {
    const reading = readerOf({ entries: ENTRIES });
    reading.runtime.hold();
    const done = reading.read();
    await settled();
    reading.stop();
    await expect(done).resolves.toBeUndefined();
    await reading.runtime.open();
    expect(reading.told).toEqual([]);
    expect(reading.runtime.holders()).toBe(0);
  });

  it('hands the studio nothing more', async () => {
    const reading = readerOf({
      entries: ENTRIES,
      onTold: (line) => line === '1 is in' && reading.stop(),
    });
    await reading.read();
    await settled();
    expect(reading.told.at(-1)).toBe('1 is in');
  });

  it('never starts once it is stopped', async () => {
    const reading = readerOf({ entries: ENTRIES });
    reading.stop();
    await reading.read();
    await reading.readDrawings(true);
    expect(reading.told).toEqual([]);
    expect(reading.session).not.toHaveBeenCalled();
  });

  it('is not what a studio that will not open does', async () => {
    const error = new Error('no worker');
    const reading = readerOf({
      entries: ENTRIES,
      studio: { open: () => Promise.reject(error) },
    });
    await expect(reading.read()).rejects.toBe(error);
    expect(reading.runtime.holders()).toBe(0);
  });
});

describe('the drawings', () => {
  /** A step on paper, a turn of it, a picture, and a turn with no paper. */
  const ENTRIES = [before('a'), over('first'), picture(), over('second')];

  async function drawingsOf(all: boolean, options: Partial<Reading> = {}) {
    const reading = readerOf({ entries: ENTRIES, ...options });
    await reading.read();
    reading.told.length = 0;
    return { ...reading, done: reading.readDrawings(all) };
  }

  it('are asked for as each step is seen, and handed over in order; a turn of paper has none', async () => {
    poseFor.mockImplementation(({ id }) => poseOf({ origin: [id.length, 0, 0] }));
    const { told, reads, done } = await drawingsOf(true, { document: { hanStyle: 'jp' } });
    await done;
    expect(drawingFor.mock.calls.map(([asked]) => asked)).toMatchObject(
      [0, 2, 3].map((at) => ({
        entry: ENTRIES[at],
        pose: reads[at]!.pose,
        span: at + 1,
        style: DEFAULT_PAPER_STYLE,
        hanStyle: 'jp',
      }))
    );
    expect(told).toEqual([
      'studio takes the drawing of 0',
      '0 is drawn',
      '1 has nothing drawn',
      'studio takes the drawing of 2',
      '2 is drawn',
      'studio takes the drawing of 3',
      '3 is drawn',
    ]);
  });

  it('are those of the steps without paper alone, for a video that does not show them', async () => {
    const { told, done } = await drawingsOf(false);
    await done;
    expect(drawingFor.mock.calls.map(([{ entry }]) => entry.id)).toEqual(['picture', 'second']);
    expect(told.filter((line) => line.endsWith('is drawn'))).toEqual(['2 is drawn', '3 is drawn']);
  });

  it('are blank for a step without paper that has nothing to draw, which the video waits for', async () => {
    drawingFor.mockResolvedValue(null);
    const box = { left: -1, right: 2, bottom: 0, top: 1 };
    poseFor.mockReturnValue(poseOf({ box }));
    const { told, drawings, done } = await drawingsOf(true);
    await done;
    expect(told).toEqual([
      '0 has nothing drawn',
      '1 has nothing drawn',
      'studio takes the drawing of 2',
      '2 has nothing drawn',
      'studio takes the drawing of 3',
      '3 has nothing drawn',
    ]);
    expect(drawings[2]).toMatchObject({ ...box, paper: null, marks: null });
  });

  it('stop where they are told to, without a word', async () => {
    const { told, stop, done } = await drawingsOf(true, {
      onTold: (line) => line === '0 is drawn' && stop(),
    });
    await done;
    expect(told).toEqual(['studio takes the drawing of 0', '0 is drawn']);
  });

  it('say why they could not be read', async () => {
    drawingFor.mockRejectedValue(new Error('no picture'));
    const { done } = await drawingsOf(true);
    await expect(done).rejects.toThrow('no picture');
  });
});
