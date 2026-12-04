import { describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { bookScene, flatSquareLandmarks, flatSquareScene } from '../canvas/foldCanvas.fixtures';
import {
  foldPickIndex,
  type FoldPick,
  type FoldPickIndex,
  type FoldSegmentPick,
} from '../canvas/foldPicking';
import type { FoldReached, FoldWayReach } from '../engine/foldEngineReachWire';
import type { FoldEngineOutcome } from '../engine/foldEngineWire';
import { clampFoldAngle, foldAngleReach, FOLD_ANGLE_DETENTS } from './foldAngleReach';
import {
  blockedEverywhere,
  foldAngleControl,
  formatFoldAngleDegrees,
  type FoldAngleWindowView,
} from './foldAngleWindow';
import { buildFoldStep, foldAngleDefault, type FoldStepIntent } from './foldStepBuilder';
import {
  createFoldTools,
  foldToolInputKey,
  foldToolLineKey,
  takesFoldAngle,
} from './foldToolState';
import { foldRefusalNotice, type FoldRefusalContext, type FoldRefused } from './refusalNotice';

/**
 * The Fold angle row's rules (`implementation-plans/fold-3d-folds.md`,
 * "Setting the angle", D3, D7): the tools' one-shot angle, the step it
 * builds, the reach read into a range, detents and what is in the way, the
 * row as the window describes it, and the fixes that set it.
 */
const t = i18n.t.bind(i18n);
const UNITS = 10_000_000;

const point = (x: number, y: number): FoldPick => ({
  kind: 'point',
  provenance: 'vertex',
  sheet: [x, y],
  mark: null,
  scene: { x, y },
});
const free = (x: number, y: number): FoldPick => ({
  kind: 'free',
  pane: 'folded',
  scene: { x, y },
  sheet: [x, y],
});

describe('the fold angle in the tools', () => {
  it('joins the input key but not the line key, so the last answer stays while it moves', () => {
    const tools = createFoldTools();
    tools.pick(point(1, 0));
    tools.pick(point(0, 1));
    const input = foldToolInputKey(tools.store.getState());
    const line = foldToolLineKey(tools.store.getState());
    tools.setAngle(90, 'slider');
    expect(tools.store.getState()).toMatchObject({ angle: 90, angleInput: 'slider' });
    expect(foldToolInputKey(tools.store.getState())).not.toBe(input);
    expect(foldToolLineKey(tools.store.getState())).toBe(line);
    // Which part of the row set it asks for nothing.
    const typed = foldToolInputKey(tools.store.getState());
    tools.setAngle(90, 'typed');
    expect(foldToolInputKey(tools.store.getState())).toBe(typed);
  });

  it('is kept from Valley to Mountain and let go for any other fold', () => {
    const tools = createFoldTools();
    tools.pick(point(1, 0));
    tools.pick(point(0, 1));
    tools.setAngle(60);
    tools.selectTool('mountain');
    expect(tools.store.getState()).toMatchObject({ tool: 'mountain', angle: 60 });
    tools.selectTool('valley');
    expect(tools.store.getState().angle).toBe(60);
    tools.selectTool('precrease');
    expect(tools.store.getState()).toMatchObject({ angle: null, angleInput: null });
    expect(takesFoldAngle('precrease')).toBe(false);
  });

  it('is one-shot: let go on a commit or Escape (the clear), and with the line', () => {
    const tools = createFoldTools();
    tools.pick(point(1, 0));
    tools.pick(point(0, 1));
    tools.setAngle(45);
    tools.clear();
    expect(tools.store.getState().angle).toBeNull();
    tools.pick(point(1, 0));
    tools.pick(point(0, 1));
    tools.setAngle(45);
    // Another root is another line.
    tools.stepRoot(1, 2);
    expect(tools.store.getState().angle).toBeNull();
    tools.setAngle(45);
    tools.selectLineMode('free');
    expect(tools.store.getState().angle).toBeNull();
    // Moving side and layers along the same line keep it.
    tools.pick(free(0.5, -0.1));
    tools.pick(free(0.5, 1.1));
    tools.setAngle(30);
    tools.swapSide();
    tools.setSeed({ scope: 'all' });
    expect(tools.store.getState().angle).toBe(30);
  });
});

/** A valley along x = 0.5 on `index`, every layer, at `angle`. */
function valleyAt(index: FoldPickIndex, angle: number | null, extra: Partial<FoldStepIntent> = {}) {
  return buildFoldStep(
    {
      kind: 'valley',
      lineMode: 'free',
      picks: [free(0.5, -0.1), free(0.5, 1.1)],
      candidate: null,
      swapped: false,
      seed: { scope: 'all' },
      precreaseDirection: 'valley',
      angle,
      ...extra,
    },
    index
  );
}

describe('the step the angle builds', () => {
  const square = () => foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []);

  it('is today’s op byte for byte at the default and at 180° on flat paper', () => {
    const index = square();
    const today = buildFoldStep(
      {
        kind: 'valley',
        lineMode: 'free',
        picks: [free(0.5, -0.1), free(0.5, 1.1)],
        candidate: null,
        swapped: false,
        seed: { scope: 'all' },
        precreaseDirection: 'valley',
      },
      index
    );
    if (today.status !== 'built') throw new Error(today.status);
    for (const angle of [null, 180]) {
      const built = valleyAt(index, angle);
      if (built.status !== 'built') throw new Error(built.status);
      expect(JSON.stringify(built.op)).toBe(JSON.stringify(today.op));
      expect(built.op).not.toHaveProperty('angle');
      expect(built.op).not.toHaveProperty('on');
    }
  });

  it('stores the turn short of flat, with its reference face and the letter read on that face’s front (D3, D4)', () => {
    const built = valleyAt(square(), 90);
    if (built.status !== 'built') throw new Error(built.status);
    expect(built.along).toBe('line');
    expect(built.op).toMatchObject({ kind: 'valley', angle: 90 });
    if (built.op.kind !== 'valley' || !built.op.on) throw new Error('no reference face');
    // A point of the paper that moves (the square's sheet is its scene).
    const { n, d } = built.sceneLine;
    expect(Math.sign(n[0] * built.op.on[0] + n[1] * built.op.on[1] - d)).toBe(built.movingSign);
    // The book's paper over the left half shows its back: a valley as seen is a mountain on its front.
    const book = foldPickIndex(bookScene(), null, []);
    const onBook = buildFoldStep(
      {
        kind: 'valley',
        lineMode: 'free',
        picks: [free(0.25, -0.1), free(0.25, 1.1)],
        candidate: null,
        swapped: false,
        seed: { scope: 'all' },
        precreaseDirection: 'valley',
        angle: 45,
      },
      book
    );
    if (onBook.status !== 'built') throw new Error(onBook.status);
    expect(onBook.op).toMatchObject({ kind: 'mountain', angle: 45 });
  });

  it('along a bend unfolds by default, as today, and stores a fold that stands at any other angle', () => {
    const book = foldPickIndex(bookScene(), null, []);
    const bend: FoldSegmentPick = {
      kind: 'segment',
      edge: 6,
      segment: 'bend',
      sheet: [
        [0.5, 0],
        [0.5, 1],
      ],
      scene: [
        { x: 0.5, y: 0 },
        { x: 0.5, y: 1 },
      ],
    };
    const along = (angle: number | null) =>
      buildFoldStep(
        {
          kind: 'valley',
          lineMode: 'crease',
          picks: [bend],
          candidate: null,
          swapped: false,
          seed: { scope: 'all' },
          precreaseDirection: 'valley',
          angle,
        },
        book
      );
    const today = along(null);
    if (today.status !== 'built') throw new Error(today.status);
    expect(today.along).toBe('bend');
    expect(today.op).not.toHaveProperty('angle');
    const zero = along(0);
    if (zero.status !== 'built') throw new Error(zero.status);
    expect(JSON.stringify(zero.op)).toBe(JSON.stringify(today.op));
    const opened = along(45);
    if (opened.status !== 'built' || (opened.op.kind !== 'valley' && opened.op.kind !== 'mountain'))
      throw new Error('not built');
    // The flap turned is the right half, lying over the left with its back up: its letter is read on its front.
    expect(opened.op).toMatchObject({ kind: 'mountain', angle: 45 });
    expect(opened.op.on?.[0]).toBeGreaterThan(0.5);
  });

  it('defaults to 180° for a fold along a line or a crease folded again, 0° for a bend, and where a crease stands', () => {
    expect(foldAngleDefault('line')).toBe(180);
    expect(foldAngleDefault('crease')).toBe(180);
    expect(foldAngleDefault('crease', 0)).toBe(180);
    expect(foldAngleDefault('bend', 180)).toBe(0);
    expect(foldAngleDefault('crease', 90)).toBe(90);
    // A hinge standing on a 3D state locates as a bend: where it stands, not 0°.
    expect(foldAngleDefault('bend', 90)).toBe(90);
    expect(foldAngleDefault('line', 90)).toBe(180);
  });

  it('on a 3D state stores the angle on the face the first pick fixed, and none for a full turn along a line', () => {
    const placed = { plane: 1, on: [0.75, 0.5] as [number, number], seen: 'back' as const };
    const picks = [{ ...free(0.5, -0.1), placed }, free(0.5, 1.1)];
    const at = (angle: number | null) => valleyAt(square(), angle, { picks });
    const half = at(90);
    if (half.status !== 'built') throw new Error(half.status);
    expect(half.op).toMatchObject({ kind: 'mountain', angle: 90, on: [0.75, 0.5] });
    const full = at(180);
    if (full.status !== 'built') throw new Error(full.status);
    expect(full.op).toMatchObject({ kind: 'mountain', on: [0.75, 0.5] });
    expect(full.op).not.toHaveProperty('angle');
  });

  describe('along a crease of a 3D state', () => {
    const placed = { plane: 0, on: [0.75, 0.5] as [number, number], seen: 'front' as const };
    const segment = (kind: FoldSegmentPick['segment']): FoldSegmentPick => ({
      kind: 'segment',
      edge: 4,
      segment: kind,
      sheet: [
        [0.5, 0],
        [0.5, 1],
      ],
      scene: [
        { x: 0.5, y: 0 },
        { x: 0.5, y: 1 },
      ],
      placed,
    });
    const along = (
      kind: FoldSegmentPick['segment'],
      angle: number | null,
      standing: number | null = null,
      choice: Partial<Pick<FoldStepIntent, 'swapped' | 'seed' | 'chosen'>> = {}
    ) =>
      buildFoldStep(
        {
          kind: 'valley',
          lineMode: 'crease',
          picks: [segment(kind)],
          candidate: null,
          swapped: false,
          seed: { scope: 'all' },
          precreaseDirection: 'valley',
          angle,
          standing,
          ...choice,
        },
        square()
      );
    const op = (built: ReturnType<typeof along>) => {
      if (built.status !== 'built' || built.op.kind !== 'valley') throw new Error('not built');
      return built.op;
    };
    const stands = (built: ReturnType<typeof along>) => {
      // The flap clicked turns: its moving point and its one seed flap are the reference face's.
      expect(op(built)).toMatchObject({
        line: { via: 'crease', at: [0.5, 0.5] },
        on: [0.75, 0.5],
        moving: [0.75, 0.5],
        seed: { scope: 'flaps', at: [[0.75, 0.5]] },
        landing: { kind: 'outer' },
      });
      return op(built).angle;
    };

    it('turns the flap clicked where the crease is folded already and nothing is chosen, its row untouched or set', () => {
      // A crease that stands starts where it stands; set, the row's angle.
      expect(stands(along('bend', null, 90))).toBe(90);
      expect(stands(along('bend', 45, 90))).toBe(45);
      // Unfold: a crease folded flat opens to 0°, one flap per step.
      expect(stands(along('bend', null, 180))).toBe(0);
      expect(stands(along('bend', null))).toBe(0);
      // Unfolding on a 3D state takes no top flap by depth: the clicked one turns.
      expect(op(along('bend', 0))).not.toMatchObject({ seed: { scope: 'depth' } });
    });

    it('folds a precrease as a line: the tools’ side and layers at the row’s angle, Swap turning the other side', () => {
      const moving = (built: ReturnType<typeof along>) => {
        const at = op(built).moving;
        if (!at) throw new Error('no moving side');
        return Math.sign(at[0] - 0.5);
      };
      // Refold to 180° by default, as along a line: no flap of the click's.
      const refold = op(along('crease', null, 0));
      expect(refold).toMatchObject({
        line: { via: 'crease', at: [0.5, 0.5] },
        on: [0.75, 0.5],
        seed: { scope: 'all' },
        angle: 180,
      });
      const ninety = along('crease', 90, 0);
      expect(op(ninety).angle).toBe(90);
      expect(moving(along('crease', 90, 0, { swapped: true, chosen: true }))).toBe(-moving(ninety));
      // The layers chosen are what is stored.
      const depth = {
        scope: 'depth' as const,
        at: [0.25, 0.5] as [number, number],
        scene: { x: 0.25, y: 0.5 },
        choice: 1,
      };
      expect(
        op(along('crease', 90, 0, { swapped: true, seed: depth, chosen: true }))
      ).toMatchObject({ seed: { scope: 'depth', at: [0.25, 0.5], layers: 1 } });
    });

    it('folds a crease folded already with the side or the layers chosen as the tools say, not the flap clicked', () => {
      const depth = {
        scope: 'depth' as const,
        at: [0.25, 0.5] as [number, number],
        scene: { x: 0.25, y: 0.5 },
        choice: 1,
      };
      const chosen = op(along('bend', 45, 90, { swapped: true, seed: depth, chosen: true }));
      expect(chosen).toMatchObject({
        on: [0.75, 0.5],
        seed: { scope: 'depth', at: [0.25, 0.5], layers: 1 },
        angle: 45,
      });
      expect(chosen.seed).not.toMatchObject({ scope: 'flaps' });
    });
  });

  it('a fold that stands on flat paper is unchanged: today’s unfold at its default, its own reference face at any other angle', () => {
    const book = foldPickIndex(bookScene(), null, []);
    const bend: FoldSegmentPick = {
      kind: 'segment',
      edge: 6,
      segment: 'bend',
      sheet: [
        [0.5, 0],
        [0.5, 1],
      ],
      scene: [
        { x: 0.5, y: 0 },
        { x: 0.5, y: 1 },
      ],
    };
    const along = (angle: number | null) =>
      buildFoldStep(
        {
          kind: 'valley',
          lineMode: 'crease',
          picks: [bend],
          candidate: null,
          swapped: false,
          seed: { scope: 'all' },
          precreaseDirection: 'valley',
          angle,
        },
        book
      );
    const today = along(null);
    if (today.status !== 'built') throw new Error(today.status);
    // Today's unfold: the top flap by depth beside the bend, no angle, no reference face.
    expect(today.op).toMatchObject({ seed: { scope: 'depth', layers: 1 } });
    expect(today.op).not.toHaveProperty('on');
    expect(today.op).not.toHaveProperty('moving');
  });
});

