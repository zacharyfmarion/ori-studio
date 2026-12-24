/**
 * A sequence as a video: what its parts agree on
 * (`implementation-plans/fold-video-export.md`).
 *
 * The main thread reads the sequence (`foldVideoSource.ts`) and plays the
 * preview. One worker (`foldVideoStudio.ts`) keeps the paper's motion, draws
 * every picture of it and makes the file, so the preview shows exactly what the
 * file will. When each step plays is one plan (`foldVideoPlan.ts`), made from
 * the script alone: both threads have the same one.
 */
import type { Mat3 } from '@treemaker/origami-simulator';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { FoldOrbitAngles, Vec3 } from '../canvas/placed/foldPlacedCamera';
import type { FoldCutReason, FoldMotionLeg, FoldStill } from '../engine/foldEngineMotionWire';

export type FoldVideoShape = 'square' | 'wide' | 'tall';
export type FoldVideoSpeed = 'slow' | 'normal' | 'fast';

export interface FoldVideoSize {
  width: number;
  height: number;
}

/** The file's pixels, by shape. */
export const FOLD_VIDEO_SIZES: Record<FoldVideoShape, FoldVideoSize> = {
  square: { width: 1080, height: 1080 },
  wide: { width: 1920, height: 1080 },
  tall: { width: 1080, height: 1920 },
};

/** How many of the plan's milliseconds pass in one of the video's. */
export const FOLD_VIDEO_RATES: Record<FoldVideoSpeed, number> = { slow: 0.6, normal: 1, fast: 1.7 };

export const FOLD_VIDEO_FPS = 30;

export interface FoldVideoStep {
  /** Its number in the strip; null for a step that only turns the model. */
  number: number | null;
  /**
   * How long each of its folds plays, in milliseconds at normal speed: one for
   * most steps, two for a precrease (there and back), one for each fold a
   * Repeat makes.
   */
  folds: readonly number[];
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

/** What the viewer chooses that changes the picture. */
export interface FoldVideoLook {
  shape: FoldVideoShape;
  captions: boolean;
  /** How the model is turned: an orbit of the step's own view, `FOLD_TURN_VIEW` until it is dragged. */
  orbit: FoldOrbitAngles;
}

/** One picture of the preview. */
export interface FoldVideoPicture {
  range: FoldVideoRange;
  /** Milliseconds from the start of the range, at normal speed. */
  at: number;
  look: FoldVideoLook;
  /** The picture's size in pixels, in the look's shape. */
  size: FoldVideoSize;
}

export interface FoldVideoRecording {
  range: FoldVideoRange;
  speed: FoldVideoSpeed;
  look: FoldVideoLook;
}

/** What this browser can do. A video it cannot draw it cannot make either. */
export interface FoldVideoMeans {
  draws: boolean;
  records: boolean;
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
  /** What the video is of, and the paper before its first step. */
  open: (script: FoldVideoScript, opening: FoldStill) => Promise<FoldVideoMeans>;
  /** What a step does and says, by its place in the script. In any order; every step once; `open` need not have answered. */
  addStep: (step: number, legs: readonly FoldMotionLeg[], words: string) => Promise<void>;
  /** One picture; null when it is the one drawn last, and until every step has been added. */
  draw: (picture: FoldVideoPicture) => Promise<ImageBitmap | null>;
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
  means: FoldVideoMeans;
}

export interface FoldVideoReadRequest {
  studio: FoldVideoStudio;
  signal: AbortSignal;
  /** What the browser can do is known. Some of the steps may be in by then. */
  onOpen: (reading: FoldVideoReading) => void;
  /** The studio has a step, by its place in the script. `cut` is why its paper jumps, when any of its folds does. */
  onStep: (step: number, cut: FoldCutReason | null) => void;
}

/**
 * Reads the shown sequence into a studio (`foldVideoSource.ts`), its steps in
 * order. Resolves once every step is in or the signal has aborted; rejects
 * when the engine cannot answer.
 */
export type ReadFoldVideo = (request: FoldVideoReadRequest) => Promise<void>;
