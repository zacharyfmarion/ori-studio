import { multiplyMat3 } from '@treemaker/origami-simulator';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { foldEyeMemo, keepFoldEye, resetFoldOrbits } from '../../canvas/placed/foldOrbitStore';
import { FOLD_FRONT_VIEW, normalize, rotationAbout } from '../../canvas/placed/foldPlacedCamera';
import { isFoldTurn3dAngle, type FoldRotate3dOp } from '../../document/foldSequenceDocument';
import type { FoldStateSummary } from '../../engine/foldEngineWire';
import type { FoldCommitOutcome } from '../../session/foldSession';
import {
  applyFoldTurn,
  canApplyFoldTurn,
  foldTurnAxesOf,
  foldTurnInputOf,
  foldTurnStepOp,
} from './foldTurnCommit';
import { TURN_RINGS, turnMatrix } from '../../../paper3d/turn/turnGimbal';
import {
  cancelFoldRingDrag,
  dropFoldTurn,
  foldTurnPending,
  isFoldTurnOn,
  pressFoldUpright,
  releaseFoldRing,
  setFoldTurnRing,
  takeFoldRing,
  type FoldTurnPicture,
} from './foldTurnPending';

const tracked = vi.hoisted(() => ({ stepAdded: vi.fn(), modelTurned: vi.fn() }));
vi.mock('../../../analytics', async (original) => ({
  ...(await original<typeof import('../../../analytics')>()),
  trackFoldStepAdded: tracked.stepAdded,
}));
vi.mock('../../../analytics/trackFold', async (original) => ({
  ...(await original<typeof import('../../../analytics/trackFold')>()),
  trackFoldModelTurned: tracked.modelTurned,
}));

/** The app's session as the step's placement reads it: the path, and the step on screen. */
const app = vi.hoisted(() => ({
  snapshot: { activePath: ['fstep-1'], cursor: 'fstep-1' } as {
    activePath: readonly string[];
    cursor: string | null;
  },
}));
vi.mock('../../../store/workspaceStore/foldSession', async (original) => ({
  ...(await original<typeof import('../../../store/workspaceStore/foldSession')>()),
  foldSession: () => ({ store: { getState: () => app.snapshot } }),
}));

const SUMMARY = {} as FoldStateSummary;
const PICTURE: FoldTurnPicture = { sequence: 'seq', cursor: 'fstep-1', summary: SUMMARY };
const UPRIGHT = rotationAbout(normalize([1, 2, 0.5])!, 0.7);

const committed = (stepId: string): FoldCommitOutcome => ({
  status: 'committed',
  stepId,
  fingerprint: 'fp' as unknown as Extract<
    FoldCommitOutcome,
    { status: 'committed' }
  >['fingerprint'],
});

/** Every promise the commit's `then` waits on, settled. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The tools' put-down (L30), and what the turn was when it was called: applied first, so it outlives the tool. */
function puttingDown() {
  const seen: { applied: unknown }[] = [];
  const putDown = vi.fn(() => {
    seen.push({ applied: foldTurnPending().getState().applied });
  });
  return { putDown, seen };
}

beforeEach(() => {
  dropFoldTurn();
  resetFoldOrbits();
  tracked.stepAdded.mockClear();
  tracked.modelTurned.mockClear();
});
afterEach(() => dropFoldTurn());

describe('the pending turn (sections 5 and 6)', () => {
  it('is pending at the step it was made at, and a picture of another step starts afresh', () => {
    setFoldTurnRing(PICTURE, 'spin', 30, 'rings');
    const state = foldTurnPending().getState();
    expect(isFoldTurnOn(state, PICTURE)).toBe(true);
    expect(isFoldTurnOn(state, { ...PICTURE, summary: {} as FoldStateSummary })).toBe(true);
    const other = { ...PICTURE, cursor: 'fstep-2' };
    expect(isFoldTurnOn(state, other)).toBe(false);
    expect(isFoldTurnOn(state, { ...PICTURE, sequence: 'other' })).toBe(false);
    setFoldTurnRing(other, 'frontBack', 10, 'fields');
    expect(foldTurnPending().getState().turn).toEqual({ frontBack: 10, leftRight: 0, spin: 0 });
    expect(foldTurnPending().getState().inputs).toEqual(['fields']);
  });

  it('puts a ring in hand back where its drag began, and only then', () => {
    setFoldTurnRing(PICTURE, 'leftRight', 20, 'fields');
    expect(takeFoldRing(PICTURE, 'leftRight')).toBe(20);
    setFoldTurnRing(PICTURE, 'leftRight', 47, 'rings');
    expect(foldTurnPending().getState().dragging).toEqual({ ring: 'leftRight', start: 20 });
    expect(cancelFoldRingDrag()).toBe(true);
    expect(foldTurnPending().getState().turn.leftRight).toBe(20);
    expect(foldTurnPending().getState().dragging).toBeNull();
    expect(cancelFoldRingDrag()).toBe(false);

    takeFoldRing(PICTURE, 'spin');
    setFoldTurnRing(PICTURE, 'spin', 5, 'rings');
    releaseFoldRing();
    expect(cancelFoldRingDrag()).toBe(false);
    expect(foldTurnPending().getState().turn.spin).toBe(5);
  });

  it('resets the fields on a Set upright press, keeping the turn in P', () => {
    setFoldTurnRing(PICTURE, 'spin', 30, 'rings');
    pressFoldUpright(PICTURE, UPRIGHT);
    const state = foldTurnPending().getState();
    expect(state.turn).toEqual({ frontBack: 0, leftRight: 0, spin: 0 });
    expect(state.upright).toBe(UPRIGHT);
    expect(state.inputs).toEqual(['rings', 'set_upright']);
  });
});

