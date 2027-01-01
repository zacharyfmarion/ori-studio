/**
 * A Fold sequence or a diagram as a video: what its parts agree on
 * (`implementation-plans/fold-video-export.md`).
 *
 * The main thread reads the steps (`foldVideoSource.ts` a sequence's,
 * `diagram/video/` a diagram's), plans when each plays (`foldVideoPlan.ts`) and
 * plays the preview. One worker (`foldVideoStudio.ts`) keeps the paper's
 * motion, draws every picture of it and makes the file, so the preview shows
 * exactly what the file will.
 */
import type { Mat3 } from '@treemaker/origami-simulator';
import type { DocumentPaperStyle } from '../../lib/paper/documentPaperStyle';
import type { PaperScene } from '../../lib/paper/paperScene';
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

/** The short edge, in pixels, of a picture whose lines are as wide as the style says. */
export const FOLD_VIDEO_PEN_EDGE = 540;

export interface FoldVideoStep {
  /** Its number in the strip; null for a step that only turns the model. */
  number: number | null;
  /**
   * How long each of its folds plays, in milliseconds at normal speed: one for
   * most steps, two for a precrease (there and back), one for each fold a
   * Repeat makes. Until it has been read, as if all of them moved. None for a
   * step that stands still.
   */
  folds: readonly number[];
  /** Whether the video has the marks the Diagram draws on its paper; it may have none. */
  marked?: boolean;
  /** It does not go on from what the step before it left: the one fades into the other. Never said of the first, nor of any before it has been read. */
  apart?: boolean;
  /** What its picture was made from has changed since, so it stands still. */
  outdated?: boolean;
}

/** A step once the engine has worked out how its paper moves. */
export interface FoldVideoStepRead {
  /**
   * The paper it starts with, where that is not what the step before it left:
   * said of the first step and of each that is `apart`. Null for a step with no
   * paper to fold, only a drawing of it.
   */
  opening?: FoldStill | null;
  /** The motion of each of its folds; one that changes nothing for a step that stands still. */
  legs: readonly FoldMotionLeg[];
  words: string;
  /** Where it is seen from, for a step of a diagram. Any other is seen from its own view, as the viewer has turned that. */
  pose?: FoldVideoPose;
  /** The crease pattern of what it folds to, as it is drawn next to the model (`foldVideoPattern.ts`); left out where there is none to show. */
  pattern?: PaperScene;
  /** The light on its paper, for a step that has one of its own. */
  light?: PaperStyle['light'];
}

