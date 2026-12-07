import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FoldEngine, initSync } from '../../../generated/oristudio-fold-wasm/oristudio_fold_wasm';
import { createFoldEngineCalls } from '../../engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../../engine/foldEngineCompoundCalls';
import { createFoldEnginePlaneCalls } from '../../engine/foldEnginePlaneCalls';
import { FoldSearchStopped } from '../../engine/foldSearch';
import { mirrorOperation } from '../../repeat/repeatOperation';
import { posesRepeatState } from '../../repeat/repeatState';
import { readBackFoldStep } from '../../document/foldSequenceFile';
import type {
  FoldPaperSide,
  FoldPlainOp,
  FoldPleatOp,
  SheetPoint,
} from '../../document/foldSequenceDocument';

initSync({ module: readFileSync('src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm') });

const horizontal = (y: number) => ({
  via: 'free' as const,
  through: [
    [0, y],
    [1, y],
  ] as const,
});
function raised(moving: SheetPoint, hinge = 0.25) {
  const raw = new FoldEngine();
  const calls = {
    ...createFoldEngineCalls(raw),
    ...createFoldEngineCompoundCalls(raw),
    ...createFoldEnginePlaneCalls(raw),
  };
  const sheet = calls.sheet({ shape: { kind: 'square' }, startSide: 'front' });
  if (sheet.status !== 'ok') throw Error(JSON.stringify(sheet));
  const raise: FoldPlainOp = {
    kind: 'valley',
    line: horizontal(hinge),
    moving,
    seed: { scope: 'all' },
    angle: 90,
    on: moving,
  };
  const parent = calls.step(sheet.state, raise);
  if (parent.status !== 'ok') throw Error(JSON.stringify(parent));
  return { calls, parent: parent.state };
}

