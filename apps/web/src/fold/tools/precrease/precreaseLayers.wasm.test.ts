import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FOLD_SEQUENCE_FORMAT_VERSION, type FoldOp, type FoldPrecreaseOp } from '../../document/foldSequenceDocument';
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
const WASM = resolve(process.cwd(), 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

const BOOK: FoldOp = {
  kind: 'valley',
  line: { via: 'free', through: [[0.5, 0], [0.5, 1]] },
  moving: [0.9, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};

const TOP_LAYER: FoldPrecreaseOp = {
  kind: 'precrease',
  direction: 'valley',
  line: { via: 'free', through: [[0.25, 0.1], [0.25, 0.9]] },
  seed: { scope: 'flaps', at: [[0.6, 0.5]] },
};

async function calls(): Promise<FoldEngineCalls> {
  const wasm = await import('../../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return createFoldEngineCalls(new wasm.FoldEngine());
}

function landed<T>(outcome: { status: string } & Partial<{ state: number }> & T): number {
  if (outcome.status !== 'ok' || outcome.state === undefined) throw new Error(JSON.stringify(outcome));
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

  it('offers a depth of the top layer alone, then both', async () => {
    const engine = await calls();
    const flat = landed(engine.sheet({ shape: { kind: 'square' }, startSide: 'front' }));
    const book = landed(engine.step(flat, BOOK));
    const answer = engine.depthChoices(book, { ...TOP_LAYER, layers: 'chosen' }, [0.6, 0.5]);
    if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
    expect(answer.choices.map((choice) => choice.moving.length)).toEqual([1, 2]);
  });
});
