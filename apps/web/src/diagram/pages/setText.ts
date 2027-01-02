/**
 * A paragraph set into lines, from each grapheme's font and advance: the one
 * setting the composer's font and the layout's estimate share, so they break
 * and cut text the same way and differ only in how wide a character is.
 *
 * - The instruction's own line breaks are kept; runs of spaces are one space,
 *   a blank line is an empty line, and the text is set composed (NFC).
 * - Or, `pre-wrap` (the title block's description), its spaces kept as typed,
 *   as a text editor's `white-space: pre-wrap` keeps them: a paragraph's
 *   indent, runs of spaces, every blank line between paragraphs, a tab as
 *   four spaces; a line after a break starts at the margin. Blank lines at
 *   either end print nothing. A kept space is room before the next run, never
 *   a character a renderer could collapse.
 * - Lines break as `wrapGraphemes` breaks them (kinsoku, Korean keep-all).
 * - A text past `maxLines` keeps that many, the last ending in "…", set in the
 *   font of the character before it when that font has one.
 * - Each line is split into runs of one font, placed from the line's start.
 * - A run-in (a step's number before its caption, `stepNumberDisplay.ts`) is
 *   set in its own faces before the first paragraph's text, a space between,
 *   and broken with it as one paragraph: its runs carry its weight.
 * - A paragraph with letters that read from right to left is broken like any
 *   other, and its runs then put in the order they stand in
 *   (`textDirection.ts`): {@link directedLineOf}.
 *
 * Pure.
 */
import { graphemesOf, isBreakSpace, wrapGraphemes } from '../../lib/paper/textWrap';
import type { SetLine, SetRun, SetText } from './diagramPageLayout';
import { embeddingLevels, hasRightToLeft, readsRightToLeft, visualOrder } from './textDirection';

export const ELLIPSIS = '…';

/** How a text's white space is set: runs of it made one space, or kept as typed (`pre-wrap`). */
export type TextSpaces = 'collapse' | 'pre-wrap';

/** A tab, in a text whose spaces are kept. */
const TAB = '    ';

/** A grapheme of joiners, or of marks with no letter under them: a line is as wide without it. */
const JOINERS_AND_MARKS = /^[\p{Default_Ignorable_Code_Point}\p{M}]+$/u;

/** How a paragraph's graphemes are set: each one's font, and its advance in mm. */
export interface SetGraphemes {
  fonts: readonly string[];
  advances: readonly number[];
}

export interface TextFaces {
  /** Fonts and advances for one paragraph's graphemes. */
  set: (graphemes: readonly string[]) => SetGraphemes;
  /** The font "…" is set in after a grapheme in `font`, and its advance in mm. */
  ellipsis: (font: string) => { font: string; advance: number };
}

/** A run set in other faces before a text's first line (`TextSetter.paragraph`): its text, its faces and their weight. */
export interface RunIn {
  text: string;
  faces: TextFaces;
  weight: 400 | 700;
}

interface Paragraph {
  graphemes: string[];
  fonts: readonly string[];
  /** prefix[i]: the advance of graphemes [0, i). */
  prefix: number[];
  /** How many graphemes at its start are a run-in, and their weight: none on every paragraph but a text's first. */
  runIn: { count: number; weight: 400 | 700 } | null;
  /** Only of one with letters that read from right to left: whether the whole of it does, and the faces it is set in. */
  directed: { rtl: boolean; faces: TextFaces } | null;
}

/** A paragraph of `graphemes`, set in `faces` as `set` says, the first `runIn.count` of them a run-in. */
function paragraphOf(
  graphemes: string[],
  faces: TextFaces,
  { fonts, advances }: SetGraphemes,
  runIn: Paragraph['runIn'] = null
): Paragraph {
  const prefix = [0];
  for (const advance of advances) prefix.push(prefix.at(-1)! + advance);
  const text = graphemes.join('');
  const directed = hasRightToLeft(text) ? { rtl: readsRightToLeft(text), faces } : null;
  return { graphemes, fonts, prefix, runIn, directed };
}

