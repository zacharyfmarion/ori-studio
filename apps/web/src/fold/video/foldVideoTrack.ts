/**
 * The way a video's paper goes from step to step, and how far each step
 * reaches: what the camera (`foldVideoCamera.ts`) is placed by, however the
 * viewer has turned the model
 * (`implementation-plans/fold-video-export.md`, parts 3 and 7).
 *
 * Three frames, each turned and shifted from the next:
 *
 * - **the paper's own**: the frame its places are given in, which a step can
 *   leave for another (`FoldMotionLeg.landing`);
 * - **the film's**: the frame of the paper before the first step, and again of
 *   each that a step starts with in place of what the one before it left. Paper
 *   that stays put stays put in it, whatever its own frame does;
 * - **the view's**: the film's as a step's own view, or its pose, shows it,
 *   x right, y up, z toward the eye. The viewer's orbit turns the model from
 *   there.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import { applyMat3, foldHomeRotation, type Vec3 } from '../canvas/placed/foldPlacedCamera';
import {
  composeFrameMotion,
  FOLD_NO_MOTION,
  foldFrameMotionOf,
  foldRotationToward,
  invertFrameMotion,
  isSameFoldRotation,
  type FoldFrameMotion,
} from '../canvas/placed/foldPlacedViews';
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import { momentAt } from './foldMovingMesh';
import type {
  FoldVideoDrawingPlace,
  FoldVideoPose,
  FoldVideoSides,
  FoldVideoStepRead,
  FoldVideoWindow,
} from './foldVideo';
import { joinPoints, middleOfPoints, outerPoints, type FoldVideoPoints } from './foldVideoExtent';

/** How many parts of a fold it is looked at in. */
const PARTS = 16;
/** The furthest of the points kept can be this much short of the furthest there is (`outerPoints`). */
const SLACK = 1.01;
/** The most of a shot's `radius` that paper may be from its `centre`: short of the twice it is drawn to. */
const FURTHEST = 1.8;

// ---------------------------------------------------------------------------
// What is kept of a step

/** What is kept of one fold. */
interface LegReach {
  /** Its paper moves, jumps to where it lands, or stays as it is. */
  paper: 'moves' | 'jumps' | 'stays';
  /** The home camera of the state it lands. */
  home: Mat3;
  /** The frame of the state before it, in the frame of the state it lands. */
  landing: FoldFrameMotion;
  /** How far its paper reaches at each of {@link PARTS} on its way, its start and its end included; where it does not move, only as it lies. */
  way: readonly FoldVideoPoints[];
}

/** What is kept of a step once its paper is in: its views, how its frame moves, and how far its paper reaches. */
export interface FoldVideoReach {
  /** Of the paper of its own that it starts with, null for none at all; left out where it goes on from what the step before it left. */
  opening?: { home: Mat3; rest: FoldVideoPoints } | null;
  legs: readonly LegReach[];
  pose?: FoldVideoPose;
}

