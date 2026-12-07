import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { foldHomeRotation } from '../canvas/placed/foldPlacedCamera';
import type { FoldOp, FoldPlainOp } from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import type { FoldTilt, FoldView } from '../engine/foldEngineWire';
import { seenFromBelow, viewEye } from './repeatGeometry';
import { prepareRepeat, type RepeatRequest } from './repeatPreparation';
import { repeatFailure } from './repeatWords';

/**
 * Repeat over a range that holds a 3D turn (`implementation-plans/fold-3d-hold-still.md`,
 * L21 and section 8): refused for now, at the turn, before anything is folded;
 * and the eye every Repeat reading of a side takes is the state's whole home
 * camera, its tilt included.
 */
const t = i18n.t.bind(i18n);

const VALLEY: FoldPlainOp = {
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
};
const TURN: FoldOp = { kind: 'rotate-3d', turn: { frontBack: 20, leftRight: 0, spin: 45 } };

/** An engine that answers only the preparation's clean-up: any other call fails the test. */
function untouchedEngine(): { engine: FoldEngineCalls & FoldEngineCompoundCalls; asked: string[] } {
  const asked: string[] = [];
  const engine = new Proxy(
    {},
    {
      get:
        (_, name) =>
        (..._args: unknown[]) => {
          asked.push(String(name));
          if (name !== 'release' && name !== 'releaseOrderSearch')
            throw new Error(`the engine was asked ${String(name)}`);
        },
    }
  ) as FoldEngineCalls & FoldEngineCompoundCalls;
  return { engine, asked };
}

function rangeOf(ops: readonly FoldOp[]): RepeatRequest {
  return {
    parent: 100,
    axis: { n: [0, 1], d: 0.5 },
    source: { first: 's0', last: `s${ops.length - 1}`, revision: 'test' },
    steps: ops.map((op, at) => ({ id: `s${at}`, before: at + 1, after: at + 2, op })),
  };
}

describe('a range that holds a 3D turn', () => {
  it('is refused at the turn, before the engine is asked anything', () => {
    const { engine, asked } = untouchedEngine();

    expect(prepareRepeat(engine, rangeOf([VALLEY, TURN, VALLEY]))).toEqual({
      status: 'blocked',
      step: 1,
      code: 'repeat_turn_3d',
    });
    expect(asked.sort()).toEqual(['release', 'releaseOrderSearch']);
  });

  it('says why, and what to choose instead', () => {
    expect(repeatFailure(t, { code: 'repeat_turn_3d' })).toBe(
      'This range includes a turn of the 3D model, which cannot yet be mirrored. Choose a range without it.'
    );
  });
});

/** A turn about the model's x axis by `degrees`: frontBack's tilt alone. */
function tiltedBy(degrees: number): FoldTilt {
  const a = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [
    [1, 0, 0],
    [0, c, -s],
    [0, s, c],
  ];
}

const viewOf = (flipped: boolean, tilt?: FoldTilt): FoldView => ({
  flipped,
  rotation: 1,
  ...(tilt ? { tilt } : {}),
});

describe('the eye of a state’s view', () => {
  it('is straight down from above, or from below turned over, for a view never turned in 3D', () => {
    expect(viewEye(viewOf(false))).toEqual([0, 0, 1]);
    expect(viewEye(viewOf(true))).toEqual([0, 0, -1]);
    expect(seenFromBelow(viewOf(false))).toBe(false);
    expect(seenFromBelow(viewOf(true))).toBe(true);
  });

  it('is the home camera’s line of sight, the tilt included', () => {
    const views: FoldView[] = [
      { flipped: false, rotation: 0.7, tilt: tiltedBy(30) },
      { flipped: true, rotation: -2.1, tilt: tiltedBy(150) },
      {
        flipped: false,
        rotation: 0,
        tilt: [
          [0, 0, 1],
          [0, 1, 0],
          [-1, 0, 0],
        ],
      },
    ];
    for (const view of views) {
      const home = foldHomeRotation(view);
      const eye = viewEye(view);
      // The home camera looks down its own z: in the model frame, its last row.
      for (let axis = 0; axis < 3; axis++) expect(eye[axis]).toBeCloseTo(home[6 + axis]!, 12);
    }
  });

  it('looks from below the table once a tilt takes it past edge on, either way up', () => {
    expect(seenFromBelow(viewOf(false, tiltedBy(60)))).toBe(false);
    expect(seenFromBelow(viewOf(false, tiltedBy(150)))).toBe(true);
    expect(seenFromBelow(viewOf(true, tiltedBy(150)))).toBe(false);
  });
});