/**
 * Lines of `text`, at most `widthMm` wide and `maxLines` many; with `runIn`,
 * its first line starts with that run, set in its own faces, a space before
 * the text — the run alone where there is no text.
 */
export function setTextLines(
  text: string,
  widthMm: number,
  maxLines: number,
  faces: TextFaces,
  spaces: TextSpaces = 'collapse',
  runIn?: RunIn
): SetText {
  const keepSpaces = spaces === 'pre-wrap';
  const lead = runIn ? graphemesOf(runIn.text.normalize('NFC').trim()) : [];
  /** The run-in's graphemes before `graphemes`, each set in its own faces: the run-in alone before none. */
  const ledBy = (graphemes: string[], set: SetGraphemes): Paragraph => {
    const own = runIn!.faces.set(lead);
    return paragraphOf(
      [...lead, ...graphemes],
      faces,
      { fonts: [...own.fonts, ...set.fonts], advances: [...own.advances, ...set.advances] },
      { count: lead.length, weight: runIn!.weight }
    );
  };
  const paragraphs = (keepSpaces ? keptParagraphsOf(text) : paragraphsOf(text)).map(
    (source, index): Paragraph => {
      const led = index === 0 && lead.length > 0;
      // The space after a run-in is the text's, set in its faces as a space before its first word would be.
      const graphemes = graphemesOf(led ? ` ${source}` : source);
      const set = faces.set(graphemes);
      return led ? ledBy(graphemes, set) : paragraphOf(graphemes, faces, set);
    }
  );
  if (lead.length > 0 && paragraphs.length === 0)
    paragraphs.push(ledBy([], { fonts: [], advances: [] }));
  const measureIn = (paragraph: Paragraph) => (start: number, end: number) =>
    paragraph.prefix[end]! - paragraph.prefix[start]!;

  const all: { paragraph: Paragraph; start: number; end: number }[] = [];
  for (const paragraph of paragraphs) {
    const { lines } = wrapGraphemes(paragraph.graphemes, {
      width: widthMm,
      measure: measureIn(paragraph),
      keepIndent: keepSpaces,
    });
    if (lines.length === 0) all.push({ paragraph, start: 0, end: 0 });
    for (const line of lines) all.push({ paragraph, start: line.start, end: line.end });
  }
  const linesNeeded = all.length;
  if (linesNeeded <= maxLines) {
    return {
      lines: all.map(({ paragraph, start, end }) =>
        lineOf(paragraph, start, end, null, keepSpaces)
      ),
      linesNeeded,
    };
  }

  const kept = all.slice(0, Math.max(0, maxLines));
  const last = kept.at(-1);
  if (!last) return { lines: [], linesNeeded };
  // The last kept line gives up graphemes until "…" fits after them — also
  // when it ends its paragraph and the text cut is a paragraph after it.
  const { paragraph, start } = last;
  const measure = measureIn(paragraph);
  const trimEnd = (end: number) => {
    while (end > start && isBreakSpace(paragraph.graphemes[end - 1]!)) end -= 1;
    return end;
  };
  const ellipsisAfter = (end: number) =>
    faces.ellipsis(paragraph.fonts[end > start ? end - 1 : start] ?? '').advance;
  let end = last.end;
  while (end > start && measure(start, trimEnd(end)) + ellipsisAfter(trimEnd(end)) > widthMm + 1e-9)
    end -= 1;
  end = trimEnd(end);
  let cut = lineOf(paragraph, start, end, faces, keepSpaces);
  const widthless = (index: number) =>
    measure(index, index + 1) === 0 && JOINERS_AND_MARKS.test(paragraph.graphemes[index]!);
  // A letter that joined the next one ends the line in another shape, a wider one: measured as it stands.
  while (paragraph.directed && end > start && cut.widthMm > widthMm + 1e-9) {
    // As wide without the joiners it ends in, which can be thousands: not measured again for each.
    while (end - 1 > start && widthless(end - 1)) end -= 1;
    end = trimEnd(end - 1);
    cut = lineOf(paragraph, start, end, faces, keepSpaces);
  }
  const lines = kept
    .slice(0, -1)
    .map((line) => lineOf(line.paragraph, line.start, line.end, null, keepSpaces));
  return { lines: [...lines, cut], linesNeeded };
}

