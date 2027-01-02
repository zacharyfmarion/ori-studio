/**
 * What typing in a text does to its linked step numbers
 * (`implementation-plans/diagram-linked-step-numbers.md`): a step's number is
 * linked once it is finished, one typed into is let go, and Backspace takes
 * one whole.
 *
 * Only a number the typing brought is linked. One that was already there is
 * left as it was, so a file's numbers stay plain, and so does one its author
 * unlinked.
 *
 * Pure.
 */
import { DIGIT, writeNumber } from './stepDigits';
import {
  changeBetween,
  changed,
  reachesInto,
  wholeLinks,
  withLink,
  type LinkedText,
  type TextChange,
} from './stepLinkText';
import { countsTimes, DASH, numbersIn, stepReferences, type NumberInText } from './stepReferences';

/** What the numbers in a text are read against. */
export interface StepLinkContext {
  /** The diagram's steps, in order, by id. */
  readonly order: readonly string[];
  /** A text that is only a number names a step, as a repeat callout's does. */
  readonly alone: boolean;
  /** An input method is still at the text, and what it has put there may not be changed yet. */
  readonly composing?: boolean;
}

export interface Typed {
  readonly linked: LinkedText;
  /** Where the caret goes: the text may be shorter than what was typed. */
  readonly caret: number;
  /**
   * Where a step's number that is not linked yet starts: more of it may be
   * coming, at the caret, or its `#` cannot go yet. {@link finished} links it.
   */
  readonly unfinished: number | null;
  /** Whether a number was linked. */
  readonly links: boolean;
}

/** After a number, up to the caret: nothing, or a dash another number may follow. */
const GOES_ON = new RegExp(`^(?:\\s*${DASH}\\s*)?$`);

const ENDS_IN_A_DIGIT = new RegExp(`${DIGIT}$`);

const hashesIn = (text: string): number => text.split('#').length - 1;

/**
 * Whether a number of `text` names steps there are, written as a link writes
 * it, which "03", "6-6" and "6-٩" are not, and clear of the digits of another, as "12#3" is not.
 */
function namesSteps(
  text: string,
  { start, end, first, last, between }: NumberInText,
  order: readonly string[]
): boolean {
  if (first < 1 || first > last || last > order.length) return false;
  if (ENDS_IN_A_DIGIT.test(text.slice(0, start))) return false;
  const words = text.slice(start, end).replaceAll('#', '');
  const [from, to] = [writeNumber(first, words), writeNumber(last, words)];
  return words === (first === last ? from : `${from}${between}${to}`);
}

/** `linked` with the number `at` following the steps it names, its `#` gone. */
const follow = (linked: LinkedText, at: NumberInText, order: readonly string[]): LinkedText =>
  withLink(
    linked,
    at,
    { from: order[at.first - 1]!, to: order[at.last - 1]! },
    order,
    // A `#` before a range's second number is no part of what stands between them.
    at.between
  );

/** Backspace, or Delete, at a linked number takes all of it. */
function wholeNumberTaken(linked: LinkedText, change: TextChange): TextChange {
  if (change.put !== '' || change.end - change.start !== 1) return change;
  const link = linked.links.find((each) => reachesInto(change, each));
  return link ? { start: link.start, end: link.end, put: '' } : change;
}

/**
 * `linked` without a number that what was just typed makes a count: "Repeat
 * the step 3 times" was linked at the space, before its next word came.
 */
function withoutCounts(linked: LinkedText, was: string, change: TextChange): LinkedText {
  const links = linked.links.filter(
    ({ end }) => end > change.start || countsTimes(was, end) || !countsTimes(linked.text, end)
  );
  return links.length === linked.links.length ? linked : { ...linked, links };
}

/** Where `at` stood before `change`; null for a number the change made or altered. */
function before(at: NumberInText, change: TextChange): number | null {
  if (at.end <= change.start) return at.start;
  const moved = change.start + change.put.length;
  return at.start >= moved ? at.start - change.put.length + (change.end - change.start) : null;
}

/**
 * `now` once what is typed made its text `next`, with the caret at `caret`.
 * `unfinished` is the number left unlinked by the typing before.
 */
export function typed(
  now: LinkedText,
  next: string,
  caret: number,
  unfinished: number | null,
  { order, alone, composing = false }: StepLinkContext
): Typed {
  const change = wholeNumberTaken(now, changeBetween(now.text, next));
  const after = changed(now, change);
  const taken = next.length - after.text.length;
  const whole = wholeLinks(after);
  let linked = withoutCounts(whole, now.text, change);
  let to = taken > 0 ? change.start : caret;

  const were = new Set(stepReferences(now.text, alone).map(({ start, end }) => `${start} ${end}`));
  // A linked number with more typed onto it names steps still, whatever the words round it say.
  const longer = after.links.filter((link) => !whole.links.includes(link));
  const found = [
    ...stepReferences(linked.text, alone),
    ...numbersIn(linked.text).filter((number) => longer.some((link) => reachesInto(number, link))),
  ];
  const fresh = [...new Map(found.map((number) => [number.start, number])).values()]
    .filter((number) => {
      if (linked.links.some((link) => reachesInto(number, link))) return false;
      const was = before(number, change);
      if (was === null || was === unfinished) return true;
      return !were.has(`${was} ${was + number.end - number.start}`);
    })
    .filter((number) => namesSteps(linked.text, number, order))
    .sort((a, b) => b.start - a.start);

  let still: number | null = null;
  let links = false;
  // From the last to the first, so one that loses its `#` moves none still to come.
  for (const number of fresh) {
    const atCaret = number.end <= to && GOES_ON.test(linked.text.slice(number.end, to));
    if (atCaret || (composing && number.hash)) {
      still = number.start;
      continue;
    }
    const { text } = linked;
    linked = follow(linked, number, order);
    // All that goes is its `#`: the caret steps back over one that stood before it.
    to -= hashesIn(text.slice(number.start, Math.min(number.end, to)));
    if (still !== null && still > number.start) still -= text.length - linked.text.length;
    links = true;
  }
  return { linked, caret: to, unfinished: still, links };
}

/** `linked` with the number typing left `unfinished` linked, as far as it goes: for when it is left there, or saved. */
export function finished(
  linked: LinkedText,
  unfinished: number | null,
  { order }: StepLinkContext
): LinkedText {
  const number = numbersIn(linked.text).find(({ start }) => start === unfinished);
  return number && namesSteps(linked.text, number, order) ? follow(linked, number, order) : linked;
}
