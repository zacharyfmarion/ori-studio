import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FoldPaper, FoldPlainOp, SheetPoint } from '../document/foldSequenceDocument';
import type { FoldSessionWorker } from '../session/foldSession';
import { foldReachQuery } from '../session/foldStateQueries';
import { createFoldEngineCalls, type FoldEngineCalls } from './foldEngineCalls';
import { createFoldEngineReachCalls, type FoldEngineReachCalls } from './foldEngineReachCalls';
import type { FoldReached, FoldWayReach } from './foldEngineReachWire';
import type { FoldEngineOp, FoldEngineOutcome, FoldEngineRefused } from './foldEngineWire';

/**
 * The reach each way over the real bridge
 * (`implementation-plans/fold-3d-folds.md`, "Setting the angle", "Motion
 * (D1′)" and "The detent"): the answer crosses the wasm boundary as
 * `foldEngineReachWire.ts` says, on flat paper and on 3D states, for a fold
 * along a line and a fold that stands, and agrees with the fold the angle
 * control would then store. The crate's own tests prove the reach natively
 * (`crates/oristudio-fold-wasm/tests/spatial_reach.rs`).
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };
const HALF_TURN = 1_800_000_000;

async function engine(): Promise<FoldEngineCalls & FoldEngineReachCalls> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return { ...createFoldEngineCalls(fold), ...createFoldEngineReachCalls(fold) };
}

function landed<T>(outcome: FoldEngineOutcome<T>): { status: 'ok' } & T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome.refusal)}`);
  return outcome;
}

function refused<T>(outcome: FoldEngineOutcome<T>): FoldEngineRefused {
  if (outcome.status !== 'refused') throw new Error('landed');
  return outcome;
}

/** A valley along the vertical line `x` through these heights, every layer on `moving`'s side. */
function along(
  x: number,
  [low, high]: [number, number],
  moving: SheetPoint,
  extra: Partial<FoldPlainOp> = {}
): FoldPlainOp {
  return {
    kind: 'valley',
    line: {
      via: 'free',
      through: [
        [x, low],
        [x, high],
      ],
    },
    moving,
    seed: { scope: 'all' },
    landing: { kind: 'outer' },
    ...extra,
  };
}

/** The fold that stands along the crease through `at`, the flap at `on` set to `angle`, as the document stores one: its `moving` and its seed are that flap. */
function stands(
  kind: 'valley' | 'mountain',
  at: SheetPoint,
  on: SheetPoint,
  angle: number
): FoldPlainOp {
  return {
    kind,
    line: { via: 'crease', at },
    moving: on,
    seed: { scope: 'flaps', at: [on] },
    landing: { kind: 'outer' },
    angle,
    on,
  };
}

function land(calls: FoldEngineCalls, state: number, op: FoldEngineOp): number {
  return landed(calls.step(state, op)).state;
}

function way(reached: FoldEngineOutcome<FoldReached>, letter: 'valley' | 'mountain'): FoldWayReach {
  return landed(landed(reached)[letter]);
}

const whole = (units: number) => ({ status: 'ok', extent: units, limit: units, stop: null });

