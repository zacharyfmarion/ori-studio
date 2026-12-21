import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import { SQUARE_PAPER } from '../../fold/document/foldSequenceDocument';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import type { FoldActionGeometry, FoldGrip, FoldIsometry } from '../../fold/engine/foldEngineWire';
import {
  withFlatScenes,
  type FlatFoldEngineCalls,
} from '../../fold/engine/foldFlatScenes.fixtures';
import type { Point } from '../../lib/geometry';
import { ARROW_BEND, type PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits } from '../annotate/canvasInk';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  drawnPathLength,
  laidFoldArrows,
  setInEnds,
  SHORTEST_ARROW_PATH,
  type PictureLine,
  type StepArrowPicture,
} from './foldArrowLooks';
import { FOLD_PULL_RENDER } from './foldPull';
import { actionSeenIn } from './foldRunCapture';
import { foldStepAction, type FoldStepAction } from './foldStepMarkPlan';
import { foldStepPicture } from './foldStepPicture';

/**
 * Where a fold arrow starts (`foldArrowLooks.ts`, round 6b): a tuck keeps its
 * loop over its tip however near the tip lands (rule 5); a fold drawn with
 * others in one step keeps every fact its tail is set in by
 * (`foldRunCapture.ts`), so a rabbit ear's tails come in off the edges there
 * as they do alone (rule 1); and no set-in leaves an arrow out — one the
 * whole set-in leaves too short to draw is set in only as deep as keeps it
 * 4.22 mm long (rule 1). Every picture and fold sequence is built here; the
 * engine's tests are skipped where the bridge has not been built.
 */

const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const available = existsSync(WASM);

async function engine(): Promise<FlatFoldEngineCalls> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return withFlatScenes(createFoldEngineCalls(new wasm.FoldEngine()));
}

function landed<T extends { status: string }>(outcome: T): Extract<T, { status: 'ok' }> {
  if (outcome.status !== 'ok') throw new Error(JSON.stringify(outcome));
  return outcome as Extract<T, { status: 'ok' }>;
}

const mm = mmInPictureUnits;
const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The way `degrees` points, y down. */
const towards = (degrees: number): PicturePoint => [
  Math.cos(radians(degrees)),
  Math.sin(radians(degrees)),
];

/** `point` moved `by` the way `way` points. */
const moved = (point: PicturePoint, way: PicturePoint, by: number): PicturePoint => [
  point[0] + way[0] * by,
  point[1] + way[1] * by,
];

/** The square's paper, all of the picture. */
const onSquare = ([u, v]: PicturePoint) => u >= 0 && u <= 1 && v >= 0 && v <= 1;

/** Whether `point` is inside a convex ring or on its edge. */
function inRing(ring: readonly PicturePoint[], [u, v]: PicturePoint): boolean {
  const crosses = ring.map(([ax, ay], k) => {
    const [bx, by] = ring[(k + 1) % ring.length]!;
    return (bx - ax) * (v - ay) - (by - ay) * (u - ax);
  });
  return crosses.every((cross) => cross >= -1e-12) || crosses.every((cross) => cross <= 1e-12);
}