/**
 * One set line; `ellipsis` given, it ends in "…". With `keepSpaces`, a space
 * that is kept as typed — one of the line's leading spaces, or of a run of two
 * or more — is room before the next run, not a character in one.
 */
function lineOf(
  paragraph: Paragraph,
  start: number,
  end: number,
  ellipsis: TextFaces | null,
  keepSpaces = false
): SetLine {
  if (paragraph.directed) return directedLineOf(paragraph, start, end, ellipsis, keepSpaces);
  const { graphemes, runIn } = paragraph;
  const runs: SetRun[] = [];
  let x = 0;
  let room = false;
  for (let index = start; index < end; index += 1) {
    const font = paragraph.fonts[index]!;
    const advance = paragraph.prefix[index + 1]! - paragraph.prefix[index]!;
    if (keepSpaces && isKeptSpace(graphemes, start, index)) {
      room = true;
    } else {
      const weight = runIn && index < runIn.count ? runIn.weight : undefined;
      appendRun(runs, font, graphemes[index]!, x, advance, room, weight);
      room = false;
    }
    x += advance;
  }
  if (ellipsis) {
    const before = end > start ? paragraph.fonts[end - 1]! : (paragraph.fonts[start] ?? '');
    const mark = ellipsis.ellipsis(before);
    appendRun(runs, mark.font, ELLIPSIS, x, mark.advance, room);
    x += mark.advance;
  }
  const text = graphemes.slice(start, end).join('') + (ellipsis ? ELLIPSIS : '');
  return { text, widthMm: x, runs, ellipsis: ellipsis !== null };
}

const NO_BREAK_SPACE = '\u00a0';

/**
 * One set line of a paragraph with letters that read from right to left, whose
 * graphemes stand in another order than they are written in.
 *
 * - A line in one face is one run, and its renderer puts it in order: Arabic
 *   words with their digits, brackets and Latin letters (`fontScripts.ts`).
 * - A line in more — a step's number in bold, a character from another font —
 *   is cut where the face changes and where the direction does, and each run
 *   placed where the Unicode rules put it. The runs stay in the text's order.
 *   A space between two of them is room, and part of neither: written, a
 *   renderer would put it at the end of the line it takes the run for.
 * - A space kept as typed is room too at a run's end, as an indent is, and
 *   inside one a no-break space, which no renderer collapses.
 */
