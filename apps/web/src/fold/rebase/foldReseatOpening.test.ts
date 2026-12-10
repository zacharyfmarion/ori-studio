import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import { polygonCentroid, toPair } from '../canvas/foldCanvasGeometry';
import type {
  FoldChoices,
  FoldModelLine,
  FoldOp,
  FoldOpeningChoice,
  SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import type { FoldCompoundAnalysis } from '../engine/foldEngineCompoundWire';
import type { FoldOpening } from '../engine/foldEngineReverseWire';
import type { FoldEngineOutcome } from '../engine/foldEngineWire';
import {
  ANALYSIS_REFUSED,
  offeredFlap,
  offeredOpening,
  reverseAsked,
} from '../engine/foldReverseAsked.fixtures';
import type { RepeatState } from '../repeat/repeatState';
import { reseatFoldOpening, type FoldOpeningReseatInput } from './foldReseatOpening';

/*
 * The opening's re-seat over a stand-in engine and hand-built states. The
 * old parent's right half is the tip: three bands, faces 2, 3 and 4, beside
 * face 1. The inserted crease runs along x = ¾ and cuts each band in two,
 * 12 | 13, 14 | 15 and 16 | 17 on the new parent; as in kite-outside-reverse,
 * only the left pieces still move. Handles: 1 the old parent, 3 the new.
 */

const P = (x: number, y: number): Point => ({ x, y });
const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  P(x0, y0),
  P(x1, y0),
  P(x1, y1),
  P(x0, y1),
];
type Faces = Record<number, Point[]>;

const OLD: Faces = {
  1: rect(0, 0, 0.5, 1),
  2: rect(0.5, 0, 1, 1 / 3),
  3: rect(0.5, 1 / 3, 1, 2 / 3),
  4: rect(0.5, 2 / 3, 1, 1),
};
const NOW: Faces = {
  11: rect(0, 0, 0.5, 1),
  12: rect(0.5, 0, 0.75, 1 / 3),
  13: rect(0.75, 0, 1, 1 / 3),
  14: rect(0.5, 1 / 3, 0.75, 2 / 3),
  15: rect(0.75, 1 / 3, 1, 2 / 3),
  16: rect(0.5, 2 / 3, 0.75, 1),
  17: rect(0.75, 2 / 3, 1, 1),
};

/** A state of hand-made faces: all the re-seat reads of one. */
function stateOf(faces: Faces): RepeatState {
  return {
    faces: Object.entries(faces).map(([id, ring]) => ({
      id: Number(id),
      ring,
      pose: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
      plane: 0,
      inPlane: [1, 0, 0, 0, 1, 0],
    })),
  } as unknown as RepeatState;
}

const centroid = (ring: readonly Point[]): SheetPoint => toPair(polygonCentroid(ring));
/** An opening as the engine offers it: its blocks, and its own witnesses, each upper face's centroid. */
const opening = (faces: Faces, upper: number[], lower: number[]): FoldOpening =>
  offeredOpening(
    upper,
    lower,
    upper.map((id) => centroid(faces[id]!))
  );
const flap = offeredFlap;
const reverse = reverseAsked;
const REFUSED = ANALYSIS_REFUSED;
const LINE: FoldModelLine = { n: [1, 0], d: 0.5 };

/** The old parent's one flap, as kite-outside-reverse's: three openings, one nested in another. */
const OLD_FLAP = flap(0, [
  opening(OLD, [2, 3], [4]),
  opening(OLD, [2], [3, 4]),
  opening(OLD, [3], [2, 4]),
]);
/** The new parent's: the left pieces, as the old one's. */
const NEW_FLAP = flap(0, [
  opening(NOW, [12, 14], [16]),
  opening(NOW, [12], [14, 16]),
  opening(NOW, [14], [12, 16]),
]);
const OLD_ASKED = reverse([2, 3, 4], [OLD_FLAP]);
const NEW_ASKED = reverse([12, 14, 16], [NEW_FLAP]);

const STORED: FoldOp = {
  kind: 'outside-reverse',
  line: { via: 'crease', at: [0.5, 0.5] },
  seed: { scope: 'all' },
};
/** The op as the re-seat's earlier passes left it: another object, which the new parent is asked with. */
const RESEATED: FoldOp = { ...STORED, moving: [0.6, 0.9] };

/** Whether an inserted crease along x = `at` cuts a ring: vertices more than 1e-9 either side. */
const alongX = (at: number) => (ring: readonly Point[]) =>
  ring.some((v) => v.x > at + 1e-9) && ring.some((v) => v.x < at - 1e-9);
