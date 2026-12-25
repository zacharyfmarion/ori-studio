/**
 * Where a video is seen from (`implementation-plans/fold-video-export.md`,
 * section 3).
 *
 * Three frames, each turned and shifted from the next:
 *
 * - **the paper's own**: the frame its places are given in, which a step can
 *   leave for another (`FoldMotionLeg.landing`);
 * - **the film's**: the frame of the paper before the first step. Paper that
 *   stays put stays put in it, whatever its own frame does;
 * - **the view's**: the film's as a step's own view shows it, x right, y up,
 *   z toward the eye. The viewer's orbit turns the model from there.
 *
 * Every step starts with its paper in the middle of the picture. The camera
 * stays there while paper moves, so what keeps still is seen to, and slides
 * only as far as a flap that would leave the picture needs. It goes along with
 * paper that jumps to where it lands and with a model that turns, and in the
 * rest between two steps to the middle of what has become of the paper. Steps
 * whose papers are much of a size are drawn at one size.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import { easeInOutSine } from '../../lib/foldMotion/foldPlayback';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../paper3d/folded3dFrame';
import {
  applyMat3,
  foldHomeRotation,
  foldOrbitRotation,
  type Vec3,
} from '../canvas/placed/foldPlacedCamera';
import {
  composeFrameMotion,
  FOLD_NO_MOTION,
  foldFrameMotionOf,
  foldRotationToward,
  invertFrameMotion,
  type FoldFrameMotion,
} from '../canvas/placed/foldPlacedViews';
import type { FoldMotionLeg, FoldMovingPaper, FoldStill } from '../engine/foldEngineMotionWire';
import { momentAt } from './foldMovingMesh';
import type { FoldVideoLook, FoldVideoMarksPlace, FoldVideoShot, FoldVideoSize } from './foldVideo';
import { ballAround, joinPoints, outerPoints, type FoldVideoPoints } from './foldVideoExtent';
import { foldVideoLayout, type FoldVideoBox } from './foldVideoLayout';
import type { FoldVideoMoment } from './foldVideoPlan';

/** The room kept around the paper, as a share of its box's shorter side. */
const MARGIN = 0.05;
/** Paper that reaches less than this share of what the furthest reaching step beside it does is drawn too small at the same size. */
const SMALLEST = 0.75;
/** How much more than the picture holds a step may show in all: the camera slides after a flap that swings far out, where drawing the paper smaller for one step would be a zoom out and in. */
const SLIDE = 0.3;
/** How much larger than its whole reach would fill the box a model may be drawn: seen end on it is short, and turning it would zoom in and out. */
const LARGEST = 1.5;
/** The furthest of the points kept can be this much short of the furthest there is (`outerPoints`). */
const SLACK = 1.01;
/** How many parts of a fold the camera looks at it in. */
const PARTS = 16;
/** How many of them it slides ahead of a flap that needs the room, and as many again to do it gently. */
const AHEAD = 2;
/** How far through a fold its paper cuts to where it lands: it is seen before too, with the words up. */
const CUT_AT = 0.15;

// ---------------------------------------------------------------------------
// What is kept of a step

/** What the camera keeps of one fold. */
interface LegReach {
  /** Its paper moves, jumps to where it lands, or only turns with the model. */
  paper: 'moves' | 'jumps' | 'stays';
  /** The home camera of the state it lands. */
  home: Mat3;
  /** The frame of the state before it, in the frame of the state it lands. */
  landing: FoldFrameMotion;
  /** How far its paper reaches at each of {@link PARTS} on its way, its start and its end included; where it does not move, only as it lies. */
  way: readonly FoldVideoPoints[];
}

/** What the camera keeps of a step once its paper is in: its views, how its frame moves, and how far its paper reaches. */
export interface FoldVideoReach {
  legs: readonly LegReach[];
}

export function foldVideoReach(legs: readonly FoldMotionLeg[]): FoldVideoReach {
  return {
    legs: legs.map(({ paper, cut, landing, goal_view }) => ({
      paper: paper ? (cut ? 'jumps' : 'moves') : 'stays',
      home: foldHomeRotation(goal_view),
      landing: foldFrameMotionOf(landing),
      way: paper ? (cut ? [reachAt(paper, 1)] : partsOf((share) => reachAt(paper, share))) : [],
    })),
  };
}

