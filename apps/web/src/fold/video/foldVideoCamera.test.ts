import { projectViewPoint, toViewSpace } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import {
  applyMat3,
  foldHomeRotation,
  rotationAbout,
  type Vec3,
} from '../canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import type { FoldMotionLeg, FoldStill } from '../engine/foldEngineMotionWire';
import type { FoldRigidMotion } from '../engine/foldEngineSpatialWire';
import type { FoldView } from '../engine/foldEngineWire';
import {
  FOLD_VIDEO_SIZES,
  type FoldVideoShape,
  type FoldVideoShot,
  type FoldVideoSize,
  type FoldVideoStepRead,
} from './foldVideo';
import { FoldVideoCamera, type FoldVideoSight } from './foldVideoCamera';
import {
  foldVideoLayout,
  foldVideoPatternPlace,
  isFoldVideoForPhone,
  type FoldVideoBox,
} from './foldVideoLayout';
import { BACK, FRONT, legOf, paperOf, poseOf, stillOf, windowOf } from './foldVideoPaper.fixtures';
import type { FoldVideoMoment } from './foldVideoPlan';
import { foldVideoReach, foldVideoTrack } from './foldVideoTrack';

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

/** Folds over one line after another, a step each. */
function foldsAt(places: readonly Place[], lines: readonly number[]): FoldMotionLeg[][] {
  let lying = places;
  return lines.map((at) => {
    const leg = foldAt(lying, at);
    lying = foldedOver(lying, at, 1);
    return [leg];
  });
}

/** A fold over the line `x = at`, and back. */
const foldAndUnfold = (at: number): FoldMotionLeg[] => [
  foldAt(SHEET, at),
  legOf({
    paper: paperOf(
      Array.from({ length: MOMENTS }, (_, k) => foldedOver(SHEET, at, 1 - k / (MOMENTS - 1)))
    ),
  }),
];

/** A strip opened out to twice its width: a copy of it turned over its right edge, from lying on it. */
function openingOut(places: readonly Place[]): FoldMotionLeg {
  const edge = Math.max(...places.map(([x]) => x));
  const at = (share: number): Place[] => [
    ...places,
    ...places.map(([x, y]): Place => {
      const angle = Math.PI * (1 - share);
      return [edge + (edge - x) * Math.cos(angle), y, (edge - x) * Math.sin(angle)];
    }),
  ];
  return legOf({
    paper: paperOf(Array.from({ length: MOMENTS }, (_, k) => at(k / (MOMENTS - 1)))),
  });
}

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
const look = (rest: Partial<FoldVideoSight> = {}): FoldVideoSight => ({
  captions: true,
  pattern: null,
  phone: false,
  orbit: FOLD_TURN_VIEW,
  ...rest,
});
const ROOM = foldVideoLayout(look(), SQUARE);
/** A moment of a step, the camera on it. */
const during = (step: number, rest: Partial<FoldVideoMoment> = {}): FoldVideoMoment => ({
  step,
  marks: 0,
  fold: 0,
  progress: 0,
  camera: { from: step, to: step, settled: 1 },
  ...rest,
});
/** The start of a step, the camera so much of the way there from the one before. */
const coming = (step: number, settled: number) =>
  during(step, { camera: { from: step - 1, to: step, settled } });
/** The end of a step whose last fold is `fold`, the camera so much of the way to the next, or to the last picture. */
const leaving = (step: number, settled: number, to: number | null = step + 1, fold = 0) =>
  during(step, { fold, progress: 1, camera: { from: step, to, settled } });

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
const videoOf = (opening: FoldStill, steps: readonly (readonly FoldMotionLeg[])[]) =>
  videoRead(steps.map((legs, step) => ({ ...(step === 0 && { opening }), legs })));