describe('a tuck’s loop over its tip', () => {
  // A right-angled tip at the top of the paper, pointing up the page, folded behind: it lands 10 mm below itself,
  // nearer than the 15 mm under which a mountain tip loop is drawn as a plain arc (rule 5).
  const TIP: PicturePoint = [0.5, 0.2];
  /** A right-angled tip at `apex`, pointing up the page, its sides `reach` long. */
  const tipAt = (apex: PicturePoint, reach: number): PicturePoint[] => [
    apex,
    moved(apex, towards(135), reach),
    moved(apex, towards(45), reach),
  ];
  const paper = tipAt(TIP, 0.7);
  const picture: StepArrowPicture = {
    frame: { width: 1, height: 1 },
    onPaper: (point) => inRing(paper, point),
    front: true,
    paperArea: 1,
  };
  const lands: PicturePoint = [TIP[0], TIP[1] + mm(10)];
  /** The pocket the tip goes into, round where it lands. */
  const pocket: [number, number][][] = [
    [
      [lands[0] - mm(4), lands[1] - mm(1)],
      [lands[0] + mm(4), lands[1] - mm(1)],
      [lands[0] + mm(4), lands[1] + mm(6)],
      [lands[0] - mm(4), lands[1] + mm(6)],
    ],
  ];
  const laid = (rest: Partial<KnownDiagramAnnotation>) =>
    laidFoldArrows(
      [
        {
          id: 'annotation-1',
          kind: 'mountain-arrow',
          from: TIP,
          to: lands,
          bend: ARROW_BEND,
          behind: { to: 1 },
          ...rest,
        },
      ],
      [{ index: 0, tip: true, tail: { on: 'corner', flap: [tipAt(TIP, mm(8))] } }],
      picture
    )[0]!;

  it('stays a loop from the tip itself, however near the tip lands', () => {
    const tuck = laid({ pocket });
    expect(tuck.hook).toBe('tip');
    expect(tuck.from).toEqual(TIP);
    expect(tuck.to).toEqual(lands);
  });

  it('where a fold that tucks nothing, its tip landing as near, is drawn as a plain arc, its tail set in', () => {
    const fold = laid({});
    expect(fold.hook).toBeUndefined();
    expect(distance(fold.from, TIP)).toBeGreaterThan(0);
  });
});

