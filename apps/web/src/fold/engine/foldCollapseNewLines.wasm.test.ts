import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SQUARE_PAPER, type FoldCollapseNamed } from '../document/foldSequenceDocument';
import { readBackFoldStep } from '../document/foldSequenceFile';
import { createFoldEngineCalls, type FoldEngineCalls } from './foldEngineCalls';
import { createFoldEngineIoCalls, type FoldEngineIoCalls } from './foldEngineIoCalls';
import type { FoldEngineOutcome, FoldEngineRefused } from './foldEngineWire';

/**
 * A Collapse's new folds and flat lines over the real bridge
 * (`implementation-plans/fold-collapse-new-creases.md`): what the crates'
 * tests cannot reach — the request crossing as a JavaScript object, each list
 * by its own key, a refusal's fields as the tools read them, and the stored op
 * going back through the file and the ordinary step call as a replay sends it.
 *
 * Skipped when the bridge has not been built.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

type Calls = FoldEngineCalls & FoldEngineIoCalls;

async function engine(): Promise<Calls> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return { ...createFoldEngineCalls(fold), ...createFoldEngineIoCalls(fold) };
}

function ok<T>(outcome: FoldEngineOutcome<T>): T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome.refusal)}`);
  return outcome;
}

function refused<T>(outcome: FoldEngineOutcome<T>): FoldEngineRefused['refusal'] {
  if (outcome.status !== 'refused') throw new Error('landed');
  return outcome.refusal;
}

describe.skipIf(!available)('a Collapse that adds new lines, through the built bridge', () => {
  it('folds a new valley across the sheet, keeps a new flat line, and lands again from the file', async () => {
    const calls = await engine();
    const sheet = ok(calls.sheet(SQUARE_PAPER)).state;
    const named: FoldCollapseNamed = {
      creases: [],
      newCreases: [{ a: [0, 0.5], b: [1, 0.5], to: 'valley' }],
      newMarks: [{ a: [0.5, 0], b: [0.5, 0.25], letter: 'mountain' }],
    };
    const opened = ok(calls.collapseOpen(sheet, named));
    const { op } = ok(
      calls.collapseOp(
        opened.import,
        opened.components.map(() => 0)
      )
    );
    expect(calls.releaseImports([opened.import])).toBe(1);
    // With no point picked it holds the paper that leaves the most of the sheet where it was,
    // and stores the point, a sheet point, so a replay holds the same paper.
    expect(opened.held?.at).toHaveLength(2);
    expect(op).toEqual({
      kind: 'collapse',
      creases: [],
      newCreases: [{ a: [0, 0.5], b: [1, 0.5], to: 'valley' }],
      newMarks: [{ a: [0.5, 0], b: [0.5, 0.25], letter: 'mountain' }],
      heldAt: opened.held!.at,
      orderJson: expect.any(String),
    });

    // What the file reads back is what the engine stored, and it lands as a step.
    const stored = readBackFoldStep(op)?.op;
    expect(stored).toEqual(op);
    const child = ok(calls.apply(sheet, stored!)).state;
    const summary = calls.summary(child);
    expect(summary.faces).toBe(2);
    expect(summary.creases).toMatchObject({ valley: 1, mountain: 0, flat: 0 });
    expect(summary.crease_marks).toBe(1);
  });

  it('refuses a new fold that ends inside the paper at its end, and a new line along the edge by its list', async () => {
    const calls = await engine();
    const sheet = ok(calls.sheet(SQUARE_PAPER)).state;
    const none: FoldCollapseNamed = { creases: [], newCreases: [], newMarks: [] };

    // The engine's own check refuses where it ends, and Edit's foldability check marks the end
    // beside that, as Edit's canvas does: an odd number of folds there, a finding without its
    // sentence, its point an object on the sheet.
    const ends = refused(
      calls.collapseOpen(sheet, {
        ...none,
        newCreases: [{ a: [0, 0.5], b: [0.5, 0.5], to: 'valley' }],
      })
    );
    expect(ends).toMatchObject({
      code: 'collapse_not_flat_at_vertex',
      rule: 'ends',
      point: [0.5, 0.5],
      findings: [{ kind: 'CheckCamv', rule: 'NumberOfFolds', point: { x: 0.5, y: 0.5 } }],
    });
    expect(ends).not.toHaveProperty('findings.0.message');

    const onEdge = refused(
      calls.collapseOpen(sheet, {
        ...none,
        newMarks: [{ a: [0.2, 0], b: [0.6, 0], letter: 'valley' }],
      })
    );
    expect(onEdge).toMatchObject({ code: 'collapse_new_line_on_line', list: 'newMarks', index: 0 });
    const point = (onEdge as { point: readonly [number, number] }).point;
    expect(point[0]).toBeCloseTo(0.4, 9);
    expect(point[1]).toBeCloseTo(0, 9);

    expect(refused(calls.collapseOpen(sheet, none))).toEqual({ code: 'collapse_empty' });
  });
});