describe('Pleat on standing paper', () => {
  it.each([
    ['table', 0.1, 'front', false],
    ['raised plane', 0.4, 'front', false],
    ['back of the raised plane', 0.4, 'back', false],
    ['swapped end', 0.1, 'front', true],
  ] as const)('folds on the %s and replays both placements', (_, y, seen: FoldPaperSide, swap) => {
    const { calls, parent } = raised([0.5, y]);
    const op: FoldPleatOp = {
      kind: 'pleat',
      line: horizontal(swap ? 0.85 : 0.65),
      second: horizontal(swap ? 0.65 : 0.85),
      ...(swap ? { end: 'mountain' } : {}),
      moving: [0.5, 0.75],
      seed: { scope: 'all' },
      plane: { on: [0.5, 0.7], seen },
    };
    const order = calls.orderSelection(parent, op, undefined, { index: 0 });
    expect(order, JSON.stringify(order)).toMatchObject({ status: 'ok', pleat: [{}, {}] });
    if (order.status !== 'ok') return;
    const step = { ...op, resolved: order.pleat };
    const folded = calls.step(parent, step);
    expect(folded, JSON.stringify(folded)).toMatchObject({
      status: 'ok',
      summary: { spatial: true, faces: 4, open: { planes: 2 } },
    });
    if (folded.status !== 'ok') return;
    const creases = calls
      .poses(folded.state)
      .creases.filter((c) => c.units && Math.abs(c.units) < 1800000000);
    expect(creases.map((c) => c.units)).toEqual([900000000]);
    const picture = calls.action(parent, step);
    expect(picture).toMatchObject({
      status: 'ok',
      spatial: { seen },
      action: { pleat: { kinks: 1 } },
    });
    expect(calls.stepAction(folded.state)).toEqual(picture);
    const saved = readBackFoldStep(step);
    expect(saved?.op).toEqual(step);
    const replay = raised([0.5, y]);
    expect(replay.calls.step(replay.parent, saved!.op)).toMatchObject({
      status: 'ok',
      fingerprint: folded.fingerprint,
    });
    calls.release([folded.state]);
    expect(calls.live()).toBe(2);
  });

  const pleat: FoldPleatOp = {
    kind: 'pleat',
    line: horizontal(0.65),
    second: horizontal(0.85),
    moving: [0.5, 0.75],
    seed: { scope: 'all' },
    plane: { on: [0.32, 0.7], seen: 'front' },
  };

  it('reads an axiom for the return in the original upright plane and rejects a reference on the table', () => {
    const { calls, parent } = raised([0.5, 0.4]);
    const second = {
      via: 'axiom',
      axiom: 2,
      inputs: [
        { kind: 'point', at: [0.5, 0.74] },
        { kind: 'point', at: [0.5, 0.96] },
      ],
    } as const;
    const roots = calls.planeAxiomCandidates(parent, pleat.plane!.on, second);
    if (roots.status !== 'ok') throw new Error(JSON.stringify(roots));
    const rooted = { ...pleat, second, secondRoot: roots.candidates[0]!.line };
    const byHand = calls.step(parent, pleat);
    expect(byHand.status).toBe('ok');
    expect(calls.step(parent, rooted)).toMatchObject({
      status: 'ok',
      fingerprint: byHand.status === 'ok' && byHand.fingerprint,
    });
    expect(
      calls.step(parent, {
        ...pleat,
        second: {
          via: 'free',
          through: [
            [0.2, 0.1],
            [0.8, 0.85],
          ],
        },
      })
    ).toMatchObject({ status: 'refused', refusal: { code: 'pleat_failed', reason: 'reference' } });
  });

  it('releases the first landing when order search is cancelled between legs', () => {
    const { calls, parent } = raised([0.5, 0.4]);
    const initial = calls.live();
    const { search } = calls.pleatOrderSearch(parent, pleat, undefined, { index: 0 });
    while (calls.live() === initial && !search.next().done) {
      /* reach the first owned state */
    }
    expect(calls.live()).toBeGreaterThan(initial);
    expect(() => search.throw(new FoldSearchStopped('cancelled'))).toThrow(FoldSearchStopped);
    expect(calls.live()).toBe(initial);
  });

  it('rolls back a successful first leg when the return would carry a standing tip', () => {
    const { calls, parent } = raised([0.5, 0.96], 0.93);
    const initial = calls.live();
    const first = calls.step(parent, {
      kind: 'mountain',
      line: pleat.line,
      on: pleat.plane!.on,
      moving: pleat.moving,
      seed: pleat.seed,
    });
    expect(first, JSON.stringify(first)).toMatchObject({ status: 'ok' });
    if (first.status === 'ok') calls.release([first.state]);
    const refused = calls.orderSelection(parent, pleat, undefined, { index: 0 });
    expect(refused).toMatchObject({
      status: 'refused',
      refusal: { code: 'pleat_failed', reason: 'return' },
    });
    if (refused.status !== 'refused') throw new Error('the return must be blocked');
    const parentFaces = calls.poses(parent).faces.map((face) => face.id);
    expect(refused.faces.length).toBeGreaterThan(0);
    expect(parentFaces).toEqual(expect.arrayContaining(refused.faces));
    expect(calls.step(parent, pleat)).toEqual(refused);
    expect(calls.live()).toBe(initial);
  });

  it('mirrors the material reference and its side when repeating a pleat on the raised plane', () => {
    const { calls, parent } = raised([0.5, 0.4]);
    const paper = posesRepeatState(calls.poses(parent));
    const mirrored = mirrorOperation(
      pleat,
      undefined,
      paper,
      paper,
      [-1, 0, 1, 0, 1, 0],
      'same',
      undefined,
      { placed: true }
    );
    expect(mirrored.op).toMatchObject({
      plane: { on: [expect.closeTo(0.68), 0.7], seen: 'front' },
    });
    const before = calls.step(parent, pleat);
    const after = calls.step(parent, mirrored.op, mirrored.choices);
    expect(before.status).toBe('ok');
    expect(after).toMatchObject({
      status: 'ok',
      fingerprint: before.status === 'ok' && before.fingerprint,
    });
  });
});
