import { projectViewPoint, toViewSpace } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { applyMat3, rotationAbout, type Vec3 } from '../canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import type { FoldMotionLeg, FoldStill } from '../engine/foldEngineMotionWire';
import type { FoldRigidMotion } from '../engine/foldEngineSpatialWire';
import type { FoldView } from '../engine/foldEngineWire';
import {
  FOLD_VIDEO_SIZES,
  type FoldVideoLook,
  type FoldVideoShape,
  type FoldVideoShot,
  type FoldVideoSize,
} from './foldVideo';
import {
  foldVideoReach,
  foldVideoShotAt,
  foldVideoTrack,
  type FoldVideoScene,
} from './foldVideoCamera';
import { foldVideoLayout } from './foldVideoLayout';
import { BACK, FRONT, legOf, paperOf, stillOf } from './foldVideoPaper.fixtures';
import type { FoldVideoMoment } from './foldVideoPlan';

// ---------------------------------------------------------------------------
// Paper made up of points, folded over lines

type Place = Vec3;

const MOMENTS = 33;

/** The corners past the line `x = at` turned over it, `share` of the half turn. */
const foldedOver = (places: readonly Place[], at: number, share: number): Place[] =>
  places.map(([x, y, z]) => {
    if (x <= at) return [x, y, z];
    const angle = Math.PI * share;
    return [at + (x - at) * Math.cos(angle), y, z + (x - at) * Math.sin(angle)];
  });

const foldAt = (places: readonly Place[], at: number, leg: Partial<FoldMotionLeg> = {}) =>
  legOf({
    paper: paperOf(
      Array.from({ length: MOMENTS }, (_, k) => foldedOver(places, at, k / (MOMENTS - 1)))
    ),
    ...leg,
  });

const cutTo = (places: readonly Place[], leg: Partial<FoldMotionLeg> = {}) =>
  legOf({ paper: paperOf([places]), cut: 'no_path', ...leg });

/** The sheet, with corners along its edges and across its middle. */
const SHEET: Place[] = [0, 0.25, 0.5, 0.75, 1].flatMap((x) =>
  [0, 0.5, 1].map((y): Place => [x, y, 0])
);

function rigid(axis: Vec3, angle: number, t: Vec3): FoldRigidMotion {
  const r = rotationAbout(axis, angle);
  return {
    r: [
      [r[0], r[1], r[2]],
      [r[3], r[4], r[5]],
      [r[6], r[7], r[8]],
    ],
    t: [t[0], t[1], t[2]],
  };
}
const moved = ({ r, t }: FoldRigidMotion, places: readonly Place[]): Place[] =>
  places.map((place) => {
    const [x, y, z] = applyMat3([...r[0], ...r[1], ...r[2]], place);
    return [x + t[0], y + t[1], z + t[2]];
  });

// ---------------------------------------------------------------------------
// What the painter would draw

const SQUARE: FoldVideoSize = FOLD_VIDEO_SIZES.square;
const look = (rest: Partial<FoldVideoLook> = {}): FoldVideoLook => ({
  shape: 'square',
  captions: true,
  orbit: FOLD_TURN_VIEW,
  ...rest,
});
const during = (step: number, rest: Partial<FoldVideoMoment> = {}): FoldVideoMoment => ({
  step,
  fold: 0,
  progress: 0,
  settled: 1,
  ...rest,
});

/** Where the renderer draws a place of the shot's own paper. */
function drawn(shot: FoldVideoShot, place: Place, size = SQUARE): [number, number] {
  const camera = {
    center: [...shot.centre] as [number, number, number],
    rotation: shot.rotation,
    scale: shot.scale,
    width: size.width,
    height: size.height,
    depthRange: 2 * shot.radius,
    camDist: 3.2 * shot.radius,
    principal: shot.principal,
  };
  return projectViewPoint(toViewSpace(...place, camera), camera);
}

