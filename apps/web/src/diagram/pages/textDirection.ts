/**
 * Which way a text reads, and where its lines and runs stand for it
 * (implementation-plans/diagram-arabic-text.md): the answers of the Unicode
 * Bidirectional Algorithm, by bidi-js.
 *
 * A renderer applies the same rules to each piece of text it is given, so it is
 * given whole runs, and told which way they go ({@link rightToLeftRun}). Only
 * the order of the runs on a line is worked out here, since each has a place of
 * its own, and the side a line starts at.
 *
 * Pure.
 */
import bidiFactory from 'bidi-js';
import type { SetLine } from './diagramPageLayout';

const RIGHT_TO_LEFT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/** Whether a text has a letter that reads from right to left. Few have, and only they are asked anything more here. */
export function hasRightToLeft(text: string): boolean {
  return RIGHT_TO_LEFT.test(text);
}

let algorithm: ReturnType<typeof bidiFactory> | null = null;
/** bidi-js, its tables made for the first text that needs them. */
const bidi = () => (algorithm ??= bidiFactory());

/** Whether a paragraph reads from right to left: as its first letter does, whatever digits and signs come before it. */
export function readsRightToLeft(paragraph: string): boolean {
  return (
    hasRightToLeft(paragraph) && bidi().getEmbeddingLevels(paragraph).paragraphs[0]!.level === 1
  );
}

/** Each UTF-16 unit's embedding level in a line that reads one way or the other: odd where it goes from right to left. */
export function embeddingLevels(line: string, rightToLeft: boolean): Uint8Array {
  return bidi().getEmbeddingLevels(line, rightToLeft ? 'rtl' : 'ltr').levels;
}

/**
 * The order in which runs at these embedding levels stand, from left to right,
 * each given by its place in the text: rule L2, which turns round every stretch
 * of runs at a level and above, from the highest level down.
 */
export function visualOrder(levels: readonly number[]): number[] {
  const order = levels.map((_, index) => index);
  for (let level = Math.max(0, ...levels); level > 0; level -= 1) {
    for (let start = 0; start < order.length; start += 1) {
      let end = start;
      while (end < order.length && levels[order[end]!]! >= level) end += 1;
      if (end > start + 1) order.splice(start, end - start, ...order.slice(start, end).reverse());
      start = end;
    }
  }
  return order;
}

const RIGHT_TO_LEFT_EMBEDDING = '\u202b';
const POP_DIRECTIONAL_FORMATTING = '\u202c';

/**
 * A run's text as it is written where it goes from right to left: between the
 * two marks that say so, which draw nothing. Without them a renderer takes a
 * run to start at the left, and puts a full stop at its end on the right. The
 * marks, not the `direction` attribute: the PDF writer (usvg) reads only them.
 */
export function rightToLeftRun(text: string): string {
  return `${RIGHT_TO_LEFT_EMBEDDING}${text}${POP_DIRECTIONAL_FORMATTING}`;
}

/**
 * Whether a line has something that goes from right to left: a letter that
 * does, or the paragraph it is a line of, though all it has is digits or Latin
 * letters. Its runs are then written each by itself, and never tracked.
 */
export function goesRightToLeft(line: Pick<SetLine, 'rtl' | 'text'>): boolean {
  return line.rtl === true || hasRightToLeft(line.text);
}

type PlacedLine = Pick<SetLine, 'rtl' | 'widthMm'>;

/** Where a line's left end is in a room from `xMm`, `roomMm` wide: at its left, or for one that reads from right to left, where it ends at its right. */
export function lineLeftMm(line: PlacedLine, xMm: number, roomMm: number): number {
  return line.rtl ? xMm + roomMm - line.widthMm : xMm;
}

/** What lines set in that room take of it, from the leftmost end of one to the rightmost. */
export function linesAcrossMm(
  lines: readonly PlacedLine[],
  xMm: number,
  roomMm: number
): { x: number; w: number } {
  if (!lines.some((line) => line.rtl))
    return { x: xMm, w: Math.max(0, ...lines.map((line) => line.widthMm)) };
  const left = Math.min(...lines.map((line) => lineLeftMm(line, xMm, roomMm)));
  const right = Math.max(...lines.map((line) => lineLeftMm(line, xMm, roomMm) + line.widthMm));
  return { x: left, w: right - left };
}