function videoRead(steps: readonly Pick<FoldVideoStepRead, 'opening' | 'legs' | 'pose'>[]) {
  const camera = new FoldVideoCamera(foldVideoTrack(steps.map(foldVideoReach)));
  /** What shows at a moment, and the plane its step's drawing lies in. */
  const sceneAt = (moment: FoldVideoMoment, seen = look(), size = SQUARE) => {
    const scene = camera.sceneAt(moment, seen, size);
    const { name: paper, progress, shot } = scene.paper!;
    return { paper, progress, shot, picture: camera.planeOf(moment.step, scene) };
  };
  /** Where every corner of a scene's paper is, in the paper's own frame. */
  const placesIn = ({
    paper,
    progress,
  }: Pick<ReturnType<typeof sceneAt>, 'paper' | 'progress'>): Place[] => {
    const { opening, legs } = steps[paper.step]!;
    const { places, moments } = paper.leg === null ? opening!.paper : legs[paper.leg]!.paper!;
    const at = Math.round(progress * (moments.length - 1));
    const stride = places.length / moments.length;
    return Array.from({ length: stride / 3 }, (_, k): Place => {
      const from = at * stride + k * 3;
      return [places[from]!, places[from + 1]!, places[from + 2]!];
    });
  };
  return {
    sceneAt,
    placesIn,
    /** Where places in the plane of a step's drawing are in the picture. */
    planeAt: (moment: FoldVideoMoment, places: readonly Place[], size = SQUARE) => {
      const shot = camera.planeOf(moment.step, camera.sceneAt(moment, look(), size));
      return places.map((place) => drawn(shot, place, size));
    },
    /** Every corner of the paper drawn at a moment, where it is in the picture. */
    pictureAt: (moment: FoldVideoMoment, seen = look(), size = SQUARE) => {
      const scene = sceneAt(moment, seen, size);
      return placesIn(scene).map((place) => drawn(scene.shot, place, size));
    },
  };
}

/** How far the middle of a picture is from the middle of the box the paper is given. */
function offMiddle(picture: readonly [number, number][], seen = look(), size = SQUARE): number {
  const { x, y, width, height } = foldVideoLayout(seen, size).paper;
  const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  return Math.hypot(
    middle(picture.map(([across]) => across)) - x - width / 2,
    middle(picture.map(([, down]) => down)) - y - height / 2
  );
}

/** The picture's corners are all inside a part of it. */
function expectInside(picture: readonly [number, number][], box: FoldVideoBox) {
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

/** How far the picture has gone from under the corners of `still`, all of them alike. */
function expectShifted(
  from: readonly [number, number][],
  to: readonly [number, number][],
  still: readonly number[]
): [number, number] {
  const shifts = still.map((k): [number, number] => [
    to[k]![0] - from[k]![0],
    to[k]![1] - from[k]![1],
  ]);
  const [first, ...others] = shifts;
  for (const shift of others) expectSamePicture([shift], [first!]);
  return first!;
}
/** The corners of the sheet on or left of a line. */
const leftOf = (at: number) => SHEET.flatMap(([x], k) => (x <= at ? [k] : []));

// ---------------------------------------------------------------------------

/** Folded in half, turned over, folded a little more, then a jump to a much smaller model, which is turned back and folded three times. */
const HALF = foldedOver(SHEET, 0.5, 1);
const SMALL: Place[] = HALF.map(([x, y]) => [x * 0.4 + 0.1, y * 0.4 + 0.5, 0]);
const STORY: FoldMotionLeg[][] = [
  [foldAt(SHEET, 0.5)],
  [legOf({ start_view: FRONT, goal_view: BACK })],
  [foldAt(HALF, 0.45, { start_view: BACK, goal_view: BACK })],
  [
    cutTo(SMALL, { start_view: BACK, goal_view: BACK }),
    legOf({ start_view: BACK, goal_view: FRONT }),
  ],
  ...foldsAt(SMALL, [0.25, 0.2, 0.15]),
];
/** Where they get to: a step's last fold is over. */
const landedOf = (steps: readonly (readonly FoldMotionLeg[])[], step: number) =>
  during(step, { fold: steps[step]!.length - 1, progress: 1 });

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

  it('is the paper as it was for the first of a jump, and as it lands for the rest', () => {
    for (const progress of [0, 0.1])
      expect(shownAt(during(3, { progress }))).toEqual({
        paper: { step: 2, leg: 0 },
        progress: 1,
      });
    for (const progress of [0.2, 0.5, 1])
      expect(shownAt(during(3, { progress }))).toEqual({
        paper: { step: 3, leg: 0 },
        progress: 1,
      });
  });

  it('is the paper a fold jumped to while the rest of its step moves nothing', () => {
    // A fold and unfold the paper cannot make: it jumps to where it is creased, and there is no way back.
    const { sceneAt, pictureAt } = videoOf(stillOf(SHEET), [[cutTo(HALF), legOf()]]);
    for (const progress of [0, 0.5, 1])
      expect(sceneAt(during(0, { fold: 1, progress }))).toMatchObject({
        paper: { step: 0, leg: 0 },
        progress: 1,
      });
    expectSamePicture(pictureAt(during(0, { fold: 1 })), pictureAt(during(0, { progress: 1 })));
  });

  it('is the paper before the first step until the first step moves it', () => {
    const turning = videoOf(stillOf(SHEET), [[legOf({ goal_view: BACK })], [cutTo(HALF)]]);
    const opening = { paper: { step: 0, leg: null }, progress: 1 };
    expect(turning.sceneAt(during(0, { progress: 0.7 }))).toMatchObject(opening);
    expect(turning.sceneAt(during(1))).toMatchObject(opening);
  });

  it('is nothing for a step the video does not have', () => {
    expect(() => sceneAt(during(STORY.length))).toThrow(RangeError);
    expect(() => sceneAt(during(0, { fold: 1 }))).toThrow(RangeError);
  });
});

