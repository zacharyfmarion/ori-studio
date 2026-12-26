import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldLockedStep, FoldPlainOp, FoldReturnOp } from '../document/foldSequenceDocument';
import { foldedLineOf } from '../engine/foldEngineCompoundWire';
import type { FoldReport } from '../engine/foldEngineWire';
import { FOLD_PENDING_NODE } from '../session/foldSessionState';
import { foldStepSentence } from '../stepSentence';
import { operationBadge, operationLabel } from '../stepWords';
import { diagonalHalfScene, squareScene } from './foldScene.fixtures';
import {
  foldEntrySentenceStep,
  foldNodeSentenceStep,
  foldSentenceStepOf,
  foldsInHalf,
  movingInputs,
  referenceOf,
  repeatEarlierOf,
  returnStepOf,
} from './foldSentenceStep';
import { foldPathEntries } from './foldSequencePath';
import { foldStateFrame } from './foldStateFrame';

const t = i18n.t.bind(i18n);
const square = foldStateFrame(squareScene());
const half = foldStateFrame(diagonalHalfScene());

/** The diagonal fold's report: the line `y = x`, its top-left side (`n · p < d`) moving. */
const DIAGONAL: FoldReport = {
  line: { n: [Math.SQRT1_2, -Math.SQRT1_2], d: 0 },
  side: 'negative',
  snap: { clusters: 0, angle: 0, max_shift: 0 },
  direction: 'valley',
  flaps: [],
  picked: [],
  added: [],
  moving: [0],
  moving_faces: [1],
  created: [4],
  unfolded: [],
  refolded: [],
  split: 1,
};

/** The top-left corner onto the bottom-right, through all layers: O2 in the crate's order, mover first. */
const CORNER_TO_CORNER: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'axiom',
    axiom: 2,
    inputs: [
      { kind: 'point', at: [1, 0] },
      { kind: 'point', at: [0, 1] },
    ],
  },
  seed: { scope: 'all' },
};

