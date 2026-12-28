/**
 * Diagrams of the example sequences read for a video, over the real engine:
 * each step starts with the very paper its picture shows, whatever the one
 * before it folded, and a turn with the model as that one left it. The same
 * where pictures are drawn from the crease patterns of what those sequences
 * fold to, and nothing says how. Skipped when the bridge has not been built; CI
 * builds it first.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyMat3, type Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import { foldFrameMotionOf } from '../../fold/canvas/placed/foldPlacedViews';
import { initialFoldReaderState } from '../../fold/document/foldReaderState';
import { precreaseAt, sequenceOf, step, valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldPlainOp, FoldSequenceDocument } from '../../fold/document/foldSequenceDocument';
import { readFoldSequences } from '../../fold/document/foldSequenceFile';
import { foldStepTree, pathTo } from '../../fold/document/foldStepTree';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../../fold/engine/foldEngineCompoundCalls';
import { createFoldEngineMotionCalls } from '../../fold/engine/foldEngineMotionCalls';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import { createFoldEngineRecogniseCalls } from '../../fold/engine/foldEngineRecogniseCalls';
import { flatSceneOf } from '../../fold/engine/foldEngineWire';
import { foldCursorReady } from '../../fold/io/foldSessionWaits';
import { createFoldSession, type FoldSession } from '../../fold/session/foldSession';
import {
  inProcessFoldRuntime,
  memoryFoldDocument,
  type InProcessFoldRuntime,
} from '../../fold/session/foldSession.fixtures';
import type {
  FoldVideoPose,
  FoldVideoStepFound,
  FoldVideoStepRead,
} from '../../fold/video/foldVideo';
import i18n from '../../i18n';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import {
  createDiagram,
  createTurn,
  isTurn,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramFoldStepSource,
  type DiagramScenePicture,
  type DiagramStep,
} from '../document/diagramDocument';
import { foldStepStep, linkedNow } from '../document/diagramSteps.fixtures';
import { PATTERN_PER_SHEET_UNIT } from '../fold/foldStepPicture';
import {
  diagramOf,
  DOOR_CREASES,
  DOORS,
  FLAT,
  foldedStep,
  strip,
  type Drawn,
  type FoldedFace,
} from '../foldLines/foldLines.fixtures';
import { CAPTURE_PX_PER_UNIT } from '../capture/captureGeometry';
import { holds } from '../zoom/zoomImprint';
import {
  patternOfState,
  pictureOfState,
  QUARTER_TURNED,
  stepOfState,
  type FoldedState,
} from '../recognise/foldedStates.fixtures';
import { captured } from '../recognise/patternSteps.fixtures';
import { diagramVideoReaders } from './diagramVideoReader';

const WASM = resolve('src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');

function opened(example: string): FoldSequenceDocument {
  const text = readFileSync(resolve('../../tests/fixtures/fold-examples', example), 'utf8');
  return readFoldSequences(parseNativeProjectFile(text).workspace.foldSequences)[0]!.document;
}

type Moments = (step: number) => readonly DiagramFoldStepSource['moment'][];
const BEFORE_AND_AFTER: Moments = () => ['before', 'after'];

/** A diagram of a sequence: pictures of each step at its `moments`, a turn behind every one. */
const picturesOf = ({ id: sequence, steps }: FoldSequenceDocument, moments: Moments) =>
  steps.flatMap(({ id: step }, k) =>
    moments(k).flatMap((moment): DiagramEntry[] => {
      const camera = { yaw: 0.7 - k, pitch: -0.6, zoom: 1.3 };
      const render = { mode: 'folded-3d', side: 'front', camera } as const;
      return [
        foldStepStep(`${moment} ${step}`, { sequence, step, moment, render }),
        createTurn({ kind: 'turn-over', axis: 'vertical' }, () => `turn ${moment} ${step}`),
      ];
    })
  );

let session: FoldSession | null = null;
let runtime: InProcessFoldRuntime;
afterEach(() => session?.dispose());

/** Folds a sequence, for the video and for the checks, which ask about the same states. */
async function fold(sequence: FoldSequenceDocument): Promise<FoldSession> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  runtime = inProcessFoldRuntime(() => {
    const engine = new wasm.FoldEngine();
    const calls = createFoldEngineCalls(engine);
    return {
      ...calls,
      ...createFoldEngineCompoundCalls(engine),
      ...createFoldEngineMotionCalls(engine, calls.foldsMade),
      ...createFoldEngineRecogniseCalls(engine),
    };
  }, wasm.fold_engine_version());
  const document = memoryFoldDocument({
    held: { document: sequence, readOnlyRaw: null },
    reader: initialFoldReaderState(sequence.id),
  });
  session = createFoldSession({ document, runtime });
  session.retain();
  for (const { id } of sequence.steps) await foldCursorReady(session, id, 'read');
  return session;
}