/** A whole video of made-up steps, to be looked at like the studio does. */
function videoOf(opening: FoldStill, steps: readonly (readonly FoldMotionLeg[])[]) {
  const track = foldVideoTrack(opening, steps.map(foldVideoReach));
  /** Where every corner of a scene's paper is, in the paper's own frame. */
  const placesIn = ({ paper, progress }: FoldVideoScene): Place[] => {
    const { places, moments } = paper ? steps[paper.step]![paper.leg]!.paper! : opening.paper;
    const at = Math.round(progress * (moments.length - 1));
    const stride = places.length / moments.length;
    return Array.from({ length: stride / 3 }, (_, k): Place => {
      const from = at * stride + k * 3;
      return [places[from]!, places[from + 1]!, places[from + 2]!];
    });
  };
  const sceneAt = (moment: FoldVideoMoment, seen = look(), size = SQUARE) =>
    foldVideoShotAt(track, moment, seen, size);
  return {
    sceneAt,
    placesIn,
    /** Every corner of the paper drawn at a moment, where it is in the picture. */
    pictureAt: (moment: FoldVideoMoment, seen = look(), size = SQUARE) => {
      const scene = sceneAt(moment, seen, size);
      return placesIn(scene).map((place) => drawn(scene.shot, place, size));
    },
  };
}

/** The picture's corners are all inside the box the paper is given. */
function expectInside(
  picture: readonly [number, number][],
  { shape, captions }: FoldVideoLook,
  size: FoldVideoSize
) {
  const box = foldVideoLayout({ shape, captions }, size).paper;
  const [across, down] = [picture.map(([x]) => x), picture.map(([, y]) => y)];
  expect(Math.min(...across)).toBeGreaterThan(box.x);
  expect(Math.max(...across)).toBeLessThan(box.x + box.width);
  expect(Math.min(...down)).toBeGreaterThan(box.y);
  expect(Math.max(...down)).toBeLessThan(box.y + box.height);
}

function expectSamePicture(a: readonly [number, number][], b: readonly [number, number][]) {
  expect(a).toHaveLength(b.length);
  a.forEach(([x, y], k) => {
    expect(x).toBeCloseTo(b[k]![0], 2);
    expect(y).toBeCloseTo(b[k]![1], 2);
  });
}

// ---------------------------------------------------------------------------

/** Folded in half, turned over, folded a little more, then a jump to a much smaller model, folded again. */
const HALF = foldedOver(SHEET, 0.5, 1);
const SMALL: Place[] = HALF.map(([x, y]) => [x * 0.4 + 0.1, y * 0.4 + 0.5, 0]);
const STORY: FoldMotionLeg[][] = [
  [foldAt(SHEET, 0.5)],
  [legOf({ start_view: FRONT, goal_view: BACK })],
  [foldAt(HALF, 0.45, { start_view: BACK, goal_view: BACK })],
  [cutTo(SMALL, { start_view: BACK, goal_view: FRONT })],
  [foldAt(SMALL, 0.2)],
];
const LAST = { fold: 0, progress: 1, settled: 1 };

const ORBITS = [-3, -1.9, -0.7, 0, 0.4, 1.6, 2.8].flatMap((yaw) =>
  [0, -0.4, FOLD_TURN_VIEW.pitch, -1.2, -Math.PI / 2, -2.5].map((pitch) => ({
    yaw,
    pitch,
    roll: 0,
  }))
);

describe('what a moment shows', () => {
  const { sceneAt } = videoOf(stillOf(SHEET), STORY);
  const shownAt = (moment: FoldVideoMoment) => {
    const { paper, progress } = sceneAt(moment);
    return { paper, progress };
  };

  it('is a fold’s own paper while it moves, as far along as the fold is', () => {
    expect(shownAt(during(0, { progress: 0.25 }))).toEqual({
      paper: { step: 0, leg: 0 },
      progress: 0.25,
    });
  });

  it('is the paper as it lies while a step turns the model', () => {
    expect(shownAt(during(1, { progress: 0.5 }))).toEqual({
      paper: { step: 0, leg: 0 },
      progress: 1,
    });
  });

  it('jumps as the fold begins, and shows the result for the rest of it', () => {
    expect(shownAt(during(3))).toEqual({ paper: { step: 2, leg: 0 }, progress: 1 });
    expect(shownAt(during(3, { progress: 0.01 }))).toEqual({
      paper: { step: 3, leg: 0 },
      progress: 1,
    });
  });

  it('is the paper a fold jumped to while the rest of its step moves nothing', () => {
    // A fold and unfold the paper cannot make: it jumps to where it is creased, and there is no way back.
    const { sceneAt, pictureAt } = videoOf(stillOf(SHEET), [[cutTo(HALF), legOf()]]);
    const landed = pictureAt(during(0, { progress: 1 }));
    for (const progress of [0, 0.5, 1]) {
      const back = during(0, { fold: 1, progress });
      expect(sceneAt(back)).toMatchObject({ paper: { step: 0, leg: 0 }, progress: 1 });
      expectSamePicture(pictureAt(back), landed);
    }
  });

  it('is the paper before the first step until the first step moves it', () => {
    const turning = videoOf(stillOf(SHEET), [[legOf({ goal_view: BACK })], [cutTo(HALF)]]);
    expect(turning.sceneAt(during(0, { progress: 0.7 }))).toMatchObject({
      paper: null,
      progress: 1,
    });
    expect(turning.sceneAt(during(1))).toMatchObject({ paper: null, progress: 1 });
  });

  it('is nothing for a step the video does not have', () => {
    expect(() => sceneAt(during(5))).toThrow(RangeError);
    expect(() => sceneAt(during(0, { fold: 1 }))).toThrow(RangeError);
  });
});

