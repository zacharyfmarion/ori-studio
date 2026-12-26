/**
 * Diagrams of the example sequences read for a video, over the real engine:
 * each step starts with the very paper its picture shows, whatever the one
 * before it folded, and a turn with the model as that one left it. Skipped when
 * the bridge has not been built; CI builds it first.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyMat3, type Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import { foldFrameMotionOf } from '../../fold/canvas/placed/foldPlacedViews';
import { initialFoldReaderState } from '../../fold/document/foldReaderState';
import type { FoldSequenceDocument } from '../../fold/document/foldSequenceDocument';
import { readFoldSequences } from '../../fold/document/foldSequenceFile';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../../fold/engine/foldEngineCompoundCalls';
import { createFoldEngineMotionCalls } from '../../fold/engine/foldEngineMotionCalls';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import { foldCursorReady } from '../../fold/io/foldSessionWaits';
import { createFoldSession, type FoldSession } from '../../fold/session/foldSession';
import { inProcessFoldRuntime, memoryFoldDocument } from '../../fold/session/foldSession.fixtures';
import type { FoldVideoPose, FoldVideoStepRead } from '../../fold/video/foldVideo';
import i18n from '../../i18n';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import {
  createDiagram,
  createTurn,
  isTurn,
  type DiagramEntry,
  type DiagramFoldStepSource,
} from '../document/diagramDocument';
import { foldStepStep, linkedNow } from '../document/diagramSteps.fixtures';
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
afterEach(() => session?.dispose());

async function readSteps(
  sequence: FoldSequenceDocument,
  steps: DiagramEntry[]
): Promise<FoldVideoStepRead[]> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const made = createFoldSession({
    document: memoryFoldDocument({
      held: { document: sequence, readOnlyRaw: null },
      reader: initialFoldReaderState(sequence.id),
    }),
    runtime: inProcessFoldRuntime(() => {
      const engine = new wasm.FoldEngine();
      const calls = createFoldEngineCalls(engine);
      return {
        ...calls,
        ...createFoldEngineCompoundCalls(engine),
        ...createFoldEngineMotionCalls(engine, calls.foldsMade),
      };
    }, wasm.fold_engine_version()),
  });
  session = made;
  // For the checks, which ask about the same states.
  made.retain();
  for (const { id } of sequence.steps) await foldCursorReady(made, id, 'read');
  const { sheet, nodes } = made.store.getState();
  const stateOf = (id: string | null) => (id === null ? sheet : nodes.get(id))!.fingerprint!;
  const reads: FoldVideoStepRead[] = [];
  const { read } = diagramVideoReaders({
    document: { ...createDiagram(), steps: linkedNow(steps, sequence, stateOf) },
    sequence,
    selected: null,
    session: () => made,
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
    onStep: () => undefined,
  });
  return reads;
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
    const reads = await readSteps(sequence, entries);
    expect(reads).toHaveLength(entries.length);

    /** The paper lying there, in the frame of the state it is in, and how the last step has it in view. */
    let lying = new Map<string, Vec3>();
    let view = lying;
    for (const [k, { opening, legs, pose }] of reads.entries()) {
      const entry = entries[k]!;
      if (opening) lying = cornersOf(opening.paper);
      if (isTurn(entry)) {
        expect(apart(moved(lying, seenFrom(pose!)), view)).toBeLessThan(1e-5);
        continue;
      }
      const { step, moment } = entry.source as DiagramFoldStepSource;
      const parent = sequence.steps.find(({ id }) => id === step)!.parent;
      const shown = await session!.withNode(moment === 'after' ? step : parent, (engine, state) =>
        engine.still(state)
      );
      if (shown.status !== 'answered') throw new Error(`no paper for ${step}`);
      expect(apart(lying, cornersOf(shown.value.paper)), step).toBeLessThan(1e-5);

      let seen = seenFrom(pose!);
      for (const { paper, cut, landing } of legs) {
        if (!paper) continue;
        const { r, t } = foldFrameMotionOf(landing);
        const landed = (at: Vec3): Vec3 => {
          const [x, y, z] = applyMat3(r, at);
          return [x + t[0], y + t[1], z + t[2]];
        };
        // Paper that jumps is given where it lands.
        lying = cut ? cornersOf(paper) : moved(cornersOf(paper), landed);
        const from = seen;
        const [a, b, c, d, e, f, g, h, i] = r;
        // The same view, of places given in the frame it lands in.
        seen = ([x, y, z]) =>
          from(applyMat3([a, d, g, b, e, h, c, f, i], [x - t[0], y - t[1], z - t[2]]));
      }
      view = moved(lying, seen);
    }
    // Of steps that go on from one another, and some that do not.
    expect(reads.filter(({ opening }) => opening === undefined).length).toBeGreaterThan(5);
    expect(reads.filter(({ opening }) => opening).length).toBeGreaterThan(1);
    const legs = reads.flatMap((read) => read.legs);
    expect(legs.filter(({ landing }) => landing)).toHaveLength(lands);
  });
});