/** What the video is given of a diagram, its Fold pictures as the sequence is now. */
async function readSteps(
  folded: FoldSession,
  sequence: FoldSequenceDocument,
  steps: DiagramEntry[],
  assets: DiagramDocument['assets'] = {}
) {
  const { sheet, nodes } = folded.store.getState();
  const stateOf = (id: string | null) => (id === null ? sheet : nodes.get(id))!.fingerprint!;
  const reads: FoldVideoStepRead[] = [];
  const found: FoldVideoStepFound[] = [];
  const { read } = diagramVideoReaders({
    document: captured({
      ...createDiagram(),
      steps: linkedNow(steps, sequence, stateOf),
      assets,
    }),
    sequence,
    selected: null,
    session: () => folded,
    runtime,
    editPattern: () => Promise.reject(new Error('no picture is linked to Edit')),
    paperFaces: () => Promise.reject(new Error('every picture has its faces')),
    t: i18n.t.bind(i18n),
    onUnanswered: (cause) => {
      throw cause;
    },
  });
  await read({
    studio: {
      open: async () => true,
      addStep: async (_step, taken) => void reads.push(taken),
      spans: async () => [],
      addDrawing: async () => undefined,
      canRecord: async () => true,
      draw: async () => null,
      record: async () => null,
      stop: async () => undefined,
    },
    signal: new AbortController().signal,
    onOpen: () => undefined,
    onStep: (_step, learned) => void found.push(learned),
  });
  return { reads, found };
}

/** Where every corner of the sheet's panels is in the end. */
function cornersOf({ sheet, places }: FoldMovingPaper): Map<string, Vec3> {
  const last = places.length - (sheet.length / 2) * 3;
  return new Map(
    Array.from({ length: sheet.length / 2 }, (_, at) => {
      const [x, y, z] = places.subarray(last + 3 * at, last + 3 * at + 3);
      return [`${sheet[2 * at]!.toFixed(4)} ${sheet[2 * at + 1]!.toFixed(4)}`, [x!, y!, z!]];
    })
  );
}

const moved = (corners: Map<string, Vec3>, by: (at: Vec3) => Vec3) =>
  new Map([...corners].map(([name, at]) => [name, by(at)]));

/** How far apart two papers have a corner that both have, at most. */
function apart(one: Map<string, Vec3>, other: Map<string, Vec3>): number {
  const both = [...one].flatMap(([name, a]) => {
    const b = other.get(name);
    return b ? [Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])] : [];
  });
  expect(both.length).toBeGreaterThanOrEqual(4);
  return Math.max(...both);
}

const seenFrom =
  ({ rotation, origin }: FoldVideoPose) =>
  ([x, y, z]: Vec3): Vec3 =>
    applyMat3(rotation, [x - origin[0], y - origin[1], z - origin[2]]);

interface FollowedStep {
  /** The paper as the step starts, in the frame of the state it is in. */
  lying: Map<string, Vec3>;
  /** The same as the step sees it, and how it sees the paper it leaves. */
  start: Map<string, Vec3>;
  end: Map<string, Vec3>;
}

/** The paper of a video, from step to step. */
function followed(reads: readonly FoldVideoStepRead[]): FollowedStep[] {
  let paper = new Map<string, Vec3>();
  return reads.map(({ opening, legs, pose }) => {
    if (opening) paper = cornersOf(opening.paper);
    const lying = paper;
    let seen = seenFrom(pose!);
    const start = moved(lying, seen);
    for (const { paper: moving, cut, landing } of legs) {
      if (!moving) continue;
      const { r, t } = foldFrameMotionOf(landing);
      const landed = (at: Vec3): Vec3 => {
        const [x, y, z] = applyMat3(r, at);
        return [x + t[0], y + t[1], z + t[2]];
      };
      // Paper that jumps is given where it lands.
      paper = cut ? cornersOf(moving) : moved(cornersOf(moving), landed);
      const from = seen;
      const [a, b, c, d, e, f, g, h, i] = r;
      // The same view, of places given in the frame it lands in.
      seen = ([x, y, z]) =>
        from(applyMat3([a, d, g, b, e, h, c, f, i], [x - t[0], y - t[1], z - t[2]]));
    }
    return { lying, start, end: moved(paper, seen) };
  });
}

