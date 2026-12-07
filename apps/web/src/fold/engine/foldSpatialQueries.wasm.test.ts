import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFoldReplayer, type FoldNodeReplay } from '../document/foldReplay';
import type {
  FoldModelLine,
  FoldPaper,
  FoldPlainOp,
  FoldPrecreaseOp,
  FoldSequenceDocument,
  FoldStep,
} from '../document/foldSequenceDocument';
import { sequenceOf, step } from '../document/foldSequence.fixtures';
import { readFoldSequence, writeFoldSequence } from '../document/foldSequenceFile';
import { createFoldEngineCalls, type FoldEngineCalls } from './foldEngineCalls';
import { createFoldEnginePlaneCalls, type FoldEnginePlaneCalls } from './foldEnginePlaneCalls';
import {
  createFoldEnginePort,
  type FoldEngineSource,
  type FoldEngineStateHandle,
} from './foldEnginePort';
import type { FoldEngineOutcome, FoldEngineRefused } from './foldEngineWire';

/**
 * Tucks, axiom lines and the tools' preview queries on a 3D parent, over the
 * real bridge (`implementation-plans/fold-3d-folds.md`, the Phase 2
 * checklist's "Tucks and axiom lines on 3D parents, on the plane view; the
 * Precrease tool's preview queries routed on 3D parents, with their wire
 * shapes"):
 *
 * - a precrease's analysis, picture and depth picks on a standing half
 *   answer on its plane, with the plane, its frame and how the picture is
 *   seen, as the client's wire types say; the plane's section and an
 *   axiom's candidates there answer in its frame;
 * - an axiom valley on the standing half, its root the plane's candidate,
 *   written to a file, read back and replayed, lands the free valley along
 *   the same line;
 * - a crease standing at 90° set to 180°, tucked by hand against the base
 *   it is hinged to (no order the chooser offers), replayed from a file,
 *   lands the flat parent's own tuck of the same crease set from 0°;
 * - a target the block does not reach is refused as flat paper refuses it,
 *   offering the target that takes the tuck; the preview of such a tuck
 *   (analyse, action) is refused alike, and the preview of the fix moves
 *   what it lands moving.
 *
 * The crate's own tests prove the geometry natively. Skipped when the
 * bridge has not been built (a fresh worktree before `build:wasm`); CI
 * builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };
const STANDING = [0.75, 0.5] as const;

/** The square's right half raised to stand at 90°. */
const RAISE: FoldPlainOp = {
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
  angle: 90,
  on: [0.75, 0.5],
};

/** A precrease across the standing half at sheet x = 0.8, its outer part moving. */
const ACROSS: FoldPrecreaseOp = {
  kind: 'precrease',
  line: {
    via: 'free',
    through: [
      [0.8, 0],
      [0.8, 1],
    ],
  },
  moving: [0.9, 0.5],
  seed: { scope: 'all' },
  direction: 'valley',
  on: [0.75, 0.5],
};

/** The valley along the same line, its outer part folded over in the half's plane. */
const ALONG: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.8, 0],
      [0.8, 1],
    ],
  },
  moving: [0.9, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  on: [0.75, 0.5],
};

/** O2 on the standing half: x = 0.9 carried onto x = 0.7, the fold along x = 0.8. */
const O2 = {
  via: 'axiom',
  axiom: 2,
  inputs: [
    { kind: 'point', at: [0.9, 0.5] },
    { kind: 'point', at: [0.7, 0.5] },
  ],
} as const;

/** The strip below y = 0.35 folded up over the base, as `kind`. */
function stripUp(kind: 'valley' | 'mountain'): FoldPlainOp {
  return {
    kind,
    line: {
      via: 'free',
      through: [
        [0, 0.35],
        [1, 0.35],
      ],
    },
    moving: [0.5, 0.1],
    seed: { scope: 'all' },
    landing: { kind: 'outer' },
  };
}