const alongThreeQuarters = alongX(0.75);

/** The engine's tolerance: a witness names the face it lies more than this inside (`State::face_at`). */
const TOL = 1e-6;
/** Whether `p` lies more than {@link TOL} inside an upright rectangle's ring. */
const deepIn = (ring: readonly Point[], [x, y]: SheetPoint) =>
  x > Math.min(...ring.map((v) => v.x)) + TOL &&
  x < Math.max(...ring.map((v) => v.x)) - TOL &&
  y > Math.min(...ring.map((v) => v.y)) + TOL &&
  y < Math.max(...ring.map((v) => v.y)) - TOL;

function reseat({
  old = OLD_ASKED,
  now = NEW_ASKED,
  choices = { opening: [OLD_FLAP.openings[0]!.stored] },
  op = RESEATED,
  stored = STORED,
  oldFaces = OLD,
  nowFaces = NOW,
  cuts = alongThreeQuarters,
}: {
  old?: FoldEngineOutcome<FoldCompoundAnalysis>;
  now?: FoldEngineOutcome<FoldCompoundAnalysis>;
  choices?: FoldChoices;
  op?: FoldOp;
  stored?: FoldOp;
  oldFaces?: Faces;
  nowFaces?: Faces;
  cuts?: (ring: readonly Point[]) => boolean;
} = {}) {
  const asks: { state: number; op: unknown; choices: FoldChoices | undefined }[] = [];
  // Named an opening, the new parent resolves it as a replay does, first
  // finding the face of each witness; refused when one lies in none.
  const resolves = (named: readonly FoldOpeningChoice[]) =>
    named.every(({ upper }) =>
      upper.every((p) => Object.values(nowFaces).some((ring) => deepIn(ring, p)))
    );
  const engine = {
    compoundAnalysis(state: number, asked: unknown, askedChoices?: FoldChoices) {
      asks.push({ state, op: asked, choices: askedChoices });
      if (state === 1) return old;
      if (state !== 3) return REFUSED;
      return !askedChoices?.opening || resolves(askedChoices.opening) ? now : REFUSED;
    },
  } as unknown as FoldEngineCompoundCalls;
  const input: FoldOpeningReseatInput = {
    stored,
    op,
    choices,
    oldParent: { handle: 1, read: () => stateOf(oldFaces) },
    newParent: { handle: 3, read: () => stateOf(nowFaces) },
    cuts,
  };
  return { ...reseatFoldOpening(engine, input), asks };
}

/** The opening a result stores, by its witnesses, rounded: what a test can compare. */
const witnesses = (opening: readonly FoldOpeningChoice[] | undefined) =>
  opening?.map(({ upper }) => upper.map(([x, y]) => [+x.toFixed(9), +y.toFixed(9)]));

