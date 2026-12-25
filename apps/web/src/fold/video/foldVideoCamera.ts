/**
 * Where a video is seen from (`implementation-plans/fold-video-export.md`,
 * parts 3 and 7): its track (`foldVideoTrack.ts`) as the viewer has turned the
 * model, or as the steps' poses have it, in the room the picture has for it
 * (`foldVideoLayout.ts`).
 *
 * Every step starts with its paper in the middle of the picture, and the
 * camera stands still until its folds are made: what a fold does not move is
 * not moved, though its paper may end off the middle. The camera goes along
 * only where the model turns, and from what one step comes to to where the
 * next one starts. Steps are drawn at one size for as long as it serves them.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../paper3d/folded3dFrame';
import { applyMat3, foldOrbitRotation, IDENTITY } from '../canvas/placed/foldPlacedCamera';
import {
  FOLD_TURN_VIEW,
  foldRotationToward,
  invertFrameMotion,
  type FoldFrameMotion,
} from '../canvas/placed/foldPlacedViews';
import type { FoldVideoLook, FoldVideoShot, FoldVideoSize } from './foldVideo';
import type { FoldVideoPoints } from './foldVideoExtent';
import { foldVideoLayout, type FoldVideoBox } from './foldVideoLayout';
import type { FoldVideoMoment } from './foldVideoPlan';
import { foldVideoRuns } from './foldVideoRuns';
import {
  foldVideoViewAt,
  type FoldVideoPaperName,
  type FoldVideoPlacedPaper,
  type FoldVideoTrackLeg,
  type FoldVideoTrackStep,
} from './foldVideoTrack';

/** The room kept around the paper of a step as it starts, as a share of its box's shorter side. */
const MARGIN = 0.05;
/** The room kept to the edge of the picture, and to the words, by paper on the move. */
const CLEARANCE = 0.02;
/** How much larger than its whole reach would fill the box a model may be drawn: seen end on it is short, and turning it would zoom in and out. */
const LARGEST = 1.5;
/** How far through a fold its paper cuts to where it lands: it is seen before too, with the words up. */
const CUT_AT = 0.15;

/** What the viewer chooses that decides where a video is seen from. */
export type FoldVideoSight = Pick<FoldVideoLook, 'captions' | 'pattern' | 'phone' | 'orbit'>;

/** The picture its steps are measured in: a square one with words, of a model nobody has turned. */
const USUAL_SIGHT: FoldVideoSight = {
  captions: true,
  pattern: false,
  phone: false,
  orbit: FOLD_TURN_VIEW,
};
const USUAL_SIZE: FoldVideoSize = { width: 1, height: 1 };

/** What a picture shows, and where that is seen from. */
export interface FoldVideoScene {
  /** Null for a step that has none, only a drawing. */
  paper: FoldVideoScenePaper | null;
  /** The shot of the film's own frame. */
  film: FoldVideoShot;
}

export interface FoldVideoScenePaper {
  name: FoldVideoPaperName;
  /** Its own progress: 1 where it is at rest, whatever its step is doing. */
  progress: number;
  shot: FoldVideoShot;
}

/** Steps drawn at one size (`foldVideoRuns.ts`): the same ones however the model is turned, so that turning it never makes the size jump. */
interface Run {
  /** The furthest that any of their paper is from the middle it starts around. */
  reach: number;
  steps: readonly FoldVideoTrackStep[];
}

export class FoldVideoCamera {
  /** The run of each step. */
  private readonly runs: readonly Run[];
  /** Where each step stands in the picture and how large each run is drawn, as last asked: a film asks the same thousands of times. */
  private readonly courses = new Map<FoldVideoTrackStep, Asked<Course>>();
  private readonly sizes = new Map<Run, Asked<number>>();

  constructor(private readonly steps: readonly FoldVideoTrackStep[]) {
    const usual = viewfinderOf(USUAL_SIGHT, USUAL_SIZE);
    const alone = steps.map((step) => courseIn(step, radiusOf(step), usual).largest);
    // A step that fades in, or that an outline opens or closes on, has no size to keep to.
    const anew = steps.map(({ apart, zoomed }, k) => apart || zoomed !== steps[k - 1]?.zoomed);
    this.runs = foldVideoRuns(alone, anew).flatMap(({ first, last }) => {
      const own = steps.slice(first, last + 1);
      const run = { reach: Math.max(...own.map(({ reach }) => reach)), steps: own };
      return own.map(() => run);
    });
  }

  /** How much of its paper each step is seen with as it starts: what the usual picture is across there, in the paper's units. */
  spans(): readonly number[] {
    const usual = viewfinderOf(USUAL_SIGHT, USUAL_SIZE);
    return this.runs.map((run) => USUAL_SIZE.width / this.sizeOf(run, usual));
  }