describe('the picture from step to step', () => {
  it('starts each step on the picture the one before it ended on', () => {
    const { pictureAt } = videoOf(stillOf(SHEET), STORY);
    for (const orbit of ORBITS) {
      for (let step = 1; step < STORY.length; step += 1) {
        expectSamePicture(
          pictureAt(during(step, { settled: 0 }), look({ orbit })),
          pictureAt({ step: step - 1, ...LAST }, look({ orbit }))
        );
      }
    }
  });

  it('starts each fold of a step on the picture the one before it ended on', () => {
    const thereAndBack = [
      foldAt(SHEET, 0.5),
      legOf({
        paper: paperOf(
          Array.from({ length: MOMENTS }, (_, k) => foldedOver(SHEET, 0.5, 1 - k / (MOMENTS - 1)))
        ),
      }),
    ];
    const { pictureAt } = videoOf(stillOf(SHEET), [thereAndBack]);
    expectSamePicture(pictureAt(during(0, { fold: 1 })), pictureAt(during(0, { progress: 1 })));
    expectSamePicture(pictureAt(during(0, { fold: 1, progress: 1 })), pictureAt(during(0)));
  });

  it('draws paper that stays put at the same pixel, though a step moves its frame', () => {
    // The first fold lands in a frame turned and shifted on the table; the view turns back by as much.
    const landing = rigid([0, 0, 1], 0.7, [0.3, -0.2, 0]);
    const turned: FoldView = { flipped: false, rotation: -0.7 };
    const landed = moved(landing, HALF);
    const next = legOf({
      start_view: turned,
      goal_view: turned,
      paper: paperOf([landed, landed.map(([x, y, z], k) => (k < 3 ? [x, y, z + 0.1] : [x, y, z]))]),
    });
    const { pictureAt } = videoOf(stillOf(SHEET), [
      [foldAt(SHEET, 0.5, { landing, goal_view: turned })],
      [next],
    ]);
    const first = pictureAt(during(0));
    const folded = pictureAt({ step: 0, ...LAST });
    expectSamePicture(pictureAt(during(1, { settled: 0 })), folded);
    const [resting, lifted] = [pictureAt(during(1)), pictureAt({ step: 1, ...LAST })];
    SHEET.forEach(([x], k) => {
      if (x <= 0.5) expectSamePicture([folded[k]!], [first[k]!]);
      if (k >= 3) expectSamePicture([lifted[k]!], [resting[k]!]);
    });
  });

  it('keeps the view the model was left in until an imported pattern takes its place', () => {
    // The engine does not know what came before an import, so its leg starts in the view it ends in.
    const { sceneAt, pictureAt } = videoOf(stillOf(SHEET), [
      [legOf({ goal_view: BACK })],
      [cutTo(SMALL, { cut: 'other_paper', start_view: FRONT, goal_view: FRONT })],
    ]);
    const showsFront = (moment: FoldVideoMoment) => sceneAt(moment).shot.rotation[8] > 0;
    expect(showsFront(during(1))).toBe(false);
    expect(showsFront(during(1, { progress: 0.01 }))).toBe(true);
    expectSamePicture(pictureAt(during(1, { settled: 0 })), pictureAt({ step: 0, ...LAST }));
  });

  it('lands a jump in the frame its step leads to', () => {
    const landing = rigid([1, 0, 0], 0.5, [0, 0.1, 0.2]);
    const tilt = rigid([1, 0, 0], -0.5, [0, 0, 0]).r;
    const goal_view: FoldView = { ...FRONT, tilt };
    const { pictureAt } = videoOf(stillOf(SHEET), [
      [cutTo(moved(landing, HALF), { landing, goal_view })],
    ]);
    const [before, after] = [pictureAt(during(0)), pictureAt({ step: 0, ...LAST })];
    SHEET.forEach(([x], k) => {
      if (x <= 0.5) expectSamePicture([after[k]!], [before[k]!]);
    });
  });
});

