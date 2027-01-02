/**
 * A text and the step numbers in it that follow their steps
 * (`implementation-plans/diagram-linked-step-numbers.md`). The text is plain
 * words, the numbers written in it; a link beside it says which steps a number
 * stands for, and where it stands.
 *
 * Steps are given in order, by id: a step's number is its place there.
 *
 * Pure: each returns the very text it was given where nothing changes.
 */
import { digitNear, writeNumber } from './stepDigits';
import { numbersIn, stepReferences } from './stepReferences';

/** The steps a linked number names: one, the same twice, or the ends of a range. */
export interface LinkedSteps {
  readonly from: string;
  readonly to: string;
}

/** A number in a text that follows its steps. */
export interface StepLink {
  /** Where the number stands in the text: from `start`, up to `end`. */
  readonly start: number;
  readonly end: number;
  /** Null once every step it named is gone: it reads {@link LINK_GONE}. */
  readonly steps: LinkedSteps | null;
  /** What stands between a range's two numbers, as its author typed it: a dash, or " to ". */
  readonly between: string;
}

export interface LinkedText {
  readonly text: string;
  /** In the order they stand in the text; none over another. */
  readonly links: readonly StepLink[];
}

/** What a linked number reads once its steps are gone. */
export const LINK_GONE = '?';

/** Between the numbers of a range picked from the list. */
export const RANGE_DASH = '–';

/** A stretch of a text. */
export interface TextSpan {
  readonly start: number;
  readonly end: number;
}

/** What `texts` holds for the text `id`: a file's id may be a word every object answers to. */
export const linkedAt = (
  texts: Readonly<Record<string, LinkedText>> | undefined,
  id: string
): LinkedText | undefined => (texts && Object.hasOwn(texts, id) ? texts[id] : undefined);

/** `text` with none of its numbers linked. */
export const plainText = (text: string): LinkedText => ({ text, links: [] });

/** Whether two linked texts read and follow the same. */
export function sameLinkedText(a: LinkedText, b: LinkedText): boolean {
  return a.text === b.text && sameLinks(a.links, b.links);
}

function sameLinks(a: readonly StepLink[], b: readonly StepLink[]): boolean {
  return a === b || (a.length === b.length && a.every((link, index) => sameLink(link, b[index]!)));
}

const sameLink = (a: StepLink, b: StepLink): boolean =>
  a.start === b.start &&
  a.end === b.end &&
  a.between === b.between &&
  a.steps?.from === b.steps?.from &&
  a.steps?.to === b.steps?.to;

/** What a linked number reads, in the steps' `order` now and in the digits of `like`. */
function linkWords(
  link: Pick<StepLink, 'steps' | 'between'>,
  order: readonly string[],
  like: string
): string {
  if (!link.steps) return LINK_GONE;
  const ends = [order.indexOf(link.steps.from) + 1, order.indexOf(link.steps.to) + 1];
  const [first, last] = [Math.min(...ends), Math.max(...ends)];
  if (first === 0) return LINK_GONE;
  const [from, to] = [writeNumber(first, like), writeNumber(last, like)];
  return first === last ? from : `${from}${link.between || RANGE_DASH}${to}`;
}

/** `linked` with every linked number written as its steps are numbered now. */
export function renumbered(linked: LinkedText, order: readonly string[]): LinkedText {
  let text = '';
  let at = 0;
  const links = linked.links.map((link) => {
    text += linked.text.slice(at, link.start);
    const start = text.length;
    text += linkWords(link, order, linked.text.slice(link.start, link.end));
    at = link.end;
    return { ...link, start, end: text.length };
  });
  text += linked.text.slice(at);
  const next = { text, links };
  return sameLinkedText(next, linked) ? linked : next;
}

