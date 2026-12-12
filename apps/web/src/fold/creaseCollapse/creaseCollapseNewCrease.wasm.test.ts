import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import { sheetToScene } from '../canvas/foldPicking';
import { SQUARE_PAPER, type FoldOp, type SheetPoint } from '../document/foldSequenceDocument';
import { createFoldEngineCalls, type FoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineIoCalls, type FoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import type { FoldScene } from '../engine/foldEngineWire';
import { withFlatScenes, type FlatScenes } from '../engine/foldFlatScenes.fixtures';
import {
  collapseLineOnCreasePattern,
  collapseLineOnFolded,
  type FoldCollapseDrawn,
} from './creaseCollapseNewCrease';
import { collapsePieceIndex, type FoldCollapsePieceIndex } from './creaseCollapsePieces';

/**
 * New creases drawn with Collapse over real engine states
 * (`implementation-plans/fold-collapse-new-creases.md`): the scenes the
 * engine lands, read by the tool's own geometry, on both panes and with
 * Crease through all layers off and on. Scenes only: what a Collapse does
 * with the lines is the engine's. Skipped when the bridge has not been built.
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

/** A valley fold of everything on `moving`'s side of the vertical line x = `x`, landing on top. */
const valleyAt = (x: number, moving: [number, number]): FoldOp => ({
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [x, 0],
      [x, 1],
    ],
  },
  seed: { scope: 'all' },
  moving,
  landing: { kind: 'outer' },
});

/** The scene `ops` land from the flat square, and its pieces indexed through it. */
async function landed(ops: FoldOp[]): Promise<{ scene: FoldScene; index: FoldCollapsePieceIndex }> {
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
  return { scene, index: collapsePieceIndex(scene, scene) };
}

/** Where the folded pane shows a sheet point, and a point `t` of the way on from `p` to `q` there. */
function onFolded(scene: FoldScene) {
  const at = (sheet: SheetPoint): Point => {
    const point = sheetToScene(scene, sheet);
    if (!point) throw new Error(`no paper at ${sheet.join(', ')}`);
    return point;
  };
  const past = (p: Point, q: Point, t: number): Point => ({
    x: p.x + (q.x - p.x) * t,
    y: p.y + (q.y - p.y) * t,
  });
  return { at, past };
}

const rounded = (n: number) => Math.round(n * 1e9) / 1e9 + 0;

/** What a line adds, as sheet stretches to a billionth, whatever their order and the way each runs. */
function adds(drawn: FoldCollapseDrawn) {
  expect(drawn.refused).toBeNull();
  return drawn.adds
    .map(({ a, b, to, letter }) => {
      const [p, q] = [a, b]
        .map(([x, y]) => [rounded(x), rounded(y)])
        .sort((m, n) => m[0]! - n[0]! || m[1]! - n[1]!);
      return { from: p, to: q, as: to, letter };
    })
    .sort((m, n) => m.from[0]! - n.from[0]! || m.from[1]! - n.from[1]!);
}

/** A stretch along y = 0.5 from x0 to x1 on the sheet, as `adds` lists it. */
const across = (x0: number, x1: number, as: 'valley' | 'mountain') => ({
  from: [rounded(Math.min(x0, x1)), 0.5],
  to: [rounded(Math.max(x0, x1)), 0.5],
  as,
  letter: as,
});