describe('a fold drawn with others in one step', () => {
  const IDENTITY: FoldIsometry = [1, 0, 0, 0, 1, 0];
  /** A quarter turn about the origin. */
  const TURNED: FoldIsometry = [0, -1, 0, 1, 0, 0];
  const grip = (at: Point, image: Point): FoldGrip => ({
    at,
    image,
    hidden_at: 0,
    hidden_image: null,
  });
  /** A point with any signed zero made plain, so a turned point compares as written. */
  const plain = ({ x, y }: Point): Point => ({ x: x + 0, y: y + 0 });

  it('keeps the way its tail comes in from an edge, turned with the picture, and where the paper gives it more room', () => {
    const flap = [
      [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 1 },
      ],
    ];
    const lifted = grip({ x: 1, y: 0 }, { x: 1, y: 2 });
    const action: FoldStepAction = {
      kind: 'fold',
      direction: 'valley',
      line: [
        { x: 0, y: 1 },
        { x: 2, y: 1 },
      ],
      spans: [],
      moving: [0],
      grip: lifted,
      tails: {
        grip: {
          front: {
            onEdge: true,
            inward: { x: 0, y: 1 },
            corner: {
              grip: lifted,
              flap,
              along: true,
              fromEdge: { grip: lifted, inward: { x: 0, y: 1 } },
            },
            roomier: { grip: grip({ x: 2, y: 0 }, { x: 2, y: 2 }), flap },
          },
        },
      },
    };
    const seen = actionSeenIn(action, IDENTITY, TURNED).tails!.grip!.front!;
    expect(seen.onEdge).toBe(true);
    // A way is turned and not moved: (0, 1) a quarter turn on is (−1, 0).
    expect(plain(seen.inward!)).toEqual({ x: -1, y: 0 });
    expect(seen.corner!.along).toBe(true);
    expect(plain(seen.corner!.grip.at)).toEqual({ x: 0, y: 1 });
    expect(plain(seen.corner!.fromEdge!.inward)).toEqual({ x: -1, y: 0 });
    expect(plain(seen.corner!.fromEdge!.grip.image)).toEqual({ x: -2, y: 1 });
    expect(plain(seen.roomier!.grip.at)).toEqual({ x: 0, y: 2 });
    expect(seen.roomier!.flap[0]!.map(plain)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 2 },
      { x: -1, y: 2 },
    ]);
  });

  describe.skipIf(!available)('from the real engine', () => {
    /** `op` folded from `state`, placed as the Diagram places it. */
    function folded(calls: FlatFoldEngineCalls, state: number, op: FoldOp) {
      const parent = calls.scene(state);
      const child = landed(calls.step(state, op));
      const action = landed(calls.stepAction(child.state)).action as FoldActionGeometry;
      const scene = calls.scene(child.state);
      return {
        state: child.state,
        parent,
        child: scene,
        summary: child.summary,
        placed: foldStepAction(action, { op, parent, child: scene }),
      };
    }

    /** A rabbit ear on the triangle `corners` of the square, its tip `emergent`. */
    const ear = (
      corners: [[number, number], [number, number], [number, number]],
      emergent: [number, number],
      at: [number, number],
      stayer: [number, number]
    ) =>
      ({
        kind: 'rabbit-ear',
        corners,
        emergent,
        seed: { scope: 'depth', at, layers: 1 },
        stayer,
        direction: 'valley',
      }) satisfies FoldOp;

    /** The square precreased along its diagonal and its two triangles' bisectors, and an ear folded on each half. */
    async function twoEars() {
      const calls = await engine();
      let state = landed(calls.sheet(SQUARE_PAPER)).state;
      const precreases: [[number, number], [number, number], [number, number]][] = [
        [
          [0, 0],
          [1, 1],
          [0.9, 0.1],
        ],
        [
          [0, 0],
          [1, Math.SQRT2 - 1],
          [0.9, 0.05],
        ],
        [
          [1, 1],
          [2 - Math.SQRT2, 0],
          [0.95, 0.1],
        ],
        [
          [0, 0],
          [Math.SQRT2 - 1, 1],
          [0.05, 0.9],
        ],
        [
          [1, 1],
          [0, 2 - Math.SQRT2],
          [0.1, 0.95],
        ],
      ];
      for (const [a, b, moving] of precreases) {
        const op = {
          kind: 'precrease',
          line: { via: 'free', through: [a, b] },
          direction: 'valley',
          moving,
          seed: { scope: 'all' },
        } satisfies FoldOp;
        state = landed(calls.step(state, op)).state;
      }
      const first = folded(
        calls,
        state,
        ear(
          [
            [0, 0],
            [1, 0],
            [1, 1],
          ],
          [1, 0],
          [0.8, 0.12],
          [0.2, 0.8]
        )
      );
      const second = folded(
        calls,
        first.state,
        ear(
          [
            [0, 0],
            [0, 1],
            [1, 1],
          ],
          [0, 1],
          [0.12, 0.8],
          [0.95, 0.5]
        )
      );
      return { first, second };
    }

    /** The fold arrows one step draws for `first` and `merged`, on the picture of the state before `first`. */
    function arrowsOf(
      first: ReturnType<typeof folded>,
      last: ReturnType<typeof folded>,
      merged: readonly FoldStepAction[]
    ) {
      const { marks } = foldStepPicture(
        {
          shown: first.parent,
          own: { scene: last.child, step: last.summary.step, sheet: last.summary.sheet },
          moment: 'before',
          action: first.placed,
          merged,
        },
        FOLD_PULL_RENDER
      );
      return marks.filter((mark) => mark.kind === 'valley-arrow');
    }

    it('sets a rabbit ear’s tails in off the edges of the square, as the ear placed alone is', async () => {
      const { first, second } = await twoEars();
      // As a run of steps draws it: the second ear seen in the frame of the state the step is drawn on.
      const seen = actionSeenIn(
        second.placed,
        second.parent.view_transform,
        first.parent.view_transform
      );
      const arrows = arrowsOf(first, second, [seen]);
      expect(arrows).toHaveLength(4);
      // Each from the middle of a leg, set in 3 mm square from the edge it lies on: the first ear's legs along the
      // bottom and right edges, the second's along the left and top. (The picture draws the square y down.)
      const setIn = mm(3);
      const tails: PicturePoint[] = [
        [0.5, 1 - setIn],
        [1 - setIn, 0.5],
        [setIn, 0.5],
        [0.5, setIn],
      ];
      for (const [k, tail] of tails.entries()) {
        expect(distance(arrows[k]!.from, tail)).toBeLessThan(1e-3);
      }
      // Two arrows an ear, mirrored, nothing behind: drawn as the same ear placed straight into the step.
      const side = arrows.map((arrow) => Math.sign(arrow.bend!));
      expect(side[0]).toBe(-side[1]!);
      expect(side[2]).toBe(-side[3]!);
      expect(arrows.every((arrow) => arrow.behind === undefined)).toBe(true);
      const withoutId = ({ id: _id, ...arrow }: KnownDiagramAnnotation) => arrow;
      expect(arrows.map(withoutId)).toEqual(
        arrowsOf(first, second, [second.placed]).map(withoutId)
      );
    });
  });
});