describe.skipIf(!existsSync(WASM))('a diagram read for a video over the real engine', () => {
  /** `lands`: how many of the folds leave the paper in another frame, the one that lies on the table by then. */
  it.each<{ name: string; example: string; moments: Moments; lands: number }>([
    {
      name: 'each step of folds that change what lies on the table',
      example: 'raise-flap-3d.osf',
      moments: BEFORE_AND_AFTER,
      lands: 1,
    },
    {
      name: 'each step of folds that branch',
      example: 'compound-folds-on-standing-paper.osf',
      moments: BEFORE_AND_AFTER,
      lands: 0,
    },
    {
      name: 'one step in four',
      example: 'compound-folds-on-standing-paper.osf',
      moments: (step) => (step % 4 === 0 ? ['before'] : []),
      lands: 0,
    },
  ])('shows $name on its paper, and turns it from there', async ({ example, moments, lands }) => {
    const sequence = opened(example);
    const entries = picturesOf(sequence, moments);
    const folded = await fold(sequence);
    const { reads } = await readSteps(folded, sequence, entries);
    expect(reads).toHaveLength(entries.length);

    const steps = followed(reads);
    for (const [k, { lying, start }] of steps.entries()) {
      const entry = entries[k]!;
      if (isTurn(entry)) {
        expect(apart(start, steps[k - 1]!.end)).toBeLessThan(1e-5);
        continue;
      }
      const { step, moment } = entry.source as DiagramFoldStepSource;
      const parent = sequence.steps.find(({ id }) => id === step)!.parent;
      const shown = await folded.withNode(moment === 'after' ? step : parent, (engine, state) =>
        engine.still(state)
      );
      if (shown.status !== 'answered') throw new Error(`no paper for ${step}`);
      expect(apart(lying, cornersOf(shown.value.paper)), step).toBeLessThan(1e-5);
    }
    // Of steps that go on from one another, and some that do not.
    expect(reads.filter(({ opening }) => opening === undefined).length).toBeGreaterThan(5);
    expect(reads.filter(({ opening }) => opening).length).toBeGreaterThan(1);
    const legs = reads.flatMap((read) => read.legs);
    expect(legs.filter(({ landing }) => landing)).toHaveLength(lands);
  });
});

/** A state of a sequence, by the step that folds to it. */
interface NamedState extends FoldedState {
  id: string | null;
}

/** The sheet and what each fold on the way to a sequence's last one leaves, all of it flat. */
async function flatStatesOf(
  folded: FoldSession,
  { steps }: FoldSequenceDocument
): Promise<NamedState[]> {
  const states: NamedState[] = [];
  const way = pathTo(foldStepTree(steps), steps.at(-1)!.id)!;
  for (const id of [null, ...way.map((step) => step.id)]) {
    const read = await folded.withNode(id, (engine, state) =>
      Promise.all([engine.scene(state), engine.summary(state)])
    );
    if (read.status !== 'answered') throw new Error(`no scene for ${id}`);
    const [shown, summary] = read.value;
    states.push({ id, scene: flatSceneOf(shown)!, summary });
  }
  return states;
}

/** How a picture of a state is made: from its crease pattern, or from a turned copy of that, or in Fold, before a step or after it. */
type Made = 'drawn' | 'turned' | 'before' | 'after';

/** Pictures of what the folds of a sequence leave: one of each, or of those with the ids in `shown`. */
async function picturesOfStates(
  sequence: FoldSequenceDocument,
  made: (at: number) => Made,
  shown?: readonly (string | null)[]
) {
  const folded = await fold(sequence);
  const all = await flatStatesOf(folded, sequence);
  const states = shown ? all.filter(({ id }) => shown.includes(id)) : all;
  const assets: DiagramDocument['assets'] = {};
  const steps = states.map((state, k): DiagramStep => {
    const id = `step ${k + 1}`;
    const how = made(k);
    const step = how === 'before' ? states[k + 1]?.id : state.id;
    if (how === 'drawn' || how === 'turned' || !step) {
      const turned = how === 'turned' ? QUARTER_TURNED : undefined;
      assets[id] = patternOfState(id, state, turned);
      return stepOfState(id, state, turned);
    }
    const source = { sequence: sequence.id, step, moment: how, render: FLAT };
    return foldStepStep(id, source, pictureOfState(state));
  });
  /** Where each has the paper, by its places on the sheet. */
  const pictures = states.map((state) => pictureOfState(state));
  return { pictures, read: () => readSteps(folded, sequence, steps, assets) };
}