/** One for the start of a fold and one for the end of each of its parts. */
const partsOf = <T>(made: (share: number) => T): T[] =>
  Array.from({ length: PARTS + 1 }, (_, part) => made(part / PARTS));

/** How far a paper reaches `progress` of the way along, between the two moments nearest to it. */
function reachAt({ places, moments }: FoldMovingPaper, progress: number): FoldVideoPoints {
  const stride = places.length / moments.length;
  const at = momentAt(moments, progress);
  const here = Math.floor(at) * stride;
  const next = at % 1 > 0 ? here + stride : here;
  const points = new Float64Array(stride);
  for (let k = 0; k < stride; k += 1)
    points[k] = places[here + k]! + (at % 1) * (places[next + k]! - places[here + k]!);
  return outerPoints(points);
}

// ---------------------------------------------------------------------------
// The track

/** A paper by the step and the fold it is of; null for the paper before the first step. */
export type FoldVideoPaperName = { step: number; leg: number } | null;

/** A paper, where its own frame lies in the film's, and how far it reaches there once it is at rest. */
interface PlacedPaper {
  name: FoldVideoPaperName;
  frame: FoldFrameMotion;
  rest: FoldVideoPoints;
}

/** A fold as the camera follows it. */
interface TrackLeg {
  paper: LegReach['paper'];
  /** Where the frame of the state it leads from lies in the film's. */
  state: FoldFrameMotion;
  /** What the film's frame is seen by, before it and after it. */
  start: Mat3;
  goal: Mat3;
  /** What lies there before it, and what is drawn once it is under way. */
  before: PlacedPaper;
  after: PlacedPaper;
}

/** What a step shows, from the middle of all of it, in the view's frame. */
interface StepSights {
  /** The point of the film's frame the eye is on: it stays put as the model turns. */
  centre: Vec3;
  /** How far the step reaches from it. */
  radius: number;
  /** How far its paper does from its own middle: what sets the size it is drawn at. */
  reach: number;
  /** Its paper before its first fold, and after its last. */
  before: FoldVideoPoints;
  after: FoldVideoPoints;
  /** What shows while the camera is held: at the start of the step, its marks among it, and at the end of each part of every fold but one it goes along with. */
  held: readonly FoldVideoPoints[];
  /** All of that together. */
  heldAll: FoldVideoPoints;
  /** The step's last fold, where the camera goes along with it. */
  followed: FollowedLeg | null;
}

/** A fold in which no paper moves: it jumps to where it lands, or only turns with the model. */
interface FollowedLeg {
  /** Its paper at its start and at the end of each of its parts. */
  way: readonly FoldVideoPoints[];
  /** How far the camera has gone, at each of them, from where it stood to the middle of the paper. */
  gone: readonly number[];
}

interface TrackStep extends StepSights {
  legs: readonly TrackLeg[];
  group: TrackGroup;
  /** Where the middle of the picture was along its way when last asked, and for what. */
  course: Asked<readonly Spot[]> | null;
}

/** Steps drawn at one size. */
interface TrackGroup {
  /** How far any of them reaches, which sets how far off the eye stands. */
  radius: number;
  reach: number;
  sights: StepSights[];
  /** The size they were drawn at when last asked, and for what. */
  scale: Asked<number> | null;
}

/** An answer and what it was for: a film asks for the same one thousands of times. */
interface Asked<T> {
  of: string;
  answer: T;
}

/** Where every step of a video is seen from. */
export interface FoldVideoTrack {
  steps: readonly TrackStep[];
}

/** Where every step is seen from. `opening` is the paper before the first; `marks` are those of each step that show, if any do. */
export function foldVideoTrack(
  opening: FoldStill,
  steps: readonly FoldVideoReach[],
  marks: readonly (FoldVideoMarksPlace | undefined)[] = []
): FoldVideoTrack {
  let group: TrackGroup | null = null;
  let least = Infinity;
  return {
    steps: followSteps(opening, steps).map((legs, step) => {
      const sights = sightsOf(legs, steps[step]!.legs, marks[step]);
      const { radius, reach } = sights;
      const furthest = Math.max(reach, group?.reach ?? 0);
      least = Math.min(least, reach);
      if (!group || least < SMALLEST * furthest) {
        group = { radius, reach, sights: [], scale: null };
        least = reach;
      }
      group.radius = Math.max(radius, group.radius);
      group.reach = Math.max(reach, group.reach);
      group.sights.push(sights);
      return { ...sights, legs, group, course: null };
    }),
  };
}