describe('the picture from step to step', () => {
  it('is one picture where a step ends and the next one starts, wherever the camera is by then', () => {
    const { pictureAt } = videoOf(stillOf(SHEET), STORY);
    for (const orbit of ORBITS) {
      const seen = look({ orbit });
      for (let step = 1; step < STORY.length; step += 1) {
        const left = (settled: number) =>
          pictureAt(leaving(step - 1, settled, step, STORY[step - 1]!.length - 1), seen);
        for (const settled of [0, 0.4, 1])
          expectSamePicture(pictureAt(coming(step, settled), seen), left(settled));
        expectSamePicture(left(0), pictureAt(landedOf(STORY, step - 1), seen));
        expectSamePicture(pictureAt(coming(step, 1), seen), pictureAt(during(step), seen));
      }
    }
  });

  it('starts each fold of a step on the picture the one before it ended on', () => {
    const { pictureAt } = videoOf(stillOf(SHEET), [foldAndUnfold(0.5)]);
    expectSamePicture(pictureAt(during(0, { fold: 1 })), pictureAt(during(0, { progress: 1 })));
    const back = pictureAt(during(0, { fold: 1, progress: 1 }));
    expectShifted(pictureAt(during(0)), back, [...SHEET.keys()]);
  });

  it('draws paper that stays put in the same place, though a step moves its frame', () => {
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
    const folded = pictureAt(during(0, { progress: 1 }));
    expectSamePicture(pictureAt(coming(1, 0)), folded);
    const [resting, lifted] = [pictureAt(during(1)), pictureAt(during(1, { progress: 1 }))];
    expectShifted(first, folded, leftOf(0.5));
    expectShifted(resting, lifted, [...SHEET.keys()].slice(3));
  });

  it('lands a jump in the frame its step leads to, and what it does not move in its place', () => {
    const landing = rigid([1, 0, 0], 0.5, [0, 0.1, 0.2]);
    const tilt = rigid([1, 0, 0], -0.5, [0, 0, 0]).r;
    const goal_view: FoldView = { ...FRONT, tilt };
    const { pictureAt } = videoOf(stillOf(SHEET), [
      [cutTo(moved(landing, HALF), { landing, goal_view })],
    ]);
    const before = pictureAt(during(0));
    const shiftBy = (progress: number) =>
      Math.hypot(...expectShifted(before, pictureAt(during(0, { progress })), leftOf(0.5)));
    for (const progress of [0.15, 0.6, 1]) expect(shiftBy(progress)).toBeLessThan(0.01);
  });
});