function directedLineOf(
  paragraph: Paragraph,
  start: number,
  end: number,
  ellipsis: TextFaces | null,
  keepSpaces: boolean
): SetLine {
  const { runIn } = paragraph;
  const { rtl, faces } = paragraph.directed!;
  const graphemes = paragraph.graphemes
    .slice(start, end)
    .map((grapheme, at) =>
      keepSpaces && isKeptSpace(paragraph.graphemes, start, start + at) ? NO_BREAK_SPACE : grapheme
    );
  const lead = Math.min(graphemes.length, Math.max(0, (runIn?.count ?? 0) - start));
  // Measured as the line stands: a word cut to fit it ends in another shape than it had whole.
  const own = faces.set(graphemes.slice(lead));
  const pieces = graphemes.map((text, at) => ({
    text,
    font: at < lead ? paragraph.fonts[start + at]! : own.fonts[at - lead]!,
    advance:
      at < lead
        ? paragraph.prefix[start + at + 1]! - paragraph.prefix[start + at]!
        : own.advances[at - lead]!,
    weight: at < lead ? runIn!.weight : undefined,
  }));
  if (ellipsis) {
    const mark = ellipsis.ellipsis(pieces.at(-1)?.font ?? paragraph.fonts[start] ?? '');
    pieces.push({ text: ELLIPSIS, ...mark, weight: undefined });
  }
  const text = pieces.map((piece) => piece.text).join('');
  const alone = pieces.every(
    ({ font, weight }) => font === pieces[0]!.font && weight === pieces[0]!.weight
  );
  const levels = alone ? null : embeddingLevels(text, rtl);

  const cut: { pieces: typeof pieces; level: number }[] = [];
  let unit = 0;
  for (const piece of pieces) {
    const level = levels ? levels[unit]! : Number(rtl);
    unit += piece.text.length;
    const last = cut.at(-1);
    const { font, weight } = last?.pieces[0] ?? {};
    if (last && font === piece.font && weight === piece.weight && last.level === level)
      last.pieces.push(piece);
    else cut.push({ pieces: [piece], level });
  }
  const runs: (SetRun | null)[] = cut.map(() => null);
  let x = 0;
  for (const at of visualOrder(cut.map(({ level }) => level))) {
    const { pieces, level } = cut[at]!;
    const goesLeft = level % 2 === 1;
    let [first, end] = [0, pieces.length];
    while (first < end && isBreakSpace(pieces[first]!.text)) first += 1;
    while (end > first && isBreakSpace(pieces[end - 1]!.text)) end -= 1;
    const words = pieces.slice(first, end);
    if (words.length > 0) {
      const { font, weight } = words[0]!;
      runs[at] = {
        font,
        text: words.map((piece) => piece.text).join(''),
        xMm: x + widthOf(goesLeft ? pieces.slice(end) : pieces.slice(0, first)),
        widthMm: widthOf(words),
        ...(weight ? { weight } : {}),
        ...(goesLeft ? { rtl: true as const } : {}),
      };
    }
    x += widthOf(pieces);
  }
  return {
    text,
    widthMm: x,
    runs: runs.filter((run) => run !== null),
    ellipsis: ellipsis !== null,
    ...(rtl ? { rtl: true as const } : {}),
  };
}

/** What graphemes take of a line together, mm. */
function widthOf(pieces: readonly { advance: number }[]): number {
  return pieces.reduce((sum, { advance }) => sum + advance, 0);
}

/** Whether the space at `index` is kept as room: one of its line's leading spaces, or of a run of two or more. */
function isKeptSpace(graphemes: readonly string[], start: number, index: number): boolean {
  if (!isBreakSpace(graphemes[index]!)) return false;
  const beside = (at: number) =>
    at >= start && at < graphemes.length && isBreakSpace(graphemes[at]!);
  return index === start || beside(index - 1) || beside(index + 1);
}

/**
 * `text` added to the last run where it is in the same font and weight and
 * follows on (`afterRoom` false), else a run of its own; `weight`, a
 * run-in's, where it is set in another weight than its line.
 */
function appendRun(
  runs: SetRun[],
  font: string,
  text: string,
  x: number,
  advance: number,
  afterRoom = false,
  weight?: 400 | 700
): void {
  const last = runs.at(-1);
  if (last && last.font === font && last.weight === weight && !afterRoom) {
    last.text += text;
    last.widthMm += advance;
  } else {
    runs.push({ font, text, xMm: x, widthMm: advance, ...(weight ? { weight } : {}) });
  }
}

/**
 * The text's paragraphs: its own lines, each with runs of white space made one
 * space, in composed form (NFC) — a decomposed accent, as pasted from some
 * sources, is set as the font's own accented letter.
 */
function paragraphsOf(text: string): string[] {
  const trimmed = text.normalize('NFC').trim();
  if (trimmed === '') return [];
  return trimmed.split(/\r\n|\r|\n/).map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim());
}

/**
 * The text's paragraphs with its spaces kept (`pre-wrap`): its own lines as
 * typed, a tab four spaces, in composed form (NFC); blank lines at either end
 * left out, every one between kept.
 */
function keptParagraphsOf(text: string): string[] {
  const lines = text
    .normalize('NFC')
    .replace(/\t/g, TAB)
    .replace(/[\f\v]/g, ' ')
    .split(/\r\n|\r|\n/);
  const blank = (line: string) => line.trim() === '';
  let first = 0;
  let last = lines.length;
  while (first < last && blank(lines[first]!)) first += 1;
  while (last > first && blank(lines[last - 1]!)) last -= 1;
  return lines.slice(first, last);
}
