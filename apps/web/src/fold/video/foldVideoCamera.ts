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
 * Steps whose papers are much of a size are seen from one place. Between two
 * such groups the camera moves while the next step's words come up, and never
 * while paper does.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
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
import type { FoldVideoLook, FoldVideoShot, FoldVideoSize } from './foldVideo';
import { ballAround, joinPoints, outerPoints, type FoldVideoPoints } from './foldVideoExtent';
import { foldVideoLayout, type FoldVideoBox } from './foldVideoLayout';
import type { FoldVideoMoment } from './foldVideoPlan';

/** The room kept around the paper, as a share of its box's shorter side. */
const MARGIN = 0.05;
/** Paper that reaches less than this share of what its group does is drawn too small in it. */
const SMALLEST = 0.8;
/** How much larger than its whole reach would fill the box a model may be drawn: seen end on it is short, and turning it would zoom in and out. */
const LARGEST = 1.5;
/** The furthest of the points kept can be this much short of the furthest there is (`outerPoints`). */
const SLACK = 1.01;
/** How many steps of a turn the picture is fitted on. */
const TURN_STEPS = 12;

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
  /** How far its paper reaches on its way, and where it comes to rest. */
  way: FoldVideoPoints;
  rest: FoldVideoPoints;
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
      way: paper ? outerPoints(placesOnTheWay(paper)) : new Float64Array(),
      rest: paper ? outerPoints(placesAtRest(paper)) : new Float64Array(),
    })),
  };
}

/** A corner that has gone no further than this has not moved, in sheet units. */
const STILL = 1e-4;

/** Every place each corner is at on its way; one that stays put, once. */
function placesOnTheWay({ places, moments }: FoldMovingPaper): FoldVideoPoints {
  const stride = places.length / moments.length;
  const kept = new Float64Array(places.length);
  let next = 0;
  for (let corner = 0; corner < stride; corner += 3) {
    const first = next;
    for (let at = corner; at < places.length; at += stride) {
      const x = places[at]!;
      const y = places[at + 1]!;
      const z = places[at + 2]!;
      const moved =
        next === first ||
        Math.abs(x - kept[next - 3]!) > STILL ||
        Math.abs(y - kept[next - 2]!) > STILL ||
        Math.abs(z - kept[next - 1]!) > STILL;
      if (!moved) continue;
      kept[next] = x;
      kept[next + 1] = y;
      kept[next + 2] = z;
      next += 3;
    }
  }
  return kept.slice(0, next);
}

function placesAtRest({ places, moments }: FoldMovingPaper): FoldVideoPoints {
  return Float64Array.from(places.subarray(places.length - places.length / moments.length));
}

// ---------------------------------------------------------------------------
// The track

/** A paper by the step and the fold it is of; null for the paper before the first step. */
export type FoldVideoPaperName = { step: number; leg: number } | null;

/** A paper, and where its own frame lies in the film's. */
interface PlacedPaper {
  name: FoldVideoPaperName;
  frame: FoldFrameMotion;
  rest: FoldVideoPoints;
}

/** A fold as the camera follows it. */
interface TrackLeg {
  paper: LegReach['paper'];
  /** What the film's frame is seen by, before it and after it. */
  start: Mat3;
  goal: Mat3;
  /** What lies there before it, and what is drawn once it is under way. */
  before: PlacedPaper;
  after: PlacedPaper;
}

/** Points of the film's frame, and every view they are shown in. */
interface Sight {
  points: FoldVideoPoints;
  views: readonly Mat3[];
}

/** Steps seen from one place. */
interface TrackGroup {
  /** What stays put as the model turns, in the film's frame, and how far the paper reaches from it. */
  centre: Vec3;
  radius: number;
  /** Everything the group shows, from `centre`, in the view's frame. */
  seen: FoldVideoPoints;
}

/** Where every step of a video is seen from. */
export interface FoldVideoTrack {
  steps: readonly { legs: readonly TrackLeg[]; group: number }[];
  groups: readonly TrackGroup[];
}

