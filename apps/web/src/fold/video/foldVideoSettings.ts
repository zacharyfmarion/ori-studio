/**
 * What the video export remembers: how the last video saved from a workspace
 * was made. Which steps it plays, how the paper looks, and from where the model
 * is seen are chosen for each.
 *
 * Pure data, its normaliser and what the choices come to; the settings store
 * reads and writes this shape and nothing else reads the stored JSON.
 */
import { finiteNumber, isRecord } from '../../lib/documentFile/values';
import { parseHex } from '../../lib/paper/paperStyle';
import {
  FOLD_VIDEO_RATES,
  FOLD_VIDEO_SIZES,
  type FoldVideoShape,
  type FoldVideoSize,
  type FoldVideoSpeed,
} from './foldVideo';

/** The workspace a video is made from: of Fold's sequence, or of the diagram. */
export type FoldVideoSource = 'fold' | 'diagram';

/** The sizes that have a name, by what they are for. */
export type FoldVideoNamedSize = 'square' | 'youtube' | 'reels' | 'post';
export type FoldVideoResolution = '720p' | '1080p' | '1440p' | '4k';

export interface FoldVideoSettings {
  size: FoldVideoNamedSize | 'custom';
  /** How sharp a size with a name is. */
  resolution: FoldVideoResolution;
  /** The pixels of a custom size. */
  width: number;
  height: number;
  speed: FoldVideoSpeed | 'custom';
  /** A custom speed, as `FOLD_VIDEO_RATES` has the others. */
  rate: number;
  /** Each step's number and words under the paper. */
  captions: boolean;
  /** The color behind the paper, as `#rrggbb`. */
  background: string;
  /** Whether each step first stands as the Diagram draws it, and for how many seconds. */
  diagrams: boolean;
  diagramSeconds: number;
  /** Whether each step's crease pattern shows next to the model, in a picture with room for it. */
  pattern: boolean;
}

/** Which steps a video plays: the one on screen, or every one. */
export type FoldVideoScope = 'this' | 'all';

const DEFAULTS: FoldVideoSettings = {
  size: 'square',
  resolution: '1080p',
  width: 1080,
  height: 1080,
  speed: 'normal',
  rate: 1,
  captions: true,
  background: '#ffffff',
  diagrams: false,
  diagramSeconds: 2,
  pattern: false,
};

/** How each workspace's video is made until one has been saved: a diagram's opens each step as its card shows it. */
export const DEFAULT_FOLD_VIDEO_SETTINGS: Record<FoldVideoSource, FoldVideoSettings> = {
  fold: DEFAULTS,
  diagram: { ...DEFAULTS, diagrams: true },
};

const SHAPES: Record<FoldVideoNamedSize, FoldVideoShape> = {
  square: 'square',
  youtube: 'wide',
  reels: 'tall',
  post: 'portrait',
};

/** How many pixels the shorter side has. */
const SHORTER_SIDES: Record<FoldVideoResolution, number> = {
  '720p': 720,
  '1080p': 1080,
  '1440p': 1440,
  '4k': 2160,
};

/** The least sharp first. */
export const FOLD_VIDEO_RESOLUTIONS = Object.keys(SHORTER_SIDES) as readonly FoldVideoResolution[];

/** A number that may be chosen, as its field takes it (`NumberRow`). */
interface NumberChoice {
  min: number;
  max: number;
  step: number;
  /** Rounds one that was typed. */
  normalize: (value: number) => number;
}

/** A side of a custom size, in pixels: even, as a video's sides must be. */
export const FOLD_VIDEO_SIDE: NumberChoice = {
  min: 240,
  max: 3840,
  step: 2,
  normalize: (side) => 2 * Math.round(side / 2),
};

export const FOLD_VIDEO_RATE: NumberChoice = {
  min: 0.25,
  max: 4,
  step: 0.05,
  normalize: (rate) => Math.round(rate * 100) / 100,
};

export const FOLD_VIDEO_DIAGRAM_SECONDS: NumberChoice = {
  min: 0.5,
  max: 10,
  step: 0.5,
  normalize: (seconds) => Math.round(seconds * 10) / 10,
};

/** As many as a wide 4K picture has. */
const MOST_PIXELS = 3840 * 2160;

