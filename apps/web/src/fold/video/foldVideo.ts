/**
 * A sequence as a video: what its parts agree on
 * (`implementation-plans/fold-video-export.md`).
 *
 * The main thread reads the sequence (`foldVideoSource.ts`), plans when each
 * step plays (`foldVideoPlan.ts`) and plays the preview. One worker
 * (`foldVideoStudio.ts`) keeps the paper's motion, draws every picture of it
 * and makes the file, so the preview shows exactly what the file will.
 */
import type { Mat3 } from '@treemaker/origami-simulator';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { FoldOrbitAngles, Vec3 } from '../canvas/placed/foldPlacedCamera';
import type { FoldCutReason, FoldMotionLeg, FoldStill } from '../engine/foldEngineMotionWire';
import type { FoldVideoMoment, FoldVideoPlan } from './foldVideoPlan';

export type FoldVideoShape = 'square' | 'wide' | 'tall' | 'portrait';
export type FoldVideoSpeed = 'slow' | 'normal' | 'fast';

export interface FoldVideoSize {
  width: number;
  height: number;
}

/** The file's pixels at 1080p, by shape. */
export const FOLD_VIDEO_SIZES: Record<FoldVideoShape, FoldVideoSize> = {
  square: { width: 1080, height: 1080 },
  wide: { width: 1920, height: 1080 },
  tall: { width: 1080, height: 1920 },
  portrait: { width: 1080, height: 1350 },
};

/** How many of the plan's milliseconds pass in one of the video's, at each speed. */
export const FOLD_VIDEO_RATES: Record<FoldVideoSpeed, number> = { slow: 0.6, normal: 1, fast: 1.7 };

export const FOLD_VIDEO_FPS = 30;

export interface FoldVideoStep {
  /** Its number in the strip; null for a step that only turns the model. */
  number: number | null;
  /**
   * How long each of its folds plays, in milliseconds at normal speed: one for
   * most steps, two for a precrease (there and back), one for each fold a
   * Repeat makes. Until it has been read, as if all of them moved.
   */
  folds: readonly number[];
  /** Whether the video has the marks the Diagram draws on its paper; it may have none. */
  marked?: boolean;
}

/** A step once the engine has worked out how its paper moves. */
export interface FoldVideoStepRead {
  /** The motion of each of its folds. */
  legs: readonly FoldMotionLeg[];
  words: string;
}

/**
 * What the Diagram draws on a step's flat paper before it folds: the line it
 * folds along, the arrow.
 */
export interface FoldVideoMarks extends FoldVideoMarksPlace {
  /** Clear but for the marks. */
  picture: ImageBitmap;
}

/** Where the picture of a step's marks goes. */
export interface FoldVideoMarksPlace {
  /** Its sides, on the paper as the step's own view shows it: x right, y up, in the paper's units. */
  left: number;
  right: number;
  bottom: number;
  top: number;
  /**
   * The straight lines among them, `x0, y0, x1, y1` each, there too. A line of
   * the paper one is drawn along, no further off than `reach`, is left out
   * while it shows (`foldPaperUnderMarks.ts`).
   */
  lines: Float32Array;
  reach: number;
}

/** What is known of a video before the engine has worked out how its paper moves. */
export interface FoldVideoScript {
  /** How the paper looks: the sequence's own style. */
  style: PaperStyle;
  /** Every step of the path, first to last. */
  steps: readonly FoldVideoStep[];
}

/** The steps a video plays, by their place in the script, both included. */
export interface FoldVideoRange {
  first: number;
  last: number;
}

/** What the viewer chooses of a video's time. */
export interface FoldVideoPace {
  /** How many of the plan's milliseconds pass in one of the video's. */
  rate: number;
  /**
   * How long each step stands as the Diagram draws it before its paper moves,
   * in the video's own milliseconds, whatever its rate; 0 for not at all.
   */
  diagram: number;
}

/** What the viewer chooses that changes the picture. */
export interface FoldVideoLook {
  captions: boolean;
  /** Whether each step first stands as the Diagram draws it, which can take more room. */
  diagrams: boolean;
  /** The color behind the paper, as `#rrggbb`. */
  background: string;
  /** How the model is turned: an orbit of the step's own view, `FOLD_TURN_VIEW` until it is dragged. */
  orbit: FoldOrbitAngles;
}