/** Each step's folds in the film's frame. */
function followSteps(
  opening: FoldStill,
  steps: readonly FoldVideoReach[]
): (readonly TrackLeg[])[] {
  let lying: PlacedPaper = {
    name: null,
    frame: FOLD_NO_MOTION,
    rest: reachAt(opening.paper, 1),
  };
  // The frame of the state the film has come to. Paper that has moved still lies in the one before.
  let state = FOLD_NO_MOTION;
  let view = foldHomeRotation(opening.view);
  return steps.map((reach, step) =>
    reach.legs.map((leg, index): TrackLeg => {
      const landed = composeFrameMotion(invertFrameMotion(leg.landing), state);
      const [start, goal] = [view, viewOfFilm(leg.home, landed)];
      const before = lying;
      if (leg.paper !== 'stays') {
        const frame = leg.paper === 'jumps' ? landed : state;
        const rest = placed(leg.way.at(-1)!, frame);
        lying = { name: { step, leg: index }, frame, rest };
      }
      const from = state;
      state = landed;
      view = goal;
      return { paper: leg.paper, state: from, start, goal, before, after: lying };
    })
  );
}

/** A state's home camera, as a view of the film's frame. */
const viewOfFilm = (home: Mat3, state: FoldFrameMotion) =>
  multiplyMat3(home, transposeMat3(state.r));

function sightsOf(
  legs: readonly TrackLeg[],
  reaches: readonly LegReach[],
  marks: FoldVideoMarksPlace | undefined
): StepSights {
  const [first, last] = [legs[0]!, legs.at(-1)!];
  /** What shows at each part of a fold, in the film's frame, and the view it is in then. */
  const ways = legs.map((leg, k) =>
    partsOf((share) => {
      const moving = leg.paper === 'moves' ? reaches[k]!.way[share * PARTS] : undefined;
      return {
        points: moving ? placed(moving, leg.after.frame) : leg.after.rest,
        view: viewAt(leg, share),
      };
    })
  );
  const all = [first.before.rest, ...ways.flat().map(({ points }) => points)];
  const { centre, radius } = ballAround(outerPoints(joinPoints(all)));
  const seenBy = (view: Mat3, points: FoldVideoPoints) => {
    const [x, y, z] = applyMat3(view, centre);
    return placed(points, { r: view, t: [-x, -y, -z] });
  };
  const before = seenBy(first.start, first.before.rest);
  const after = seenBy(last.goal, last.after.rest);
  const seen = ways.map((way) => way.map(({ view, points }) => seenBy(view, points)));
  const marked = marks ? placed(cornersOf(marks), picturedIn(first, centre)) : NO_POINTS;
  // Both papers show as a step starts: the one it leaves, and the one a jump comes to.
  const start = outerPoints(joinPoints([before, seen[0]![0]!, marked]));
  const followed = last.paper === 'moves' ? null : seen.at(-1)!;
  // One fold ends as the next one starts.
  const held = [start, ...seen.slice(0, followed ? -1 : undefined).flatMap((way) => way.slice(1))];
  return {
    centre,
    radius: radius * SLACK,
    reach: Math.max(ballAround(before).radius, ballAround(after).radius, radius / (1 + SLIDE)),
    before,
    after,
    held,
    heldAll: outerPoints(joinPoints(held)),
    followed: followed && { way: followed, gone: partsOf((share) => goneAt(last, share)) },
  };
}

/** Where a step's own flat picture, x right and y up, lies in the view it starts in, from `centre`. */
function picturedIn({ state, start }: TrackLeg, [x, y, z]: Vec3): FoldFrameMotion {
  const [a, b, c] = state.t;
  return { r: FOLD_NO_MOTION.r, t: applyMat3(start, [a - x, b - y, c - z]) };
}

const NO_POINTS = new Float64Array();

const cornersOf = ({ left, right, bottom, top }: FoldVideoMarksPlace) =>
  Float64Array.of(left, bottom, 0, right, bottom, 0, left, top, 0, right, top, 0);

/** Points taken through `x ↦ r x + t`. */
function placed(points: FoldVideoPoints, { r, t }: FoldFrameMotion): FoldVideoPoints {
  const moved = new Float64Array(points.length);
  for (let at = 0; at < points.length; at += 3) {
    const x = points[at]!;
    const y = points[at + 1]!;
    const z = points[at + 2]!;
    moved[at] = r[0] * x + r[1] * y + r[2] * z + t[0];
    moved[at + 1] = r[3] * x + r[4] * y + r[5] * z + t[1];
    moved[at + 2] = r[6] * x + r[7] * y + r[8] * z + t[2];
  }
  return moved;
}