describe('a stored step as its sentence reads it', () => {
  it('names the input that moves first, the sheet’s corners by compass, and a half fold as one', () => {
    const words = foldSentenceStepOf(CORNER_TO_CORNER, {
      parent: square,
      child: half,
      report: DIAGONAL,
    });
    expect(words).toEqual({
      op: 'fold',
      direction: 'valley',
      line: {
        via: 'axiom',
        axiom: 2,
        inputs: [
          { kind: 'corner', corner: 'se' },
          { kind: 'corner', corner: 'nw' },
        ],
        moving: [1],
        inHalf: true,
      },
      scope: { kind: 'all' },
    });
    expect(foldStepSentence(t, words)).toBe(
      'Valley fold in half, bringing the top-left corner onto the bottom-right corner, through all layers.'
    );
  });

  it('says nothing it does not know: no movers before the engine has said, no half without both areas', () => {
    expect(
      movingInputs(CORNER_TO_CORNER.line.via === 'axiom' ? CORNER_TO_CORNER.line.inputs : [], {
        parent: square,
        child: null,
        report: null,
      })
    ).toEqual([]);
    expect(foldsInHalf({ parent: square, child: null, report: DIAGONAL })).toBe(false);
    const words = foldSentenceStepOf(CORNER_TO_CORNER, { parent: null, child: null, report: null });
    expect(words).toMatchObject({ line: { inputs: [{ kind: 'point' }, { kind: 'point' }] } });
    expect(words.op === 'fold' && words.line.via === 'axiom' && words.line.inHalf).toBeFalsy();
  });

  it('names by letter what is not the silhouette’s own, or lies on one that is no rectangle', () => {
    expect(referenceOf({ kind: 'point', at: [0.5, 0.5] }, square)).toEqual({ kind: 'point' });
    expect(referenceOf({ kind: 'mark', at: [0, 0], mark: 'fmark-1' }, square)).toEqual({
      kind: 'point',
    });
    expect(referenceOf({ kind: 'point', at: [0, 0] }, half)).toEqual({ kind: 'point' });
    expect(referenceOf({ kind: 'edge', a: [0, 0], b: [1, 0] }, square)).toEqual({
      kind: 'edge',
      side: 'bottom',
    });
    expect(referenceOf({ kind: 'edge', a: [0, 1], b: [1, 0] }, square)).toEqual({
      kind: 'diagonal',
      diagonal: 'nw_se',
    });
    expect(referenceOf({ kind: 'edge', a: [0, 0], b: [0.5, 0] }, square)).toEqual({ kind: 'line' });
  });

  it('reads a 3D turn that is a 2D one as that turn, and any other by its parts', () => {
    const none = { parent: null, child: null, report: null };
    // Stage 1–4's spin 180°, re-expressed in the table's angles (section 15): left/right 180° alone.
    expect(
      foldSentenceStepOf(
        { kind: 'rotate-3d', turn: { frontBack: 0, leftRight: 180, spin: 0 } },
        none
      )
    ).toEqual({ op: 'turn', turn: { kind: 'turn-over', axis: 'vertical' } });
    const turn = { frontBack: 20, leftRight: -35.5, spin: 30 };
    const words = foldSentenceStepOf({ kind: 'rotate-3d', turn }, none);
    expect(words).toEqual({ op: 'turn-3d', turn });
    expect(foldStepSentence(t, words)).toBe(
      'Rotate: tilt 20° toward the front, 35.5° toward the left, spin 30° counterclockwise.'
    );
  });

  it('reads every other kind of step', () => {
    const none = { parent: null, child: null, report: null };
    expect(foldSentenceStepOf({ kind: 'turn', axis: 'vertical' }, none)).toEqual({
      op: 'turn',
      turn: { kind: 'turn-over', axis: 'vertical' },
    });
    expect(
      foldSentenceStepOf(
        {
          kind: 'refold',
          crease: [0.5, 0.5],
          direction: 'mountain',
          seed: { scope: 'depth', at: [0.5, 0.5], layers: 2 },
        },
        none
      )
    ).toEqual({
      op: 'fold',
      direction: 'mountain',
      line: { via: 'crease' },
      scope: { kind: 'depth', layers: 2 },
    });
    expect(
      foldSentenceStepOf(
        {
          kind: 'unfold',
          crease: [0.5, 0.5],
          direction: 'valley',
          seed: { scope: 'flaps', at: [[0.1, 0.1]] },
        },
        none
      )
    ).toEqual({ op: 'unfold', direction: 'valley', scope: { kind: 'flaps', flaps: 1 } });
    expect(
      foldSentenceStepOf(
        {
          kind: 'precrease',
          direction: 'valley',
          line: {
            via: 'free',
            through: [
              [0, 0],
              [1, 1],
            ],
          },
          seed: { scope: 'all' },
        },
        none
      )
    ).toEqual({
      op: 'precrease',
      direction: 'valley',
      line: { via: 'free' },
      scope: { kind: 'all' },
    });
    // A precrease through chosen layers names its layers, a point on each, never flaps.
    expect(
      foldSentenceStepOf(
        {
          kind: 'precrease',
          direction: 'valley',
          line: {
            via: 'free',
            through: [
              [0, 0],
              [1, 1],
            ],
          },
          seed: {
            scope: 'flaps',
            at: [
              [0.1, 0.3],
              [0.3, 0.1],
            ],
          },
          layers: 'chosen',
        },
        none
      )
    ).toEqual({
      op: 'precrease',
      direction: 'valley',
      line: { via: 'free' },
      scope: { kind: 'layers', layers: 2 },
    });
    expect(
      foldSentenceStepOf({ kind: 'cp-jump', cpJson: '{}', orderJson: '{}', origin: 'cp' }, none)
    ).toEqual({ op: 'cp-jump' });
    // A Collapse that adds a new fold or a new flat line says so; one along existing creases alone does not.
    const collapse = {
      kind: 'collapse',
      creases: [{ a: [0, 0], b: [1, 1], to: 'valley' }],
      orderJson: '{}',
    } as const;
    expect(foldSentenceStepOf(collapse, none)).toEqual({ op: 'collapse' });
    expect(foldSentenceStepOf({ ...collapse, newCreases: [], newMarks: [] }, none)).toEqual({
      op: 'collapse',
    });
    expect(
      foldSentenceStepOf(
        { ...collapse, newCreases: [{ a: [0, 0.5], b: [1, 0.5], to: 'mountain' }] },
        none
      )
    ).toEqual({ op: 'collapse', adding: true });
    const newMarks = [{ a: [0, 0.5], b: [1, 0.5], letter: 'valley' }] as const;
    expect(foldSentenceStepOf({ ...collapse, newMarks }, none)).toEqual({
      op: 'collapse',
      adding: true,
    });
    // One that folds nothing says what it does instead.
    expect(foldSentenceStepOf({ ...collapse, creases: [], newMarks }, none)).toEqual({
      op: 'collapse',
      does: 'marks',
    });
    expect(
      foldSentenceStepOf(
        { ...collapse, creases: [{ a: [0, 0], b: [1, 1], to: 'open' }], newMarks },
        none
      )
    ).toEqual({ op: 'collapse', does: 'unfolds' });
    const line = {
      via: 'free',
      through: [
        [0, 0.5],
        [1, 0.5],
      ],
    } as const;
    // A crimp names both its lines — its second by how it was found, a crease or drawn — and the layers it takes.
    expect(
      foldSentenceStepOf(
        { kind: 'crimp', line, second: line, crimp: 'outside', seed: { scope: 'all' } },
        none
      )
    ).toEqual({
      op: 'crimp',
      crimp: 'outside',
      line: { via: 'free' },
      second: 'free',
      scope: { kind: 'all' },
    });
    expect(
      foldSentenceStepOf(
        {
          kind: 'crimp',
          line,
          second: { via: 'crease', at: [0.5, 0.3] },
          crimp: 'inside',
          seed: { scope: 'depth', at: [0.5, 0.75], layers: 2 },
        },
        none
      )
    ).toEqual({
      op: 'crimp',
      crimp: 'inside',
      line: { via: 'free' },
      second: 'crease',
      scope: { kind: 'depth', layers: 2 },
    });
    expect(
      foldSentenceStepOf(
        { kind: 'tuck', line, direction: 'mountain', seed: { scope: 'all' }, target: [0.5, 0.5] },
        none
      )
    ).toEqual({ op: 'tuck', direction: 'mountain', line: { via: 'free' } });
    const locked: FoldLockedStep = { id: 'l', parent: null, unknown: { op: { kind: 'sink' } } };
    expect(foldNodeSentenceStep(locked, none)).toEqual({ op: 'unknown' });
  });

  it('reads a Repeat whose range ends before the step it is added after as repeating earlier steps, by number', () => {
    const none = { parent: null, child: null, report: null };
    const op = {
      kind: 'repeat',
      source: { first: 's1', last: 's2', revision: 'fh1:x' },
      parentState: 'p',
      axis: { n: [1, 0], d: 0.5 },
      steps: [
        { op: { kind: 'turn', axis: 'vertical' }, expect: 'a', sourceStep: 's1' },
        { op: { kind: 'turn', axis: 'vertical' }, expect: 'b', sourceStep: 's2' },
      ],
    } as const;
    // Added just after its range: the previous operations.
    expect(foldNodeSentenceStep({ id: 'r', parent: 's2', op }, none)).toEqual({
      op: 'repeat',
      count: 2,
    });
    // Added after another step — a radial repeat's second — it repeats earlier ones, numbered where known.
    expect(foldNodeSentenceStep({ id: 'r2', parent: 'r', op }, none)).toEqual({
      op: 'repeat',
      count: 2,
      earlier: { first: null, last: null },
    });
    const path = [
      { id: null, number: 0 },
      { id: 's1', number: 1 },
      { id: 's2', number: 2 },
      { id: 'r', number: 3 },
    ];
    const earlier = repeatEarlierOf(op, 'r', path);
    expect(earlier).toEqual({ first: 1, last: 2 });
    expect(
      foldNodeSentenceStep({ id: 'r2', parent: 'r', op }, { ...none, repeatEarlier: earlier })
    ).toMatchObject({ earlier: { first: 1, last: 2 } });
    expect(
      foldStepSentence(
        t,
        foldNodeSentenceStep({ id: 'r2', parent: 'r', op }, { ...none, repeatEarlier: earlier })
      )
    ).toBe('Repeat steps 1–2 on the other side.');
    expect(repeatEarlierOf(op, 's2', path)).toBeNull();
    expect(repeatEarlierOf({ kind: 'turn', axis: 'vertical' }, 'r', path)).toBeNull();
  });

  it('names a partial precrease’s points as an axiom’s inputs are named', () => {
    const op = {
      kind: 'precrease' as const,
      direction: 'valley' as const,
      line: {
        via: 'free' as const,
        through: [
          [0.5, 0],
          [0.5, 1],
        ] as [[number, number], [number, number]],
      },
      moving: [0.75, 0.5] as [number, number],
      seed: { scope: 'all' as const },
    };
    const none = { parent: square, child: null, report: null };
    expect(
      foldSentenceStepOf(
        { ...op, extent: { kind: 'pinch', at: { kind: 'point', at: [0.5, 0.5] }, length: 1 / 16 } },
        none
      )
    ).toEqual({
      op: 'precrease',
      direction: 'valley',
      line: { via: 'free' },
      scope: { kind: 'all' },
      extent: { kind: 'pinch', at: { kind: 'point' } },
    });
    // A segment from the sheet's corner: named by description, as an axiom's corner is.
    const segment = foldSentenceStepOf(
      {
        ...op,
        extent: {
          kind: 'segment',
          from: { kind: 'point', at: [0, 0] },
          to: { kind: 'mark', at: [0.5, 0.5], mark: 'fmark-1' },
        },
      },
      none
    );
    expect(segment).toMatchObject({
      extent: { kind: 'segment', from: { kind: 'corner', corner: 'sw' }, to: { kind: 'point' } },
    });
    expect(foldStepSentence(t, segment)).toBe(
      'Valley fold and unfold along the line drawn, through all layers. Crease only the stretch from the bottom-left corner to point Q.'
    );
    // The whole line says nothing of an extent.
    expect(foldSentenceStepOf(op, none)).not.toHaveProperty('extent');
  });

  it('reads a fold along a bend that only laid its flap flat as the unfold it was, as the engine reported it', () => {
    // The Valley tool along a folded edge, the top flap taken: stored as a valley fold (plan D3).
    const along: FoldPlainOp = {
      kind: 'valley',
      landing: { kind: 'outer' },
      line: { via: 'crease', at: [0.5, 0.5] },
      seed: { scope: 'depth', at: [0.25, 0.75], layers: 1 },
    };
    const unfolded = { ...DIAGONAL, created: [], unfolded: [3], refolded: [] };
    const words = foldSentenceStepOf(along, {
      parent: half,
      child: square,
      report: foldedLineOf({ report: unfolded }),
    });
    expect(words).toEqual({
      op: 'unfold',
      direction: 'valley',
      scope: { kind: 'depth', layers: 1 },
    });
    expect(foldStepSentence(t, words)).toBe('Unfold the top layer.');
    expect(operationLabel(t, words)).toBe('Unfold');
    expect(operationBadge(t, words)).toBe('Unfold');
    // A fold that also made a crease, or refolded a flat one, is the fold it says.
    for (const report of [
      { ...unfolded, created: [5] },
      {
        ...unfolded,
        refolded: [{ edge: 2, remembered: 'valley' as const, letter: 'valley' as const }],
      },
      { ...unfolded, unfolded: [] },
    ]) {
      expect(
        foldSentenceStepOf(along, { parent: half, child: square, report: foldedLineOf({ report }) })
      ).toMatchObject({ op: 'fold' });
    }
    // Before the engine has said, it reads as stored.
    expect(foldSentenceStepOf(along, { parent: half, child: null, report: null })).toMatchObject({
      op: 'fold',
    });
  });

  it('reads a line a tool gives in the model frame as one the user placed', () => {
    expect(
      foldSentenceStepOf(
        {
          kind: 'mountain',
          line: { via: 'model', line: { n: [0, 1], d: 0.5 } },
          side: 'positive',
          seed: { scope: 'all' },
        },
        { parent: square, child: null, report: null }
      )
    ).toMatchObject({ line: { via: 'free' } });
  });
});

