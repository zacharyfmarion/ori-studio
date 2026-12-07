import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { foldPickIndex, sheetToScene, type FoldPick } from '../canvas/foldPicking';
import { createFoldEngineCalls, type FoldEngineCalls } from '../engine/foldEngineCalls';
import {
  createFoldEngineCompoundCalls,
  type FoldEngineCompoundCalls,
} from '../engine/foldEngineCompoundCalls';
import { createFoldEnginePort, type FoldEngineSource } from '../engine/foldEnginePort';
import type { FoldEngineVertexOp, FoldVertexAnalysed } from '../engine/foldEngineSquashWire';
import { flatScene } from '../engine/foldFlatScenes.fixtures';
import { locate } from '../tools/foldStepBuilder';
import { FOLD_EVERY_LAYER } from '../tools/foldToolState';
import { withValleyPicks } from '../tools/vertex/vertexStep';
import { createFoldReplayer } from './foldReplay';
import {
  isLockedStep,
  isSwivelValleyMountainOp,
  type FoldLocatedLine,
  type FoldOp,
  type FoldSequenceDocument,
  type FoldStep,
  type FoldSwivelValleyMountainOp,
  type SheetPoint,
} from './foldSequenceDocument';
import { readFoldSequence, readFoldSequences, writeFoldSequence } from './foldSequenceFile';

/**
 * A swivel by its valley and mountain whose valley is the crease on the
 * layer behind the flap (`valleyOn: 'behind'`), as a diagram draws it: saved,
 * opened again and replayed through the real bridge, it is the fold the
 * flap's own swivel makes — the key reaches the engine, and is not dropped
 * on the way. On the generated example with a single swivel, whose crease
 * behind runs across the flap at y = ¼.
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const EXAMPLE = resolve(ROOT, '../../tests/fixtures/fold-examples/pockets-on-standing-paper.osf');
const available = existsSync(WASM) && existsSync(EXAMPLE);

async function engine(): Promise<{
  calls: FoldEngineCalls;
  compound: FoldEngineCompoundCalls;
  version: number;
}> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return {
    calls: createFoldEngineCalls(fold),
    compound: createFoldEngineCompoundCalls(fold),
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

function opened(): FoldSequenceDocument {
  const project = parseNativeProjectFile(readFileSync(EXAMPLE, 'utf8'));
  const [held] = readFoldSequences(project.workspace.foldSequences);
  if (!held) throw new Error('no sequence');
  return held.document;
}

/** Saved with File ▸ Save and opened again: the document a later session replays. */
function reopened(document: FoldSequenceDocument): FoldSequenceDocument {
  const saved = JSON.parse(JSON.stringify(writeFoldSequence({ document, readOnlyRaw: null })));
  const held = readFoldSequence(saved);
  if (!held) throw new Error('did not read');
  expect(held.readOnlyRaw).toBeNull();
  return held.document;
}

/** The example's single swivel by its valley and mountain, with its op. */
function ownSwivel(document: FoldSequenceDocument): FoldStep & { op: FoldSwivelValleyMountainOp } {
  const own = document.steps.find(
    (node): node is FoldStep =>
      !isLockedStep(node) && isSwivelValleyMountainOp(node.op) && !node.op.otherEnd
  );
  if (!own || !isSwivelValleyMountainOp(own.op)) throw new Error('no single swivel');
  return { ...own, op: own.op };
}

