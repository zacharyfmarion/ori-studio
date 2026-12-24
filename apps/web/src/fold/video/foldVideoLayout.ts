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
  paper: FoldVideoBox;
  /** Null without captions. */
  words: FoldVideoBox | null;
}

/** The height of the words, as a share of the picture's shorter edge. */
const WORDS = 0.17;
/** How far down a tall picture anything may stand: phone apps lay their own controls over the rest. */
const TALL_FLOOR = 0.8;
/** How wide a line of words may be: shorter in a wide picture, where it would be a long way to read across. */
const LINE = 0.82;
const WIDE_LINE = 0.6;

export function foldVideoLayout(
  { shape, captions }: Pick<FoldVideoLook, 'shape' | 'captions'>,
  { width, height }: FoldVideoSize
): FoldVideoLayout {
  if (!captions) return { paper: { x: 0, y: 0, width, height }, words: null };
  const wordsHeight = Math.min(width, height) * WORDS;
  const floor = shape === 'tall' ? height * TALL_FLOOR : height;
  const top = floor - wordsHeight;
  const line = width * (shape === 'wide' ? WIDE_LINE : LINE);
  const paperTop = shape === 'tall' ? top - width : 0;
  return {
    paper: { x: 0, y: paperTop, width, height: top - paperTop },
    words: { x: (width - line) / 2, y: top, width: line, height: wordsHeight },
  };
}