describe('the flat picture of a step', () => {
  it('lies on the paper the step starts from, whatever its frame and its view', () => {
    const landing = rigid([0, 0, 1], 0.7, [0.3, -0.2, 0]);
    const turned: FoldView = { flipped: true, rotation: 0.4 };
    const first = foldAt(SHEET, 0.5, { landing, goal_view: turned });
    const landed = moved(landing, HALF);
    const moves = videoOf(stillOf(SHEET, BACK), [
      [first],
      [foldAt(landed, 0.2, { goal_view: turned })],
    ]);
    const jumps = videoOf(stillOf(SHEET, BACK), [[first], [cutTo(landed, { goal_view: turned })]]);
    const lies = (
      { sceneAt, placesIn }: typeof moves,
      moment: FoldVideoMoment,
      view: FoldView,
      intoState = (place: Place) => place
    ) => {
      const scene = sceneAt(moment);
      const home = foldHomeRotation(view);
      for (const place of placesIn(scene)) {
        const [x, y, z] = applyMat3(home, intoState(place));
        expect(z).toBeCloseTo(0, 6);
        expectSamePicture([drawn(scene.picture, [x, y, 0])], [drawn(scene.shot, place)]);
      }
    };
    lies(moves, during(0), BACK);
    // Its own paper, in the frame of the state it starts from.
    lies(moves, during(1), turned);
    lies(moves, coming(1, 0.3), turned);
    // The paper on screen is still the last step's, in the frame that one started from.
    lies(jumps, during(1), turned, (place) => moved(landing, [place])[0]!);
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
    expectSamePicture(pictureAt(during(1, { progress: 1 })), pictureAt(coming(2, 0)));
  });
});

