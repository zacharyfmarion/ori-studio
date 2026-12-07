/**
 * D5's `up` over the real bridge (`implementation-plans/fold-3d-folds.md`,
 * D5; `tools/needsUpRetry.ts`, `foldUpSide`): on states built for it, the
 * side the retry sends brings up the side of the paper that stayed still
 * that faced the camera when the fold was made, from either side of that
 * paper, where the side the first pick saw does so from one side only.
 *
 * The state is `raise-flap-3d.osf`'s first step: the right half standing at
 * 90° about x = ½. Laying the half on the table up against it (a fold that
 * stands, or a line fold along the hinge) leaves the model flat in the
 * standing half's plane, off the table: the case `needs_up` is for, the face
 * at `on` moving.
 *
 * Skipped when the bridge has not been built.
 */
import { describe, expect, it } from 'vitest';
import { lineThrough, toPoint } from '../canvas/foldCanvasGeometry';
import { sheetFaceAt, sheetToScene, type FoldSegmentPick } from '../canvas/foldPicking';
import { foldHingeAlong } from '../canvas/foldStandingCreases';
import { foldPlacedPickStamp } from '../canvas/placed/foldPlacedPicking';
import {
  available,
  landed,
  lookingFrom,
  picking,
  planeOfPoint,
  raised,
  STANDING_POINT,
  TABLE_POINT,
  type Raised,
} from '../canvas/placed/foldPlacedPicks.fixtures';
import type { FoldPaperSide, FoldPlainOp, SheetPoint } from '../document/foldSequenceDocument';
import { flatScene } from '../engine/foldFlatScenes.fixtures';
import type { Vec3 } from '../canvas/placed/foldPlacedCamera';
import { foldUpSide, needsUpRetry, withFoldUp } from './needsUpRetry';

/** As the tools build it on the raised state: the hinge set to 180°, read on the half on the table, which turns. */
const ONTO: FoldPlainOp = {
  kind: 'valley',
  line: { via: 'crease', at: [0.5, 0.5] },
  moving: TABLE_POINT,
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  angle: 180,
  on: TABLE_POINT,
};
/** The half on the table turned 90° about a line along the hinge: a valley lays it against the standing half, a mountain opens it flat below. */
const ALONG = (kind: 'valley' | 'mountain'): FoldPlainOp => ({
  ...ONTO,
  kind,
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  angle: 90,
});

/** Two eyes either side of the standing half (display frame), each above the table. */
const EYES: Vec3[] = [
  [-1, -0.6, 1.2],
  [1, -0.6, 1.2],
];

/** The side of the face holding `point` a flat state's viewer sees. */
function shownSide(r: Raised, state: number, point: SheetPoint): FoldPaperSide {
  const scene = flatScene(r.e.calls.scene(state));
  const face = sheetFaceAt(scene, point);
  const transform = face === null ? undefined : scene.face_transforms[face];
  if (!transform) throw new Error(`no face at ${point}`);
  const [a, b, , d, e] = transform;
  return a * e - b * d > 0 ? 'front' : 'back';
}

/** The first pick, on the half on the table, as the canvas stamps it from an eye. */
function firstPick(r: Raised, eye: Vec3, hinge: FoldSegmentPick) {
  const map = r.mapAt(lookingFrom(eye));
  const plane = planeOfPoint(map, TABLE_POINT);
  const first = foldPlacedPickStamp(map, 'crease-pattern', toPoint(TABLE_POINT), hinge, plane);
  if (!first) throw new Error('no stamp');
  const [standing] = map.facesAt(STANDING_POINT);
  return { map, plane, first, standingSeen: map.seen(standing!) };
}

function hingeOf(r: Raised): { id: number; pick: FoldSegmentPick } {
  const crease = r.scene.creases.find(
    (each) =>
      Math.abs(each.from.x - 0.5) < 1e-9 && Math.abs(each.to.x - 0.5) < 1e-9 && each.letter !== null
  );
  if (!crease) throw new Error('no hinge');
  const sheet: [[number, number], [number, number]] = [
    [crease.from.x, crease.from.y],
    [crease.to.x, crease.to.y],
  ];
  return {
    id: crease.id,
    pick: {
      kind: 'segment',
      edge: crease.id,
      segment: 'bend',
      sheet,
      scene: [crease.from, crease.to],
    },
  };
}