describe.skipIf(!available)('the reach each way through the real bridge', () => {
  it('on flat paper is the whole half turn each way, whatever angle the op stores', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const expected = { status: 'ok', valley: whole(HALF_TURN), mountain: whole(HALF_TURN) };
    expect(calls.reach(sheet, along(0.5, [0, 1], [0.75, 0.5]))).toEqual(expected);
    expect(
      calls.reach(sheet, along(0.5, [0, 1], [0.75, 0.5], { angle: 45, on: [0.75, 0.5] }))
    ).toEqual(expected);
  });

  it('stops a standing flap leant over the base one unit short of 135°, which the op stores as 134.9999999°', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    // The left quarter folded flat, the right quarter raised to 90°, and that
    // flap's outer half folded in by 90° in its own plane.
    const quartered = land(calls, sheet, along(0.25, [0, 1], [0.1, 0.5]));
    const standing = land(
      calls,
      quartered,
      along(0.75, [0, 1], [0.9, 0.5], { angle: 90, on: [0.9, 0.5] })
    );
    const edged = land(
      calls,
      standing,
      along(0.875, [0.2, 0.8], [0.95, 0.5], { angle: 90, on: [0.8, 0.5] })
    );

    const reached = calls.reach(edged, stands('valley', [0.75, 0.5], [0.8, 0.5], 150));
    expect(landed(reached).standing).toEqual({ kind: 'valley', angle: 90 });
    const leant = way(reached, 'valley');
    expect(leant).toMatchObject({
      extent: 900_000_000,
      limit: 449_999_999,
      stop: {
        detent: 449_999_999,
        code: 'fold_sweeps_through_paper',
        to: { kind: 'valley', angle: 134.9999999 },
      },
      to: { extent: { kind: 'valley', angle: 180 }, limit: { kind: 'valley', angle: 134.9999999 } },
    });
    // The other way swings it through flat to a mountain folded flat, clear;
    // there it meets paper, not face on, named one unit short of the limit,
    // which stays the extent.
    const swung = way(reached, 'mountain');
    expect(swung).toEqual({
      status: 'ok',
      extent: 2_700_000_000,
      limit: 2_700_000_000,
      stop: null,
      at_limit: {
        detent: 2_699_999_999,
        code: 'fold_sweeps_through_paper',
        faces: swung.at_limit?.faces,
        to: { kind: 'mountain', angle: 179.9999999 },
      },
      to: { extent: { kind: 'mountain', angle: 180 }, limit: { kind: 'mountain', angle: 180 } },
    });
    expect(swung.at_limit?.faces).toHaveLength(2);

    // The angle the control stores at the limit lands; one unit past it is
    // refused at the stop, naming the same faces in the way.
    const limit = leant.to?.limit;
    if (!limit) throw new Error('no stored limit');
    landed(calls.step(edged, stands(limit.kind, [0.75, 0.5], [0.8, 0.5], limit.angle)));
    const past = refused(calls.step(edged, stands('valley', [0.75, 0.5], [0.8, 0.5], 135)));
    expect(past.refusal).toEqual({ code: 'fold_sweeps_through_paper', turn: 449_999_999 });
    expect(past.faces).toEqual([...(leant.stop?.faces ?? [])].sort((a, b) => a - b));
  });

  it('keeps a face-on stop at exactly 135° on its unit, and the fold by it lands', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    // The right half raised 90° and, on it, the paper beyond sheet x = 0.75
    // turned 135°: that paper lies in a plane through the table line x = 0.25.
    const raised = land(
      calls,
      sheet,
      along(0.5, [0, 1], [0.75, 0.5], { angle: 90, on: [0.75, 0.5] })
    );
    const leaning = land(
      calls,
      raised,
      along(0.75, [0.2, 0.8], [0.9, 0.5], { angle: 135, on: [0.6, 0.5] })
    );
    const up = (angle?: number) =>
      along(0.25, [0, 1], [0.4, 0.5], {
        on: [0.4, 0.5],
        ...(angle === undefined ? {} : { angle }),
      });

    const reached = calls.reach(leaning, up());
    const lifted = way(reached, 'valley');
    expect(lifted).toMatchObject({
      status: 'ok',
      extent: HALF_TURN,
      limit: 1_350_000_000,
      stop: { detent: 1_350_000_000, code: 'fold_sweeps_through_paper' },
    });
    expect(lifted.to).toBeUndefined();
    expect(landed(reached).standing).toBeUndefined();
    expect(way(reached, 'mountain')).toEqual(whole(HALF_TURN));

    const stopped = landed(calls.step(leaning, up(135)));
    expect(stopped.summary.spatial).toBe(true);
    const past = refused(calls.step(leaning, up(135.0000001)));
    expect(past.refusal).toEqual({ code: 'fold_sweeps_through_paper', turn: 1_350_000_000 });
    expect(past.faces).toEqual([...(lifted.stop?.faces ?? [])].sort((a, b) => a - b));
  });

  it('carries the refusal of a way that cannot fold at all beside the other way’s reach', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const book = land(calls, sheet, along(0.5, [0, 1], [0.75, 0.5]));
    // The book fold's top layer, alone: folded down it would take the layer
    // under it along, which a closure of `refuse` refuses.
    const top: FoldEngineOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0.25, 0],
          [0.25, 1],
        ],
      },
      seed: { scope: 'flaps', at: [[0.9, 0.5]] },
      landing: { kind: 'outer' },
      closure: 'refuse',
    };
    const reached = landed(calls.reach(book, top));
    // Folded up flat it meets the layer under it, which stays, at 180°.
    expect(reached.valley).toMatchObject({
      ...whole(HALF_TURN),
      at_limit: { detent: HALF_TURN, code: 'fold_sweeps_through_paper' },
    });
    const down = refused(reached.mountain);
    expect(down.refusal).toMatchObject({ code: 'closure_adds_flaps' });
    expect(down.fixes).toEqual([{ fix: 'include_flaps', flaps: [1] }]);
  });

  it('names the paper met at the hinges’ own limit: the half standing at 90°', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const raised = land(
      calls,
      sheet,
      along(0.5, [0, 1], [0.75, 0.5], { angle: 90, on: [0.75, 0.5] })
    );
    // The left half folded along that crease toward the right half: it meets
    // it face on at the extent each way, 90° up and 270° round. No stop: the
    // limit is the extent; the paper there is named.
    const toward = (extra: Partial<FoldPlainOp> = {}) =>
      along(0.5, [0, 1], [0.25, 0.5], { on: [0.25, 0.5], ...extra });
    const reached = calls.reach(raised, toward());
    const up = way(reached, 'valley');
    const round = way(reached, 'mountain');
    for (const [reach, units] of [
      [up, 900_000_000],
      [round, 2_700_000_000],
    ] as const) {
      expect(reach).toMatchObject({
        extent: units,
        limit: units,
        stop: null,
        at_limit: { detent: units, code: 'fold_sweeps_through_paper' },
      });
    }
    const [left, right] = up.at_limit?.faces ?? [];
    expect(round.at_limit?.faces).toEqual([left, right]);
    expect(left).not.toBe(right);
    // The fold by the extent lands; one unit past it is refused where that paper meets.
    landed(calls.step(raised, toward({ angle: 90, up: 'front' })));
    const past = refused(calls.step(raised, toward({ angle: 90.0000001, up: 'front' })));
    expect(past.refusal).toEqual({ code: 'fold_sweeps_through_paper', turn: 900_000_000 });
    expect(past.faces).toEqual([left, right].sort((a, b) => (a ?? 0) - (b ?? 0)));
    // The fold that stands on that crease, the right half turned: it meets
    // the left half at 180° one way and swings round to it the other.
    const standing = landed(calls.reach(raised, stands('valley', [0.5, 0.5], [0.75, 0.5], 180)));
    for (const letter of ['valley', 'mountain'] as const) {
      expect(landed(standing[letter]).at_limit?.faces).toEqual([right, left]);
    }
    // Single paper meets only its own split-off piece: nothing named.
    expect(
      landed(landed(calls.reach(sheet, along(0.5, [0, 1], [0.75, 0.5]))).valley).at_limit
    ).toBeUndefined();
  });

  it('is one session query per located line, whatever angle the op stores', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    let asked = 0;
    const worker = {
      reach: async (state: number, op: FoldEngineOp) => {
        asked += 1;
        return calls.reach(state, op);
      },
    } as unknown as FoldSessionWorker;
    const at = (angle: number) => along(0.5, [0, 1], [0.75, 0.5], { angle, on: [0.75, 0.5] });
    const query = foldReachQuery(at(90));
    expect(foldReachQuery(at(45))).toBe(query);
    expect(foldReachQuery(along(0.4, [0, 1], [0.75, 0.5]))).not.toBe(query);
    await expect(query(worker, sheet)).resolves.toEqual({
      status: 'ok',
      valley: whole(HALF_TURN),
      mountain: whole(HALF_TURN),
    });
    expect(asked).toBe(1);
  });

  it('turns the side a fold along a crease names with `moving`, in the plane of `on` (Swap)', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    // On flat paper, the precrease's other side: as the fold whose flap is there.
    const precreased = land(calls, sheet, {
      kind: 'precrease',
      direction: 'valley',
      line: {
        via: 'free',
        through: [
          [0.5, 0],
          [0.5, 1],
        ],
      },
      moving: [0.75, 0.5],
      seed: { scope: 'all' },
    });
    const swapped = {
      ...stands('valley', [0.5, 0.5], [0.75, 0.5], 90),
      moving: [0.25, 0.5] as const,
      seed: { scope: 'all' as const },
    };
    const left = land(calls, precreased, swapped);
    expect(calls.fingerprint(left)).toEqual(
      calls.fingerprint(land(calls, precreased, stands('valley', [0.5, 0.5], [0.25, 0.5], 90)))
    );
    expect(way(calls.reach(precreased, swapped), 'valley')).toMatchObject({ status: 'ok' });
    // On a 3D state the side is read in the plane of `on`: paper of another plane names none.
    const raised = land(
      calls,
      sheet,
      along(0.5, [0, 1], [0.75, 0.5], { angle: 90, on: [0.75, 0.5] })
    );
    const offPlane = {
      ...stands('valley', [0.5, 0.5], [0.75, 0.5], 180),
      moving: [0.25, 0.5] as const,
    };
    expect(calls.step(raised, offPlane)).toMatchObject({
      status: 'refused',
      refusal: { code: 'not_in_plane' },
    });
    // On the flap it lands, as the document stores it.
    expect(calls.step(raised, stands('valley', [0.5, 0.5], [0.75, 0.5], 180)).status).toBe('ok');
  });
});