describe('a 3D step as its sentence reads it (plan §4)', () => {
  /** A hinge as the engine reports one: signed, valley positive, in Edit's 1e-7° units. */
  const hinge = (from: number, to: number) => ({
    hinges: [{ edge: 4, from: from * 1e7, to: to * 1e7 }],
  });
  /** Changing the fold that stands along the diagonal, read on the half that stays (D4). */
  const standing = (kind: 'valley' | 'mountain', angle: number): FoldPlainOp => ({
    kind,
    line: { via: 'crease', at: [0.5, 0.5] },
    moving: [0.25, 0.75],
    seed: { scope: 'all' },
    landing: { kind: 'outer' },
    angle,
    on: [0.75, 0.25],
  });

  it('reads a new fold short of flat as stopping part way, by its stored angle', () => {
    const raise: FoldPlainOp = { ...CORNER_TO_CORNER, angle: 90, on: [0.75, 0.25] };
    // Its child is 3D, so it has no frame: never "in half".
    const words = foldSentenceStepOf(raise, { parent: square, child: null, report: DIAGONAL });
    expect(words).toMatchObject({
      op: 'fold',
      direction: 'valley',
      angle: { change: 'partial', degrees: 90 },
    });
    expect(words).not.toMatchObject({ line: { inHalf: true } });
    expect(foldStepSentence(t, words)).toBe(
      'Valley fold the top-left corner towards the bottom-right corner, to 90°.'
    );
    expect(operationBadge(t, words)).toBe('Valley 90°');
    // The same fold made flat on 3D paper (a reference face, no angle) folds flat: today's words, its angle in the Step pane.
    const flat = foldSentenceStepOf(
      { ...CORNER_TO_CORNER, on: [0.75, 0.25] },
      { parent: square, child: null, report: DIAGONAL }
    );
    expect(flat).toMatchObject({ angle: { change: 'none', degrees: 180 } });
    expect(operationBadge(t, flat)).toBe('Valley');
    // A flat step reads as it always has.
    expect(
      foldSentenceStepOf(CORNER_TO_CORNER, { parent: square, child: half, report: DIAGONAL })
    ).not.toHaveProperty('angle');
  });

  it('reads a fold that stands by how the engine says its hinge changed', () => {
    const read = (op: FoldPlainOp, from: number, to: number) =>
      foldSentenceStepOf(op, { parent: null, child: null, report: null, spatial: hinge(from, to) });
    expect(read(standing('valley', 135), 90, 135)).toMatchObject({
      op: 'fold',
      angle: { change: 'further', degrees: 135 },
    });
    expect(read(standing('valley', 45), 90, 45)).toMatchObject({
      op: 'fold',
      angle: { change: 'open', degrees: 45 },
    });
    expect(read(standing('valley', 180), 90, 180)).toMatchObject({
      op: 'fold',
      angle: { change: 'flat', degrees: 180 },
    });
    // The other letter swings it through open to its other side.
    expect(read(standing('mountain', 45), 90, -45)).toMatchObject({
      op: 'fold',
      direction: 'mountain',
      angle: { change: 'over', degrees: 45 },
    });
    // A crease folded flat, opened part way.
    expect(read(standing('valley', 90), 180, 90)).toMatchObject({
      angle: { change: 'open', degrees: 90 },
    });
    // Set to 0°, today's unfold.
    const unfold = read(standing('valley', 0), 90, 0);
    expect(unfold).toEqual({ op: 'unfold', direction: 'valley', scope: { kind: 'all' } });
    expect(foldStepSentence(t, unfold)).toBe(
      'Unfold along the existing crease, through all layers.'
    );
    // A precrease raised part way is a new fold: it stops at its angle.
    expect(read(standing('valley', 90), 0, 90)).toMatchObject({
      angle: { change: 'partial', degrees: 90 },
    });
    // Before the engine has said, the op alone: a new fold.
    expect(
      foldSentenceStepOf(standing('valley', 135), { parent: null, child: null, report: null })
    ).toMatchObject({ angle: { change: 'partial', degrees: 135 } });
  });

  it('says a 3D step’s letter as the parent’s picture shows the paper it is stored on', () => {
    const raise: FoldPlainOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0, 1],
          [1, 0],
        ],
      },
      seed: { scope: 'all' },
      landing: { kind: 'outer' },
      angle: 90,
    };
    // On the half that shows its front, the stored letter.
    expect(
      foldSentenceStepOf(
        { ...raise, on: [0.75, 0.25] },
        { parent: half, child: null, report: null }
      )
    ).toMatchObject({ direction: 'valley' });
    // On the half folded over, which shows its back, the other: a Valley stored from the front is a Mountain as seen.
    expect(
      foldSentenceStepOf(
        { ...raise, on: [0.25, 0.75] },
        { parent: half, child: null, report: null }
      )
    ).toMatchObject({ direction: 'mountain' });
    // On a 3D parent, as its default view shows each face.
    const placedParent = {
      faces: [
        {
          sheet: [
            [0, 0],
            [1, 0],
            [1, 1],
          ] as [number, number][],
          seen: 'front' as const,
        },
        {
          sheet: [
            [0, 0],
            [1, 1],
            [0, 1],
          ] as [number, number][],
          seen: 'back' as const,
        },
      ],
    };
    expect(
      foldSentenceStepOf(
        { ...raise, on: [0.25, 0.75] },
        { parent: null, child: null, report: null, placedParent }
      )
    ).toMatchObject({ direction: 'mountain' });
    expect(
      foldSentenceStepOf(
        { ...raise, on: [0.75, 0.25] },
        { parent: null, child: null, report: null, placedParent }
      )
    ).toMatchObject({ direction: 'valley' });
    // A precrease on 3D paper reads the same way.
    expect(
      foldSentenceStepOf(
        {
          kind: 'precrease',
          direction: 'mountain',
          line: {
            via: 'free',
            through: [
              [0, 1],
              [1, 0],
            ],
          },
          seed: { scope: 'all' },
          on: [0.25, 0.75],
        },
        { parent: null, child: null, report: null, placedParent }
      )
    ).toMatchObject({ direction: 'valley' });
    // Not knowing the parent's picture, the stored letter; a step with no reference face stored its letter as seen.
    expect(
      foldSentenceStepOf(
        { ...raise, on: [0.25, 0.75] },
        { parent: null, child: null, report: null }
      )
    ).toMatchObject({ direction: 'valley' });
    expect(
      foldSentenceStepOf({ ...CORNER_TO_CORNER }, { parent: half, child: null, report: null })
    ).toMatchObject({ direction: 'valley' });
  });
});

