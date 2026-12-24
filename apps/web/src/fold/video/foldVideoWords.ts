/**
 * What a step says, set under its paper: its number in bold on a line of its
 * own, and its sentence centred below, in the box the layout keeps for them
 * (`foldVideoLayout.ts`).
 */
import { breakOpportunities, graphemesOf, wrapGraphemes } from '../../lib/paper/textWrap';
import type { FoldVideoBox } from './foldVideoLayout';

/** What the words are drawn with: a 2D canvas, in the studio's worker. */
export type FoldVideoPen = Pick<
  OffscreenCanvasRenderingContext2D,
  'font' | 'fillStyle' | 'textAlign' | 'textBaseline' | 'measureText' | 'fillText'
>;

/** A step's words broken into lines, ready to draw. */
export interface FoldVideoWords {
  /** Null for a step without a number: its sentence stands alone. */
  number: string | null;
  lines: readonly string[];
  /** The sentence's type size, in pixels. */
  size: number;
}

const COLOR = '#383a42';
const FAMILY = 'system-ui, sans-serif';

/** The sentence's type size, as a share of the box's height, and the number's beside it. */
const TYPE = 0.18;
const NUMBER_TYPE = 1.25;
/** From the box's top to the first line, and from one line to the next, in type sizes. */
const FIRST_LINE = 1.1;
const LEADING = 1.35;
/** How many lines lower a sentence without a number starts than the number would. */
const ALONE = 0.4;

const MOST_LINES = 3;
/** What the type is shrunk to when the lines are too many, before the last is cut short. */
const SHRINKS = [1, 0.9, 0.8];

const sentenceFont = (size: number) => `500 ${size}px ${FAMILY}`;
const numberFont = (size: number) => `700 ${size * NUMBER_TYPE}px ${FAMILY}`;

/**
 * Breaks a step's words into lines for `box`. Measuring takes far longer than
 * drawing, so the studio keeps the answer while the step shows.
 */
export function setFoldVideoWords(
  pen: FoldVideoPen,
  number: number | null,
  sentence: string,
  box: FoldVideoBox
): FoldVideoWords {
  const graphemes = graphemesOf(sentence.trim());
  const measure = (start: number, end: number) =>
    pen.measureText(graphemes.slice(start, end).join('')).width;
  const wrap = (width: number) =>
    wrapGraphemes(graphemes, {
      width,
      measure,
      maxLines: MOST_LINES,
      ellipsisWidth: () => pen.measureText('…').width,
    });

  let size = 0;
  let width = box.width;
  for (const shrink of SHRINKS) {
    size = box.height * TYPE * shrink;
    pen.font = sentenceFont(size);
    if (wrap(box.width).overflow) continue;
    width = evenWidth(wrap, widestWord(graphemes, measure), box.width);
    break;
  }
  return {
    number: number === null ? null : String(number),
    lines: wrap(width).lines.map(
      ({ start, end, ellipsis }) => graphemes.slice(start, end).join('') + (ellipsis ? '…' : '')
    ),
    size,
  };
}

/** The narrowest width, from `least`, that takes no more lines than `most` does: at it they are as even as they can be. */
function evenWidth(
  wrap: (width: number) => ReturnType<typeof wrapGraphemes>,
  least: number,
  most: number
): number {
  const count = wrap(most).lines.length;
  const holds = (width: number) => {
    const { lines, overflow } = wrap(width);
    return !overflow && lines.length <= count;
  };
  let [tooNarrow, even] = [Math.min(least, most), most];
  if (holds(tooNarrow)) return tooNarrow;
  while (even - tooNarrow > 1) {
    const middle = (tooNarrow + even) / 2;
    if (holds(middle)) even = middle;
    else tooNarrow = middle;
  }
  return even;
}

/** A line narrower than this would split a word. */
function widestWord(
  graphemes: readonly string[],
  measure: (start: number, end: number) => number
): number {
  let [start, widest] = [0, 0];
  breakOpportunities(graphemes).forEach((mayBreak, end) => {
    if (!mayBreak) return;
    widest = Math.max(widest, measure(start, end));
    start = end;
  });
  return widest;
}

/** Draws a step's words in the box they were set for. */
export function drawFoldVideoWords(
  pen: FoldVideoPen,
  { number, lines, size }: FoldVideoWords,
  box: FoldVideoBox
): void {
  const middle = box.x + box.width / 2;
  const first = box.y + size * FIRST_LINE;
  pen.fillStyle = COLOR;
  pen.textAlign = 'center';
  pen.textBaseline = 'alphabetic';
  if (number !== null) {
    pen.font = numberFont(size);
    pen.fillText(number, middle, first);
  }
  pen.font = sentenceFont(size);
  lines.forEach((line, k) => {
    pen.fillText(line, middle, first + size * LEADING * (k + (number === null ? ALONE : 1)));
  });
}