describe.skipIf(!available)('New creases drawn on a real book fold', () => {
  // The right half folded over onto the left: the left half where it lay, the right half over it, its back up.
  const book = () => landed([valleyAt(0.5, [0.9, 0.5])]);

  it('on the folded pane through all layers crease both halves, valley under and mountain over', async () => {
    const { scene, index } = await book();
    const { at } = onFolded(scene);
    const drawn = collapseLineOnFolded(index, at([0.1, 0.5]), at([0.4, 0.5]), 'valley', true);
    expect(adds(drawn)).toEqual([across(0.1, 0.4, 'valley'), across(0.6, 0.9, 'mountain')]);
    expect(drawn.sets).toEqual([]);
  });

  it('on the folded pane with the toggle off crease the top half only, ending on the fold', async () => {
    const { scene, index } = await book();
    const { at, past } = onFolded(scene);
    const start = at([0.1, 0.5]);
    // On past the fold, off the paper.
    const end = past(start, at([0.4, 0.5]), 2);
    const drawn = collapseLineOnFolded(index, start, end, 'valley', false);
    expect(adds(drawn)).toEqual([across(0.5, 0.9, 'mountain')]);
  });

  it('on the crease pattern crease as drawn, and through all layers the half lying on it too', async () => {
    const { index } = await book();
    const off = collapseLineOnCreasePattern(
      index,
      { x: 0.25, y: 0.5 },
      { x: 0.75, y: 0.5 },
      'valley',
      false
    );
    expect(adds(off)).toEqual([across(0.25, 0.75, 'valley')]);
    const on = collapseLineOnCreasePattern(
      index,
      { x: 0.1, y: 0.5 },
      { x: 0.4, y: 0.5 },
      'valley',
      true
    );
    expect(adds(on)).toEqual([across(0.1, 0.4, 'valley'), across(0.6, 0.9, 'mountain')]);
    // Across both halves, the line lands on itself needing both letters.
    const both = collapseLineOnCreasePattern(
      index,
      { x: 0.25, y: 0.5 },
      { x: 0.75, y: 0.5 },
      'valley',
      true
    );
    expect(both.refused).toBe('folds-onto-itself');
  });

  it('along the fold, from off the paper to off it, set the fold and add nothing', async () => {
    const { index } = await book();
    const drawn = collapseLineOnCreasePattern(
      index,
      { x: 0.5, y: -0.2 },
      { x: 0.5, y: 1.2 },
      'mountain',
      false
    );
    expect(drawn.adds).toEqual([]);
    expect(drawn.sets).toHaveLength(1);
    const set = index.pieces[drawn.sets[0]!.piece]!;
    expect(
      set.sheet.map(([x, y]) => [rounded(x), rounded(y)]).sort((m, n) => m[1]! - n[1]!)
    ).toEqual([
      [0.5, 0],
      [0.5, 1],
    ]);
    expect(drawn.sets[0]!.to).toBe('mountain');
  });
});

describe.skipIf(!available)('New creases drawn on a real flap of three layers', () => {
  // A letter fold: the right third folded over onto the middle, then the left third over both.
  // Top to bottom: the left third (back up), the right third (back up), the middle third (front up).
  const letter = () => landed([valleyAt(2 / 3, [0.9, 0.5]), valleyAt(1 / 3, [0.1, 0.5])]);

  it('on the folded pane through all layers crease all three, the two facing one way alike', async () => {
    const { scene, index } = await letter();
    const { at } = onFolded(scene);
    // Across the middle third, which is at the bottom.
    const drawn = collapseLineOnFolded(index, at([0.4, 0.5]), at([0.6, 0.5]), 'valley', true);
    expect(adds(drawn)).toEqual([
      across(2 / 3 - 0.4, 2 / 3 - 0.6, 'mountain'),
      across(0.4, 0.6, 'valley'),
      across(4 / 3 - 0.6, 4 / 3 - 0.4, 'mountain'),
    ]);
  });

  it('on the folded pane with the toggle off crease the top layer, clipped at its raw edge and stopped at its fold', async () => {
    const { scene, index } = await letter();
    const { at, past } = onFolded(scene);
    const start = at([0.4, 0.5]);
    const ahead = at([0.6, 0.5]);
    // On past the left third's raw edge (the sheet's edge x = 0), off the paper.
    const over = collapseLineOnFolded(index, start, past(start, ahead, 2.5), 'mountain', false);
    expect(adds(over)).toEqual([across(0, 2 / 3 - 0.4, 'valley')]);
    // Back the other way, past the fold the left third hangs from (x = 1/3) over the paper beyond.
    const back = collapseLineOnFolded(index, ahead, past(ahead, start, 2), 'mountain', false);
    expect(adds(back)).toEqual([across(1 / 3, 2 / 3 - 0.6, 'valley')]);
  });

  it('on the crease pattern crease as drawn, and through all layers every layer lying on it', async () => {
    const { index } = await letter();
    const off = collapseLineOnCreasePattern(
      index,
      { x: 0.1, y: 0.5 },
      { x: 0.2, y: 0.5 },
      'valley',
      false
    );
    expect(adds(off)).toEqual([across(0.1, 0.2, 'valley')]);
    // Drawn on the left third, back up: the right third faces the same way, the middle the other.
    const on = collapseLineOnCreasePattern(
      index,
      { x: 0.1, y: 0.5 },
      { x: 0.2, y: 0.5 },
      'valley',
      true
    );
    expect(adds(on)).toEqual([
      across(0.1, 0.2, 'valley'),
      across(2 / 3 - 0.2, 2 / 3 - 0.1, 'mountain'),
      across(2 / 3 + 0.1, 2 / 3 + 0.2, 'valley'),
    ]);
    // Across the fold between the left and middle thirds, the two parts land on one another.
    const across13 = collapseLineOnCreasePattern(
      index,
      { x: 0.2, y: 0.5 },
      { x: 0.5, y: 0.5 },
      'valley',
      true
    );
    expect(across13.refused).toBe('folds-onto-itself');
  });
});