/** One picture of a video. */
export interface FoldVideoPicture {
  range: FoldVideoRange;
  /** What the range shows then (`foldVideoMomentAt`). */
  moment: FoldVideoMoment;
  look: FoldVideoLook;
  /** The picture's size in pixels, in the file's proportions. */
  size: FoldVideoSize;
}

export interface FoldVideoRecording {
  range: FoldVideoRange;
  plan: FoldVideoPlan;
  look: FoldVideoLook;
  /** The file's pixels, both sides even. */
  size: FoldVideoSize;
}

/** Where the paper is seen from, in the frame its places are given in. */
export interface FoldVideoShot {
  /** The paper's frame to the view's: x right, y up, z toward the eye. */
  rotation: Mat3;
  /** The point of the paper that stays put as the view turns. */
  centre: Vec3;
  /** How far the paper reaches from `centre`: the eye stands 3.2 times as far, and nothing further off than twice is drawn. */
  radius: number;
  /** How many pixels one of the paper's units is at `centre`. */
  scale: number;
  /** Where `centre` is drawn, in pixels from the picture's middle, right and down. */
  principal: readonly [number, number];
}

/** The video's worker, as the main thread sees it. */
export interface FoldVideoStudio {
  /** What the video is of, and the paper before its first step. Says whether this browser can draw it. */
  open: (script: FoldVideoScript, opening: FoldStill) => Promise<boolean>;
  /** What a step does and says, by its place in the script. In any order; every step once; `open` need not have answered. */
  addStep: (step: number, read: FoldVideoStepRead) => Promise<void>;
  /**
   * How much of its paper each step is seen with as it starts, once all have
   * been added: what a picture is across there, in the paper's units. Of a
   * square picture with words, which the steps of others are close to in
   * proportion.
   */
  spans: () => Promise<readonly number[]>;
  /** What the Diagram draws on a step's paper, for the videos that show it. */
  addMarks: (step: number, marks: FoldVideoMarks) => Promise<void>;
  /** One picture; null when it is the one drawn last, and until every step has been added. */
  draw: (picture: FoldVideoPicture) => Promise<ImageBitmap | null>;
  /** Whether this browser can make a file of that size. */
  canRecord: (size: FoldVideoSize) => Promise<boolean>;
  /** The video as an MP4 file, telling `onProgress` the share that is done; null once stopped. */
  record: (
    recording: FoldVideoRecording,
    onProgress: (share: number) => void
  ) => Promise<Uint8Array | null>;
  /** End the recording under way, if there is one. */
  stop: () => Promise<void>;
}

/** A studio of its own for one window (`foldVideoStudioClient.ts`), ended with it. */
export interface FoldVideoStudioClient {
  studio: FoldVideoStudio;
  /** Ends the worker where it stands, a recording with it. */
  end: () => void;
}

/** What the window learns of the sequence once it has been read. */
export interface FoldVideoReading {
  script: FoldVideoScript;
  /** The step on screen, by its place in the script; null while the flat sheet is. */
  shown: number | null;
  /** Whether this browser can draw a video. */
  draws: boolean;
}

export interface FoldVideoReadRequest {
  studio: FoldVideoStudio;
  signal: AbortSignal;
  /** Whether the browser can draw it is known. Some of the steps may be in by then. */
  onOpen: (reading: FoldVideoReading) => void;
  /** The studio has a step, by its place in the script. */
  onStep: (step: number, found: FoldVideoStepFound) => void;
}

/** What the window learns of a step once it has been read. */
export interface FoldVideoStepFound extends Pick<FoldVideoStep, 'folds'> {
  /** Why its paper jumps, when any of its folds does. */
  cut: FoldCutReason | null;
}

/**
 * Reads the shown sequence into a studio (`foldVideoSource.ts`), its steps in
 * order. Resolves once every step is in or the signal has aborted; rejects
 * when the engine cannot answer.
 */
export type ReadFoldVideo = (request: FoldVideoReadRequest) => Promise<void>;

export interface FoldVideoMarksRequest {
  studio: FoldVideoStudio;
  signal: AbortSignal;
  /** The studio has what the Diagram draws on a step's paper, if it draws anything there. */
  onStep: (step: number, marked: boolean) => void;
}

/**
 * Reads what the Diagram draws on the paper of each step into a studio that
 * has the steps (`foldVideoMarksSource.ts`), in order. Resolves and rejects as
 * `ReadFoldVideo` does.
 */
export type ReadFoldVideoMarks = (request: FoldVideoMarksRequest) => Promise<void>;
