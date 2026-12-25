/**
 * Where a video's paper and its words go in the picture. Everything is a share
 * of the picture, so the preview is laid out as the file is, only smaller.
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
  /** All of the picture that paper on the move may go into: everything but the words. */
  clear: FoldVideoBox;
  /** Null without captions. */
  words: FoldVideoBox | null;
}

/** The height of the words, as a share of the picture's shorter edge. */
const WORDS = 0.17;
/** A picture this many times as tall as wide is seen on a phone, which lays its own controls over the bottom: nothing may stand there. */
const PHONE = 1.7;
const PHONE_FLOOR = 0.8;
/** How wide a line of words may be, as a share of the picture's width, and of its shorter edge: longer is a long way to read across. */
const LINE = 0.82;
const LONGEST_LINE = 1.07;

export function foldVideoLayout(
  { captions }: Pick<FoldVideoLook, 'captions'>,
  { width, height }: FoldVideoSize
): FoldVideoLayout {
  const picture = { x: 0, y: 0, width, height };
  if (!captions) return { paper: picture, clear: picture, words: null };
  const shortEdge = Math.min(width, height);
  const wordsHeight = shortEdge * WORDS;
  const floor = height >= width * PHONE ? height * PHONE_FLOOR : height;
  const top = floor - wordsHeight;
  const line = Math.min(width * LINE, shortEdge * LONGEST_LINE);
  // No taller than wide, right over the words: in a tall picture they would else stand apart.
  const paperTop = Math.max(0, top - width);
  return {
    paper: { x: 0, y: paperTop, width, height: top - paperTop },
    clear: { x: 0, y: 0, width, height: top },
    words: { x: (width - line) / 2, y: top, width: line, height: wordsHeight },
  };
}