  /** What a video shows at one moment. */
  sceneAt(
    {
      step,
      fold,
      progress,
      camera,
    }: Pick<FoldVideoMoment, 'step' | 'fold' | 'progress' | 'camera'>,
    sight: FoldVideoSight,
    size: FoldVideoSize
  ): FoldVideoScene {
    const leg = this.steps[step]?.legs[fold];
    if (!leg) throw new RangeError(`no fold ${fold} in step ${step}`);
    const finder = viewfinderOf(sight, size);
    const shown = shownBy(leg, progress);
    const film = this.filmAt(camera, { fold: fold + progress, view: shown.view }, finder);
    return {
      paper: shown.paper && {
        name: shown.paper.name,
        progress: shown.progress,
        shot: shotOf(shown.paper.frame, film),
      },
      film,
    };
  }

  /** The shot of the plane a step's drawing lies in (`FoldVideoDrawing`), in a scene. */
  planeOf(step: number, { film }: FoldVideoScene): FoldVideoShot {
    return shotOf(this.steps[step]!.plane, film);
  }

  /** Where the film is seen from: `on` a step with so many of its folds made, or on the way between two. */
  private filmAt(
    { from, to, settled }: FoldVideoMoment['camera'],
    on: { fold: number; view: Mat3 },
    finder: Viewfinder
  ): FoldVideoShot {
    const turn = turnOf(this.steps[from]!, finder);
    const here = multiplyMat3(turn, on.view);
    if (from === to) return { ...this.aimAt(from, on.fold, finder), rotation: here };
    const left = this.aimAt(from, Infinity, finder);
    if (to === null) {
      const landed = this.aimAtLanded(from, finder);
      return { ...aimBetween(left, landed, settled, here), rotation: here };
    }
    const [last, next] = [this.steps[from]!.legs.at(-1)!, this.steps[to]!.legs[0]!];
    const rotation = foldRotationToward(
      multiplyMat3(turn, last.goal),
      multiplyMat3(turnOf(this.steps[to]!, finder), next.start),
      settled
    );
    return { ...aimBetween(left, this.aimAt(to, 0, finder), settled, rotation), rotation };
  }

  /** Where it stands at a step, so many `folds` of the way through it: 1.5 is halfway through its second. */
  private aimAt(step: number, folds: number, finder: Viewfinder): Aim {
    const { ways } = this.courseOf(this.steps[step]!, this.runs[step]!, finder);
    const leg = Math.min(Math.floor(folds), ways.length - 1);
    const way = ways[leg]!;
    const at = Math.min(1, folds - leg) * (way.length - 1);
    return this.aimOn(step, partWay(way[Math.floor(at)]!, way[Math.ceil(at)]!, at % 1), finder);
  }

  /** Where it stands for what a step comes to. */
  private aimAtLanded(step: number, finder: Viewfinder): Aim {
    const shown = this.steps[step]!;
    const eye = eyeOf(radiusOf(shown, this.runs[step]));
    const landed = extentOf(shown.after, turnOf(shown, finder), eye);
    return this.aimOn(step, middleOf(landed), finder);
  }

  /** Where it stands to draw a step at its run's size with `spot` in the middle of the paper's box. */
  private aimOn(step: number, spot: Spot, finder: Viewfinder): Aim {
    const [shown, run] = [this.steps[step]!, this.runs[step]!];
    const scale = this.sizeOf(run, finder);
    const [x, y] = finder.middle;
    return {
      centre: shown.centre,
      radius: radiusOf(shown, run),
      scale,
      principal: [x - scale * spot[0], y + scale * spot[1]],
    };
  }

  /** The largest a run can be drawn with all that any of its steps shows in the picture. */
  private sizeOf(run: Run, finder: Viewfinder): number {
    return asked(this.sizes, run, finder.of, () =>
      Math.min(...run.steps.map((step) => this.courseOf(step, run, finder).largest))
    );
  }

  private courseOf(step: FoldVideoTrackStep, run: Run, finder: Viewfinder): Course {
    return asked(this.courses, step, finder.of, () => courseIn(step, radiusOf(step, run), finder));
  }
}

/** An answer, and what it was for. */
interface Asked<T> {
  of: string;
  answer: T;
}

function asked<K, T>(answers: Map<K, Asked<T>>, about: K, of: string, answer: () => T): T {
  const last = answers.get(about);
  if (last?.of === of) return last.answer;
  const found = answer();
  answers.set(about, { of, answer: found });
  return found;
}

/** What is drawn `progress` of the way through a fold, and the view of the film's frame then. */
function shownBy(
  leg: FoldVideoTrackLeg,
  progress: number
): { paper: FoldVideoPlacedPaper | null; progress: number; view: Mat3 } {
  if (leg.paper === 'jumps' && progress < CUT_AT)
    return { paper: leg.before, progress: 1, view: leg.start };
  return {
    paper: leg.after,
    progress: leg.paper === 'moves' ? progress : 1,
    view: foldVideoViewAt(leg, progress),
  };
}

// ---------------------------------------------------------------------------
// Where the camera stands

/** Across and up in the picture from where a step's `centre` is drawn, in the paper's units at its depth. */
type Spot = readonly [number, number];