describe('reseatFoldOpening', () => {
  it('stores the one offered opening raising the pieces of the faces it raised, by the engine’s own witnesses', () => {
    const result = reseat();
    expect(result.status).toBe('reopened');
    expect(result.opening).toEqual([NEW_FLAP.openings[0]!.stored]);
    // The centroids of 12 and 14, the left pieces of bands 2 and 3.
    expect(witnesses(result.opening)).toEqual([
      [
        [0.625, 0.166666667],
        [0.625, 0.5],
      ],
    ]);
    // The old parent asked with the op as stored, the new with the op
    // re-seated, neither naming an opening; then the new one again, naming
    // the opening chosen, which it resolves.
    expect(result.asks).toEqual([
      { state: 1, op: STORED, choices: undefined },
      { state: 3, op: RESEATED, choices: undefined },
      { state: 3, op: RESEATED, choices: { opening: [NEW_FLAP.openings[0]!.stored] } },
    ]);
  });

  it('raises every piece that still moves of a face it raised: both, where X leaves both in the tip', () => {
    // Every piece stays in the tip. The left pieces alone are an offered
    // upper block too, as kite-outside-reverse's are, but not the pieces.
    const both = flap(0, [
      opening(NOW, [12, 14], [13, 15, 16, 17]),
      opening(NOW, [12, 13, 14, 15], [16, 17]),
      opening(NOW, [12, 13], [14, 15, 16, 17]),
    ]);
    const result = reseat({ now: reverse([12, 13, 14, 15, 16, 17], [both]) });
    expect(result.status).toBe('reopened');
    expect(result.opening).toEqual([both.openings[1]!.stored]);
  });

  it('asks with the step’s root alone: the analysis places an axiom’s line by it', () => {
    const root: FoldModelLine = { n: [0, 1], d: 0.25 };
    const result = reseat({
      choices: {
        root,
        opening: [OLD_FLAP.openings[0]!.stored],
        completion: { faces: [], orders: [] },
      },
    });
    expect(result.status).toBe('reopened');
    expect(result.asks.map(({ choices }) => choices)).toEqual([
      { root },
      { root },
      { root, opening: [NEW_FLAP.openings[0]!.stored] },
    ]);
  });

  it('identifies the opening stored by the engine’s own witnesses where its faces alone name two', () => {
    // Faces 2 and 3 lie in both [2, 3] and [2, 3, 4]'s upper blocks; the witnesses are [2, 3]'s own.
    const nested = flap(0, [opening(OLD, [2, 3, 4], []), ...OLD_FLAP.openings]);
    const result = reseat({ old: reverse([2, 3, 4], [nested]) });
    expect(result.status).toBe('reopened');
    expect(result.opening).toEqual([NEW_FLAP.openings[0]!.stored]);
    // Witnesses that are no offered opening's, in the same faces, name both: it keeps what it stores.
    const moved = { opening: [{ upper: [[0.6, 0.1] as SheetPoint, [0.6, 0.4] as SheetPoint] }] };
    const kept = reseat({ old: reverse([2, 3, 4], [nested]), choices: moved });
    expect(kept).toMatchObject({ status: 'kept', why: 'unnamed' });
    expect(kept.opening).toBe(moved.opening);
  });

  it('takes the engine’s own witnesses within 1e-9 as them, and reads the faces past that', () => {
    // As above, the faces alone name both [2, 3] and [2, 3, 4].
    const old = reverse([2, 3, 4], [flap(0, [opening(OLD, [2, 3, 4], []), ...OLD_FLAP.openings])]);
    const off = (d: number) => ({
      opening: [
        { upper: OLD_FLAP.openings[0]!.stored.upper.map(([x, y]): SheetPoint => [x + d, y - d]) },
      ],
    });
    expect(reseat({ old, choices: off(1e-12) }).status).toBe('reopened');
    expect(reseat({ old, choices: off(1e-8) })).toMatchObject({ status: 'kept', why: 'unnamed' });
  });

  it('identifies the opening stored by the faces its witnesses lie in, where they are no offered opening’s', () => {
    const choices = { opening: [{ upper: [[0.6, 0.1] as SheetPoint, [0.9, 0.6] as SheetPoint] }] };
    const result = reseat({ choices });
    expect(result.status).toBe('reopened');
    expect(result.opening).toEqual([NEW_FLAP.openings[0]!.stored]);
  });

  it('keeps what it stores where a lower block holds the witnessed faces too, as the engine reads a step started the other way up', () => {
    const upsideDown = flap(0, [...OLD_FLAP.openings, opening(OLD, [4], [2, 3])]);
    const choices = { opening: [{ upper: [[0.6, 0.1] as SheetPoint, [0.9, 0.6] as SheetPoint] }] };
    const result = reseat({ old: reverse([2, 3, 4], [upsideDown]), choices });
    expect(result).toMatchObject({ status: 'kept', why: 'unnamed' });
    expect(result.opening).toBe(choices.opening);
  });

  it('keeps what it stores where a witness lies in no face of the old parent', () => {
    // On the crease between faces 2 and 3, and off the paper.
    for (const point of [
      [0.6, 1 / 3],
      [1.5, 0.5],
    ] as SheetPoint[]) {
      const choices = { opening: [{ upper: [[0.6, 0.1] as SheetPoint, point] }] };
      const result = reseat({ choices });
      expect(result).toMatchObject({ status: 'kept', why: 'unnamed' });
      expect(result.opening).toBe(choices.opening);
      expect(result.asks.map(({ state }) => state)).toEqual([1]);
    }
  });

  it('gives back what it stores, the same object, where no inserted crease cuts the faces it raised', () => {
    const choices = { opening: [OLD_FLAP.openings[0]!.stored] };
    // A crease along x = ¼ cuts face 1 only.
    const result = reseat({
      choices,
      cuts: (ring) => ring.some((v) => v.x > 0.25 + 1e-9) && ring.some((v) => v.x < 0.25 - 1e-9),
    });
    expect(result).toMatchObject({ status: 'kept', why: 'uncut' });
    expect(result.opening).toBe(choices.opening);
    // The new parent is never asked.
    expect(result.asks.map(({ state }) => state)).toEqual([1]);
  });

  it('keeps what it stores where no offered opening raises the pieces', () => {
    const none = flap(0, [opening(NOW, [12], [14, 16]), opening(NOW, [14], [12, 16])]);
    const result = reseat({ now: reverse([12, 14, 16], [none]) });
    expect(result).toMatchObject({ status: 'kept', why: 'unmatched' });
  });

  it('keeps what it stores where two offered openings raise the pieces', () => {
    const two = flap(0, [...NEW_FLAP.openings, opening(NOW, [14, 12], [])]);
    const result = reseat({ now: reverse([12, 14, 16], [two]) });
    expect(result).toMatchObject({ status: 'kept', why: 'unmatched' });
  });

  it('keeps what it stores where the number of flaps opening more than one way changed', () => {
    const second = flap(1, [opening(NOW, [11], []), opening(NOW, [], [11])]);
    expect(reseat({ now: reverse([11, 12, 14, 16], [NEW_FLAP, second]) })).toMatchObject({
      status: 'kept',
      why: 'flaps',
    });
    const single = flap(0, [NEW_FLAP.openings[0]!]);
    expect(reseat({ now: reverse([12, 14, 16], [single]) })).toMatchObject({
      status: 'kept',
      why: 'flaps',
    });
  });

  it('keeps what it stores where a face of the new tip is no piece of one old face, or a face it raised keeps none', () => {
    // A face across the old crease between bands 2 and 3.
    const across = { ...NOW, 12: rect(0.5, 0, 0.75, 0.5) };
    expect(reseat({ nowFaces: across })).toMatchObject({ status: 'kept', why: 'pieces' });
    // Band 3's pieces have left the tip.
    const flapNow = flap(0, [opening(NOW, [12], [16]), opening(NOW, [16], [12])]);
    expect(reseat({ now: reverse([12, 16], [flapNow]) })).toMatchObject({
      status: 'kept',
      why: 'pieces',
    });
  });

  it('chooses each of two flaps again, stored in the new parent’s flap order', () => {
    // Two flaps: bands 2 and 3, and band 4 with face 1's left half beneath it.
    const old: Faces = { ...OLD, 1: rect(0, 0, 0.5, 0.5), 5: rect(0, 0.5, 0.5, 1) };
    const now: Faces = { ...NOW, 11: rect(0, 0, 0.5, 0.5), 18: rect(0, 0.5, 0.5, 1) };
    const first = flap(0, [opening(old, [2], [3]), opening(old, [3], [2])]);
    const second = flap(1, [opening(old, [4], [5]), opening(old, [5], [4])]);
    const oldAsked = reverse([2, 3, 4, 5], [first, second]);
    // On the new parent the flaps come the other way round.
    const nowFirst = flap(0, [opening(now, [16], [18]), opening(now, [18], [16])]);
    const nowSecond = flap(1, [opening(now, [12], [14]), opening(now, [14], [12])]);
    const nowAsked = reverse([12, 14, 16, 18], [nowFirst, nowSecond]);
    const result = reseat({
      old: oldAsked,
      now: nowAsked,
      oldFaces: old,
      nowFaces: now,
      choices: { opening: [first.openings[1]!.stored, second.openings[0]!.stored] },
    });
    expect(result.status).toBe('reopened');
    expect(result.opening).toEqual([nowFirst.openings[0]!.stored, nowSecond.openings[1]!.stored]);
  });

  it('chooses again an opening a file stores for a flap that opens one way, as the engine takes it', () => {
    // The engine names any flap's opening by its witnesses; a step need not store this one.
    const oneWay = flap(0, [opening(OLD, [2, 3], [4])]);
    const oneWayNow = flap(0, [opening(NOW, [12, 14], [16])]);
    const result = reseat({
      old: reverse([2, 3, 4], [oneWay]),
      now: reverse([12, 14, 16], [oneWayNow]),
    });
    expect(result.status).toBe('reopened');
    expect(result.opening).toEqual([oneWayNow.openings[0]!.stored]);
  });

  it('keeps what it stores where a flap that opens more than one way has no opening named, on either parent', () => {
    // The old parent: a second flap opens two ways, and the step names none of its openings.
    const old: Faces = { ...OLD, 1: rect(0, 0, 0.5, 0.5), 5: rect(0, 0.5, 0.5, 1) };
    const second = flap(1, [opening(old, [1], [5]), opening(old, [5], [1])]);
    expect(
      reseat({ old: reverse([1, 2, 3, 4, 5], [OLD_FLAP, second]), oldFaces: old })
    ).toMatchObject({ status: 'kept', why: 'unnamed' });
    // The new parent: the flap the step names opens one way now, and another opens two.
    const now: Faces = { ...NOW, 11: rect(0, 0, 0.5, 0.5), 18: rect(0, 0.5, 0.5, 1) };
    const oneWayNow = flap(0, [opening(now, [12, 14], [16])]);
    const twoWaysNow = flap(1, [opening(now, [11], [18]), opening(now, [18], [11])]);
    expect(
      reseat({ now: reverse([11, 12, 14, 16, 18], [oneWayNow, twoWaysNow]), nowFaces: now })
    ).toMatchObject({ status: 'kept', why: 'unmatched' });
  });

  it('chooses a crimp’s opening again, by its analysis at its first line', () => {
    const crimp = (asked: FoldEngineOutcome<FoldCompoundAnalysis>) =>
      ({
        status: 'ok',
        family: 'crimp',
        analysis: {
          tip: (asked as { analysis: unknown }).analysis,
          second: LINE,
          second_side: 'positive',
          second_snap: { clusters: 0, angle: 0 },
          beyond: [],
        },
        kinds: null,
      }) as unknown as FoldEngineOutcome<FoldCompoundAnalysis>;
    const op: FoldOp = {
      kind: 'crimp',
      line: { via: 'crease', at: [0.5, 0.5] },
      second: { via: 'crease', at: [0.5, 0.75] },
      crimp: 'inside',
      seed: { scope: 'all' },
    };
    const result = reseat({ old: crimp(OLD_ASKED), now: crimp(NEW_ASKED), stored: op, op });
    expect(result.status).toBe('reopened');
    expect(result.opening).toEqual([NEW_FLAP.openings[0]!.stored]);
  });

  it('keeps what it stores where the engine does not find the opening chosen again: a piece too thin to hold its witness', () => {
    // X 1.5e-6 inside the right edge leaves a sliver of each band in the
    // tip. Its centroid, the engine's witness, lies 0.75e-6 inside it, where
    // the engine names no face; the stored witnesses still name the bands'
    // wide pieces.
    const w = 1.5e-6;
    const thin: Faces = {
      11: rect(0, 0, 0.5, 1),
      12: rect(0.5, 0, 1 - w, 1 / 3),
      13: rect(1 - w, 0, 1, 1 / 3),
      14: rect(0.5, 1 / 3, 1 - w, 2 / 3),
      15: rect(1 - w, 1 / 3, 1, 2 / 3),
      16: rect(0.5, 2 / 3, 1 - w, 1),
      17: rect(1 - w, 2 / 3, 1, 1),
    };
    const slivers = flap(0, [
      opening(thin, [12, 13, 14, 15], [16, 17]),
      opening(thin, [12, 13], [14, 15, 16, 17]),
      opening(thin, [14, 15], [12, 13, 16, 17]),
    ]);
    const choices = { opening: [OLD_FLAP.openings[0]!.stored] };
    const result = reseat({
      choices,
      now: reverse([12, 13, 14, 15, 16, 17], [slivers]),
      nowFaces: thin,
      cuts: alongX(1 - w),
    });
    expect(result).toMatchObject({ status: 'kept', why: 'unresolved' });
    expect(result.opening).toBe(choices.opening);
    expect(result.asks.at(-1)).toEqual({
      state: 3,
      op: RESEATED,
      choices: { opening: [slivers.openings[0]!.stored] },
    });
  });

  it('keeps what it stores where the engine refuses either analysis', () => {
    expect(reseat({ old: REFUSED })).toMatchObject({ status: 'kept', why: 'unasked' });
    expect(reseat({ now: REFUSED })).toMatchObject({ status: 'kept', why: 'unasked' });
  });

  it('asks nothing of a step that stores no opening, or folds no reverse fold or crimp', () => {
    const valley: FoldOp = {
      kind: 'valley',
      line: { via: 'crease', at: [0.5, 0.5] },
      seed: { scope: 'all' },
    };
    for (const result of [
      reseat({ choices: {} }),
      reseat({ choices: { opening: [] } }),
      reseat({ stored: valley, op: valley }),
    ]) {
      expect(result).toMatchObject({ status: 'kept', why: 'none' });
      expect(result.asks).toEqual([]);
    }
  });

  it('keeps what it stores where the opening matched stores the same points', () => {
    // The new parent offers the old parent's own opening: nothing to write.
    const choices = { opening: [OLD_FLAP.openings[0]!.stored] };
    const result = reseat({ choices, now: OLD_ASKED, nowFaces: OLD, cuts: () => true });
    expect(result).toMatchObject({ status: 'kept', why: 'same' });
    expect(result.opening).toBe(choices.opening);
  });
});