/** The sides of a rectangle: x right, y up. */
export interface FoldVideoSides {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/**
 * Where a step of a diagram is seen from. Its drawing lies in the plane through
 * `origin` that faces the eye as the step starts: places there are x right and
 * y up from `origin`, in the paper's units.
 */
export interface FoldVideoPose {
  /** The frame of the state it starts in to the view's: x right, y up, z toward the eye. It is seen from there until it is over. */
  rotation: Mat3;
  /** What it turns to, for a step that only turns the model. */
  turned?: Mat3;
  /** In the frame of the state it starts in. */
  origin: Vec3;
  /** How far off the drawing was drawn from, as a shot's `radius`; null for one drawn without perspective. */
  radius: number | null;
  /** What the drawn paper takes up of the plane: all that is known of a step that has no other. */
  box: FoldVideoSides;
  /** The part of it shown, for a zoomed step. */
  window: FoldVideoWindow | null;
}

/** The outline a zoomed step is seen through, in the plane of its drawing. */
export interface FoldVideoWindow {
  centre: readonly [number, number];
  /** Across and up, before it is turned. */
  width: number;
  height: number;
  /** The radius of its corners: half its side for a circle. */
  corner: number;
  /** How far it is turned, counter-clockwise, in radians. */
  angle: number;
  /** Whether all of the outline is drawn, or only where it cuts through paper. */
  edge: 'whole' | 'cut';
}

/**
 * What the Diagram draws of a step before its paper moves: the marks on it, the
 * line it folds along, the arrow; and for a step of a diagram the paper as its
 * card has it. The two pictures take up the same rectangle.
 */
export interface FoldVideoDrawing extends FoldVideoDrawingPlace {
  /** Clear but for the paper; null where the video's own shows under the marks. */
  paper: ImageBitmap | null;
  /** Clear but for the marks; null where there are none. */
  marks: ImageBitmap | null;
}

/** Where a step's drawing goes. */
export interface FoldVideoDrawingPlace extends FoldVideoSides {
  /**
   * The straight lines among its marks, `x0, y0, x1, y1` each, there too. A
   * line of the video's own paper one is drawn along, no further off than
   * `reach`, is left out while it shows (`foldPaperUnderMarks.ts`).
   */
  lines: Float32Array;
  reach: number;
}

/** What is known of a video before the engine has worked out how its paper moves. */
export interface FoldVideoScript {
  /** Every step, first to last. */
  steps: readonly FoldVideoStep[];
  /** Its words do not start with the steps' numbers: a diagram can hide them. */
  hidesNumbers?: boolean;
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

/** Where a step's crease pattern shows: above the model, or to its right. */
export type FoldVideoPatternPlace = 'above' | 'beside';

/** What the viewer chooses that changes the picture. */
export interface FoldVideoLook {
  captions: boolean;
  /** Whether each step first stands as the Diagram draws it, which can take more room. */
  diagrams: boolean;
  /** Where each step's crease pattern shows (`foldVideoPatternPlace`); null for nowhere. Said of the file, since a preview has its proportions only to the pixel. */
  pattern: FoldVideoPatternPlace | null;
  /** Whether it is laid out for a phone (`isFoldVideoForPhone`): said of the file as well. */
  phone: boolean;
  /** The color behind the paper, as `#rrggbb`. */
  background: string;
  /** How the paper looks. */
  style: PaperStyle;
  /** How the model is turned: an orbit of the step's own view, `FOLD_TURN_VIEW` until it is dragged. Nothing to a step with a pose. */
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
  /** What the video is of. Says whether this browser can draw it. */
  open: (script: FoldVideoScript) => Promise<boolean>;
  /** What a step does and says, by its place in the script. In any order; every step once; `open` need not have answered. */
  addStep: (step: number, read: FoldVideoStepRead) => Promise<void>;
  /**
   * How much of its paper each step is seen with as it starts, once all have
   * been added: what a picture is across there, in the paper's units. Of a
   * square picture with words, which the steps of others are close to in
   * proportion.
   */
  spans: () => Promise<readonly number[]>;
  /** What the Diagram draws of a step, in place of what it drew before: for the videos that show it, and for a step with no other paper. */
  addDrawing: (step: number, drawing: FoldVideoDrawing) => Promise<void>;
  /** One picture; null when it is the one drawn last, until every step has been added, and while a step it shows has neither paper nor its drawing. */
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

/** What the window learns of the sequence or the diagram once it has been read. */
export interface FoldVideoReading {
  script: FoldVideoScript;
  /** The style it is kept in, which the video starts out in. */
  style: DocumentPaperStyle;
  /** The step on screen, by its place in the script; null while the flat sheet is. */
  shown: number | null;
  /** Its steps have poses: the viewer does not turn the model. */
  posed: boolean;
  /** Whether this browser can draw a video. */
  draws: boolean;
}

export interface FoldVideoReadRequest {
  /** What takes the steps. */
  studio: Pick<FoldVideoStudio, 'open' | 'addStep'>;
  signal: AbortSignal;
  /** Whether the browser can draw it is known. Some of the steps may be in by then. */
  onOpen: (reading: FoldVideoReading) => void;
  /** The studio has a step, by its place in the script. */
  onStep: (step: number, found: FoldVideoStepFound) => void;
}

/** What the window learns of a step once it has been read. */
export interface FoldVideoStepFound extends Pick<FoldVideoStep, 'folds' | 'apart'> {
  /** Why its paper jumps, when any of its folds does. */
  cut: FoldCutReason | null;
  /**
   * Whether it was made out how its paper gets to the next picture, for a step
   * from or to a picture drawn from a crease pattern, which nobody folded in
   * Fold. Left out for any other.
   */
  recognised?: boolean;
}

/**
 * Reads the shown sequence or diagram into a studio (`foldVideoSource.ts`), its
 * steps in order. Resolves once every step is in or the signal has aborted;
 * rejects when the engine cannot answer.
 */
export type ReadFoldVideo = (request: FoldVideoReadRequest) => Promise<void>;

export interface FoldVideoDrawingsRequest {
  studio: FoldVideoStudio;
  signal: AbortSignal;
  /** The style they are drawn in. */
  style: PaperStyle;
  /** Whether the video shows them all; if not, only those of steps with no other paper are read. */
  all: boolean;
  /** The studio has a step's drawing, if the Diagram draws anything there: whether it has marks. */
  onStep: (step: number, marked: boolean) => void;
}

/**
 * Reads what the Diagram draws of each step into a studio that has the steps
 * (`foldVideoDrawingsSource.ts`), in order. Resolves and rejects as
 * `ReadFoldVideo` does.
 */
export type ReadFoldVideoDrawings = (request: FoldVideoDrawingsRequest) => Promise<void>;