const ok = (way: FoldWayReach): FoldEngineOutcome<FoldWayReach> => ({ status: 'ok', ...way });
const refusedWay: FoldEngineOutcome<FoldWayReach> = {
  status: 'refused',
  refusal: { code: 'closure_adds_flaps', added: [1] },
  fixes: [],
  faces: [],
  vertices: [],
};
const HALF = 180 * UNITS;

describe('the reach as the row reads it', () => {
  const line = {
    kind: 'valley' as const,
    line: {
      via: 'free' as const,
      through: [
        [0.5, 0],
        [0.5, 1],
      ] as [[number, number], [number, number]],
    },
  };
  const crease = (kind: 'valley' | 'mountain') => ({
    kind,
    line: { via: 'crease' as const, at: [0.75, 0.5] as [number, number] },
  });

  it('along a line is the op’s own way, from the smallest whole degree to its limit, with the stop where paper touches', () => {
    const reached: FoldReached = {
      valley: ok({
        extent: HALF,
        limit: 1_350_000_000,
        stop: { detent: 1_350_000_000, code: 'fold_sweeps_through_paper', faces: [3, 7] },
      }),
      mountain: ok({ extent: HALF, limit: HALF, stop: null }),
    };
    expect(foldAngleReach(reached, line)).toEqual({
      range: { from: 1, to: 135 },
      touch: 135,
      standing: null,
      below: null,
      above: { detent: 1_350_000_000, code: 'fold_sweeps_through_paper', faces: [3, 7] },
    });
    expect(foldAngleReach(reached, { ...line, kind: 'mountain' })).toMatchObject({
      range: { from: 1, to: 180 },
      touch: null,
      above: null,
    });
    // A way that cannot fold at all reaches no angle.
    expect(foldAngleReach({ ...reached, valley: refusedWay }, line).range).toBeNull();
    expect(clampFoldAngle(170, foldAngleReach(reached, line))).toBe(135);
  });

  it('along a crease reads each way’s stored angle and where the crease stands, never which way is which', () => {
    // A valley standing at 90°: leant over, it stops one unit short of 135°; swung back through flat it reaches a mountain folded flat.
    const reached: FoldReached = {
      standing: { kind: 'valley', angle: 90 },
      valley: ok({
        extent: 900_000_000,
        limit: 449_999_999,
        stop: {
          detent: 449_999_999,
          code: 'fold_sweeps_through_paper',
          faces: [4, 2],
          to: { kind: 'valley', angle: 134.9999999 },
        },
        to: {
          extent: { kind: 'valley', angle: 180 },
          limit: { kind: 'valley', angle: 134.9999999 },
        },
      }),
      mountain: ok({
        extent: 2_700_000_000,
        limit: 2_700_000_000,
        stop: null,
        to: { extent: { kind: 'mountain', angle: 180 }, limit: { kind: 'mountain', angle: 180 } },
      }),
    };
    const asValley = foldAngleReach(reached, crease('valley'));
    expect(asValley).toMatchObject({
      range: { from: 0, to: 134.9999999 },
      touch: 134.9999999,
      standing: 90,
      below: null,
    });
    expect(asValley.above?.faces).toEqual([4, 2]);
    // The same answers read with the other letter: every angle swings round to it, and the crease does not stand that way.
    expect(foldAngleReach(reached, crease('mountain'))).toMatchObject({
      range: { from: 0, to: 180 },
      standing: null,
      above: null,
      below: null,
    });
    // With the ways' names swapped, the row reads the same: it goes by the stored angles alone.
    const swapped: FoldReached = {
      standing: reached.standing,
      valley: reached.mountain,
      mountain: reached.valley,
    };
    expect(foldAngleReach(swapped, crease('valley'))).toEqual(asValley);
  });
});