describe('a set-in that would leave an arrow too short to draw', () => {
  // A 30° corner of the paper that moves, lying in the middle of the square, its edges drawn over the paper under it.
  const C: PicturePoint = [0.5, 0.5];
  const flap = [C, moved(C, towards(-30), 0.3), moved(C, towards(0), 0.3)];
  const tail = { on: 'corner' as const, flap: [flap] };
  const edges: PictureLine[] = [
    { a: C, b: flap[1]!, edge: true },
    { a: C, b: flap[2]!, edge: true },
  ];
  /** An arrow along the corner's middle, its chord `chord` long, to a point inside the paper. */
  const along = (chord: number): KnownDiagramAnnotation => ({
    id: 'annotation-1',
    kind: 'valley-arrow',
    from: C,
    to: moved(C, towards(-15), chord),
    bend: ARROW_BEND,
  });

  it('sets its tail in, and takes it on in, only as deep as leaves it drawn 4.22 mm long', () => {
    const short = along(mm(5));
    // Drawn 5.2 mm long: set in 1 mm, a fifth of it, and on in toward 1.5 mm clear of the corner's edges, shorter.
    expect(drawnPathLength(setInEnds(short, tail, [], onSquare, edges))).toBeLessThan(
      SHORTEST_ARROW_PATH
    );
    const kept = setInEnds(short, tail, [], onSquare, edges, true);
    expect(drawnPathLength(kept)).toBeGreaterThanOrEqual(SHORTEST_ARROW_PATH);
    expect(drawnPathLength(kept)).toBeCloseTo(SHORTEST_ARROW_PATH, 6);
    // In along the corner's middle as far as that allows, short of the fifth; its head where it lands.
    const depth = distance(kept.from, C);
    expect(depth).toBeGreaterThan(mm(0.5));
    expect(depth).toBeLessThan(mm(1));
    expect(Math.atan2(kept.from[1] - C[1], kept.from[0] - C[0])).toBeCloseTo(radians(-15), 9);
    expect(kept.to).toEqual(short.to);
  });

  it('leaves its tail on the corner where the arrow is drawn shorter than that already', () => {
    expect(setInEnds(along(mm(3.5)), tail, [], onSquare, edges, true).from).toEqual(C);
  });

  it('is laid so among the step’s arrows where the step keeps it drawn', () => {
    // A 150° corner of the paper that moves, its middle the same way: the arrow's head lands clear of every line.
    const wide = [C, moved(C, towards(-90), 0.3), moved(C, towards(60), 0.3)];
    const wideEdges: PictureLine[] = [
      { a: C, b: wide[1]!, edge: true },
      { a: C, b: wide[2]!, edge: true },
    ];
    const picture: StepArrowPicture = {
      frame: { width: 1, height: 1 },
      onPaper: onSquare,
      front: true,
      paperArea: 1,
      lines: wideEdges,
      drawnLines: wideEdges.map(({ a, b }) => [a, b] as const),
    };
    const laid = (keptDrawn: boolean) =>
      laidFoldArrows(
        [along(mm(5))],
        [
          {
            index: 0,
            plain: true,
            tail: { on: 'corner', flap: [wide] },
            ...(keptDrawn ? { keptDrawn: true as const } : {}),
          },
        ],
        picture
      )[0]!;
    // Set in 1 mm, then on in to a quarter of it toward 1.5 mm clear of the corner's edges, it is too short to draw.
    expect(drawnPathLength(laid(false))).toBeLessThan(SHORTEST_ARROW_PATH);
    const kept = laid(true);
    expect(drawnPathLength(kept)).toBeGreaterThanOrEqual(SHORTEST_ARROW_PATH);
    expect(drawnPathLength(kept)).toBeCloseTo(SHORTEST_ARROW_PATH, 6);
    expect(distance(kept.from, C)).toBeGreaterThan(mm(0.5));
  });
});
