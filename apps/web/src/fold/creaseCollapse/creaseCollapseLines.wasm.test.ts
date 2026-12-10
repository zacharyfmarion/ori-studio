import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import { sheetToScene, type FoldPaneId } from '../canvas/foldPicking';
import { SQUARE_PAPER, type FoldCollapseTo, type FoldOp } from '../document/foldSequenceDocument';
import { createFoldEngineCalls, type FoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineIoCalls, type FoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import type { FoldScene } from '../engine/foldEngineWire';
import { withFlatScenes, type FlatScenes } from '../engine/foldFlatScenes.fixtures';
import {
  collapseLineAt,
  collapsePieceAt,
  collapsePieceIndex,
  type FoldCollapsePieceIndex,
} from './creaseCollapsePieces';
import {
  clickLine,
  collapseLetterOnSheet,
  collapseStretches,
  type FoldCollapsePick,
} from './creaseCollapsePicks';

/**
 * Collapse's clicks over the real engine in-process
 * (`implementation-plans/fold-collapse-lines-and-letters.md`): a click sets a
 * whole line through the flat creases it crosses, which folds where one of
 * its pieces alone could not; and a letter clicked on paper turned over is
 * read from the side the viewer sees. Skipped when the bridge has not been
 * built.
 */
const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const available = existsSync(WASM);

type Calls = FlatScenes<FoldEngineCalls & FoldEngineIoCalls>;

async function engine(): Promise<Calls> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return withFlatScenes({ ...createFoldEngineCalls(fold), ...createFoldEngineIoCalls(fold) });
}

const precrease = (
  through: [[number, number], [number, number]],
  moving: [number, number]
): FoldOp => ({
  kind: 'precrease',
  direction: 'valley',
  line: { via: 'free', through },
  moving,
  seed: { scope: 'all' },
});

/** The state `ops` land from the flat square, and its pieces, indexed on both panes through its own scene. */
async function landed(ops: FoldOp[]) {
  const calls = await engine();
  const sheet = calls.sheet(SQUARE_PAPER);
  if (sheet.status !== 'ok') throw new Error('no sheet');
  let state = sheet.state;
  for (const op of ops) {
    const next = calls.step(state, op);
    if (next.status !== 'ok') throw new Error(`${op.kind} refused: ${JSON.stringify(next)}`);
    state = next.state;
  }
  const scene = calls.scene(state);
  return { calls, state, scene, index: collapsePieceIndex(scene, scene) };
}

/** A click with `to` in hand at sheet point `at`, on a pane, as the tool takes one (`useFoldCreaseCollapseTool`). */
function click(
  scene: FoldScene,
  index: FoldCollapsePieceIndex,
  picks: readonly FoldCollapsePick[],
  pane: FoldPaneId,
  at: [number, number],
  to: FoldCollapseTo,
  single = false
): readonly FoldCollapsePick[] {
  const point: Point | null = pane === 'folded' ? sheetToScene(scene, at) : { x: at[0], y: at[1] };
  const radius = pane === 'folded' ? scene.sheet * 1e-3 : 1e-3;
  const hit = point ? collapsePieceAt(index, pane, point, radius) : null;
  if (!hit) throw new Error(`no crease at ${at.join(', ')} on the ${pane} pane`);
  const line = collapseLineAt(index, hit.piece, single).map((k) => index.pieces[k]!);
  return clickLine(picks, line, collapseLetterOnSheet(to, hit.frontUp));
}

/** Whether the creases set fold flat: the engine's answer to them. */
function folds(calls: Calls, state: number, picks: readonly FoldCollapsePick[]): string {
  const opened = calls.collapseOpen(state, collapseStretches(picks));
  if (opened.status === 'ok') calls.releaseImports([opened.import]);
  return opened.status;
}

describe.skipIf(!available)('Collapse’s clicks', () => {
  it('set a line through the flat creases it crosses, which folds where one piece of it cannot', async () => {
    const { calls, state, scene, index } = await landed([
      precrease(
        [
          [1 / 3, 0],
          [1 / 3, 1],
        ],
        [1, 0.5]
      ),
      precrease(
        [
          [2 / 3, 0],
          [2 / 3, 1],
        ],
        [1, 0.5]
      ),
      precrease(
        [
          [0, 0.5],
          [1, 0.5],
        ],
        [0.5, 1]
      ),
    ]);
    const line = click(scene, index, [], 'crease-pattern', [1 / 6, 0.5], 'valley');
    expect(line).toHaveLength(3);
    expect(folds(calls, state, line)).toBe('ok');
    // The same click on the folded pane sets the same line.
    expect(click(scene, index, [], 'folded', [1 / 2, 0.5], 'valley')).toEqual(line);
    // With Alt held, the piece clicked alone: the paper cannot fold there.
    const piece = click(scene, index, [], 'crease-pattern', [1 / 6, 0.5], 'valley', true);
    expect(piece).toHaveLength(1);
    expect(folds(calls, state, piece)).toBe('refused');
  });

  it('read a letter clicked on paper turned over from the side the viewer sees', async () => {
    // A book fold: the top half lies over the bottom half, its back up, across a precrease at x = 0.5.
    const { calls, state, scene, index } = await landed([
      precrease(
        [
          [0.5, 0],
          [0.5, 1],
        ],
        [1, 0.5]
      ),
      {
        kind: 'valley',
        line: {
          via: 'free',
          through: [
            [0, 0.5],
            [1, 0.5],
          ],
        },
        seed: { scope: 'all' },
        moving: [0.5, 0.9],
        landing: { kind: 'outer' },
      },
    ]);
    // Valley on the model, on the top layer, and on the crease pattern on the layer under it: both
    // layers fold toward the viewer, together.
    const onTop = click(scene, index, [], 'folded', [0.5, 0.75], 'valley');
    expect(onTop.map((pick) => pick.to)).toEqual(['mountain']);
    const both = click(scene, index, onTop, 'crease-pattern', [0.5, 0.25], 'valley');
    expect(folds(calls, state, both)).toBe('ok');
    // Read from the front instead, the two valleys cannot fold flat with the fold between them.
    const fromFront = both.map((pick) => ({ ...pick, to: 'valley' as const }));
    expect(folds(calls, state, fromFront)).toBe('refused');
  });
});