describe('the Fold angle row', () => {
  const verbs = () => ({ setFoldAngle: vi.fn(), dragFoldAngle: vi.fn(), commit: vi.fn() });
  const view = (reach: FoldAngleWindowView['reach'], value = 180): FoldAngleWindowView => ({
    value,
    reach,
  });

  it('is 0° to 180° in whole degrees, disabled until the reach is in', () => {
    const control = foldAngleControl(t, view(null), verbs(), false);
    expect(control).toMatchObject({
      label: 'Fold angle',
      min: 0,
      max: 180,
      step: 1,
      bigStep: 15,
      disabled: true,
    });
    expect(control.range).toBeUndefined();
    expect(control.detents.map((detent) => detent.value)).toEqual([...FOLD_ANGLE_DETENTS]);
  });

  it('offers what the reach does, a strong detent where paper touches, and names what is in the way past it', () => {
    const calls = verbs();
    const control = foldAngleControl(
      t,
      view({
        range: { from: 1, to: 134.9999999 },
        touch: 134.9999999,
        standing: null,
        below: null,
        above: 'base',
      }),
      calls,
      false
    );
    expect(control.disabled).toBe(false);
    expect(control.range).toEqual({ from: 1, to: 134.9999999 });
    expect(control.blocked).toEqual({ above: 'The base is in the way' });
    expect(control.detents.find((detent) => detent.strong)).toEqual({
      value: 134.9999999,
      strong: true,
      title: 'Until it touches: 135°',
    });
    // A value set is stored in the file's unit, once per value.
    control.set(90.00000004, 'typed');
    expect(calls.setFoldAngle).toHaveBeenCalledWith(90, 'typed');
    control.drag(91);
    expect(calls.dragFoldAngle).toHaveBeenCalledWith(91);
    control.commit();
    expect(calls.commit).toHaveBeenCalledTimes(1);
    expect(control.format(134.9999999)).toBe('135°');
    expect(control.exact.text(134.5)).toBe('134.5');
  });

  it('marks where a crease stands now', () => {
    const control = foldAngleControl(
      t,
      view(
        { range: { from: 0, to: 180 }, touch: null, standing: 60, below: null, above: null },
        60
      ),
      verbs(),
      false
    );
    expect(control.detents).toContainEqual({ value: 60, title: 'Where it stands now: 60°' });
    // Standing at a stock detent, it names that tick rather than adding a second at the same angle; the touch angle names it over all.
    const at90 = foldAngleControl(
      t,
      view(
        { range: { from: 0, to: 180 }, touch: null, standing: 90, below: null, above: null },
        90
      ),
      verbs(),
      false
    );
    expect(at90.detents.map((detent) => detent.value)).toEqual([...FOLD_ANGLE_DETENTS]);
    expect(at90.detents).toContainEqual({ value: 90, title: 'Where it stands now: 90°' });
    const touching = foldAngleControl(
      t,
      view({ range: { from: 0, to: 90 }, touch: 90, standing: 90, below: null, above: 'base' }, 90),
      verbs(),
      false
    );
    expect(touching.detents.filter((detent) => detent.value === 90)).toEqual([
      { value: 90, strong: true, title: 'Until it touches: 90°' },
    ]);
  });

  it('blocked at every angle, is one hairline naming what is in the way, and its refusal names it too', () => {
    const blocked = view({ range: null, touch: 0, standing: null, below: null, above: 'standing' });
    const control = foldAngleControl(t, blocked, verbs(), false);
    expect(control.disabled).toBe(true);
    expect(control.range).toEqual({ from: 0, to: 0 });
    expect(control.blocked.above).toBe('A standing flap is in the way');
    expect(blockedEverywhere(blocked)).toBe('standing');
    expect(
      blockedEverywhere(
        view({ range: { from: 1, to: 90 }, touch: 90, standing: null, below: null, above: 'base' })
      )
    ).toBeNull();
  });
});

