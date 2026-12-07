/**
 * The `needs_up` retry over the real bridge
 * (`implementation-plans/fold-3d-folds.md`, D5, "As built (#712)"): on a
 * state built for it — the right half standing at 90°, the left half on the
 * table folded up flat against it, so the model lies flat in the standing
 * half's plane — the tools' op, which leaves `up` unsent, is refused for want
 * of one, and lands once retried with the side the first pick saw: flat, at
 * the book's own fingerprint, as `raise-flap-3d.osf`'s stored step does.
 *
 * Skipped when the bridge has not been built.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FoldPaper, FoldPlainOp } from '../document/foldSequenceDocument';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { isPlacedFoldState, type FoldEngineOutcome } from '../engine/foldEngineWire';
import { needsUpRetry, withFoldUp } from './needsUpRetry';

const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };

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
const RAISE: FoldPlainOp = { ...BOOK, angle: 90, on: [0.75, 0.5] };
/** As the tools build it on the raised state: the crease set to 180°, read on the half on the table; no up. */
const ONTO: FoldPlainOp = {
  ...BOOK,
  line: { via: 'crease', at: [0.5, 0.5] },
  moving: [0.25, 0.5],
  angle: 180,
  on: [0.25, 0.5],
};

function landed<T>(outcome: FoldEngineOutcome<T>): T {
  if (outcome.status !== 'ok') throw new Error(JSON.stringify(outcome));
  return outcome;
}

describe.skipIf(!existsSync(WASM))('the needs_up retry on the bridge', () => {
  it('lands a fold that leaves the model flat off the table once asked with the side the first pick saw', async () => {
    const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
    wasm.initSync({ module: readFileSync(WASM) });
    const calls = createFoldEngineCalls(new wasm.FoldEngine());
    const sheet = landed(calls.sheet(SQUARE)).state;
    const raised = landed(calls.step(sheet, RAISE));
    expect(isPlacedFoldState(raised.summary)).toBe(true);

    const first = calls.step(raised.state, ONTO);
    expect(first).toMatchObject({ status: 'refused', refusal: { code: 'needs_up' } });
    if (first.status !== 'refused') return;
    // The first pick, on the half on the table, saw its front.
    const up = needsUpRetry(ONTO, first, 'front');
    expect(up).toBe('front');
    const retried = landed(calls.step(raised.state, withFoldUp(ONTO, up!)));
    expect(isPlacedFoldState(retried.summary)).toBe(false);
    expect(retried.rebase).toBeDefined();
    // The book, folded flat: the stored step's own fingerprint.
    const book = landed(calls.step(sheet, BOOK));
    expect(retried.fingerprint).toBe(book.fingerprint);
    // Retried once: an op that says its up is never asked again.
    expect(needsUpRetry(withFoldUp(ONTO, 'front'), first, 'front')).toBeNull();
  });
});