// ---------------------------------------------------------------------------
// One picture

/** What a picture shows: a paper, how far along it is, and where it is seen from. */
export interface FoldVideoScene {
  paper: FoldVideoPaperName;
  /** The paper's own progress: 1 where it is at rest, whatever its step is doing. */
  progress: number;
  shot: FoldVideoShot;
  /** The same shot of the step's flat picture, which its marks are laid on (`FoldVideoMarks`), as the step starts. */
  picture: FoldVideoShot;
}

/** What a video shows at one moment. */
export function foldVideoShotAt(
  { steps }: FoldVideoTrack,
  { step, fold, progress, camera }: FoldVideoMoment,
  look: FoldVideoLook,
  size: FoldVideoSize
): FoldVideoScene {
  const leg = steps[step]?.legs[fold];
  if (!leg) throw new RangeError(`no fold ${fold} in step ${step}`);
  const shown = shownBy(leg, progress);

  const orbit = foldOrbitRotation(look.orbit);
  const { paper: box } = foldVideoLayout(look, size);
  const finder: Viewfinder = { orbit, box, size, of: [box.width, box.height, ...orbit].join() };
  const view = multiplyMat3(orbit, shown.view);
  const { from, to, settled } = camera;
  const aim =
    from === to
      ? aimAt(steps[from]!, fold + progress, finder)
      : aimBetween(
          aimAt(steps[from]!, Infinity, finder),
          to === null ? aimAtLanded(steps[from]!, finder) : aimAt(steps[to]!, 0, finder),
          settled,
          view
        );

  const { frame, name } = shown.paper;
  const { r, t } = invertFrameMotion(frame);
  const [x, y, z] = applyMat3(r, aim.centre);
  const [a, b, c] = picturedIn(steps[step]!.legs[0]!, aim.centre).t;
  return {
    paper: name,
    progress: shown.progress,
    shot: {
      ...aim,
      rotation: multiplyMat3(view, frame.r),
      centre: [x + t[0], y + t[1], z + t[2]],
    },
    picture: { ...aim, rotation: orbit, centre: [-a, -b, -c] },
  };
}

/** What is drawn `progress` of the way through a fold, and the view of the film's frame then. */
function shownBy(
  leg: TrackLeg,
  progress: number
): { paper: PlacedPaper; progress: number; view: Mat3 } {
  if (leg.paper === 'jumps' && progress < CUT_AT)
    return { paper: leg.before, progress: 1, view: leg.start };
  return {
    paper: leg.after,
    progress: leg.paper === 'moves' ? progress : 1,
    view: viewAt(leg, progress),
  };
}

/** The view a fold is seen in `progress` of the way through it. */
const viewAt = ({ start, goal }: TrackLeg, progress: number) =>
  foldRotationToward(start, goal, progress);

/** How far the camera has gone along with a fold `progress` of the way through it: not before its paper has cut to where it lands. */
const goneAt = ({ paper }: TrackLeg, progress: number) =>
  paper === 'jumps' ? easeInOutSine((progress - CUT_AT) / (1 - CUT_AT)) : progress;

/** What the viewer looks through: the part of the picture the paper is drawn in, and how the model is turned in it. */
interface Viewfinder {
  orbit: Mat3;
  box: FoldVideoBox;
  size: FoldVideoSize;
  /** Names the box's sides and the orbit. */
  of: string;
}

/** Where the camera stands and how large it draws: a shot, but for the paper's own frame. `centre` is the film's. */
type Aim = Omit<FoldVideoShot, 'rotation'>;

/** Across and up in the picture from where a step's `centre` is drawn, in the paper's units at its depth. */
type Spot = readonly [number, number];

/** The camera at a step, so many `folds` of the way through it: 1.5 is halfway through its second. */
function aimAt(step: TrackStep, folds: number, finder: Viewfinder): Aim {
  const course = courseOf(step, finder);
  const at = Math.min(folds * PARTS, course.length - 1);
  const [here, next] = [course[Math.floor(at)]!, course[Math.ceil(at)]!];
  return aimOn(step, partWay(here, next, at % 1), finder);
}