interface Extent {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** What the viewer looks through: how the model is turned, and the room there is for it. */
interface Viewfinder {
  orbit: Mat3;
  /** Where the middle of the paper's box is, in pixels from the picture's, right and down. */
  middle: readonly [number, number];
  /** How far from there a step's paper may reach as it starts, and paper on the move: in pixels, right and up. */
  rest: Extent;
  clear: Extent;
  /** Names all of that. */
  of: string;
}

function viewfinderOf(sight: FoldVideoSight, size: FoldVideoSize): Viewfinder {
  const orbit = foldOrbitRotation(sight.orbit);
  const { paper, clear } = foldVideoLayout(sight, size);
  const [x, y] = [paper.x + paper.width / 2, paper.y + paper.height / 2];
  const roomIn = (box: FoldVideoBox, share: number): Extent => {
    const margin = share * Math.min(box.width, box.height);
    return {
      left: box.x + margin - x,
      right: box.x + box.width - margin - x,
      bottom: y - (box.y + box.height - margin),
      top: y - (box.y + margin),
    };
  };
  const [rest, moving] = [roomIn(paper, MARGIN), roomIn(clear, CLEARANCE)];
  return {
    orbit,
    middle: [x - size.width / 2, y - size.height / 2],
    rest,
    clear: moving,
    of: [...orbit, ...Object.values(rest), ...Object.values(moving)].join(),
  };
}

/** Where the camera stands and how large it draws: a shot of the film's frame, but for the way it looks. */
type Aim = Omit<FoldVideoShot, 'rotation'>;

/** The shot of what is given in a frame that lies at `frame` in the film's. */
function shotOf(frame: FoldFrameMotion, film: FoldVideoShot): FoldVideoShot {
  const { r, t } = invertFrameMotion(frame);
  const [x, y, z] = applyMat3(r, film.centre);
  return {
    ...film,
    rotation: multiplyMat3(film.rotation, frame.r),
    centre: [x + t[0], y + t[1], z + t[2]],
  };
}

/** How the viewer has turned the model. */
const turnOf = ({ posed }: FoldVideoTrackStep, { orbit }: Viewfinder): Mat3 =>
  posed ? IDENTITY : orbit;

/** A step's shots' `radius`: its own, or that of the steps it is drawn at one size with. */
const radiusOf = (step: FoldVideoTrackStep, run: Pick<Run, 'reach'> = step): number =>
  step.radius ?? run.reach;

/** A step as it is seen. */
interface Course {
  /** What is in the middle of the paper's box during each fold: one spot, or where the model turns one for its start and for the end of each of its parts. */
  ways: readonly (readonly Spot[])[];
  /** The most pixels one of the paper's units can be with all of the step in the picture. */
  largest: number;
}

/** A step seen with that `radius`. */
function courseIn(step: FoldVideoTrackStep, radius: number, finder: Viewfinder): Course {
  const { reach, before, drawing, after, legs, posed } = step;
  const { rest, clear } = finder;
  const [turn, eye] = [turnOf(step, finder), eyeOf(radius)];
  const extent = (points: FoldVideoPoints) => extentOf(points, turn, eye);
  const [starts, lands] = [extent(before), extent(after)];
  let spot = middleOf(starts);
  const sizes = [
    largestIn(rest, spot, starts),
    largestIn(rest, middleOf(lands), lands),
    largestIn(clear, spot, extent(drawing)),
  ];
  // Nobody turns a step with a pose: it is seen end on for as long as it plays.
  if (!posed)
    sizes.push((LARGEST * Math.max(rest.right - rest.left, rest.top - rest.bottom)) / (2 * reach));
  const ways = legs.map(({ seen, turns }): readonly Spot[] => {
    const extents = seen.map(extent);
    const way = turns ? alongWith(extents, spot) : [spot];
    sizes.push(...extents.map((one, part) => largestIn(clear, way[part]!, one)));
    spot = way.at(-1)!;
    return way;
  });
  return { ways, largest: Math.min(...sizes) };
}

/** From `spot` to the middle of a model as it turns: the way that is off by goes as the turn is made. */
function alongWith(extents: readonly Extent[], spot: Spot): readonly Spot[] {
  const [x, y] = middleOf(extents[0]!);
  return extents.map((extent, part) => {
    const [across, up] = middleOf(extent);
    const left = 1 - part / (extents.length - 1);
    return [across + (spot[0] - x) * left, up + (spot[1] - y) * left];
  });
}

const partWay = (from: Spot, to: Spot, share: number): Spot => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
];

/** How far off the eye stands. */
const eyeOf = (radius: number) => radius * FOLDED_3D_CAMERA_DISTANCE_FACTOR;

/** The largest something can be drawn within `room` around `spot`. */
function largestIn(room: Extent, [x, y]: Spot, { left, right, bottom, top }: Extent): number {
  const fits = (most: number, needed: number) => (needed > 0 ? most / needed : Infinity);
  return Math.min(
    fits(-room.left, x - left),
    fits(room.right, right - x),
    fits(-room.bottom, y - bottom),
    fits(room.top, top - y)
  );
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

// ---------------------------------------------------------------------------
// On its way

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