describe('the frame', () => {
  const shapes: FoldVideoShape[] = ['square', 'wide', 'tall'];
  const { sceneAt, pictureAt, placesIn } = videoOf(stillOf(SHEET), STORY);

  it.each(shapes)(
    'keeps all of the paper in a %s picture, however the model is turned',
    (shape) => {
      const size = FOLD_VIDEO_SIZES[shape];
      const phone = isFoldVideoForPhone(size);
      const sights = [
        { captions: true, pattern: null },
        { captions: false, pattern: null },
        { captions: true, pattern: foldVideoPatternPlace(size) },
      ];
      for (const sight of sights) {
        for (const orbit of ORBITS) {
          const seen = look({ ...sight, orbit, phone });
          const { paper, clear } = foldVideoLayout(seen, size);
          STORY.forEach((legs, step) => {
            expectInside(pictureAt(during(step), seen, size), paper);
            for (const fold of legs.keys()) {
              for (const progress of [0, 0.125, 0.25, 0.5, 0.75, 1])
                expectInside(pictureAt(during(step, { fold, progress }), seen, size), clear);
            }
          });
          const ends = leaving(STORY.length - 1, 1, null);
          expectInside(pictureAt(ends, seen, size), paper);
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
        expectInside(dense.pictureAt(during(0, { progress }), look({ orbit })), ROOM.clear);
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

  it('holds still from the first fold of a step to its last, however far they reach', () => {
    const strip = SHEET.map(([x, y]): Place => [x * 0.5, y, 0]);
    // A flap that comes over, one that goes out to twice the width, and one that goes there and back.
    const steps = [[foldAt(SHEET, 0.75)], [cutTo(strip)], [openingOut(strip)], foldAndUnfold(0.9)];
    const video = videoOf(stillOf(SHEET), steps);
    const still = [leftOf(0.75), null, [...SHEET.keys()], leftOf(0.9)];
    for (const orbit of ORBITS) {
      const seen = look({ orbit });
      steps.forEach((legs, step) => {
        const { shot } = video.sceneAt(during(step), seen);
        for (const fold of legs.keys()) {
          for (const progress of [0, 0.3, 0.7, 1])
            expect(video.sceneAt(during(step, { fold, progress }), seen).shot).toEqual(shot);
        }
        const corners = still[step];
        if (corners)
          expectSamePicture(
            corners.map((k) => video.pictureAt(during(step), seen)[k]!),
            corners.map((k) => video.pictureAt(during(step, { progress: 0.5 }), seen)[k]!)
          );
      });
    }
  });

  it('leaves the paper where it is from one step to the next that starts on the same', () => {
    const steps = [0.5, 0.25, 0.9].map(foldAndUnfold);
    const { pictureAt } = videoOf(stillOf(SHEET), steps);
    const first = pictureAt(during(0));
    for (const step of [1, 2]) {
      for (const settled of [0, 0.3, 1]) expectSamePicture(pictureAt(coming(step, settled)), first);
      expectSamePicture(pictureAt(landedOf(steps, step)), first);
    }
  });

  /** The steps the camera comes closer for, or stands further off. */
  const resizedFor = (seen: FoldVideoSight) =>
    STORY.flatMap((_, step) => {
      if (step === 0) return [];
      const [from, to] = [coming(step, 0), coming(step, 1)].map(
        (moment) => sceneAt(moment, seen).shot.scale
      );
      return Math.abs(from! / to! - 1) > 1e-6 ? [step] : [];
    });

  it('draws papers that are much of a size at one, and larger from where they are clearly smaller', () => {
    // Half the sheet, and then far less of it.
    expect(resizedFor(look())).toEqual([2, 4]);
  });

  it('changes size for the same steps however the model is turned, so a drag never makes it jump', () => {
    for (const orbit of ORBITS) expect(resizedFor(look({ orbit }))).toEqual([2, 4]);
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
      video.pictureAt(coming(1, 0.5), look({ orbit: { yaw, pitch: 0, roll: 0 } }));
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
      const folds = foldsAt(corner, [x0 + 0.1, x0 + 0.05, x0 + 0.02]);
      const closed = videoOf(stillOf(SHEET), [[cutTo(corner)], ...folds]);
      const opened = videoOf(stillOf(corner), [...folds, [cutTo(SHEET)]]);
      for (const orbit of ORBITS) {
        const seen = look({ orbit });
        for (const [video, step] of [
          [closed, 1],
          [opened, 3],
        ] as const) {
          const [from, to] = [0, 1].map(
            (settled) => video.sceneAt(coming(step, settled), seen).shot
          );
          expect(from!.scale).not.toBeCloseTo(to!.scale, 0);
          for (let k = 0; k <= 10; k += 1)
            expectInside(video.pictureAt(coming(step, k / 10), seen), ROOM.clear);
        }
      }
    }
  });

  it('grows by equal factors in equal times on its way', () => {
    const corner: Place[] = SHEET.map(([x, y]) => [x / 5, y / 5, 0]);
    const video = videoOf(stillOf(SHEET), [[cutTo(corner)], ...foldsAt(corner, [0.1, 0.05, 0.02])]);
    const top = look({ orbit: { yaw: 0, pitch: 0, roll: 0 } });
    const widths = [0, 0.25, 0.5, 0.75, 1].map((settled) => {
      const across = video.pictureAt(coming(1, settled), top).map(([x]) => x);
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
    const last = STORY.length - 1;
    const standing = STORY.flatMap((legs, step) =>
      legs.flatMap((_, fold) => [0, 0.5, 1].map((progress) => during(step, { fold, progress })))
    );
    const moving = STORY.flatMap((legs, step) =>
      step < last ? [leaving(step, 0.5, step + 1, legs.length - 1)] : []
    );
    const reachOf = (moment: FoldVideoMoment) => {
      const scene = sceneAt(moment);
      const { centre, radius } = scene.shot;
      const far = placesIn(scene).map(([x, y, z]) =>
        Math.hypot(x - centre[0], y - centre[1], z - centre[2])
      );
      return Math.max(...far) / radius;
    };
    for (const moment of [...standing, leaving(last, 1, null)])
      expect(reachOf(moment)).toBeLessThan(1);
    // Nearly so while the camera is on its way from one place to another.
    for (const moment of moving) expect(reachOf(moment)).toBeLessThan(1.1);
  });
});

describe('the middle of the picture', () => {
  /** A strip that opens out to one side, among steps that do not. */
  const strip = SHEET.map(([x, y]): Place => [x * 0.5, y, 0]);
  const steps: FoldMotionLeg[][] = [
    ...STORY,
    [cutTo(strip)],
    [openingOut(strip)],
    [cutTo(strip)],
    [foldAt(strip, 0.45)],
    [legOf({ goal_view: BACK })],
  ];
  const video = videoOf(stillOf(SHEET), steps);

  it('is the middle of the paper as every step starts, whatever the steps beside it do', () => {
    for (const orbit of ORBITS) {
      const seen = look({ orbit });
      for (const step of steps.keys())
        expect(offMiddle(video.pictureAt(during(step), seen), seen)).toBeLessThan(1);
    }
  });

  it('is that of a model all the while it is turned', () => {
    for (const [step, fold] of [
      [1, 0],
      [3, 1],
      [steps.length - 1, 0],
    ] as const) {
      const off = [0.5, 1].map((progress) =>
        offMiddle(video.pictureAt(during(step, { fold, progress })))
      );
      // What the fold before it left is brought to the middle as the turn is made.
      expect(off[1]).toBeLessThan(1);
      if (fold === 0) expect(off[0]).toBeLessThan(5);
    }
  });

  it('is that of the paper the video ends on', () => {
    const last = steps.length - 1;
    for (const step of [0, last]) {
      expect(offMiddle(video.pictureAt(leaving(step, 1, null)))).toBeLessThan(1);
      expectSamePicture(
        video.pictureAt(leaving(step, 0, null)),
        video.pictureAt(during(step, { progress: 1 }))
      );
    }
  });
});

describe('a step with a pose', () => {
  const flat = (steps: readonly Partial<FoldVideoStepRead>[]) =>
    videoRead(
      steps.map((step, k) => ({
        ...(k === 0 && { opening: stillOf(SHEET) }),
        legs: [legOf()],
        pose: poseOf(),
        ...step,
      }))
    );
  /** How large and where one picture is drawn, given that it is another moved and resized. */
  function likeness(from: readonly [number, number][], to: readonly [number, number][]) {
    const [ax, bx] = [from, to].map((picture) => picture.map(([x]) => x));
    const wide = (values: number[]) => Math.max(...values) - Math.min(...values);
    const scale = wide(bx!) / wide(ax!);
    const [dx, dy] = [to[0]![0] - scale * from[0]![0], to[0]![1] - scale * from[0]![1]];
    expectSamePicture(
      from.map(([x, y]): [number, number] => [scale * x + dx, scale * y + dy]),
      to
    );
    return scale;
  }

  it('is seen by it and by nothing else, until its folds are made', () => {
    const back = poseOf({ rotation: foldHomeRotation({ flipped: true, rotation: 0.6 }) });
    // Its fold lands in another frame, and turns the model as well.
    const landing = rigid([0, 0, 1], 0.7, [0.3, -0.2, 0]);
    const fold = foldAt(SHEET, 0.75, { landing, goal_view: BACK });
    const { sceneAt } = flat([{ pose: back, legs: [fold] }]);
    for (const orbit of ORBITS) {
      for (const progress of [0, 0.5, 1])
        expect(sceneAt(during(0, { progress }), look({ orbit })).shot.rotation).toEqual(
          back.rotation
        );
    }
  });

  it('is drawn as its own picture was, from as far off', () => {
    const up = foldedOver(SHEET, 0.5, 0.4);
    const rotation = foldHomeRotation({
      ...FRONT,
      tilt: rigid([1, 0, 0], -0.8, [0, 0, 0]).r,
    });
    const origin: Vec3 = [0.4, 0.5, 0.1];
    const own = { rotation, centre: origin, radius: 0.8, scale: 100, principal: [0, 0] } as const;
    const picture = up.map((place) => drawn(own, place));
    const { pictureAt } = flat([
      { opening: stillOf(up), pose: poseOf({ rotation, origin, radius: 0.8 }) },
    ]);
    expect(likeness(picture, pictureAt(during(0)))).toBeGreaterThan(1);
    expect(offMiddle(pictureAt(during(0)))).toBeLessThan(1);
  });

  it('is seen from no nearer than all of its paper can be drawn from', () => {
    const { sceneAt } = flat([{ pose: poseOf({ radius: 0.3 }) }]);
    const { centre, radius } = sceneAt(during(0)).shot;
    for (const [x, y, z] of SHEET)
      expect(Math.hypot(x - centre[0], y - centre[1], z - centre[2])).toBeLessThan(2 * radius);
  });

  it('has its drawing on its paper', () => {
    // The sheet seen from behind, about a point of it that is not its corner.
    const rotation = foldHomeRotation({ flipped: true, rotation: 0.6 });
    const origin: Vec3 = [0.2, 0.7, 0];
    const { pictureAt, planeAt } = flat([{ pose: poseOf({ rotation, origin }) }]);
    const inPlane = SHEET.map(([x, y]) => applyMat3(rotation, [x - origin[0], y - origin[1], 0]));
    expectSamePicture(planeAt(during(0), inPlane), pictureAt(during(0)));
  });

  it('that only turns the model turns it from one to the other, in the middle all the way', () => {
    const turned = foldHomeRotation(BACK);
    const { sceneAt, pictureAt } = flat([
      {},
      { pose: poseOf({ turned }) },
      { pose: poseOf({ rotation: turned }) },
    ]);
    expect(sceneAt(during(1, { progress: 1 })).shot.rotation).toEqual(turned);
    for (const progress of [0, 0.3, 0.5, 0.8, 1])
      expect(offMiddle(pictureAt(during(1, { progress })))).toBeLessThan(5);
    expectSamePicture(pictureAt(during(1, { progress: 1 })), pictureAt(during(2)));
  });

  it('is turned to while the camera is on its way there', () => {
    const next = foldHomeRotation({ flipped: false, rotation: 1.2 });
    const { sceneAt, pictureAt } = flat([{}, { pose: poseOf({ rotation: next }) }]);
    expectSamePicture(pictureAt(coming(1, 0)), pictureAt(during(0, { progress: 1 })));
    expectSamePicture(pictureAt(coming(1, 1)), pictureAt(during(1)));
    const midway = foldHomeRotation({ flipped: false, rotation: 0.6 });
    sceneAt(coming(1, 0.5)).shot.rotation.forEach((value, k) =>
      expect(value).toBeCloseTo(midway[k]!, 9)
    );
    // The words may still be those of the step before.
    expectSamePicture(pictureAt(leaving(0, 0.5)), pictureAt(coming(1, 0.5)));
    // From one that has none, however that is turned.
    const mixed = flat([{ pose: undefined }, { pose: poseOf({ rotation: next }) }]);
    for (const orbit of ORBITS) {
      const seen = look({ orbit });
      expectSamePicture(mixed.pictureAt(coming(1, 1), seen), mixed.pictureAt(during(1), seen));
      expectSamePicture(
        mixed.pictureAt(coming(1, 0), seen),
        mixed.pictureAt(during(0, { progress: 1 }), seen)
      );
    }
  });

  it('that is zoomed has its outline in the middle, as large as there is room for, whatever its paper does', () => {
    const window = windowOf({
      centre: [0.9, 0.3],
      width: 0.3,
      height: 0.2,
      corner: 0.02,
      angle: 0.5,
    });
    const fold = foldAt(SHEET, 0.5);
    const { sceneAt, planeAt } = flat([{}, { pose: poseOf({ window }), legs: [fold] }, {}]);
    const { paper } = ROOM;
    const [cos, sin] = [Math.cos(0.5), Math.sin(0.5)];
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([x, y]): Place => {
      const [across, up] = [0.15 * x!, 0.1 * y!];
      return [0.9 + cos * across - sin * up, 0.3 + sin * across + cos * up, 0];
    });
    const outline = planeAt(during(1), corners);
    expect(offMiddle(outline)).toBeLessThan(1);
    const up = outline.map(([, y]) => y);
    const across = outline.map(([x]) => x);
    const filled = Math.max(
      (Math.max(...up) - Math.min(...up)) / paper.height,
      (Math.max(...across) - Math.min(...across)) / paper.width
    );
    expect(filled).toBeGreaterThan(0.85);
    expect(filled).toBeLessThan(0.95);
    const { shot } = sceneAt(during(1));
    for (const progress of [0.5, 1]) expect(sceneAt(during(1, { progress })).shot).toEqual(shot);
    // Those beside it are as large as they would be without it.
    const beside = flat([{}, {}, {}]).sceneAt(during(0)).shot.scale;
    for (const step of [0, 2]) expect(sceneAt(during(step)).shot.scale).toBeCloseTo(beside, 9);
  });

  it('that has no paper is seen as large as its drawing has room', () => {
    const box = { left: -0.1, right: 0.4, bottom: 0.2, top: 0.6 };
    const { planeAt } = flat([{}, { opening: null, pose: poseOf({ box }) }]);
    const picture = planeAt(during(1), [
      [box.left, box.bottom, 0],
      [box.right, box.top, 0],
    ]);
    expect(offMiddle(picture)).toBeLessThan(1);
    expectInside(picture, ROOM.paper);
    expect(picture[1]![0] - picture[0]![0]).toBeGreaterThan(0.85 * ROOM.paper.width);
  });

  it('that starts on another paper starts the film’s frame, and its size, anew', () => {
    const small = SHEET.map(([x, y]): Place => [5 + x / 10, y / 10, 0]);
    const turned = legOf({ landing: rigid([0, 0, 1], 0.7, [0.3, -0.2, 0]) });
    const { pictureAt } = flat([{ legs: [turned] }, { opening: stillOf(small) }]);
    expect(likeness(pictureAt(during(0)), pictureAt(during(1)))).toBeCloseTo(1, 2);
  });

  it('needs a pose where it has no paper', () => {
    expect(() => videoRead([{ opening: null, legs: [legOf()] }])).toThrow(Error);
  });
});