/** Where every step is seen from. `opening` is the paper before the first. */
export function foldVideoTrack(
  opening: FoldStill,
  steps: readonly FoldVideoReach[]
): FoldVideoTrack {
  const tracked: { legs: readonly TrackLeg[]; group: number }[] = [];
  const groups: TrackGroup[] = [];
  let group: Gathered | null = null;
  for (const { legs, sights } of followSteps(opening, steps)) {
    const wider: Gathered | null = group && gatherInto(group, sights);
    if (group && !wider) groups.push(seenFromOnePlace(group));
    group = wider ?? gather(sights);
    tracked.push({ legs, group: groups.length });
  }
  if (group) groups.push(seenFromOnePlace(group));
  return { steps: tracked, groups };
}

/** Each step's folds in the film's frame, and everything the step shows. */
function followSteps(
  opening: FoldStill,
  steps: readonly FoldVideoReach[]
): { legs: readonly TrackLeg[]; sights: readonly Sight[] }[] {
  let lying: PlacedPaper = {
    name: null,
    frame: FOLD_NO_MOTION,
    rest: outerPoints(placesAtRest(opening.paper)),
  };
  // The frame of the state the film has come to. Paper that has moved still lies in the one before.
  let state = FOLD_NO_MOTION;
  // The view it has come to. Carried on, since an imported pattern's `start_view` is not of what came before it.
  let view = foldHomeRotation(opening.view);
  return steps.map((reach, step) => {
    const legs = reach.legs.map((leg, index): TrackLeg => {
      const landed = composeFrameMotion(invertFrameMotion(leg.landing), state);
      const [start, goal] = [view, viewOfFilm(leg.home, landed)];
      const before = lying;
      if (leg.paper !== 'stays') {
        const frame = leg.paper === 'jumps' ? landed : state;
        lying = { name: { step, leg: index }, frame, rest: leg.rest };
      }
      state = landed;
      view = goal;
      return { paper: leg.paper, start, goal, before, after: lying };
    });
    return { legs, sights: legs.flatMap((leg, index) => sightsOf(leg, reach.legs[index]!.way)) };
  });
}

/** A state's home camera, as a view of the film's frame. */
const viewOfFilm = (home: Mat3, state: FoldFrameMotion) =>
  multiplyMat3(home, transposeMat3(state.r));

function sightsOf({ paper, start, goal, before, after }: TrackLeg, way: FoldVideoPoints): Sight[] {
  const lying = placed(before.rest, before.frame);
  if (paper === 'stays') return [{ points: lying, views: viewsBetween(start, goal) }];
  if (paper === 'moves')
    return [{ points: placed(way, after.frame), views: viewsBetween(start, goal) }];
  return [
    { points: lying, views: [start] },
    { points: placed(after.rest, after.frame), views: [goal] },
  ];
}

/** The views a turn passes through; one where nothing turns. */
function viewsBetween(start: Mat3, goal: Mat3): Mat3[] {
  if (foldRotationToward(start, goal, 0.5) === start) return [goal];
  return Array.from({ length: TURN_STEPS + 1 }, (_, k) =>
    foldRotationToward(start, goal, k / TURN_STEPS)
  );
}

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
// Groups

/** Steps on their way to being a group. */
interface Gathered {
  sights: readonly Sight[];
  points: FoldVideoPoints;
  /** How far the step reaches that reaches least. */
  least: number;
}

function gather(sights: readonly Sight[]): Gathered {
  const points = outerPoints(joinPoints(sights.map((sight) => sight.points)));
  return { sights, points, least: ballAround(points).radius };
}

/** The group with one more step in it; null where one of them would then be drawn too small. */
function gatherInto(group: Gathered, sights: readonly Sight[]): Gathered | null {
  const step = gather(sights);
  const points = outerPoints(joinPoints([group.points, step.points]));
  const least = Math.min(group.least, step.least);
  return least < SMALLEST * ballAround(points).radius
    ? null
    : { sights: [...group.sights, ...sights], points, least };
}

function seenFromOnePlace({ sights, points }: Gathered): TrackGroup {
  const { centre, radius } = ballAround(points);
  const seen = sights.flatMap((sight) =>
    sight.views.map((view) => {
      const [x, y, z] = applyMat3(view, centre);
      return placed(sight.points, { r: view, t: [-x, -y, -z] });
    })
  );
  return { centre, radius: radius * SLACK, seen: outerPoints(joinPoints(seen)) };
}

// ---------------------------------------------------------------------------
// One picture

/** What a picture shows: a paper, how far along it is, and where it is seen from. */
export interface FoldVideoScene {
  paper: FoldVideoPaperName;
  /** The paper's own progress: 1 where it is at rest, whatever its step is doing. */
  progress: number;
  shot: FoldVideoShot;
}