/** The longest a side of a custom size may be beside the other. */
export function longestFoldVideoSide(other: number): number {
  return Math.min(FOLD_VIDEO_SIDE.max, 2 * Math.floor(MOST_PIXELS / other / 2));
}

/** The pixels of a size with a name. */
function namedPixels(size: FoldVideoNamedSize, resolution: FoldVideoResolution): FoldVideoSize {
  const { width, height } = FOLD_VIDEO_SIZES[SHAPES[size]];
  const scaled = (side: number) => (side * SHORTER_SIDES[resolution]) / SHORTER_SIDES['1080p'];
  return { width: scaled(width), height: scaled(height) };
}

/** Every size with a name, at every resolution. */
export const FOLD_VIDEO_NAMED_SIZES: readonly FoldVideoSize[] = (
  Object.keys(SHAPES) as FoldVideoNamedSize[]
).flatMap((size) => FOLD_VIDEO_RESOLUTIONS.map((resolution) => namedPixels(size, resolution)));

/** The file's pixels. */
export function foldVideoPixels({
  size,
  resolution,
  width,
  height,
}: Pick<FoldVideoSettings, 'size' | 'resolution' | 'width' | 'height'>): FoldVideoSize {
  return size === 'custom' ? { width, height } : namedPixels(size, resolution);
}

/** How many of the plan's milliseconds pass in one of the video's. */
export function foldVideoRate({ speed, rate }: Pick<FoldVideoSettings, 'speed' | 'rate'>): number {
  return speed === 'custom' ? rate : FOLD_VIDEO_RATES[speed];
}

/**
 * The resolution asked for, or where the browser refuses it the nearest one it
 * takes: a smaller one if there is any.
 */
export function nearestFoldVideoResolution(
  asked: FoldVideoResolution,
  refuses: (resolution: FoldVideoResolution) => boolean
): FoldVideoResolution {
  const taken = FOLD_VIDEO_RESOLUTIONS.filter((each) => !refuses(each));
  const noLarger = taken.filter((each) => SHORTER_SIDES[each] <= SHORTER_SIDES[asked]);
  return noLarger.at(-1) ?? taken[0] ?? asked;
}

const isKeyOf = <T extends string>(table: Record<T, unknown>, value: unknown): value is T =>
  typeof value === 'string' && Object.hasOwn(table, value);

/** A number as its field would take it. */
function held(value: unknown, { min, max, normalize }: NumberChoice, fallback: number): number {
  const number = finiteNumber(value);
  return number === null ? fallback : Math.min(max, Math.max(min, normalize(number)));
}

/** Read untrusted settings field by field: what is missing or wrong is the default. */
export function normalizeFoldVideoSettings(
  settings: unknown,
  source: FoldVideoSource
): FoldVideoSettings {
  const raw = isRecord(settings) ? settings : {};
  const fallback = DEFAULT_FOLD_VIDEO_SETTINGS[source];
  const width = held(raw.width, FOLD_VIDEO_SIDE, fallback.width);
  const beside = { ...FOLD_VIDEO_SIDE, max: longestFoldVideoSide(width) };
  return {
    size: raw.size === 'custom' || isKeyOf(SHAPES, raw.size) ? raw.size : fallback.size,
    resolution: isKeyOf(SHORTER_SIDES, raw.resolution) ? raw.resolution : fallback.resolution,
    width,
    height: held(raw.height, beside, fallback.height),
    speed:
      raw.speed === 'custom' || isKeyOf(FOLD_VIDEO_RATES, raw.speed) ? raw.speed : fallback.speed,
    rate: held(raw.rate, FOLD_VIDEO_RATE, fallback.rate),
    captions: typeof raw.captions === 'boolean' ? raw.captions : fallback.captions,
    background: parseHex(raw.background) ?? fallback.background,
    diagrams: typeof raw.diagrams === 'boolean' ? raw.diagrams : fallback.diagrams,
    diagramSeconds: held(raw.diagramSeconds, FOLD_VIDEO_DIAGRAM_SECONDS, fallback.diagramSeconds),
    pattern: typeof raw.pattern === 'boolean' ? raw.pattern : fallback.pattern,
  };
}
