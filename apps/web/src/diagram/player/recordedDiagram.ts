/**
 * A diagram as it is recorded for a player that has no fold engine: each step's
 * pictures, how its paper moves, and what its layers can be opened with
 * (`implementation-plans/diagram-web-page-export.md`). The export writes it
 * (`diagram/webPage/`), and the player beside this file draws it.
 *
 * Where a place is on the sheet is told in shares of it, across and down. What a
 * step's picture has on it lies in the picture's own plane, across and up, in
 * the units of its `pose`.
 */
import type { LayerSpreadOptions, SpreadKeep } from '../../cp-workspace/folded/foldedLayerSpread';
import type {
  FoldVideoScript,
  FoldVideoSides,
  FoldVideoStepRead,
} from '../../fold/video/foldVideo';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { RecordedPatterns } from './recordedPatterns';

export type PlanePoint = readonly [x: number, y: number];
export type SheetPlace = readonly [across: number, down: number];

/** Raised whenever a player of the version before could not play what is recorded now. */
export const RECORDED_DIAGRAM_VERSION = 1;

export interface RecordedDiagram {
  version: typeof RECORDED_DIAGRAM_VERSION;
  style: PaperStyle;
  script: FoldVideoScript;
  /** One for each step of the script. */
  steps: readonly RecordedStep[];
  /** What goes beside them; null where there is none, or its author left them out. */
  patterns: RecordedPatterns | null;
}

export interface RecordedStep {
  /** Whether it is a turn of the model, and not a step of its own. */
  isTurn: boolean;
  read: Omit<FoldVideoStepRead, 'pattern'>;
  /** How long each of its legs takes to fold, in ms. */
  folds: readonly number[];
  /** Whether its picture is not where the step before leaves the paper. */
  apart: boolean;
  drawing: RecordedDrawing | null;
  spread: RecordedSpread;
}

/** What the Diagram draws of a step: its paper where that is its own picture, and its marks. */
export interface RecordedDrawing extends FoldVideoSides {
  /** As SVG, its paper's fills marked (`paperFills.ts`). */
  paper: string | null;
  marks: readonly RecordedMark[];
  /** How near a fold line a line of the paper is left out. */
  reach: number;
}

export interface RecordedMark extends FoldVideoSides {
  svg: string;
  /** The points it was put down by. */
  points: readonly PlanePoint[];
  /** What each of those lies on: where, and the layer there by a place of it on the sheet. Null off the paper. */
  on: readonly (RecordedFooting | null)[];
  /** Whether it turns with its points, as a line or an arrow does. Words only go along. */
  turns: boolean;
  /** Whether it is a line, which is as long as it is from one of its points to the other. */
  isLine: boolean;
  /** Where it is drawn along a line of the paper: that is left out under it. */
  line: readonly [x0: number, y0: number, x1: number, y1: number] | null;
}

export interface RecordedFooting {
  at: PlanePoint;
  sheet: SheetPlace;
}

/** How a step's author has its layers, and what they can be opened with as its paper lies before and after it. */
export interface RecordedSpread {
  /** As they set it in the app. */
  own: LayerSpreadOptions | null;
  /** How many times as far as it is set its picture lifts the layers of Default: more than once in perspective, where they go straight up. */
  lift: number;
  /** What the author's Affine holds still. */
  held: { keep: SpreadKeep; at: SheetPlace } | null;
  /**
   * Whether the step's picture shows what the app has for the front of its
   * model: Affine's top and bottom are that front's. A turn has no picture, and
   * goes by the step before it.
   */
  isFront: boolean;
  before: RecordedLayers | null;
  after: RecordedLayers | null;
}

/**
 * What the layers of paper that lies still can be opened with, a number for
 * each of its vertices, in its own units. Lists of two are as seen from its
 * front and from its back.
 */
export interface RecordedLayers {
  /** 1 where the front of the model faces up in the paper's frame, -1 where it faces down. */
  up: 1 | -1;
  /** What Default's solver found; null where it found nothing. */
  lift: RecordedLift | null;
  /** The panel that Affine holds still. */
  holds: Readonly<Record<SpreadKeep, number | null>>;
  /** How far Depth moves each vertex at the whole amount. */
  deep: readonly [Float32Array, Float32Array];
}

export interface RecordedLift {
  /** Toward whoever sees the front. */
  heights: Float32Array;
  /** How far each vertex is from the surface that holds still. */
  above: readonly [Float32Array, Float32Array];
  /** How far each goes in the plane, x and y. */
  shifts: readonly [Float32Array, Float32Array];
}