/** How far a step has the corners of its paper from where its picture has them, at most, in sheet units. */
function offPicture({ start }: FollowedStep, { paperFaces }: DiagramScenePicture): number {
  const { points } = JSON.parse(paperFaces!) as { points: [number, number, number, number][] };
  const px = PATTERN_PER_SHEET_UNIT * CAPTURE_PX_PER_UNIT;
  const pictured = new Map(
    points.map(([x, y, across, down]): [string, Vec3] => {
      const [u, v] = [0.5 + x / PATTERN_PER_SHEET_UNIT, 0.5 - y / PATTERN_PER_SHEET_UNIT];
      return [`${u.toFixed(4)} ${v.toFixed(4)}`, [across / px, -down / px, 0]];
    })
  );
  return apart(start, pictured);
}

/** Every step starts with its paper where its picture has it, none of it another piece than the one before's. */
function expectOnePaper(
  name: string,
  pictures: DiagramScenePicture[],
  reads: FoldVideoStepRead[]
): void {
  for (const [k, paper] of followed(reads).entries())
    expect(offPicture(paper, pictures[k]!), `${name}, step ${k + 1}`).toBeLessThan(1e-4);
  const anew = reads.map(({ opening }) => opening !== undefined);
  expect(anew, name).toEqual(pictures.map((_, k) => k === 0));
}

/** The third of the sheet that a place is in, folded behind. */
const foldedBehind = ([x, y]: Vec3): FoldPlainOp => {
  const crease = x < 0.5 ? 0.3 : 0.7;
  return {
    kind: 'mountain',
    line: {
      via: 'free',
      through: [
        [crease, 0],
        [crease, 1],
      ],
    },
    moving: [x, y],
    seed: { scope: 'all' },
  };
};

/** The crease of a flap that reaches past the middle of the sheet, onto the left one of the doors. */
const RIGHT_CREASE: Drawn = ['valley', [0.2, -0.5], [0.2, 0.5]];

/** Whether the paper at one place of the sheet lies on that at another in the end, seen from the front of the sheet's middle. */
function liesOn(paper: FoldMovingPaper, place: Vec3, other: Vec3): boolean {
  const { sheet, ring, ring_start, places, goal } = paper;
  const last = places.subarray(places.length - (sheet.length / 2) * 3);
  const rings = Array.from(ring_start.subarray(1), (end, panel) => [
    ...ring.subarray(ring_start[panel], end),
  ]);
  const panelAt = ([x, y]: Vec3) =>
    rings.findIndex((corners) =>
      holds(
        corners.map((at) => [sheet[2 * at]!, sheet[2 * at + 1]!]),
        [x, y],
        0
      )
    );
  const isFrontUp = (panel: number) => {
    const at = rings[panel]!.map((corner) => last.subarray(3 * corner, 3 * corner + 2));
    const turns = at.map(([x, y], k) => {
      const [u, v] = at[(k + 1) % at.length]!;
      return x! * v! - u! * y!;
    });
    return turns.reduce((sum, turn) => sum + turn) > 0;
  };
  const [over, under] = [place, other].map((at) => goal.layer[panelAt(at)]);
  const onLead = Array.from({ length: goal.orders.length / 2 }, (_, k) => k).some(
    (k) => goal.layer[goal.orders[2 * k]!] === under && goal.layer[goal.orders[2 * k + 1]!] === over
  );
  const middle = panelAt([0.5, 0.25, 0]);
  return onLead === (isFrontUp(goal.lead[goal.plane[middle]!]!) === isFrontUp(middle));
}

