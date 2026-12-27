/**
 * Where a video's paper, its words and its crease patterns go in the picture.
 * Everything is a share of the picture, so the preview is laid out as the file
 * is, only smaller.
 */
import type { FoldVideoLook, FoldVideoPatternPlace, FoldVideoSize } from './foldVideo';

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
  /** Null without crease patterns. */
  pattern: FoldVideoBox | null;
}

/** A video this many times as tall as wide is seen on a phone, which lays its own controls over the top and the bottom: neither words nor a crease pattern may stand there. */
const PHONE = 1.7;
/** One this many times as wide as tall has room for a crease pattern beside a model about as large as it is without. */
const WIDE = 1.5;

/** How tall the words are, as a share of the picture's shorter edge, and where they end, as a share of its height. */
const WORDS = { tall: 0.17, end: 1 };
const PHONE_WORDS = { tall: 0.17, end: 0.8 };
/** Under a model with its crease pattern above it, larger and further down: it is their third line, which few steps have, that ends there. */
const LOW_WORDS = { tall: 0.2, end: 0.87 };
/** How wide a line of words may be, as a share of the picture's width, and of its shorter edge: longer is a long way to read across. */
const LINE = 0.82;
const LONGEST_LINE = 1.07;

/** Where a crease pattern above the model starts and ends, and where the model's room starts under it, as shares of the picture's height. */
const ABOVE = { start: 0.07, end: 0.33, model: 0.34 };
/** Where one beside the model starts and ends, and where the model's room ends left of it, as shares of the picture's width. */
const BESIDE = { start: 0.575, end: 0.925, model: 0.5625 };
/** The most of the height over the words that one takes up there: as much as a step's paper does. */
const BESIDE_TALL = 0.9;

/** Whether a file of that size is made for a phone. */
export const isFoldVideoForPhone = ({ width, height }: FoldVideoSize): boolean =>
  height >= width * PHONE;

/** Where a file of that size has room for each step's crease pattern; null where it has none. */
export function foldVideoPatternPlace(size: FoldVideoSize): FoldVideoPatternPlace | null {
  if (isFoldVideoForPhone(size)) return 'above';
  return size.width >= size.height * WIDE ? 'beside' : null;
}

export function foldVideoLayout(
  { captions, pattern, phone }: Pick<FoldVideoLook, 'captions' | 'pattern' | 'phone'>,
  { width, height }: FoldVideoSize
): FoldVideoLayout {
  if (!captions && !pattern) {
    const picture = { x: 0, y: 0, width, height };
    return { paper: picture, clear: picture, words: null, pattern: null };
  }
  const shortEdge = Math.min(width, height);
  const { tall, end } = pattern === 'above' ? LOW_WORDS : phone ? PHONE_WORDS : WORDS;
  const wordsHeight = captions ? shortEdge * tall : 0;
  const top = pattern === 'above' ? height * ABOVE.model : 0;
  const right = pattern === 'beside' ? width * BESIDE.model : width;
  const bottom = height * end - wordsHeight;
  // No taller than the picture is wide, right over the words: in a tall one they would else stand apart.
  const paperTop = Math.max(top, bottom - width);
  const line = Math.min(width * LINE, shortEdge * LONGEST_LINE);
  const column = { x: (width - line) / 2, width: line };
  const patterns: Record<FoldVideoPatternPlace, FoldVideoBox> = {
    above: { ...column, y: height * ABOVE.start, height: height * (ABOVE.end - ABOVE.start) },
    beside: {
      x: width * BESIDE.start,
      y: (bottom * (1 - BESIDE_TALL)) / 2,
      width: width * (BESIDE.end - BESIDE.start),
      height: bottom * BESIDE_TALL,
    },
  };
  return {
    paper: { x: 0, y: paperTop, width: right, height: bottom - paperTop },
    clear: { x: 0, y: top, width: right, height: bottom - top },
    words: captions ? { ...column, y: bottom, height: wordsHeight } : null,
    pattern: pattern && patterns[pattern],
  };
}
