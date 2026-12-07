import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FOLD_SEQUENCE_FORMAT_VERSION,
  type FoldOp,
  type FoldPrecreaseOp,
} from '../../document/foldSequenceDocument';
import { readFoldSequence, writeFoldSequence } from '../../document/foldSequenceFile';
import { createFoldEngineCalls, type FoldEngineCalls } from '../../engine/foldEngineCalls';

/**
 * A precrease through chosen layers over the real bridge, in the document's
 * shapes: the book (the square folded right over left), precreased along
 * x = ¼ with the bend's side moving, through its top layer. Carried, the
 * bend takes the bottom layer along; chosen, only the top one is creased —
 * and a step read back from a file lands the same. A depth picked for it
 * offers the top layer alone, then both.
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const available = existsSync(WASM);

const BOOK: FoldOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.9, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};

const TOP_LAYER: FoldPrecreaseOp = {
  kind: 'precrease',
  direction: 'valley',
  line: {
    via: 'free',
    through: [
      [0.25, 0.1],
      [0.25, 0.9],
    ],
  },
  seed: { scope: 'flaps', at: [[0.6, 0.5]] },
};

async function calls(): Promise<FoldEngineCalls> {
  const wasm = await import('../../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return createFoldEngineCalls(new wasm.FoldEngine());
}

function landed<T>(outcome: { status: string } & Partial<{ state: number }> & T): number {
  if (outcome.status !== 'ok' || outcome.state === undefined)
    throw new Error(JSON.stringify(outcome));
  return outcome.state;
}

describe.skipIf(!available)('a precrease through chosen layers, over the bridge', () => {
  it('creases only the chosen top layer, where the carried precrease takes the bottom one along', async () => {
    const engine = await calls();
    const flat = landed(engine.sheet({ shape: { kind: 'square' }, startSide: 'front' }));
    const book = landed(engine.step(flat, BOOK));
    const carried = landed(engine.step(book, TOP_LAYER));
    const chosen = landed(engine.step(book, { ...TOP_LAYER, layers: 'chosen' }));
    expect(engine.summary(carried).creases.flat).toBe(2);
    expect(engine.summary(chosen).creases.flat).toBe(1);
  });

  it('reads the step back from a file and lands it the same', async () => {
    const engine = await calls();
    const flat = landed(engine.sheet({ shape: { kind: 'square' }, startSide: 'front' }));
    const book = landed(engine.step(flat, BOOK));
    const written = writeFoldSequence({
      document: {
        formatVersion: FOLD_SEQUENCE_FORMAT_VERSION,
        id: 'fseq-test',
        title: 'Book',
        paper: { shape: { kind: 'square' }, startSide: 'front' },
        steps: [
          { id: 'a', parent: null, op: BOOK },
          { id: 'b', parent: 'a', op: { ...TOP_LAYER, layers: 'chosen' } },
        ],
      },
      readOnlyRaw: null,
    });
    const held = readFoldSequence(JSON.parse(JSON.stringify(written)));
    const op = held?.document.steps[1]?.op;
    if (!op || op.kind !== 'precrease') throw new Error('the step did not read');
    expect(op.layers).toBe('chosen');
    expect(engine.summary(landed(engine.step(book, op))).creases.flat).toBe(1);
  });

  it('picks a folded corner’s two layers as one, and only them', async () => {
    // The square on its diagonal, its corner (0, 0) folded onto (1, 1), then
    // precreased bringing that corner onto the centre: the corner's two layers
    // are one piece folded where the line crosses the diagonal.
    const engine = await calls();
    const flat = landed(engine.sheet({ shape: { kind: 'square' }, startSide: 'front' }));
    const valley = (
      through: [[number, number], [number, number]],
      moving: [number, number]
    ): FoldOp => ({
      kind: 'valley',
      line: { via: 'free', through },
      moving,
      seed: { scope: 'all' },
      landing: { kind: 'outer' },
    });
    const triangle = landed(
      engine.step(
        flat,
        valley(
          [
            [0, 0],
            [1, 1],
          ],
          [0.2, 0.8]
        )
      )
    );
    const half = landed(
      engine.step(
        triangle,
        valley(
          [
            [1, 0],
            [0.5, 0.5],
          ],
          [0.3, 0.1]
        )
      )
    );
    const corner: FoldPrecreaseOp = {
      kind: 'precrease',
      direction: 'valley',
      line: {
        via: 'free',
        through: [
          [1, 0.5],
          [0.75, 0.75],
        ],
      },
      moving: [0.95, 0.9],
      seed: { scope: 'all' },
      layers: 'chosen',
    };
    const grouped = engine.chosenLayerGroups(half, corner);
    if (grouped.status !== 'ok') throw new Error(JSON.stringify(grouped));
    const pair = grouped.groups.find((group) => group.joins.length > 0);
    expect(pair?.faces).toHaveLength(2);
    // Joined by the diagonal y = x, which the canvas lights.
    for (const [x, y] of pair?.joins.flatMap((join) => join.sheet) ?? [])
      expect(x).toBeCloseTo(y, 9);
    // Chosen through either layer, the precrease creases both and nothing else.
    for (const at of [
      [0.3, 0.1],
      [0.1, 0.3],
    ] as [number, number][]) {
      const creased = engine.analyse(half, { ...corner, seed: { scope: 'flaps', at: [at] } });
      if (creased.status !== 'ok') throw new Error(JSON.stringify(creased));
      expect([...creased.analysis.moving].sort((a, b) => a - b)).toEqual(pair?.faces);
    }
  });

  it('offers a depth of the top layer alone, then both', async () => {
    const engine = await calls();
    const flat = landed(engine.sheet({ shape: { kind: 'square' }, startSide: 'front' }));
    const book = landed(engine.step(flat, BOOK));
    const answer = engine.depthChoices(book, { ...TOP_LAYER, layers: 'chosen' }, [0.6, 0.5]);
    if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
    expect(answer.choices.map((choice) => choice.moving.length)).toEqual([1, 2]);
  });
});