describe.skipIf(!available)('D5’s up for a fold that lays the model flat off the table', () => {
  it('brings up the side of the standing half the camera saw, a fold that stands turning the half on the table, from either side', async () => {
    const r = await raised();
    const hinge = hingeOf(r);
    // Unsent, `up` is asked for.
    const refused = r.e.calls.step(r.state, ONTO);
    expect(refused).toMatchObject({ status: 'refused', refusal: { code: 'needs_up' } });
    const sent = new Set<FoldPaperSide>();
    const saw = new Set<FoldPaperSide>();
    for (const eye of EYES) {
      const { first, standingSeen } = firstPick(r, eye, hinge.pick);
      // The half on the table is seen from above either way: its front.
      expect(first.seen).toBe('front');
      saw.add(standingSeen);
      const up = foldUpSide(ONTO, { scene: r.scene, first, hinge: hinge.id });
      sent.add(up);
      expect(refused.status === 'refused' && needsUpRetry(ONTO, refused, up)).toBe(up);
      const flat = landed(r.e.calls.step(r.state, withFoldUp(ONTO, up)));
      expect(flat.summary.spatial ?? false).toBe(false);
      // The standing half stayed: the side of it the camera saw is the side the viewer sees now.
      expect(shownSide(r, flat.state, STANDING_POINT)).toBe(standingSeen);
      // The other side would show the other: the check tells them apart.
      const other = landed(
        r.e.calls.step(r.state, withFoldUp(ONTO, up === 'front' ? 'back' : 'front'))
      );
      expect(shownSide(r, other.state, STANDING_POINT)).not.toBe(standingSeen);
    }
    // The eyes saw both sides of the standing half, and the retry sent both sides: the first pick's side alone (front both times) is right from one only.
    expect([...saw].sort()).toEqual(['back', 'front']);
    expect([...sent].sort()).toEqual(['back', 'front']);
  });

  it('does the same for a line fold along the hinge, laying the half against the standing one or opening it flat below', async () => {
    const r = await raised();
    const hinge = hingeOf(r);
    let tested = 0;
    for (const kind of ['valley', 'mountain'] as const) {
      const op = ALONG(kind);
      const refused = r.e.calls.step(r.state, op);
      // Both lay the model flat off the table: `up` is asked for.
      expect(refused).toMatchObject({ status: 'refused', refusal: { code: 'needs_up' } });
      for (const eye of EYES) {
        const { map, plane, first, standingSeen } = firstPick(r, eye, hinge.pick);
        // The line is found as the tools find it: the crease that stands along it, on the plane picked.
        const index = picking(r, map).index(plane, first);
        if (!index) throw new Error('no plane index');
        const [a, b] = [sheetToScene(index.scene, [0.5, 0]), sheetToScene(index.scene, [0.5, 1])];
        const line = a && b ? lineThrough(a, b) : null;
        if (!line) throw new Error('no line');
        expect(foldHingeAlong(r.scene, index, line)).toBe(hinge.id);
        const up = foldUpSide(op, { scene: r.scene, first, hinge: hinge.id, moves: true });
        const flat = landed(r.e.calls.step(r.state, withFoldUp(op, up)));
        expect(shownSide(r, flat.state, STANDING_POINT)).toBe(standingSeen);
        tested += 1;
      }
    }
    expect(tested).toBe(4);
  });

  it('reads the side on a face at `on` turned over from the hinge’s face: a corner folded flat inside the half that turns', async () => {
    // The corner folded flat onto the half on the table, before the half is raised: the face at `on` faces opposite to the hinge's face in its plane.
    const corner: FoldPlainOp = {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0, 0.25],
          [0.25, 0],
        ],
      },
      moving: [0.05, 0.05],
      seed: { scope: 'all' },
      landing: { kind: 'outer' },
    };
    const r = await raised([corner]);
    const hinge = hingeOf(r);
    const on: SheetPoint = [0.05, 0.05];
    const op: FoldPlainOp = { ...ONTO, moving: on, on };
    expect(r.e.calls.step(r.state, op)).toMatchObject({
      status: 'refused',
      refusal: { code: 'needs_up' },
    });
    const sent = new Set<FoldPaperSide>();
    for (const eye of EYES) {
      const map = r.mapAt(lookingFrom(eye));
      const plane = planeOfPoint(map, TABLE_POINT);
      const first = foldPlacedPickStamp(map, 'crease-pattern', toPoint(on), hinge.pick, plane);
      if (!first) throw new Error('no stamp');
      // The corner shows the eye its back, where the half on the table shows its front.
      expect(first.seen).toBe('back');
      const [standing] = map.facesAt(STANDING_POINT);
      const up = foldUpSide(op, { scene: r.scene, first, hinge: hinge.id });
      sent.add(up);
      const flat = landed(r.e.calls.step(r.state, withFoldUp(op, up)));
      expect(shownSide(r, flat.state, STANDING_POINT)).toBe(map.seen(standing!));
    }
    expect([...sent].sort()).toEqual(['back', 'front']);
  });

  it('sends the side the first pick saw where the face at `on` stays, and where it cannot read the hinge', async () => {
    const r = await raised();
    const hinge = hingeOf(r);
    const { first } = firstPick(r, EYES[1]!, hinge.pick);
    expect(
      foldUpSide(ALONG('valley'), {
        scene: r.scene,
        first: { ...first, seen: 'back' },
        hinge: hinge.id,
        moves: false,
      })
    ).toBe('back');
    expect(
      foldUpSide(ONTO, { scene: r.scene, first: { ...first, seen: 'back' }, hinge: null })
    ).toBe('back');
    const { seesUp: _seesUp, ...older } = first;
    expect(
      foldUpSide(ONTO, { scene: r.scene, first: { ...older, seen: 'back' }, hinge: hinge.id })
    ).toBe('back');
  });
});