/** Of `places`, given in the order their steps had, the most that still rise. */
function inOrder(places: readonly number[]): readonly number[] {
  // Where the lowest run of each length ends, and what stands before each place in its run.
  const ends: number[] = [];
  const before = new Map<number, number | undefined>();
  for (const place of places) {
    const rises = place > (ends.at(-1) ?? -1);
    const length = rises ? ends.length : ends.findIndex((end) => end >= place);
    before.set(place, ends[length - 1]);
    ends[length] = place;
  }
  const run: number[] = [];
  for (let at = ends.at(-1); at !== undefined; at = before.get(at)) run.push(at);
  return run.reverse();
}

const NONE: ReadonlySet<string> = new Set();

/**
 * The steps that moved as the steps went from `was` to `now`, where no edit
 * says which it picked up and put down, as in a file another build changed:
 * the fewest that leave all the others in the order they had.
 */
export function movedBetween(was: readonly string[], now: readonly string[]): ReadonlySet<string> {
  const places = new Map(now.map((id, index) => [id, index]));
  const both = was.filter((id) => places.has(id));
  const still = new Set(inOrder(both.map((id) => places.get(id)!)));
  return still.size === both.length
    ? NONE
    : new Set(both.filter((id) => !still.has(places.get(id)!)));
}

/**
 * What a range that named the steps `named`, in that order, names once the
 * steps are `now` and `moved` are the ones put down elsewhere. It keeps the
 * steps it had: an end that goes, or is moved away, hands over to the step
 * next to it in the range, and a step now between its ends is in it. Null once
 * no step is left.
 */
export function fitted(
  named: readonly string[],
  now: readonly string[],
  moved: ReadonlySet<string>
): LinkedSteps | null {
  const places = new Map(now.map((id, index) => [id, index]));
  const own = new Set(named.filter((id) => places.has(id)));
  if (own.size === 0) return null;
  const still = [...own].filter((id) => !moved.has(id));
  const run = inOrder((still.length > 0 ? still : [...own]).map((id) => places.get(id)!));
  let first = run[0]!;
  let last = run.at(-1)!;
  // One of its own moved, but only to the edge of the rest: still in it.
  while (first > 0 && own.has(now[first - 1]!)) first -= 1;
  while (last < now.length - 1 && own.has(now[last + 1]!)) last += 1;
  return { from: now[first]!, to: now[last]! };
}

/** The steps a link names once the steps went from `was` to `now`, `moved` put down elsewhere ({@link fitted}). */
export function refitted(
  steps: LinkedSteps,
  was: readonly string[],
  now: readonly string[],
  moved: ReadonlySet<string>
): LinkedSteps | null {
  const ends = [was.indexOf(steps.from), was.indexOf(steps.to)];
  if (ends.includes(-1)) return now.includes(steps.from) && now.includes(steps.to) ? steps : null;
  const next = fitted(was.slice(Math.min(...ends), Math.max(...ends) + 1), now, moved);
  return next?.from === steps.from && next.to === steps.to ? steps : next;
}

/** `linked` once the steps went from `was` to `now`, renumbered ({@link refitted}). */
export function reordered(
  linked: LinkedText,
  was: readonly string[],
  now: readonly string[],
  moved: ReadonlySet<string> = movedBetween(was, now)
): LinkedText {
  const links = linked.links.map((link) => {
    const steps = link.steps && refitted(link.steps, was, now, moved);
    return steps === link.steps ? link : { ...link, steps };
  });
  return renumbered(
    links.every((link, index) => link === linked.links[index]) ? linked : { ...linked, links },
    now
  );
}

/** Where `next` differs from `text`: the stretch of `text` replaced, and what is there now. */
export interface TextChange extends TextSpan {
  readonly put: string;
}

export function changeBetween(text: string, next: string): TextChange {
  let start = 0;
  let tail = 0;
  while (start < text.length && start < next.length && text[start] === next[start]) start += 1;
  while (
    tail < text.length - start &&
    tail < next.length - start &&
    text[text.length - 1 - tail] === next[next.length - 1 - tail]
  )
    tail += 1;
  return { start, end: text.length - tail, put: next.slice(start, next.length - tail) };
}

