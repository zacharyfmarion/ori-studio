/**
 * Where a video's paper, its words and its crease patterns go in the picture.
 * Everything is a share of the picture, so the preview is laid out as the file
 * is, only smaller.
 */
import type { FoldVideoLook, FoldVideoSize } from './foldVideo';

/** A part of the picture, in pixels from its top left corner. */
export interface FoldVideoBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FoldVideoLayout {
  /** What a step's paper fills, in the middle of it, as the step starts. */
  paper: FoldVideoBox;
  /** All of the picture that paper on the move may go into: everything but the words and the crease pattern. */
  clear: FoldVideoBox;
  /** Null without captions. */
  words: FoldVideoBox | null;
  /** Null without crease patterns, and in a picture with no room for them. */
  pattern: FoldVideoBox | null;
}

/** The height of the words, as a share of the picture's shorter edge. */
const WORDS = 0.17;
/** A picture this many times as tall as wide is seen on a phone, which lays its own controls over the top and the bottom: neither words nor a crease pattern may stand there. */
const PHONE = 1.7;
const PHONE_FLOOR = 0.8;
/** Where a crease pattern goes, and where the model's room starts under it, as shares of the picture's height. */
const PATTERN_TOP = 0.12;
const PATTERN_BOTTOM = 0.34;
const UNDER_PATTERN = 0.35;
/** How wide a line of words may be, as a share of the picture's width, and of its shorter edge: longer is a long way to read across. */
const LINE = 0.82;
const LONGEST_LINE = 1.07;

/** Whether a crease pattern can be shown above the model: only a picture made for a phone is tall enough. */
export const foldVideoFitsPattern = ({ width, height }: FoldVideoSize): boolean =>
  height >= width * PHONE;

export function foldVideoLayout(
  look: Pick<FoldVideoLook, 'captions' | 'pattern'>,
  size: FoldVideoSize
): FoldVideoLayout {
  const { width, height } = size;
  const { captions } = look;
  const phone = foldVideoFitsPattern(size);
  const pattern = look.pattern && phone;
  if (!captions && !pattern) {
    const picture = { x: 0, y: 0, width, height };
    return { paper: picture, clear: picture, words: null, pattern: null };
  }
  const shortEdge = Math.min(width, height);
  const wordsHeight = captions ? shortEdge * WORDS : 0;
  const top = pattern ? height * UNDER_PATTERN : 0;
  const bottom = (phone ? height * PHONE_FLOOR : height) - wordsHeight;
  // No taller than wide, right over the words: in a tall picture they would else stand apart.
  const paperTop = Math.max(top, bottom - width);
  const line = Math.min(width * LINE, shortEdge * LONGEST_LINE);
  const column = { x: (width - line) / 2, width: line };
  return {
    paper: { x: 0, y: paperTop, width, height: bottom - paperTop },
    clear: { x: 0, y: top, width, height: bottom - top },
    words: captions ? { ...column, y: bottom, height: wordsHeight } : null,
    pattern: pattern
      ? { ...column, y: height * PATTERN_TOP, height: height * (PATTERN_BOTTOM - PATTERN_TOP) }
      : null,
  };
}