/** The step's state, landed. */
function landed(outcome: ReturnType<FoldEngineCalls['step']>): number {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome.refusal)}`);
  return outcome.state;
}

describe.skipIf(!available)('a swivel named by the crease behind its flap', () => {
  it('starts on the layer behind when its valley is drawn there, which its stored line does not keep', async () => {
    const { calls, compound } = await engine();
    // A square's side strips valley-folded to the middle, in front: at the
    // left flap's folded edge, y = 1/4 is the crease behind across the panel
    // to the right of x = 1/4, and on the flap over it to the left.
    const sheet = calls.sheet({ shape: { kind: 'square' }, startSide: 'front' });
    if (sheet.status !== 'ok') throw new Error('no sheet');
    const strip = (x: number, moving: SheetPoint): FoldOp => ({
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [x, 0],
          [x, 1],
        ],
      },
      moving,
      seed: { scope: 'all' },
    });
    const left = landed(calls.step(sheet.state, strip(0.25, [0.1, 0.5])));
    const state = landed(calls.step(left, strip(0.75, [0.9, 0.5])));
    const index = foldPickIndex(flatScene(calls.scene(state)), calls.landmarks(state, []), []);
    // Clicked on the crease pattern, at two points of the crease behind.
    const clicked = (at: SheetPoint): FoldPick => {
      const scene = sheetToScene(index.scene, at);
      if (!scene) throw new Error('off the paper');
      return { kind: 'free', pane: 'crease-pattern', scene, sheet: at };
    };
    const ends: SheetPoint[] = [
      [0.25, 0.25],
      [0.4, 0.25],
    ];
    const located = locate(
      {
        lineMode: 'free',
        picks: ends.map(clicked),
        candidate: null,
        swapped: false,
        seed: FOLD_EVERY_LAYER,
      },
      index
    );
    if (!located || 'status' in located) throw new Error('the valley is not located');
    expect(located.picked).toEqual(ends);

    const answered = (op: FoldEngineVertexOp): FoldVertexAnalysed => {
      const answer = compound.compoundAnalysis(state, op);
      if (answer.status !== 'ok' || answer.family !== 'vertex')
        throw new Error(`not described: ${JSON.stringify(answer)}`);
      return answer;
    };
    const free = (a: SheetPoint, b: SheetPoint): FoldLocatedLine => ({
      line: { via: 'free', through: [a, b] },
    });
    // The flap's mountain, from its folded edge down to the bottom edge's middle.
    const op: FoldSwivelValleyMountainOp = {
      kind: 'swivel',
      via: 'valley-mountain',
      valley: { line: located.line },
      mountain: free([0.25, 0.25], [0.15, 0.15]),
    };
    // Stored by its ends on the paper, the line names the flap in front.
    const stored = answered(op);
    expect(stored.valleys).toEqual([true, true]);
    expect(stored.valley_picked).toBe('front');
    // Asked with where it was clicked, the layer behind, which it starts on.
    const asked = answered(withValleyPicks(op, located.picked));
    expect(asked.valley_on).toBe('front');
    expect(asked.valley_picked).toBe('behind');
    // Clicked off the paper, its points name neither layer.
    expect(answered(withValleyPicks(op, [])).valley_picked ?? null).toBeNull();
  });

  it('saves, opens and replays to the fold the flap’s own swivel makes', async () => {
    const document = opened();
    const own = ownSwivel(document);
    // Its crease behind, across the flap, named as the valley: read in front and read behind.
    const across = {
      line: {
        via: 'free' as const,
        through: [
          [0.25, 0.25],
          [0.4, 0.25],
        ] as const,
      },
    };
    const named = (valleyOn: 'behind' | null): FoldSequenceDocument => {
      const { expect: _fingerprint, ...step } = own;
      const op = {
        ...own.op,
        valley: across,
        ...(valleyOn ? { valleyOn } : {}),
      };
      return {
        ...document,
        steps: document.steps.map((node) => (node.id === own.id ? { ...step, op } : node)),
      };
    };
    const behind = reopened(named('behind'));
    const step = behind.steps.find((node) => node.id === own.id);
    if (!step || isLockedStep(step)) throw new Error('the step did not read');
    expect(step.op).toMatchObject({ valley: across, valleyOn: 'behind' });

    const { calls, version } = await engine();
    const replay = async (sequence: FoldSequenceDocument) => {
      const done = await createFoldReplayer(createFoldEnginePort(sourceOf(calls), version)).run({
        loadId: 1,
        sequence,
      });
      if (!done) throw new Error('superseded');
      return done.steps.get(own.id);
    };
    const flap = await replay(document);
    expect(flap?.status).toBe('ok');
    const read = await replay(behind);
    expect(read?.status, JSON.stringify(read?.refusal)).toBe('ok');
    expect(read?.fingerprint).toBe(flap?.fingerprint);
    // The same line read in front is another fold: the layer it is on is what was saved.
    const front = await replay(reopened(named(null)));
    expect(front?.fingerprint ?? null).not.toBe(flap?.fingerprint);
  });
});