export function foldVideoReach({
  opening,
  legs,
  pose,
}: Pick<FoldVideoStepRead, 'opening' | 'legs' | 'pose'>): FoldVideoReach {
  return {
    opening: opening && {
      home: foldHomeRotation(opening.view),
      rest: reachAt(opening.paper, 1),
    },
    pose,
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

/** A paper by the step and the fold it is of; null for the one of its own that the step starts with. */
export interface FoldVideoPaperName {
  step: number;
  leg: number | null;
}

/** A paper, where its own frame lies in the film's, and how far it reaches there once it is at rest. */
export interface FoldVideoPlacedPaper {
  name: FoldVideoPaperName;
  frame: FoldFrameMotion;
  rest: FoldVideoPoints;
}

/** A fold as the film shows it. */
interface PlacedLeg {
  paper: LegReach['paper'];
  /** Where the frame of the state it leads from lies in the film's. */
  state: FoldFrameMotion;
  /** What the film's frame is seen by, before it and after it. */
  start: Mat3;
  goal: Mat3;
  /** What lies there before it, and what is drawn once it is under way: null for a step with no paper. */
  before: FoldVideoPlacedPaper | null;
  after: FoldVideoPlacedPaper | null;
}

export interface FoldVideoTrackLeg extends PlacedLeg {
  /** Only the model turns in it. */
  turns: boolean;
  /**
   * What there has to be room for in the picture, from its step's `centre` in
   * the view's frame: at its start and at the end of each of its parts where
   * the model turns, and else everything that shows on the way at once. None in
   * a zoomed step, whose outline cuts off what leaves it.
   */
  seen: readonly FoldVideoPoints[];
}

/** A step, with what it shows: from `centre`, in the view's frame. */
export interface FoldVideoTrackStep {
  /** It does not go on from what the step before it left. */
  apart: boolean;
  /** It is seen through an outline. */
  zoomed: boolean;
  /** Its pose says how the model is turned, not the viewer. */
  posed: boolean;
  /** The point of the film's frame the eye is on, which stays put as the model turns: the middle of what the step starts with, but where its pose says otherwise. */
  centre: Vec3;
  /** How far any of its paper is from there. */
  reach: number;
  /** How far off the eye stands, as a shot's `radius`, where its pose says so. */
  radius: number | null;
  /** The frame its drawing is given in, in the film's. */
  plane: FoldFrameMotion;
  /** What it starts with and what it comes to, its paper or its outline, and all that the Diagram draws of it. */
  before: FoldVideoPoints;
  drawing: FoldVideoPoints;
  after: FoldVideoPoints;
  legs: readonly FoldVideoTrackLeg[];
}

/** The track of a video, step by step. `drawings` are those of each step that show, if any do. */
export function foldVideoTrack(
  reaches: readonly FoldVideoReach[],
  drawings: readonly (FoldVideoDrawingPlace | undefined)[] = []
): readonly FoldVideoTrackStep[] {
  return followSteps(reaches).map((legs, step) => sightsOf(legs, reaches[step]!, drawings[step]));
}

/** Each step's folds in the film's frame. */
function followSteps(steps: readonly FoldVideoReach[]): (readonly PlacedLeg[])[] {
  let lying: FoldVideoPlacedPaper | null = null;
  // The frame of the state the film has come to. Paper that has moved still lies in the one before.
  let state = FOLD_NO_MOTION;
  let view = FOLD_NO_MOTION.r;
  return steps.map(({ opening, legs, pose }, step) => {
    if (opening !== undefined) {
      lying = opening && {
        name: { step, leg: null },
        frame: FOLD_NO_MOTION,
        rest: opening.rest,
      };
      state = FOLD_NO_MOTION;
      view = opening?.home ?? FOLD_NO_MOTION.r;
    }
    if (!lying && !pose) throw new Error(`Step ${step} has no paper to start with`);
    if (pose) view = viewOfFilm(pose.rotation, state);
    const posed = pose && viewOfFilm(pose.turned ?? pose.rotation, state);
    return legs.map((leg, index): PlacedLeg => {
      const landed = composeFrameMotion(invertFrameMotion(leg.landing), state);
      const [start, goal] = [view, posed ?? viewOfFilm(leg.home, landed)];
      const before = lying;
      const frame = leg.paper === 'jumps' ? landed : state;
      const after =
        leg.paper === 'stays'
          ? before
          : { name: { step, leg: index }, frame, rest: placed(leg.way.at(-1)!, frame) };
      const from = state;
      lying = after;
      state = landed;
      view = goal;
      return { paper: leg.paper, state: from, start, goal, before, after };
    });
  });
}

/** A way a state is seen, as a view of the film's frame. */
const viewOfFilm = (seen: Mat3, state: FoldFrameMotion) =>
  multiplyMat3(seen, transposeMat3(state.r));

function sightsOf(
  legs: readonly PlacedLeg[],
  { opening, legs: kept, pose }: FoldVideoReach,
  drawing: FoldVideoDrawingPlace | undefined
): FoldVideoTrackStep {
  const [first, last] = [legs[0]!, legs.at(-1)!];
  const from = { ...FOLD_NO_MOTION, t: pose?.origin ?? FOLD_NO_MOTION.t };
  const plane = { r: transposeMat3(first.start), t: composeFrameMotion(from, first.state).t };
  const outline = pose && outlineIn(pose, first.before);
  const starts = outline ? placed(outline, plane) : first.before!.rest;
  const radius = pose?.radius ?? null;
  const middle = () => middleOfPoints(placed(starts, { ...FOLD_NO_MOTION, r: first.start }));
  const centre = radius === null ? applyMat3(plane.r, middle()) : plane.t;
  /** A paper's points, given in a frame that lies there in the film's. */
  const seen = (points: FoldVideoPoints, view: Mat3, { r, t }: FoldFrameMotion = FOLD_NO_MOTION) =>
    placed(points, {
      r: multiplyMat3(view, r),
      t: applyMat3(view, [t[0] - centre[0], t[1] - centre[1], t[2] - centre[2]]),
    });
  const shows = (leg: PlacedLeg, { way }: LegReach, turns: boolean): FoldVideoPoints[] => {
    const { before, after } = leg;
    if (!before || !after) return [];
    if (turns) return partsOf((share) => seen(after.rest, foldVideoViewAt(leg, share)));
    const whole = [seen(before.rest, leg.start)];
    if (leg.paper === 'jumps') whole.push(seen(after.rest, leg.goal));
    if (leg.paper === 'moves')
      way.forEach((points, part) =>
        whole.push(seen(points, foldVideoViewAt(leg, part / PARTS), after.frame))
      );
    return [outerPoints(joinPoints(whole))];
  };
  const seenLegs = legs.map((leg, k) => {
    const turns = leg.paper === 'stays' && !isSameFoldRotation(leg.start, leg.goal);
    return { ...leg, turns, seen: shows(leg, kept[k]!, turns) };
  });
  const before = seen(starts, first.start);
  const reaches = [...(outline ? [before] : []), ...seenLegs.flatMap((leg) => leg.seen)];
  const reach = SLACK * Math.max(...reaches.map(furthest));
  return {
    apart: opening !== undefined,
    zoomed: Boolean(pose?.window),
    posed: pose !== undefined,
    centre,
    reach,
    radius: radius && Math.max(radius, reach / FURTHEST),
    plane,
    before,
    drawing: drawing ? seen(cornersOf(drawing), first.start, plane) : NO_POINTS,
    after: outline ? before : seen(last.after!.rest, last.goal),
    legs: outline ? seenLegs.map((leg) => ({ ...leg, seen: [] })) : seenLegs,
  };
}

/** The view a fold is seen in `progress` of the way through it. */
export const foldVideoViewAt = (
  { start, goal }: Pick<PlacedLeg, 'start' | 'goal'>,
  progress: number
) => foldRotationToward(start, goal, progress);

const NO_POINTS = new Float64Array();

const cornersOf = ({ left, right, bottom, top }: FoldVideoSides) =>
  Float64Array.of(left, bottom, 0, right, bottom, 0, left, top, 0, right, top, 0);

/** What a step is centered on in the plane of its drawing, where that is not the paper it starts with. */
function outlineIn({ window, box }: FoldVideoPose, paper: FoldVideoPlacedPaper | null) {
  if (window) return endsOf(window);
  return paper ? null : cornersOf(box);
}

/** The ends of an outline across and up: those of the round of each of its corners. */
function endsOf({ centre, width, height, corner, angle }: FoldVideoWindow): FoldVideoPoints {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [across, up] = [width / 2 - corner, height / 2 - corner];
  return Float64Array.from(
    [
      [across, up],
      [-across, up],
      [-across, -up],
      [across, -up],
    ].flatMap(([x, y]) => {
      const [a, b] = [centre[0] + cos * x! - sin * y!, centre[1] + sin * x! + cos * y!];
      return [a - corner, b, 0, a + corner, b, 0, a, b - corner, 0, a, b + corner, 0];
    })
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

/** How far the furthest of some points is from the origin. */
function furthest(points: FoldVideoPoints): number {
  let most = 0;
  for (let at = 0; at < points.length; at += 3)
    most = Math.max(most, Math.hypot(points[at]!, points[at + 1]!, points[at + 2]!));
  return most;
}
