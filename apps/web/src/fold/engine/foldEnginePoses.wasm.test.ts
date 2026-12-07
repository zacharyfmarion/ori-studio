import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { createFoldReplayer } from '../document/foldReplay';
import {
  isLockedStep,
  type FoldPaper,
  type FoldPlainOp,
  type FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import { readFoldSequences } from '../document/foldSequenceFile';
import { createFoldEngineCalls, type FoldEngineCalls } from './foldEngineCalls';
import { createFoldEnginePort, type FoldEngineSource } from './foldEnginePort';
import type {
  FoldFacePose,
  FoldPlaneFrame,
  FoldStatePoses,
  FoldVec3,
} from './foldEngineSpatialWire';
import { isPlacedFoldState, type FoldEngineOutcome, type FoldStateSummary } from './foldEngineWire';

/**
 * A state's poses over the real bridge (`implementation-plans/fold-3d-repeat.md`,
 * §1 "The data"): what Repeat reads to compare states, asked through
 * `FoldEngineCalls` as the sequence worker asks it. The crates' tests prove
 * the values natively; this proves they cross the wasm boundary as
 * `FoldStatePoses` says, for a flat state and for every state of
 * `tests/fixtures/fold-examples/raise-flap-3d.osf`, two of them 3D and one
 * flat again after a re-base.
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const FIXTURE = resolve(ROOT, '../../tests/fixtures/fold-examples/raise-flap-3d.osf');
const available = existsSync(WASM) && existsSync(FIXTURE);

const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };

/** The book fold: x = 0.5, the right half over the left. */
const BOOK: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};

/** The table's frame: the model frame's own x, y and +z, exactly. */
const TABLE: FoldPlaneFrame = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], up: [0, 0, 1] };

/** 180° and 90°, in the engine's 1e-7° units. */
const FULL = 1_800_000_000;
const RIGHT = 900_000_000;

async function engine(): Promise<{ calls: FoldEngineCalls; version: number }> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return {
    calls: createFoldEngineCalls(new wasm.FoldEngine()),
    version: wasm.fold_engine_version(),
  };
}

function sourceOf(calls: FoldEngineCalls): FoldEngineSource {
  return {
    generation: () => 0,
    sheet: async (paper) => calls.sheet(paper),
    step: async (state, op, choices) => calls.step(state, op, choices),
    release: async (states) => calls.release(states),
  };
}