describe.skipIf(!existsSync(WASM))('steps drawn from crease patterns', () => {
  it.each<{ name: string; made: (at: number) => Made }>([
    { name: 'by themselves', made: () => 'drawn' },
    { name: 'between pictures from Fold', made: (at) => (at % 2 ? 'after' : 'drawn') },
    { name: 'after what such pictures tell to fold', made: (at) => (at % 2 ? 'drawn' : 'before') },
  ])('are folded on from each to the next, $name', async ({ made }) => {
    for (const example of [
      'petal-fold.osf',
      'chain-fish-base-outside-reverse.osf',
      'kite-outside-reverse.osf',
      'squash-precreased-flap.osf',
      'swivel-on-edge.osf',
    ]) {
      const { pictures, read } = await picturesOfStates(opened(example), made);
      const { reads, found } = await read();
      expectOnePaper(example, pictures, reads);
      expect(
        found.map(({ cut }) => cut),
        example
      ).toEqual(pictures.map(() => null));
      // Nothing of it is left with an engine that nobody else holds.
      session!.dispose();
      expect(runtime.holders()).toBe(0);
    }
  });

  it('are folded on where somebody goes on with a turned copy of the pattern', async () => {
    // From where the paper has folds enough to tell that by.
    const made = (at: number) => (at < 7 ? 'drawn' : 'turned');
    const example = opened('chain-fish-base-outside-reverse.osf');
    const { pictures, read } = await picturesOfStates(example, made);
    const { reads, found } = await read();
    expectOnePaper('turned', pictures, reads);
    expect(found.map(({ cut }) => cut)).toEqual(pictures.map(() => null));
  });

  it('jump where paper cannot be shown to get there, and are the same paper', async () => {
    const { pictures, read } = await picturesOfStates(opened('crimp.osf'), () => 'drawn');
    const { reads, found } = await read();
    expectOnePaper('crimp.osf', pictures, reads);
    expect(found.map(({ cut }) => cut)).toEqual([null, 'no_path', null]);
  });

  it('jump where layers are put in another order, and nothing else is done', async () => {
    const [left] = DOORS;
    const right: FoldedFace = {
      paper: strip(0.2, 0.5),
      lay: ([x, y]) => [0.4 - x, y],
      side: 'back',
    };
    const middle: FoldedFace = { paper: strip(-0.25, 0.2) };
    const { assets } = diagramOf([], { flaps: [DOOR_CREASES[0], RIGHT_CREASE] });
    const sequence = sequenceOf([step('another', null)]);
    const cards = [
      foldedStep('right on top', 'flaps', [middle, left, right]),
      foldedStep('left on top', 'flaps', [middle, right, left]),
    ];
    const { reads, found } = await readSteps(await fold(sequence), sequence, cards, assets);
    expect(found.map(({ cut }) => cut)).toEqual(['order', null]);
    const [before, after] = [reads[0]!.opening!.paper, reads[0]!.legs[0]!.paper!];
    expect([before, after].map((paper) => liesOn(paper, [0.9, 0.5, 0], [0.1, 0.5, 0]))).toEqual([
      true,
      false,
    ]);
  });

  it('go on from a grid of more creases than anybody could be shown to make', async () => {
    const grid = Array.from({ length: 8 }, (_, k) =>
      step(`crease ${k}`, k === 0 ? null : `crease ${k - 1}`, precreaseAt((k + 1) / 9))
    );
    const sequence = sequenceOf([...grid, step('fold', 'crease 7', valleyAt(4 / 9))]);
    const cards = [null, 'crease 7', 'fold'];
    const { pictures, read } = await picturesOfStates(sequence, () => 'drawn', cards);
    const { reads, found } = await read();
    expectOnePaper('grid', pictures, reads);
    expect(found.map(({ folds }) => folds)).toEqual([[1000 / 30], [1050], []]);
  });

  it.each([
    { name: 'shows them', next: 'over' },
    { name: 'folds on from them', next: 'folded over' },
  ])('have the layers that a picture hid as the next has them that $name', async ({ next }) => {
    const [left, right]: [Vec3, Vec3] = [
      [0.1, 0.25, 0],
      [0.9, 0.25, 0],
    ];
    for (const [first, second] of [
      [left, right],
      [right, left],
    ] as const) {
      const sequence = sequenceOf([
        step('first', null, foldedBehind(first)),
        step('second', 'first', foldedBehind(second)),
        step('over', 'second', { kind: 'turn', axis: 'vertical' }),
        step('folded over', 'over', { ...valleyAt(0.5), kind: 'mountain' }),
      ]);
      // From the front there is no telling which of the two flaps lies on the other.
      const cards = [null, 'second', next];
      const { pictures, read } = await picturesOfStates(sequence, () => 'drawn', cards);
      const { reads, found } = await read();
      expectOnePaper(next, pictures, reads);
      expect(found.map(({ cut }) => cut)).toEqual([null, null, null]);
      const paper = reads.flatMap(({ legs }) => legs.flatMap((leg) => leg.paper ?? [])).at(-1)!;
      expect(liesOn(paper, first, second)).toBe(true);
      expect(liesOn(paper, second, first)).toBe(false);
    }
  });
});
