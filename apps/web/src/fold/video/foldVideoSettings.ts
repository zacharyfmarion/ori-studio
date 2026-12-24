/**
 * What the video export remembers: the shape, speed and captions of the last
 * video saved. Which steps it plays, and from where the model is seen, are
 * chosen for each.
 *
 * Pure data and its normaliser; the settings store reads and writes this shape
 * and nothing else reads the stored JSON.
 */
import {
  FOLD_VIDEO_RATES,
  FOLD_VIDEO_SIZES,
  type FoldVideoShape,
  type FoldVideoSpeed,
} from './foldVideo';

export interface FoldVideoSettings {
  shape: FoldVideoShape;
  speed: FoldVideoSpeed;
  /** Each step's number and words under the paper. */
  captions: boolean;
}

/** Which steps a video plays: the one on screen, or every one. */
export type FoldVideoScope = 'this' | 'all';

export const DEFAULT_FOLD_VIDEO_SETTINGS: FoldVideoSettings = {
  shape: 'square',
  speed: 'normal',
  captions: true,
};

const isKeyOf = <T extends string>(table: Record<T, unknown>, value: unknown): value is T =>
  typeof value === 'string' && Object.hasOwn(table, value);

/** Read untrusted settings field by field: what is missing or wrong is the default. */
export function normalizeFoldVideoSettings(source: unknown): FoldVideoSettings {
  const raw = source && typeof source === 'object' ? (source as Record<string, unknown>) : {};
  const fallback = DEFAULT_FOLD_VIDEO_SETTINGS;
  return {
    shape: isKeyOf(FOLD_VIDEO_SIZES, raw.shape) ? raw.shape : fallback.shape,
    speed: isKeyOf(FOLD_VIDEO_RATES, raw.speed) ? raw.speed : fallback.speed,
    captions: typeof raw.captions === 'boolean' ? raw.captions : fallback.captions,
  };
}