function landed<T>(outcome: FoldEngineOutcome<T>): T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome.refusal)}`);
  return outcome;
}

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('did not throw');
}

/** The fixture's one sequence, read as the app opens a project. */
function opened(): FoldSequenceDocument {
  const project = parseNativeProjectFile(readFileSync(FIXTURE, 'utf8'));
  const [held] = readFoldSequences(project.workspace.foldSequences);
  if (!held) throw new Error('raise-flap-3d.osf holds no sequence');
  return held.document;
}

const add = (a: FoldVec3, b: FoldVec3): FoldVec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: FoldVec3, s: number): FoldVec3 => [a[0] * s, a[1] * s, a[2] * s];

/** A face's sheet point where its pose puts it in the model frame. */
function posed(face: FoldFacePose, [x, y]: readonly [number, number]): FoldVec3 {
  const { r, t } = face.pose;
  return [
    r[0][0] * x + r[0][1] * y + t[0],
    r[1][0] * x + r[1][1] * y + t[1],
    r[2][0] * x + r[2][1] * y + t[2],
  ];
}

/** A face's sheet point read in its plane, then placed by the plane's frame. */
function planed(
  face: FoldFacePose,
  frame: FoldPlaneFrame,
  [x, y]: readonly [number, number]
): FoldVec3 {
  const [a, b, c, d, e, f] = face.in_plane;
  return add(
    frame.origin,
    add(scale(frame.u, a * x + b * y + c), scale(frame.v, d * x + e * y + f))
  );
}

/**
 * What holds of every state's poses, whatever it is: its summary's counts,
 * each face where its plane puts it, every rotation orthonormal, sides that
 * name faces of the state in ascending pairs, and each crease's angle by its
 * kind and letter.
 */
function checkPoses(read: FoldStatePoses, summary: FoldStateSummary, label: string) {
  expect(read.step, label).toBe(summary.step);
  expect(read.faces, label).toHaveLength(summary.faces);
  expect(read.sides, label).toHaveLength(3 * summary.pairs);
  expect(read.outline, label).toEqual(summary.sheet);
  expect(read.view, label).toEqual(summary.view);
  expect(read.planes, label).toHaveLength(summary.open?.planes ?? 1);
  const ids = read.faces.map((face) => face.id);
  expect(
    [...ids].sort((a, b) => a - b),
    label
  ).toEqual(ids);
  expect(ids, label).toContain(read.root);
  for (const face of read.faces) {
    const frame = read.planes[face.plane];
    if (!frame) throw new Error(`${label}: face ${face.id} lies in no plane`);
    for (const v of face.ring) {
      const sheet = read.sheet_points[v];
      if (!sheet) throw new Error(`${label}: face ${face.id} names no vertex ${v}`);
      const p = [sheet.x, sheet.y] as const;
      const [a, b] = [posed(face, p), planed(face, frame, p)];
      expect(
        Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
        `${label}: face ${face.id}`
      ).toBeLessThan(1e-9);
    }
    const { r } = face.pose;
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        const dot = r[0][i] * r[0][j] + r[1][i] * r[1][j] + r[2][i] * r[2][j];
        expect(Math.abs(dot - (i === j ? 1 : 0)), `${label}: face ${face.id}`).toBeLessThan(1e-12);
      }
  }
  for (let k = 0; k < read.sides.length; k += 3) {
    const [lo, hi, side] = read.sides.slice(k, k + 3) as [number, number, number];
    expect(lo, label).toBeLessThan(hi);
    expect(ids, label).toContain(lo);
    expect(ids, label).toContain(hi);
    expect([0, 1], label).toContain(side);
  }
  for (const crease of read.creases) {
    if (crease.kind === 'border') {
      expect([crease.letter, crease.units], label).toEqual([null, null]);
      continue;
    }
    if (crease.kind === 'flat') {
      expect(crease.units, label).toBe(0);
      continue;
    }
    // Folded: flat at 180°, or standing open short of it; valley positive.
    const turned = (crease.letter === 'mountain' ? -1 : 1) * (crease.units ?? Number.NaN);
    expect(turned > 0 && turned <= FULL, `${label}: crease ${crease.id} at ${crease.units}`).toBe(
      true
    );
  }
  // The ones standing open are the ones the summary counts.
  const open = read.creases.filter(
    (crease) => crease.kind === 'fold' && Math.abs(crease.units ?? 0) !== FULL
  );
  expect(
    open.filter((crease) => crease.letter === 'valley'),
    label
  ).toHaveLength(summary.open?.valley ?? 0);
  expect(
    open.filter((crease) => crease.letter === 'mountain'),
    label
  ).toHaveLength(summary.open?.mountain ?? 0);
}

describe.skipIf(!available)('a state’s poses over the real bridge', () => {
  it('reads a flat state as its isometries embedded, in one plane, the table, its sides and creases as it stores them', async () => {
    const { calls } = await engine();
    const sheet = landed(calls.sheet(SQUARE));
    const book = landed(calls.step(sheet.state, BOOK));
    const read = calls.poses(book.state);
    checkPoses(read, book.summary, 'the book');

    expect(read.planes).toEqual([TABLE]);
    expect(read.faces).toHaveLength(2);
    for (const face of read.faces) {
      expect(face.plane).toBe(0);
      // Every entry copied: the z row and column are the face's facing, and nothing is computed.
      const [a, b, c, d, e, f] = face.in_plane;
      const z = a * e - b * d > 0 ? 1 : -1;
      expect(face.pose).toEqual({
        r: [
          [a, b, 0],
          [d, e, 0],
          [0, 0, z],
        ],
        t: [c, f, 0],
      });
    }
    // The halves are one pair: the moved half over the other.
    expect(read.sides).toHaveLength(3);
    const fold = read.creases.find((crease) => crease.kind === 'fold');
    expect(fold).toMatchObject({
      letter: 'valley',
      units: FULL,
      made_at: 1,
      from: { x: 0.5 },
      to: { x: 0.5 },
    });
    expect(
      read.creases
        .filter((crease) => crease.kind === 'border')
        .every((crease) => crease.units === null)
    ).toBe(true);
    expect(read.marks).toEqual([]);
    expect(read.view_transform).toEqual(calls.scene(book.state).view_transform);
  });

  it('reads every state of raise-flap-3d.osf: each standing crease at 90°, the table exactly the model frame, and the re-based step flat again', async () => {
    const { calls, version } = await engine();
    const document = opened();
    const replayed = await createFoldReplayer(createFoldEnginePort(sourceOf(calls), version)).run({
      loadId: 1,
      sequence: document,
    });
    if (!replayed) throw new Error('the replay was superseded');
    const read = new Map<string, { poses: FoldStatePoses; summary: FoldStateSummary }>();
    for (const step of document.steps) {
      if (isLockedStep(step)) throw new Error(`${step.id} is locked`);
      const node = replayed.steps.get(step.id);
      if (node?.status !== 'ok' || !node.state)
        throw new Error(`${step.id} did not land: ${JSON.stringify(node?.refusal)}`);
      const summary = calls.summary(node.state.id);
      const poses = calls.poses(node.state.id);
      checkPoses(poses, summary, step.id);
      read.set(step.id, { poses, summary });
    }
    const at = (id: string) => {
      const found = read.get(`fstep-raise-flap-3d-${id}`);
      if (!found) throw new Error(`no step ${id}`);
      return found;
    };

    // Step 1: the right half standing at 90°, the left half on the table, its pose the identity.
    const raised = at('1');
    expect(isPlacedFoldState(raised.summary)).toBe(true);
    expect(raised.poses.planes).toHaveLength(2);
    const root = raised.poses.faces.find((face) => face.id === raised.poses.root);
    expect(root && raised.poses.planes[root.plane]).toEqual(TABLE);
    expect(root?.pose).toEqual({
      r: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [0, 0, 0],
    });
    const open = (poses: FoldStatePoses) =>
      poses.creases
        .filter(
          (crease) => crease.units !== null && crease.units !== 0 && Math.abs(crease.units) !== FULL
        )
        .map((crease) => crease.units);
    expect(open(raised.poses)).toEqual([RIGHT]);
    expect(raised.poses.sides).toEqual([]);

    // Step 4: a corner raised beside it, two creases standing open.
    const corner = at('4');
    expect(corner.summary.open).toEqual({ mountain: 0, valley: 2, planes: 3 });
    expect(open(corner.poses)).toEqual([RIGHT, RIGHT]);

    // Steps 2 and 3 are flat again, one plane each, the table; step 2 lies where the right half stood (re-based).
    for (const flat of [at('2'), at('3')]) {
      expect(isPlacedFoldState(flat.summary)).toBe(false);
      expect(flat.poses.planes).toEqual([TABLE]);
      expect(open(flat.poses)).toEqual([]);
      for (const face of flat.poses.faces) {
        const [a, b, , d, e] = face.in_plane;
        expect([face.pose.r[2], face.pose.t[2]]).toEqual([[0, 0, a * e - b * d > 0 ? 1 : -1], 0]);
      }
    }
  });

  it('fails only for a handle the engine does not hold', async () => {
    const { calls } = await engine();
    const sheet = landed(calls.sheet(SQUARE));
    expect(calls.poses(sheet.state).faces).toHaveLength(1);
    expect(calls.release([sheet.state])).toBe(1);
    expect(thrown(() => calls.poses(sheet.state))).toMatchObject({ code: 'unknown_state' });
    expect(thrown(() => calls.poses(0))).toMatchObject({ code: 'invalid_input' });
  });
});