describe('Apply (section 6, L12, L16)', () => {
  it('adds one rotate-3d step for T·P after a press and a ring tweak, its angles as a file keeps them', async () => {
    pressFoldUpright(PICTURE, UPRIGHT);
    setFoldTurnRing(PICTURE, 'spin', 12, 'rings');
    expect(canApplyFoldTurn(foldTurnPending().getState(), PICTURE)).toBe(true);
    const commit = vi.fn(async (_op: FoldRotate3dOp) => committed('fstep-2'));
    const { putDown, seen } = puttingDown();

    expect(applyFoldTurn(commit, PICTURE, putDown)).toBe(true);
    expect(commit).toHaveBeenCalledTimes(1);
    // Rotate stays in hand until the step is added.
    expect(putDown).not.toHaveBeenCalled();
    const op = commit.mock.calls[0]![0];
    expect(op.kind).toBe('rotate-3d');
    for (const ring of TURN_RINGS) expect(isFoldTurn3dAngle(op.turn[ring])).toBe(true);
    const turned = multiplyMat3(turnMatrix({ frontBack: 0, leftRight: 0, spin: 12 }), UPRIGHT);
    const stored = turnMatrix(op.turn);
    // Kept to a millionth of a degree: 1.7e-8 rad an angle.
    for (let k = 0; k < 9; k += 1) expect(Math.abs(stored[k]! - turned[k]!)).toBeLessThan(1e-7);

    // Asked for: the turn holds as it is, and a second Apply adds nothing.
    expect(foldTurnPending().getState().applied).toEqual({ step: null });
    expect(canApplyFoldTurn(foldTurnPending().getState(), PICTURE)).toBe(false);
    expect(applyFoldTurn(commit, PICTURE, putDown)).toBe(false);
    await settle();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(foldTurnPending().getState().applied).toEqual({ step: 'fstep-2' });
    // Added: Rotate put down once (L30), the turn already applied, so it holds with the tool down.
    expect(putDown).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([{ applied: { step: 'fstep-2' } }]);
    expect(tracked.stepAdded).toHaveBeenCalledTimes(1);
    // Added after the path's tip, the step on screen: appended.
    expect(tracked.stepAdded).toHaveBeenCalledWith('rotate_3d', undefined, 'append');
    expect(tracked.modelTurned).toHaveBeenCalledTimes(1);
    expect(tracked.modelTurned).toHaveBeenCalledWith('mixed', foldTurnAxesOf(op.turn));
  });

  it('adds no turn at a step before the path’s tip, the turn still pending (fold-insert-step D7)', async () => {
    app.snapshot = { activePath: ['fstep-1', 'fstep-9'], cursor: 'fstep-1' };
    try {
      setFoldTurnRing(PICTURE, 'spin', 12, 'rings');
      const commit = vi.fn(async (_op: FoldRotate3dOp) => committed('fstep-2'));
      const { putDown } = puttingDown();
      expect(applyFoldTurn(commit, PICTURE, putDown)).toBe(false);
      await settle();
      expect(commit).not.toHaveBeenCalled();
      expect(putDown).not.toHaveBeenCalled();
      expect(foldTurnPending().getState()).toMatchObject({ applied: null, turn: { spin: 12 } });
      expect(tracked.stepAdded).not.toHaveBeenCalled();
      expect(tracked.modelTurned).not.toHaveBeenCalled();
    } finally {
      app.snapshot = { activePath: ['fstep-1'], cursor: 'fstep-1' };
    }
  });

  it('says why a turn adds nothing where a step came after it while it folded — a redo — the turn still pending (D7)', async () => {
    const info = vi.spyOn(toast, 'info');
    try {
      setFoldTurnRing(PICTURE, 'spin', 12, 'rings');
      const raced = vi.fn(async (_op: FoldRotate3dOp): Promise<FoldCommitOutcome> => ({
        status: 'not-at-tip',
      }));
      const { putDown } = puttingDown();
      expect(applyFoldTurn(raced, PICTURE, putDown)).toBe(true);
      await settle();
      expect(info).toHaveBeenCalledExactlyOnceWith(
        'Only a precrease can go in part way through. Go to the last step to add this step.'
      );
      expect(foldTurnPending().getState()).toMatchObject({ applied: null, turn: { spin: 12 } });
      expect(putDown).not.toHaveBeenCalled();
      expect(tracked.stepAdded).not.toHaveBeenCalled();
    } finally {
      info.mockRestore();
    }
  });

  it('records nothing for a turn of 1e-7 rad or less', () => {
    const commit = vi.fn(async (_op: FoldRotate3dOp) => committed('fstep-2'));
    const { putDown } = puttingDown();
    expect(applyFoldTurn(commit, PICTURE, putDown)).toBe(false);
    // A millionth of a degree: 1.7e-8 rad.
    setFoldTurnRing(PICTURE, 'spin', 0.000001, 'fields');
    expect(foldTurnStepOp(foldTurnPending().getState())).toBeNull();
    expect(canApplyFoldTurn(foldTurnPending().getState(), PICTURE)).toBe(false);
    expect(applyFoldTurn(commit, PICTURE, putDown)).toBe(false);
    dropFoldTurn();
    pressFoldUpright(PICTURE, rotationAbout([1, 0, 0], 5e-8));
    expect(canApplyFoldTurn(foldTurnPending().getState(), PICTURE)).toBe(false);
    expect(applyFoldTurn(commit, PICTURE, putDown)).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    expect(putDown).not.toHaveBeenCalled();
    expect(tracked.modelTurned).not.toHaveBeenCalled();
  });

  it('waits for a ring in hand to be let go, the button still offered', () => {
    setFoldTurnRing(PICTURE, 'frontBack', 30, 'rings');
    takeFoldRing(PICTURE, 'frontBack');
    const commit = vi.fn(async (_op: FoldRotate3dOp) => committed('fstep-2'));
    const { putDown } = puttingDown();
    expect(canApplyFoldTurn(foldTurnPending().getState(), PICTURE)).toBe(true);
    expect(applyFoldTurn(commit, PICTURE, putDown)).toBe(false);
    releaseFoldRing();
    expect(applyFoldTurn(commit, PICTURE, putDown)).toBe(true);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('leaves a refused turn pending as it was, Rotate in hand, and counts nothing', async () => {
    setFoldTurnRing(PICTURE, 'leftRight', -40, 'fields');
    const refused = vi.fn(async (_op: FoldRotate3dOp): Promise<FoldCommitOutcome> => ({
      status: 'stale',
    }));
    const { putDown } = puttingDown();
    expect(applyFoldTurn(refused, PICTURE, putDown)).toBe(true);
    await settle();
    const state = foldTurnPending().getState();
    expect(state.applied).toBeNull();
    expect(state.turn.leftRight).toBe(-40);
    expect(canApplyFoldTurn(state, PICTURE)).toBe(true);
    expect(putDown).not.toHaveBeenCalled();
    expect(tracked.stepAdded).not.toHaveBeenCalled();
    expect(tracked.modelTurned).not.toHaveBeenCalled();
  });

  it('leaves a failed turn pending as it was, Rotate in hand', async () => {
    setFoldTurnRing(PICTURE, 'frontBack', 25, 'fields');
    const failed = vi.fn(async (_op: FoldRotate3dOp): Promise<FoldCommitOutcome> => {
      throw new Error('the engine went away');
    });
    const { putDown } = puttingDown();
    expect(applyFoldTurn(failed, PICTURE, putDown)).toBe(true);
    await settle();
    const state = foldTurnPending().getState();
    expect(state.applied).toBeNull();
    expect(state.turn.frontBack).toBe(25);
    expect(canApplyFoldTurn(state, PICTURE)).toBe(true);
    expect(putDown).not.toHaveBeenCalled();
    expect(tracked.stepAdded).not.toHaveBeenCalled();
  });

  it('carries the eye kept before a press to the step it adds, for an Undo right after', async () => {
    keepFoldEye({
      sequence: 'seq',
      node: 'fstep-1',
      orbit: { yaw: 0.3, pitch: -1.2, roll: 0 },
      at: FOLD_FRONT_VIEW,
    });
    pressFoldUpright(PICTURE, UPRIGHT);
    const { putDown } = puttingDown();
    applyFoldTurn(async () => committed('fstep-9'), PICTURE, putDown);
    await settle();
    expect(foldEyeMemo()).toMatchObject({ node: 'fstep-9', parent: 'fstep-1' });
    expect(putDown).toHaveBeenCalledTimes(1);
    expect(tracked.modelTurned).toHaveBeenCalledWith('set_upright', 'several');
  });

  it('names what made a turn and which angles it turned', () => {
    expect(foldTurnInputOf(['rings'])).toBe('rings');
    expect(foldTurnInputOf(['fields', 'rings'])).toBe('mixed');
    expect(foldTurnAxesOf({ frontBack: 0, leftRight: 0, spin: 15 })).toBe('spin');
    expect(foldTurnAxesOf({ frontBack: -5, leftRight: 0, spin: 0 })).toBe('front_back');
    expect(foldTurnAxesOf({ frontBack: 0, leftRight: 90, spin: 0 })).toBe('left_right');
    expect(foldTurnAxesOf({ frontBack: 1, leftRight: 0, spin: 1 })).toBe('several');
  });
});