/** The camera on what a step comes to. */
function aimAtLanded(step: TrackStep, finder: Viewfinder): Aim {
  return aimOn(step, middleOf(extentOf(step.after, finder.orbit, eyeOf(step.group))), finder);
}

/** The camera that draws a step at its group's size, with `middle` in the middle of the box. */
function aimOn({ centre, group }: TrackStep, middle: Spot, finder: Viewfinder): Aim {
  const { box, size } = finder;
  const scale = scaleOf(group, finder);
  return {
    centre,
    radius: group.radius,
    scale,
    principal: [
      box.x + (box.width - size.width) / 2 - scale * middle[0],
      box.y + (box.height - size.height) / 2 + scale * middle[1],
    ],
  };
}

/** Where the middle of the picture is at the start of a step and at the end of each part of every fold. */
function courseOf(step: TrackStep, finder: Viewfinder): readonly Spot[] {
  if (step.course?.of !== finder.of)
    step.course = { of: finder.of, answer: courseIn(step, finder) };
  return step.course.answer;
}

function courseIn(step: TrackStep, finder: Viewfinder): readonly Spot[] {
  const { group, before, held, followed } = step;
  const scale = scaleOf(group, finder);
  const [width, height] = roomIn(finder.box);
  const room: Spot = [width / scale, height / scale];
  const extent = (points: FoldVideoPoints) => extentOf(points, finder.orbit, eyeOf(group));
  const start = middleOf(extent(before));
  const spots = slideOf(start, held.map(extent), room);
  if (!followed) return spots;
  const from = spots.at(-1)!;
  const extents = followed.way.map(extent);
  const [x, y] = middleOf(extents[0]!);
  const along = extents.map((seen, part) => {
    const [across, up] = middleOf(seen);
    const left = 1 - followed.gone[part]!;
    return heldIn([across + (from[0] - x) * left, up + (from[1] - y) * left], seen, room);
  });
  return [...spots, ...along.slice(1)];
}

/** The middle of a picture of `room` that shows each extent of a step in turn: at `start`, but for what would leave it, which it slides to ahead of time and gently. */
function slideOf(start: Spot, extents: readonly Extent[], room: Spot): readonly Spot[] {
  const off = (spot: Spot, axis: 0 | 1) => Math.abs(spot[axis] - start[axis]);
  const further = (a: Spot, b: Spot): Spot => [
    off(b, 0) > off(a, 0) ? b[0] : a[0],
    off(b, 1) > off(a, 1) ? b[1] : a[1],
  ];
  const near = (spots: readonly Spot[], part: number) =>
    spots.slice(Math.max(0, part - AHEAD), part + AHEAD + 1);
  const needed = extents.map((extent) => heldIn(start, extent, room));
  const early = needed.map((_, part) => near(needed, part).reduce(further));
  return extents.map((extent, part) => {
    const spots = near(early, part);
    const mean = (axis: 0 | 1) => spots.reduce((sum, spot) => sum + spot[axis], 0) / spots.length;
    // None of it before the paper moves.
    const spot = partWay(start, [mean(0), mean(1)], Math.min(1, part / AHEAD));
    return heldIn(spot, extent, room);
  });
}

const partWay = (from: Spot, to: Spot, share: number): Spot => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
];

const eyeOf = ({ radius }: TrackGroup) => radius * FOLDED_3D_CAMERA_DISTANCE_FACTOR;

/** The largest a group can be drawn with each thing any of its steps shows in the box. */
function scaleOf(group: TrackGroup, { orbit, box, of }: Viewfinder): number {
  if (group.scale?.of !== of) {
    const [width, height] = roomIn(box);
    const largestOf = (points: FoldVideoPoints) => {
      const { left, right, bottom, top } = extentOf(points, orbit, eyeOf(group));
      return Math.min(width / (right - left), height / (top - bottom));
    };
    let answer = (LARGEST * Math.max(width, height)) / (2 * group.reach);
    for (const { held, heldAll, followed } of group.sights) {
      const still = largestOf(heldAll);
      // Too much to see at once: each part of it, then, with the camera sliding from one to the next.
      if (still < answer) answer = Math.min(answer, (1 + SLIDE) * still, ...held.map(largestOf));
      if (followed) answer = Math.min(answer, ...followed.way.map(largestOf));
    }
    group.scale = { of, answer };
  }
  return group.scale.answer;
}