/** What a video shows at one moment. */
export function foldVideoShotAt(
  { steps, groups }: FoldVideoTrack,
  moment: FoldVideoMoment,
  look: FoldVideoLook,
  size: FoldVideoSize
): FoldVideoScene {
  const step = steps[moment.step];
  const leg = step?.legs[moment.fold];
  const group = step && groups[step.group];
  if (!leg || !group) throw new RangeError(`no fold ${moment.fold} in step ${moment.step}`);
  const { paper, progress, view } = shownBy(leg, moment.progress);

  const orbit = foldOrbitRotation(look.orbit);
  const camera = multiplyMat3(orbit, view);
  const box = foldVideoLayout(look, size).paper;
  const from = groups[steps[moment.step - 1]?.group ?? step.group] ?? group;
  let aim = aimAt(group, orbit, box, size);
  if (from !== group && moment.settled < 1)
    aim = aimBetween(aimAt(from, orbit, box, size), aim, moment.settled, camera);

  const { r, t } = invertFrameMotion(paper.frame);
  const [x, y, z] = applyMat3(r, aim.centre);
  return {
    paper: paper.name,
    progress,
    shot: {
      ...aim,
      rotation: multiplyMat3(camera, paper.frame.r),
      centre: [x + t[0], y + t[1], z + t[2]],
    },
  };
}

/** What is drawn `progress` of the way through a fold, and the view of the film's frame then. */
function shownBy(
  { paper, start, goal, before, after }: TrackLeg,
  progress: number
): { paper: PlacedPaper; progress: number; view: Mat3 } {
  if (paper === 'jumps') {
    // It lands as the fold begins, so there is time to see what changed.
    return progress > 0
      ? { paper: after, progress: 1, view: goal }
      : { paper: before, progress: 1, view: start };
  }
  const view = foldRotationToward(start, goal, progress);
  return { paper: after, progress: paper === 'moves' ? progress : 1, view };
}

/** Where the camera stands and how large it draws: a shot, but for the paper's own frame. `centre` is the film's. */
type Aim = Omit<FoldVideoShot, 'rotation'>;

/** The camera that fits all a group shows into `box`, turned by `orbit`. */
function aimAt(
  { centre, radius, seen }: TrackGroup,
  orbit: Mat3,
  box: FoldVideoBox,
  size: FoldVideoSize
): Aim {
  const eye = radius * FOLDED_3D_CAMERA_DISTANCE_FACTOR;
  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  for (let at = 0; at < seen.length; at += 3) {
    const x = seen[at]!;
    const y = seen[at + 1]!;
    const z = seen[at + 2]!;
    const nearness = eye / (eye - (orbit[6] * x + orbit[7] * y + orbit[8] * z));
    const across = (orbit[0] * x + orbit[1] * y + orbit[2] * z) * nearness;
    const up = (orbit[3] * x + orbit[4] * y + orbit[5] * z) * nearness;
    left = Math.min(left, across);
    right = Math.max(right, across);
    bottom = Math.min(bottom, up);
    top = Math.max(top, up);
  }
  const margin = MARGIN * Math.min(box.width, box.height);
  const [width, height] = [box.width - 2 * margin, box.height - 2 * margin];
  const scale = Math.min(
    width / (right - left),
    height / (top - bottom),
    (LARGEST * Math.max(width, height)) / (2 * radius)
  );
  return {
    centre,
    radius,
    scale,
    principal: [
      box.x + (box.width - size.width) / 2 - (scale * (left + right)) / 2,
      box.y + (box.height - size.height) / 2 + (scale * (bottom + top)) / 2,
    ],
  };
}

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
  const between = (one: number, other: number) => one + (other - one) * share;
  const radius = between(from.radius, to.radius);
  const distance = radius * FOLDED_3D_CAMERA_DISTANCE_FACTOR;
  const [focal, eye] = [between(a.focal, b.focal), between(a.eye, b.eye)];
  const x = between(from.principal[0], to.principal[0]);
  const y = between(from.principal[1], to.principal[1]);
  return {
    centre: applyMat3(transposeMat3(camera), [
      (x * eye - between(a.origin[0], b.origin[0])) / focal,
      (between(a.origin[1], b.origin[1]) - y * eye) / focal,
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