describe('a step that turns the model over', () => {
  const { sceneAt, pictureAt } = videoOf(stillOf(SHEET), STORY);
  const turnedAt = (progress: number) => sceneAt(during(1, { progress })).shot.rotation;
  const angleBetween = (a: FoldVideoShot['rotation'], b: FoldVideoShot['rotation']) =>
    Math.acos(Math.min(1, Math.max(-1, (a.reduce((sum, v, k) => sum + v * b[k]!, 0) - 1) / 2)));

  it('turns it half way round once, about one axis', () => {
    let round = 0;
    for (let k = 1; k <= 40; k += 1)
      round += angleBetween(turnedAt((k - 1) / 40), turnedAt(k / 40));
    expect(round).toBeCloseTo(Math.PI, 4);
    expect(angleBetween(turnedAt(0), turnedAt(1))).toBeCloseTo(Math.PI, 4);
    expect(angleBetween(turnedAt(0), turnedAt(0.5))).toBeCloseTo(Math.PI / 2, 4);
  });

  it('ends where the next step begins', () => {
    expectSamePicture(pictureAt(during(1, { progress: 1 })), pictureAt(during(2, { settled: 0 })));
  });
});

describe('the frame', () => {
  const shapes: FoldVideoShape[] = ['square', 'wide', 'tall'];
  const { sceneAt, pictureAt, placesIn } = videoOf(stillOf(SHEET), STORY);

  it.each(shapes)(
    'keeps all of the paper in a %s picture, however the model is turned',
    (shape) => {
      const size = FOLD_VIDEO_SIZES[shape];
      for (const captions of [true, false]) {
        for (const orbit of ORBITS) {
          const seen = look({ shape, captions, orbit });
          for (let step = 0; step < STORY.length; step += 1) {
            for (const progress of [0, 0.125, 0.25, 0.5, 0.75, 1])
              expectInside(pictureAt(during(step, { progress }), seen, size), seen, size);
          }
        }
      }
    }
  );

  it('keeps all of a paper with very many corners', () => {
    const many = Array.from({ length: 31 * 31 }, (_, k): Place => {
      const [x, y] = [(k % 31) / 30, Math.floor(k / 31) / 30];
      return [x, y * (1 - 0.6 * x), 0.1 * Math.sin(7 * x) * Math.cos(5 * y)];
    });
    const dense = videoOf(stillOf(many), [[foldAt(many, 0.35)]]);
    for (const orbit of ORBITS) {
      for (const progress of [0, 0.25, 0.5, 0.75, 1])
        expectInside(dense.pictureAt(during(0, { progress }), look({ orbit })), look(), SQUARE);
    }
  });

  it('is filled by the paper, up to its margins', () => {
    const flat = videoOf(stillOf(SHEET), [[foldAt(SHEET, 0.99)]]);
    const top = look({ captions: false, orbit: { yaw: 0, pitch: 0, roll: 0 } });
    const across = flat.pictureAt(during(0), top).map(([x]) => x);
    const width = Math.max(...across) - Math.min(...across);
    expect(width).toBeGreaterThan(0.88 * SQUARE.width);
    expect(width).toBeLessThan(0.91 * SQUARE.width);
  });

  it('holds still while paper moves', () => {
    for (const step of [0, 2, 4]) {
      const { shot } = sceneAt(during(step));
      for (const progress of [0.2, 0.5, 1])
        expect(sceneAt(during(step, { progress })).shot).toEqual(shot);
    }
  });

  /** The steps the camera moves before, by the size a thing is drawn at. */
  const movesBefore = (seen: FoldVideoLook) =>
    STORY.flatMap((_, step) => {
      const [from, to] = [0, 1].map(
        (settled) => sceneAt(during(step, { settled }), seen).shot.scale
      );
      return Math.abs(from! / to! - 1) > 1e-6 ? [step] : [];
    });

  it('stays for steps whose papers are much of a size, and moves for one that is clearly smaller', () => {
    expect(movesBefore(look())).toEqual([1, 4]);
  });

  it('moves before the same steps however the model is turned, so a drag never makes it jump', () => {
    for (const orbit of ORBITS) expect(movesBefore(look({ orbit }))).toEqual([1, 4]);
  });

  it('changes little when the model is turned a little', () => {
    const long: Place[] = SHEET.map(([x, y, z]) => [x, y * 0.08, z]);
    const videos = [videoOf(stillOf(SHEET), STORY), videoOf(stillOf(long), [[foldAt(long, 0.9)]])];
    const degree = Math.PI / 180;
    for (const video of videos) {
      for (const orbit of ORBITS) {
        const before = video.pictureAt(during(0), look({ orbit }));
        for (const turned of [
          { ...orbit, yaw: orbit.yaw + degree },
          { ...orbit, pitch: orbit.pitch + degree },
        ]) {
          video.pictureAt(during(0), look({ orbit: turned })).forEach(([x, y], k) => {
            const [wasX, wasY] = before[k]!;
            expect(Math.hypot(x - wasX, y - wasY)).toBeLessThan(0.05 * SQUARE.width);
          });
        }
      }
    }
  });

  it('changes little then on its way between places too, where both draw the paper at one size', () => {
    // Seen from above, the sheet and a strip of it are as tall as each other.
    const strip: Place[] = SHEET.map(([x, y]) => [0.7 + 0.3 * x, y, 0]);
    const video = videoOf(stillOf(SHEET), [[cutTo(strip)], [cutTo(strip)]]);
    const turnedBy = (yaw: number) =>
      video.pictureAt(during(1, { settled: 0.5 }), look({ orbit: { yaw, pitch: 0, roll: 0 } }));
    const above = turnedBy(0);
    turnedBy(0.001).forEach(([x, y], k) => {
      expect(Math.hypot(x - above[k]![0], y - above[k]![1])).toBeLessThan(2);
    });
  });

  it('keeps the paper in the picture all the way from one place to the next', () => {
    // A corner of the sheet, a fifth of its size, in each corner of it: closed up to, and opened out from.
    for (const [x0, y0] of [
      [0, 0],
      [0.8, 0],
      [0, 0.8],
      [0.8, 0.8],
    ] as const) {
      const corner: Place[] = SHEET.map(([x, y]) => [x0 + x / 5, y0 + y / 5, 0]);
      const closed = videoOf(stillOf(SHEET), [[cutTo(corner)], [foldAt(corner, x0 + 0.1)]]);
      const opened = videoOf(stillOf(corner), [[cutTo(corner)], [cutTo(SHEET)]]);
      for (const orbit of ORBITS) {
        for (let k = 0; k <= 10; k += 1) {
          for (const { pictureAt } of [closed, opened]) {
            const picture = pictureAt(during(1, { settled: k / 10 }), look({ orbit }));
            expectInside(picture, look(), SQUARE);
          }
        }
      }
    }
  });

  it('grows by equal factors in equal times on its way', () => {
    const corner: Place[] = SHEET.map(([x, y]) => [x / 5, y / 5, 0]);
    const video = videoOf(stillOf(SHEET), [[cutTo(corner)], [foldAt(corner, 0.1)]]);
    const top = look({ orbit: { yaw: 0, pitch: 0, roll: 0 } });
    const widths = [0, 0.25, 0.5, 0.75, 1].map((settled) => {
      const across = video.pictureAt(during(1, { settled }), top).map(([x]) => x);
      return Math.max(...across) - Math.min(...across);
    });
    const growth = (widths[4]! / widths[0]!) ** (1 / 4);
    expect(growth).toBeGreaterThan(1.3);
    widths.slice(1).forEach((width, k) => expect(width / widths[k]!).toBeCloseTo(growth, 2));
  });

  it('is the same picture, only smaller, in a preview', () => {
    const half = { width: 540, height: 540 };
    const [large, small] = [SQUARE, half].map((size) =>
      pictureAt(during(2, { progress: 0.5 }), look(), size)
    );
    expectSamePicture(
      small!.map(([x, y]) => [x * 2, y * 2]),
      large!
    );
  });

  it('has all of the paper well within what the eye can see', () => {
    for (let step = 0; step < STORY.length; step += 1) {
      for (const moment of [{ settled: 0 }, { settled: 0.5 }, {}, { progress: 0.5 }, LAST]) {
        const scene = sceneAt(during(step, moment));
        const { centre, radius } = scene.shot;
        const reach = placesIn(scene).map(([x, y, z]) =>
          Math.hypot(x - centre[0], y - centre[1], z - centre[2])
        );
        // The camera's own ball holds it where it stands, and nearly so on its way between two places.
        expect(Math.max(...reach)).toBeLessThan(radius * (moment.settled === 0.5 ? 1.1 : 1));
      }
    }
  });
});