async function engine(): Promise<{
  calls: FoldEngineCalls;
  plane: FoldEnginePlaneCalls;
  version: number;
}> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return {
    calls: createFoldEngineCalls(fold),
    plane: createFoldEnginePlaneCalls(fold),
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

function refused<T>(outcome: FoldEngineOutcome<T>): FoldEngineRefused {
  if (outcome.status !== 'refused') throw new Error('landed');
  return outcome;
}

/** A document as a file holds it: written, serialised, and read back. */
function stored(document: FoldSequenceDocument): FoldSequenceDocument {
  const written = writeFoldSequence({ document, readOnlyRaw: null });
  const read = readFoldSequence(JSON.parse(JSON.stringify(written)));
  if (!read) throw new Error('the file did not read');
  expect(read.readOnlyRaw).toBeNull();
  return read.document;
}

async function replay(calls: FoldEngineCalls, version: number, steps: readonly FoldStep[]) {
  const document = stored(sequenceOf(steps));
  const done = await createFoldReplayer(createFoldEnginePort(sourceOf(calls), version)).run({
    loadId: 1,
    sequence: document,
  });
  if (!done) throw new Error('replay did not finish');
  return done.steps;
}

function fingerprintOf(node: FoldNodeReplay<FoldEngineStateHandle> | undefined): string {
  if (node?.status !== 'ok' || !node.fingerprint)
    throw new Error(`not landed: ${JSON.stringify(node?.refusal)}`);
  return node.fingerprint;
}

describe.skipIf(!available)(
  'Tucks, axiom lines and previews on a 3D parent over the real bridge',
  () => {
    it('answers a precrease’s analysis, picture and depth picks on the plane of its reference face', async () => {
      const { calls, plane } = await engine();
      const raised = landed(calls.step(landed(calls.sheet(SQUARE)).state, RAISE)).state;

      const analysed = landed(calls.analyse(raised, ACROSS));
      expect(analysed.spatial).toBeDefined();
      expect(analysed.spatial?.carried).toEqual([]);
      expect(analysed.spatial?.frame.up).not.toEqual([0, 0, 1]);
      expect(analysed.analysis.moving).toHaveLength(1);
      // What the precrease landed reports, in the same plane.
      const creased = landed(calls.step(raised, ACROSS));
      expect(creased.spatial?.plane).toBe(analysed.spatial?.plane);
      expect(creased.spatial?.fold.moving).toEqual(analysed.analysis.moving);

      // `action` sees it from the reference face's front; `planeAction` from either side.
      const front = landed(calls.action(raised, ACROSS));
      expect(front.spatial).toMatchObject({ plane: analysed.spatial?.plane, seen: 'front' });
      expect(front.action.kind).toBe('precrease');
      const back = landed(plane.planeAction(raised, ACROSS, 'back'));
      expect(back.spatial?.seen).toBe('back');
      expect(back.spatial?.flipped).toBe(!front.spatial?.flipped);
      expect(back.action.direction).not.toBe(front.action.direction);

      const picks = landed(calls.depthChoices(raised, ACROSS, [0.9, 0.5]));
      expect(picks.choices).toHaveLength(1);
      expect(picks.choices[0]?.moving).toEqual(analysed.analysis.moving);

      // The plane's section along the precrease's line, in the plane's frame.
      const line: FoldModelLine = analysed.analysis.line;
      const section = landed(
        plane.planeCrossSection(raised, STANDING, line, analysed.analysis.side, 'front')
      );
      expect(section.spatial.plane).toBe(analysed.spatial?.plane);
      expect(section.section.layers).toBe(1);
      expect(section.section.rows[0]?.faces).toEqual(analysed.analysis.moving);
      // The flat calls that name no plane still refuse a 3D state.
      expect(refused(calls.crossSection(raised, line, 'positive')).refusal.code).toBe(
        'placed_parent'
      );
      expect(refused(calls.axiomCandidates(raised, O2)).refusal.code).toBe('placed_parent');
    });

    it('replays an axiom valley on a standing flap, its root the plane’s, to the free valley along the same line', async () => {
      const { calls, plane, version } = await engine();
      const raised = landed(calls.step(landed(calls.sheet(SQUARE)).state, RAISE)).state;
      const answered = landed(plane.planeAxiomCandidates(raised, STANDING, O2));
      expect(answered.candidates).toHaveLength(1);
      const root = answered.candidates[0]?.line;
      if (!root) throw new Error('no candidate');
      // An input on another plane's paper is refused.
      const off = { ...O2, inputs: [O2.inputs[0], { kind: 'point', at: [0.25, 0.5] }] } as const;
      expect(refused(plane.planeAxiomCandidates(raised, STANDING, off)).refusal.code).toBe(
        'not_in_plane'
      );

      // The axiom's own side moves: no `moving`.
      const { moving: _moving, ...unnamed } = ALONG;
      const byAxiom: FoldPlainOp = { ...unnamed, line: O2 };
      const steps = await replay(calls, version, [
        step('fstep-1', null, RAISE),
        step('fstep-2', 'fstep-1', byAxiom, { choices: { root } }),
        step('fstep-3', 'fstep-1', ALONG),
      ]);
      expect(fingerprintOf(steps.get('fstep-2'))).toBe(fingerprintOf(steps.get('fstep-3')));
      // With no root stored it is `root_missing`, as on flat paper.
      expect(refused(calls.step(raised, byAxiom)).refusal.code).toBe('root_missing');
    });

    it('replays a tuck picked by hand on a 3D parent to the flat parent’s own tuck', async () => {
      const { calls, version } = await engine();
      for (const kind of ['valley', 'mountain'] as const) {
        // The top beyond y = 0.8 standing at 90°, its crease set to 180° and
        // tucked against the base it is hinged to: no order the chooser offers.
        const raiseTop: FoldPlainOp = {
          kind,
          line: {
            via: 'free',
            through: [
              [0, 0.8],
              [1, 0.8],
            ],
          },
          moving: [0.5, 0.9],
          seed: { scope: 'all' },
          landing: { kind: 'outer' },
          angle: 90,
          on: [0.5, 0.9],
        };
        const againstBase: FoldPlainOp = {
          kind,
          line: { via: 'crease', at: [0.5, 0.8] },
          moving: [0.5, 0.9],
          seed: { scope: 'all' },
          landing: { kind: 'against', targets: [[0.5, 0.5]] },
          angle: 180,
          on: [0.5, 0.9],
        };
        const creaseTop: FoldPrecreaseOp = {
          kind: 'precrease',
          line: {
            via: 'free',
            through: [
              [0, 0.8],
              [1, 0.8],
            ],
          },
          direction: kind,
          moving: [0.5, 0.9],
          seed: { scope: 'all' },
        };
        const spatial = await replay(calls, version, [
          step('fstep-1', null, stripUp(kind)),
          step('fstep-2', 'fstep-1', raiseTop),
          step('fstep-3', 'fstep-2', againstBase),
        ]);
        const flat = await replay(calls, version, [
          step('fstep-1', null, stripUp(kind)),
          step('fstep-2', 'fstep-1', creaseTop),
          step('fstep-3', 'fstep-2', againstBase),
        ]);
        expect(fingerprintOf(spatial.get('fstep-3'))).toBe(fingerprintOf(flat.get('fstep-3')));
      }
    });

    it('refuses a tuck target the block does not reach, offering the target that takes it', async () => {
      const { calls } = await engine();
      // The strip up, every layer precreased at y = 0.5, the stack below
      // y = 0.4 raised: the top folded down lands on the strip's end, not its
      // rest (sheet y between 0.2 and 0.35).
      let state = landed(calls.sheet(SQUARE)).state;
      for (const op of [
        stripUp('valley'),
        {
          kind: 'precrease',
          line: {
            via: 'free',
            through: [
              [0, 0.5],
              [1, 0.5],
            ],
          },
          direction: 'valley',
          moving: [0.5, 0.9],
          seed: { scope: 'all' },
        } satisfies FoldPrecreaseOp,
        {
          kind: 'valley',
          line: {
            via: 'free',
            through: [
              [0, 0.4],
              [1, 0.4],
            ],
          },
          moving: [0.5, 0.37],
          seed: { scope: 'all' },
          landing: { kind: 'outer' },
          angle: 90,
          on: [0.5, 0.37],
        } satisfies FoldPlainOp,
      ]) {
        state = landed(calls.step(state, op)).state;
      }
      const topDown: FoldPlainOp = {
        kind: 'valley',
        line: {
          via: 'free',
          through: [
            [0, 0.8],
            [1, 0.8],
          ],
        },
        moving: [0.5, 0.9],
        seed: { scope: 'all' },
        landing: { kind: 'against', targets: [[0.5, 0.28]] },
        on: [0.5, 0.9],
      };
      const missed = refused(calls.step(state, topDown));
      expect(missed.refusal.code).toBe('tuck_infeasible');
      expect(missed.fixes).toEqual([expect.objectContaining({ fix: 'tuck_target' })]);
      const fix = missed.fixes[0];
      if (fix?.fix !== 'tuck_target') throw new Error('no tuck target');
      const fixed: FoldPlainOp = { ...topDown, landing: { kind: 'against', targets: [fix.at] } };
      const made = landed(calls.step(state, fixed));

      // Its preview answers as the tuck: refused where the tuck is before it
      // lands (without the fixes, which cost a landing each, as flat paper's
      // analysis leaves them out), and moving what the tuck lands moving.
      for (const answer of [calls.analyse(state, topDown), calls.action(state, topDown)]) {
        expect(refused(answer).refusal.code).toBe('tuck_infeasible');
      }
      const analysed = landed(calls.analyse(state, fixed));
      expect(analysed.analysis.moving).toEqual(made.spatial?.fold.moving);
      expect(landed(calls.action(state, fixed)).action.moving).toEqual(analysed.analysis.moving);
    });
  }
);
