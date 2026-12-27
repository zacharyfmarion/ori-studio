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
import type { FoldSequenceDocument } from '../../fold/document/foldSequenceDocument';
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
import { FLAT } from '../foldLines/foldLines.fixtures';
import { CAPTURE_PX_PER_UNIT } from '../capture/captureGeometry';
import {
  patternOfState,
  pictureOfState,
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

/** How a picture of a state is made: from its crease pattern, or in Fold, before a step or after it. */
type Made = 'drawn' | 'before' | 'after';

/** Pictures of what the folds of an example leave, one of each. */
async function picturesOfStates(example: string, made: (at: number) => Made) {
  const sequence = opened(example);
  const folded = await fold(sequence);
  const states = await flatStatesOf(folded, sequence);
  const assets: DiagramDocument['assets'] = {};
  const steps = states.map((state, k): DiagramStep => {
    const id = `step ${k + 1}`;
    const moment = made(k);
    const step = moment === 'before' ? states[k + 1]?.id : state.id;
    if (moment === 'drawn' || !step) {
      assets[id] = patternOfState(id, state);
      return stepOfState(id, state);
    }
    const source = { sequence: sequence.id, step, moment, render: FLAT };
    return foldStepStep(id, source, pictureOfState(state));
  });
  return { steps, read: () => readSteps(folded, sequence, steps, assets) };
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
function expectOnePaper(name: string, steps: DiagramStep[], reads: FoldVideoStepRead[]): void {
  for (const [k, paper] of followed(reads).entries()) {
    const picture = steps[k]!.picture as DiagramScenePicture;
    expect(offPicture(paper, picture), `${name}, ${steps[k]!.id}`).toBeLessThan(1e-4);
  }
  const anew = reads.map(({ opening }) => opening !== undefined);
  expect(anew, name).toEqual(steps.map((_, k) => k === 0));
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
      const { steps, read } = await picturesOfStates(example, made);
      const { reads, found } = await read();
      expectOnePaper(example, steps, reads);
      expect(
        found.map(({ cut }) => cut),
        example
      ).toEqual(steps.map(() => null));
      // Nothing of it is left with an engine that nobody else holds.
      session!.dispose();
      expect(runtime.holders()).toBe(0);
    }
  });

  it('jump where paper cannot be shown to get there, and are the same paper', async () => {
    const { steps, read } = await picturesOfStates('crimp.osf', () => 'drawn');
    const { reads, found } = await read();
    expectOnePaper('crimp.osf', steps, reads);
    expect(found.map(({ cut }) => cut)).toEqual([null, 'no_path', null]);
  });
});