/** Where the place `at` in a text is once `change` is made to it: from inside what is replaced, at the end of it. */
export const placeAfter = ({ start, end, put }: TextChange, at: number): number =>
  at <= start ? at : Math.max(at, end) - end + start + put.length;

/** Whether a change reaches into a link: an insertion inside it, or a replacement of any of it. */
export const reachesInto = (change: TextSpan, link: TextSpan): boolean =>
  change.start === change.end
    ? link.start < change.start && link.end > change.start
    : link.start < change.end && link.end > change.start;

/** `linked` with `change` made to its text: links after it move along, and one it reaches into is let go. */
export function changed(linked: LinkedText, { start, end, put }: TextChange): LinkedText {
  const text = linked.text.slice(0, start) + put + linked.text.slice(end);
  const by = put.length - (end - start);
  return {
    text,
    links: linked.links
      .filter((link) => !reachesInto({ start, end }, link))
      .map((link) =>
        link.start >= end ? { ...link, start: link.start + by, end: link.end + by } : link
      ),
  };
}

/**
 * The links of `linked` that are still a whole number of its text, the others
 * let go: with a digit typed onto "6-9" it is another number, and with "-9"
 * onto "6" it is a range.
 */
export function wholeLinks(linked: LinkedText): LinkedText {
  const numbers = numbersIn(linked.text);
  const links = linked.links.filter(({ start, end, steps }) =>
    steps === null
      ? linked.text.slice(start, end) === LINK_GONE
      : numbers.some((number) => number.start === start && number.end === end)
  );
  return links.length === linked.links.length ? linked : { ...linked, links };
}

/**
 * `linked` once its text became `text`, by an edit that said nothing of its
 * links. One the change reaches into is kept only where the text still has its
 * number, once, and still says it is a step's: a sentence reworded all round it.
 */
export function followed(linked: LinkedText, text: string): LinkedText {
  if (linked.text === text) return linked;
  const next = wholeLinks(changed(linked, changeBetween(linked.text, text)));
  if (next.links.length === linked.links.length) return next;
  const only = (within: string, words: string) => {
    const found = numbersIn(within).filter(({ start, end }) => within.slice(start, end) === words);
    return found.length === 1 ? found[0]! : null;
  };
  const steps = new Set(stepReferences(text).map(({ start }) => start));
  const kept = linked.links.flatMap((link) => {
    const words = linked.text.slice(link.start, link.end);
    const now = only(linked.text, words) && only(text, words);
    if (!now || !steps.has(now.start)) return [];
    const taken = next.links.some(({ start }) => start === now.start);
    return taken ? [] : [{ ...link, start: now.start, end: now.end }];
  });
  return { text, links: [...next.links, ...kept].sort((a, b) => a.start - b.start) };
}

/**
 * `linked` with the stretch `at` of its text a number that follows `steps`, in
 * the digits that were there, or those of the number nearest it.
 */
export function withLink(
  linked: LinkedText,
  at: TextSpan,
  steps: LinkedSteps,
  order: readonly string[],
  between = linkAt(linked, at)?.between ?? ''
): LinkedText {
  const put = linkWords({ steps, between }, order, digitNear(linked.text, at.end));
  const next = changed(linked, { ...at, put });
  const link: StepLink = { start: at.start, end: at.start + put.length, steps, between };
  return { ...next, links: [...next.links, link].sort((a, b) => a.start - b.start) };
}

/** The link that stands just where `at` does, or null. */
export const linkAt = (linked: LinkedText, at: TextSpan): StepLink | null =>
  linked.links.find(({ start, end }) => start === at.start && end === at.end) ?? null;

/** `linked` with the number at `start` plain text again. */
export function withoutLink(linked: LinkedText, start: number): LinkedText {
  return { ...linked, links: linked.links.filter((link) => link.start !== start) };
}

/** Whether a linked number of `linked` has lost its steps. */
export const hasBrokenLink = (linked: LinkedText): boolean =>
  linked.links.some(({ steps }) => steps === null);