/** The width and the height of the box within its margins. */
function roomIn({ width, height }: FoldVideoBox): Spot {
  const margins = 2 * MARGIN * Math.min(width, height);
  return [width - margins, height - margins];
}

interface Extent {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** How far points are drawn across and up, turned by `turn` and seen from `eye` off. */
function extentOf(points: FoldVideoPoints, turn: Mat3, eye: number): Extent {
  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  for (let at = 0; at < points.length; at += 3) {
    const x = points[at]!;
    const y = points[at + 1]!;
    const z = points[at + 2]!;
    const nearness = eye / (eye - (turn[6] * x + turn[7] * y + turn[8] * z));
    const across = (turn[0] * x + turn[1] * y + turn[2] * z) * nearness;
    const up = (turn[3] * x + turn[4] * y + turn[5] * z) * nearness;
    left = Math.min(left, across);
    right = Math.max(right, across);
    bottom = Math.min(bottom, up);
    top = Math.max(top, up);
  }
  return { left, right, bottom, top };
}

const middleOf = ({ left, right, bottom, top }: Extent): Spot => [
  (left + right) / 2,
  (bottom + top) / 2,
];

/** The nearest to `middle` a picture of `room` can have its own with all of `extent` in it. */
function heldIn(middle: Spot, { left, right, bottom, top }: Extent, room: Spot): Spot {
  return [
    between(right - room[0] / 2, middle[0], left + room[0] / 2),
    between(top - room[1] / 2, middle[1], bottom + room[1] / 2),
  ];
}

/** `value`, or the end nearest to it; halfway between ends that have crossed by a rounding. */
const between = (least: number, value: number, most: number) =>
  least > most ? (least + most) / 2 : Math.min(most, Math.max(least, value));

/**
 * The camera `settled` of the way from one place to another, what it draws
 * changing size by equal factors in equal times. Every point goes from where
 * one draws it to where the other does along a straight line, so nothing that
 * both have in the picture leaves it on the way.
 */
function aimBetween(from: Aim, to: Aim, settled: number, camera: Mat3): Aim {
  const [a, b] = [lensOf(from, camera), lensOf(to, camera)];
  // The middle of the smaller place is in front of either eye. That of the larger can lie behind the other's.
  const { centre } = from.radius < to.radius ? from : to;
  const share = shareOfSize(a, b, settled, applyMat3(camera, centre)[2]);
  const mixed = (one: number, other: number) => one + (other - one) * share;
  const radius = mixed(from.radius, to.radius);
  const distance = radius * FOLDED_3D_CAMERA_DISTANCE_FACTOR;
  const [focal, eye] = [mixed(a.focal, b.focal), mixed(a.eye, b.eye)];
  const x = mixed(from.principal[0], to.principal[0]);
  const y = mixed(from.principal[1], to.principal[1]);
  return {
    centre: applyMat3(transposeMat3(camera), [
      (x * eye - mixed(a.origin[0], b.origin[0])) / focal,
      (mixed(a.origin[1], b.origin[1]) - y * eye) / focal,
      eye - distance,
    ]),
    radius,
    scale: focal / distance,
    principal: [x, y],
  };
}

/** What a camera draws of the film's origin before dividing by its depth: numbers that blend in straight lines. */
interface Lens {
  /** How many pixels a unit is at a depth of one. */
  focal: number;
  /** The origin's depth: how far the eye stands from it along the line of sight. */
  eye: number;
  /** Where the origin is drawn from the picture's middle, right and down, times its depth. */
  origin: readonly [number, number];
}

function lensOf({ centre, radius, scale, principal }: Aim, camera: Mat3): Lens {
  const [across, up, near] = applyMat3(camera, centre);
  const distance = radius * FOLDED_3D_CAMERA_DISTANCE_FACTOR;
  const focal = scale * distance;
  const eye = near + distance;
  return {
    focal,
    eye,
    origin: [principal[0] * eye - focal * across, principal[1] * eye + focal * up],
  };
}

/** The share of the way from `a` to `b` at which a thing `near` along the line of sight has done `settled` of its growth. */
function shareOfSize(a: Lens, b: Lens, settled: number, near: number): number {
  const [start, end] = [a.eye - near, b.eye - near];
  const growth = Math.log(b.focal / end / (a.focal / start));
  const grown = growth === 0 ? settled : Math.expm1(growth * settled) / Math.expm1(growth);
  return (start * grown) / (start * grown + end * (1 - grown));
}