describe('the fixes the Fold angle row takes', () => {
  const context = (extra: Partial<FoldRefusalContext> = {}): FoldRefusalContext => ({
    kind: 'valley',
    flapNumber: (flap) => flap + 1,
    flapOf: null,
    readOnly: false,
    ...extra,
  });
  const verbs = () => ({
    includeFlaps: vi.fn(),
    foldOtherWay: vi.fn(),
    pickFlap: vi.fn(),
    useLine: vi.fn(),
    foldTo: vi.fn(),
  });

  it('sets the row to a stop’s turn along a line, and to the angle and letter a fold that stands stores', () => {
    const calls = verbs();
    const along: FoldRefused = {
      refusal: { code: 'fold_sweeps_through_paper', turn: 1_350_000_000 } as FoldRefused['refusal'],
      fixes: [{ fix: 'stop_at', turn: 1_350_000_000 }],
    };
    const notice = foldRefusalNotice(t, along, context(), calls);
    expect(notice.actions.map((action) => action.label)).toEqual([
      'Fold to 135°, where it touches',
    ]);
    notice.actions[0]?.run();
    expect(calls.foldTo).toHaveBeenLastCalledWith({ angle: 135 });
    const stands: FoldRefused = {
      refusal: along.refusal,
      fixes: [{ fix: 'stop_at', turn: 449_999_999, to: { kind: 'valley', angle: 134.9999999 } }],
    };
    foldRefusalNotice(t, stands, context(), calls).actions[0]?.run();
    expect(calls.foldTo).toHaveBeenLastCalledWith({ kind: 'valley', angle: 134.9999999 });
  });

  it('turns a fold that stands the other way by the angle its fix stores, not the one asked for (#676)', () => {
    const calls = verbs();
    const refused: FoldRefused = {
      refusal: { code: 'faces_cross' } as FoldRefused['refusal'],
      fixes: [{ fix: 'opposite_direction', to: { kind: 'valley', angle: 30 } }],
    };
    const notice = foldRefusalNotice(t, refused, context(), calls);
    expect(notice.actions.map((action) => action.label)).toEqual(['Fold the other way, to 30°']);
    notice.actions[0]?.run();
    expect(calls.foldTo).toHaveBeenCalledWith({ kind: 'valley', angle: 30 });
    expect(calls.foldOtherWay).not.toHaveBeenCalled();
  });

  it('names what is in the way of a fold blocked at every angle', () => {
    const refused: FoldRefused = {
      refusal: { code: 'fold_sweeps_through_paper', turn: 0 } as FoldRefused['refusal'],
      fixes: [],
    };
    expect(
      foldRefusalNotice(t, refused, context({ inTheWay: 'The base is in the way' }), verbs()).title
    ).toBe('The base is in the way');
    expect(foldRefusalNotice(t, refused, context(), verbs()).title).toBe('Paper is in the way');
  });

  it('says an angle in whole degrees as it is, and any other to two places', () => {
    expect(formatFoldAngleDegrees(90)).toBe('90°');
    expect(formatFoldAngleDegrees(134.9999999)).toBe('135°');
    expect(formatFoldAngleDegrees(47.333)).toBe('47.33°');
    expect(formatFoldAngleDegrees(-0)).toBe('0°');
  });
});