describe('a step as the path it is on says it', () => {
  const backTo = (target: string | null): FoldReturnOp => ({
    kind: 'unfold-to',
    target,
    source: { path: 'fh1:path', state: 'fs1:state', targetState: 'fs1:target' },
  });
  const document = sequenceOf([
    step('a', null, valleyAt(0.5)),
    step('over', 'a', { kind: 'turn', axis: 'vertical' }),
    step('b', 'over', valleyAt(0.25)),
    step('back', 'b', backTo('b')),
  ]);
  const entries = foldPathEntries(
    document,
    document.steps.map((each) => each.id),
    FOLD_PENDING_NODE,
    new Map(),
    FOLD_PENDING_NODE
  );
  const unseen = { parent: null, child: null };

  it('goes back to a step by the number the path gives it, which counts no turns', () => {
    expect(foldEntrySentenceStep(entries, 4, unseen)).toEqual({
      op: 'unfold-to',
      sheet: false,
      number: 2,
    });
    expect(returnStepOf(backTo('a'), entries)).toBe(1);
    expect(returnStepOf(backTo(null), entries)).toBe(0);
    expect(returnStepOf(valleyAt(0.5), entries)).toBeNull();
  });

  it('has nothing to say of the sheet the path starts from', () => {
    expect(foldEntrySentenceStep(entries, 0, unseen)).toEqual({ op: 'unknown' });
  });
});
