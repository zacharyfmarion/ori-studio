/** Paper for the video's tests: corners at places over time, with nothing said of its panels or its layers. */
import { IDENTITY, type Vec3 } from '../canvas/placed/foldPlacedCamera';
import type { FoldMotionLeg, FoldMovingPaper, FoldStill } from '../engine/foldEngineMotionWire';
import type { FoldView } from '../engine/foldEngineWire';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import type { FoldVideoDrawing, FoldVideoLook, FoldVideoPose, FoldVideoWindow } from './foldVideo';

export const FRONT: FoldView = { flipped: false, rotation: 0 };
export const BACK: FoldView = { flipped: true, rotation: 0 };

const NO_STACKING = {
  plane: new Uint32Array(),
  layer: new Uint32Array(),
  lead: new Uint32Array(),
  orders: new Uint32Array(),
  edges: new Uint8Array(),
  marks: new Uint32Array(2),
};

/** A paper whose corners go through `way`, one list of places for each moment. */
export function paperOf(way: readonly (readonly Vec3[])[]): FoldMovingPaper {
  const last = way.length - 1;
  return {
    sheet: new Float32Array(),
    ring_start: new Uint32Array(),
    ring: new Uint32Array(),
    marks: new Float32Array(),
    moments: Float32Array.from(way, (_, k) => (last === 0 ? 1 : k / last)),
    places: Float32Array.from(way.flat(2)),
    start_lean: new Float32Array(way.length),
    goal_lean: new Float32Array(way.length),
    start: null,
    moving: [],
    goal: NO_STACKING,
  };
}

export const stillOf = (places: readonly Vec3[], view = FRONT): FoldStill => ({
  view,
  paper: paperOf([places]),
});

/** A fold that turns nothing and moves nothing, but for what is said of it. */
export function legOf(leg: Partial<FoldMotionLeg> = {}): FoldMotionLeg {
  return { start_view: FRONT, goal_view: FRONT, landing: null, cut: null, paper: null, ...leg };
}

/** A step of a diagram drawn flat and from the front, its paper a unit sheet, but for what is said of it. */
export const poseOf = (pose: Partial<FoldVideoPose> = {}): FoldVideoPose => ({
  rotation: IDENTITY,
  origin: [0, 0, 0],
  radius: null,
  box: { left: 0, right: 1, bottom: 0, top: 1 },
  window: null,
  ...pose,
});

/** The outline of a zoomed step: a circle about a corner of a unit sheet, but for what is said of it. */
export const windowOf = (window: Partial<FoldVideoWindow> = {}): FoldVideoWindow => ({
  centre: [1, 1],
  width: 0.2,
  height: 0.2,
  corner: 0.1,
  angle: 0,
  edge: 'cut',
  ...window,
});

/** What the window opens with, but for what is said of it. */
export const lookOf = (look: Partial<FoldVideoLook> = {}): FoldVideoLook => ({
  captions: true,
  diagrams: false,
  pattern: null,
  phone: false,
  background: '#ffffff',
  style: DEFAULT_PAPER_STYLE,
  orbit: FOLD_TURN_VIEW,
  ...look,
});

/** A step's marks over all of a unit sheet, none of them a line. */
export function marksOf(marks: Partial<FoldVideoDrawing> = {}): FoldVideoDrawing {
  return {
    paper: null,
    marks: {} as ImageBitmap,
    left: 0,
    right: 1,
    bottom: 0,
    top: 1,
    lines: new Float32Array(),
    reach: 0.005,
    ...marks,
  };
}
