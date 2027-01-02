import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { trackDiagramStepLinkChanged, type DiagramStepLinkPlace } from '../../analytics';
import type { TextFieldMark } from '../../components/ui/fieldRows';
import { usePendingText } from '../../components/ui/fieldRows';
import { isCoarsePointerSurface } from '../../platform/pointerSurface';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DIGIT } from './stepDigits';
import {
  changeBetween,
  followed,
  hasBrokenLink,
  LINK_GONE,
  linkedAt,
  placeAfter,
  plainText,
  reordered,
  sameLinkedText,
  withLink,
  withoutLink,
  type LinkedSteps,
  type LinkedText,
  type TextSpan,
} from './stepLinkText';
import { finished, typed } from './stepLinkTyping';
import { numbersIn } from './stepReferences';
import { stepOrder } from './stepLinks';

/** A field's text: the diagram's, or what is typed and not all landed yet. */
interface FieldText {
  readonly linked: LinkedText;
  /** The steps its numbers count: those it was typed among. */
  readonly order: readonly string[];
  /** A number typed that more may be coming to, not linked yet (`Typed.unfinished`). */
  readonly unfinished: number | null;
}

/** What is to be selected in a field once it reads `text`, which nobody typed in it. */
interface NextSelection extends TextSpan {
  readonly text: string;
}

/** The list of steps open on a field: the number it gives steps to. */
interface OpenList {
  /** The field's text as it stood: an undo that changes it shuts the list. */
  readonly text: string;
  /** The number's place in it; an empty stretch where one goes in. */
  readonly at: TextSpan;
  /** The steps it names now. */
  readonly steps: LinkedSteps | null;
  /** What stands between a range's numbers there, kept for the next one picked; empty for none yet. */
  readonly between: string;
  /** It is linked, and can be let go. */
  readonly linked: boolean;
  /** The first click is made: the next one makes it a range. */
  readonly half: boolean;
  /** The step the pointer, or an arrow key, is at; or {@link UNLINK}. */
  readonly over: string | null;
}

/** Where the arrow keys come to Unlink, after the last step: no step has an empty id. */
export const UNLINK = '';

/** The list of steps, for its view (`DiagramStepLinkList`). */
export interface StepLinkList {
  /** The steps a number can name, in order: every one but the text's own. */
  readonly choices: readonly string[];
  /** The number of each step of the diagram, by id. */
  readonly numbers: ReadonlyMap<string, number>;
  /** The first and the last step named, by number, as a click here would leave them; null for none yet. */
  readonly range: readonly [number, number] | null;
  /** The step the pointer, or an arrow key, is at; or {@link UNLINK}. */
  readonly over: string | null;
  /** The step to open the list at. */
  readonly near: string | null;
  readonly half: boolean;
  readonly choose: (stepId: string) => void;
  readonly hover: (stepId: string | null) => void;
  /** Null for a number that is not linked. */
  readonly unlink: (() => void) | null;
  readonly close: () => void;
}

const NO_STEPS: readonly string[] = [];

/**
 * What a number needs a space from: a word, or the end of one. Chinese,
 * Japanese and Korean write on, and so does Arabic's "and", a letter by itself.
 */
const WORD_BEFORE = new RegExp(
  `(?:${DIGIT}|[\\p{Script=Latin}\\p{Script=Cyrillic}.,;:!?)\\]،؛؟]|(?:\\p{Script=Arabic}\\p{M}*){2})$`,
  'u'
);
const WORD_AFTER = new RegExp(
  `^(?:${DIGIT}|[\\p{Script=Latin}\\p{Script=Cyrillic}\\p{Script=Arabic}(])`,
  'u'
);
const IS_NUMBER = new RegExp(`^#*${DIGIT}`);

/** `at` with a space of its own either side where a number goes in against a word, and not in place of another. */
function roomFor(linked: LinkedText, at: TextSpan): { linked: LinkedText; at: TextSpan } {
  const { text } = linked;
  const here = text.slice(at.start, at.end);
  if (here === LINK_GONE || IS_NUMBER.test(here)) return { linked, at };
  const before = WORD_BEFORE.test(text.slice(0, at.start)) ? ' ' : '';
  const after = WORD_AFTER.test(text.slice(at.end)) ? ' ' : '';
  if (before === '' && after === '') return { linked, at };
  const start = at.start + before.length;
  return {
    linked: followed(linked, text.slice(0, at.start) + before + here + after + text.slice(at.end)),
    at: { start, end: start + here.length },
  };
}

/**
 * A text field of the Diagram's whose step numbers follow their steps
 * (`implementation-plans/diagram-linked-step-numbers.md`): an instruction's,
 * or a mark's text. It holds the typing (`usePendingText`), links a number as
 * it is typed (`stepLinkTyping.ts`), and opens the list of steps on one:
 * from its button, from `#`, or from a click on a linked number.
 *
 * One sitting of typing is one undo step, and so is one visit to the list.
 *
 * A number at the caret is linked in the diagram already, as far as it goes,
 * so a save or a step added finds it so. In the field it stays as it is typed
 * until the caret leaves it: more digits lengthen it, Backspace takes one of
 * them, and its `#` is there.
 */
export function useStepLinkField({
  textId,
  text: words,
  stepId,
  place,
  idleMs = 600,
  onCommit,
}: {
  /** The id its links are kept by: the step's, or the mark's. */
  textId: string;
  text: string;
  /** The step it is on, which no number of its own names. */
  stepId: string;
  place: DiagramStepLinkPlace;
  idleMs?: number;
  /** `session` is one for each undo step, `sitting` one for each time the caret came to the field. */
  onCommit: (linked: LinkedText, session: number, sitting: number) => void;
}) {
  const kept = useWorkspaceStore((state) => linkedAt(state.diagram?.stepLinks, textId));
  const current = useWorkspaceStore(
    useShallow((state) => (state.diagram ? stepOrder(state.diagram) : NO_STEPS))
  );
  const value = useMemo<FieldText>(() => {
    const linked = kept ? followed(kept, words) : plainText(words);
    return { linked, order: current, unfinished: null };
  }, [kept, words, current]);
  const sitting = useRef(0);
  const text = usePendingText({
    value,
    idleMs,
    same: (a, b) => a.order === b.order && sameLinkedText(a.linked, b.linked),
    onCommit: ({ linked, order: typedAmong }, session) => {
      const { diagram } = useWorkspaceStore.getState();
      const now = diagram ? stepOrder(diagram) : typedAmong;
      onCommit(reordered(linked, typedAmong, now), session, sitting.current);
    },
  });
  const { linked: shown, order, unfinished } = text.shown;
  const change = (linked: LinkedText, left: number | null = null, lands = linked) => {
    const next = { linked, order, unfinished: left };
    text.change(next, left === null ? next : { linked: lands, order, unfinished: null });
  };
  // What is typed lands as the steps change: what is typed next is of the steps as they are then.
  const { commit } = text;
  useEffect(() => commit(), [commit, current]);
  // A callout that is only a number names a step, as a repeat's does; a label's "3" is its own.
  const context = { order, alone: place === 'callout' };
  const [list, setList] = useState<OpenList | null>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  /** The caret has been in the field, so it says where a number goes. */
  const visited = useRef(false);
  /** Typing linked a number in this sitting: counted once. */
  const counted = useRef(false);
  const caret = useRef<NextSelection | null>(null);

  useLayoutEffect(() => {
    const element = field.current;
    const at = caret.current;
    if (!element || !at || element.value !== at.text) return;
    caret.current = null;
    element.setSelectionRange(at.start, at.end);
  });
  // The numbers can change under the caret, as steps are added.
  useEffect(
    () =>
      useWorkspaceStore.subscribe(({ diagram }) => {
        caret.current = selectionIn(field.current, linkedAt(diagram?.stepLinks, textId)?.text);
      }),
    [textId]
  );

  if (list && list.text !== shown.text) setList(null);
  const { steps, half, over } = list ?? { steps: null, half: false, over: null };
  // A number still being typed is tinted as well, but not one with its `#`, which the diagram's text is without.
  const { linked: lands } = text.lands;
  const tinted = lands.text === shown.text ? lands : shown;
  const marks: TextFieldMark[] = tinted.links.map(({ start, end, steps: named }) => ({
    start,
    end,
    tone: named ? 'accent' : 'warning',
  }));

  const countTyped = () => {
    if (counted.current) return;
    counted.current = true;
    trackDiagramStepLinkChanged('typed', place);
  };

  /** What is typed, landed, with the number still being typed left as it is. */
  const land = (): LinkedText => {
    const linked = finished(shown, unfinished, context);
    if (linked.links.some(({ start }) => start === unfinished)) countTyped();
    if (unfinished !== null) change(linked);
    text.commit();
    caret.current = selectionIn(field.current, linked.text);
    return linked;
  };

  const openOn = (
    at: TextSpan & { between?: string },
    named: LinkedSteps | null,
    linked: boolean,
    now: string
  ) => {
    // The list is of the steps as they are in the diagram, so the text is too.
    text.commit();
    setList({
      text: now,
      at: { start: at.start, end: at.end },
      steps: named,
      between: at.between ?? '',
      linked,
      half: false,
      over: null,
    });
  };

  const openFromButton = () => {
    if (list) return close();
    const element = field.current;
    if (!element) return;
    const now = land();
    const landed = changeBetween(element.value, now.text);
    const end = visited.current ? placeAfter(landed, element.selectionEnd) : now.text.length;
    // What is selected is replaced, as by typing, but only where it shows that it is.
    const selected = document.activeElement === element;
    const at = { start: selected ? placeAfter(landed, element.selectionStart) : end, end };
    // A finger's keyboard would cover the list it is about to choose from.
    if (!isCoarsePointerSurface()) {
      element.focus({ preventScroll: true });
      caret.current = { ...at, text: now.text };
    }
    const isAt = (span: TextSpan) => span.start <= at.start && span.end >= at.end;
    const lost = at.start === at.end ? now.links.find((each) => each.steps === null) : undefined;
    const link = now.links.find(isAt) ?? lost;
    if (link) return openOn(link, link.steps, true, now.text);
    const number = numbersIn(now.text).find(isAt);
    if (!number) return openOn(at, null, false, now.text);
    const [from, to] = [order[number.first - 1], order[number.last - 1]];
    openOn(number, from && to ? { from, to } : null, false, now.text);
  };

  /** The list shut: what was picked in it is an undo step of its own, not the start of what is typed next. */
  const close = () => {
    if (half) text.end();
    setList(null);
  };

  const choose = (id: string) => {
    if (!list) return;
    const from = half && steps ? steps.from : id;
    const { linked, at } = roomFor(shown, list.at);
    const next = withLink(linked, at, { from, to: id }, order, list.between);
    const link = next.links.find(({ start }) => start === at.start)!;
    // A visit to the list is an undo step of its own.
    if (!half) text.end();
    change(next);
    text.commit();
    if (document.activeElement === field.current)
      caret.current = { text: next.text, start: link.end, end: link.end };
    if (half) {
      text.end();
      setList(null);
      return;
    }
    trackDiagramStepLinkChanged('picked', place);
    setList({
      ...list,
      text: next.text,
      at: link,
      steps: { from: id, to: id },
      linked: true,
      half: true,
      over: null,
    });
  };

  const unlink = () => {
    if (!list) return;
    text.end();
    change(withoutLink(shown, list.at.start));
    text.end();
    setList(null);
    trackDiagramStepLinkChanged('unlinked', place);
  };

  const choices = useMemo(() => order.filter((id) => id !== stepId), [order, stepId]);
  const numbers = useMemo(() => new Map(order.map((id, index) => [id, index + 1])), [order]);
  const last = half && over !== null ? over : (steps?.to ?? null);
  const ends = steps && last !== null ? [numbers.get(steps.from), numbers.get(last)] : [];
  const [first, final] = ends;

  const canUnlink = list !== null && list.linked && !half;

  /** The arrows go round: Unlink is after the last step, so before the first. */
  const moveOver = (by: 1 | -1) => {
    if (!list || choices.length === 0) return;
    const stops = canUnlink ? [...choices, UNLINK] : choices;
    const from = over ?? steps?.to;
    const at = from === undefined ? -1 : stops.indexOf(from);
    const near = Math.max(0, stops.indexOf(nearest(order, choices, stepId) ?? ''));
    setList({ ...list, over: stops[at < 0 ? near : (at + by + stops.length) % stops.length]! });
  };

  return {
    /** No other step to link to. */
    alone: choices.length === 0,
    /** A linked number has lost its steps. */
    broken: hasBrokenLink(shown),
    marks,
    value: shown.text,
    open: list !== null,
    /** The field itself, for the caret. */
    field,
    /** Its button, whose press is no press outside the list. */
    button,
    openFromButton,
    onFocus: () => {
      visited.current = true;
      counted.current = false;
      sitting.current += 1;
      text.begin();
    },
    onBlur: (element: HTMLInputElement | HTMLTextAreaElement) => {
      // The window lost focus, not the field: it is still there to come back to, at the number it was at.
      if (document.activeElement === element) return text.commit();
      land();
      text.end();
      setList(null);
    },
    onChange: (
      next: string,
      element: HTMLInputElement | HTMLTextAreaElement,
      composing: boolean
    ) => {
      const at = element.selectionStart ?? next.length;
      const typing = typed(shown, next, at, unfinished, { ...context, composing });
      // An input method's words are its own until it is done with them: only their links change.
      const linked =
        composing && typing.linked.text !== next ? followed(shown, next) : typing.linked;
      if (half) text.end();
      change(linked, typing.unfinished, finished(linked, typing.unfinished, context));
      caret.current =
        linked.text === next ? null : { text: linked.text, start: typing.caret, end: typing.caret };
      if (typing.links) countTyped();
      const hash =
        changeBetween(shown.text, next).put.endsWith('#') && linked.text[typing.caret - 1] === '#';
      if (hash && !composing && choices.length > 0)
        openOn({ start: typing.caret - 1, end: typing.caret }, null, false, linked.text);
      else setList(null);
    },
    /** A click: on a linked number it opens the list, elsewhere it closes it. */
    onPress: (mark: TextFieldMark | null) => {
      const now = land();
      const at = mark && placeAfter(changeBetween(shown.text, now.text), mark.start);
      const link = now.links.find(({ start }) => start === at);
      if (half) text.end();
      if (link) openOn(link, link.steps, true, now.text);
      else setList(null);
    },
    /** The list's keys, while it is open: the arrows, Enter and Escape. */
    onKey: ({ key }: { key: string }): boolean => {
      if (!list) return false;
      if (key === 'ArrowDown' || key === 'ArrowUp') moveOver(key === 'ArrowDown' ? 1 : -1);
      else if (key === 'Enter' && over === UNLINK) unlink();
      else if (key === 'Enter' && over !== null) choose(over);
      else if (key === 'Escape') close();
      else return false;
      return true;
    },
    list: list
      ? ({
          choices,
          numbers,
          range:
            first !== undefined && final !== undefined
              ? [Math.min(first, final), Math.max(first, final)]
              : null,
          over,
          near: steps?.from ?? nearest(order, choices, stepId),
          half,
          choose,
          hover: (id: string | null) => {
            if (id !== over) setList({ ...list, over: id });
          },
          unlink: canUnlink ? unlink : null,
          close,
        } satisfies StepLinkList)
      : null,
  };
}

/** What is selected in `field` once it reads `text`: the same place in its words. None where nothing changes, or it is not the one in use. */
function selectionIn(
  field: HTMLTextAreaElement | null,
  text: string | undefined
): NextSelection | null {
  if (!field || document.activeElement !== field || !text || field.value === text) return null;
  const change = changeBetween(field.value, text);
  const [start, end] = [field.selectionStart, field.selectionEnd];
  return { text, start: placeAfter(change, start), end: placeAfter(change, end) };
}

/** Where the list opens for a number that names no step yet: a few before its own, which a repeat names. */
function nearest(
  order: readonly string[],
  choices: readonly string[],
  stepId: string
): string | null {
  const own = order.indexOf(stepId);
  return choices[Math.max(0, own - 4)] ?? choices.at(-1) ?? null;
}

export type StepLinkField = ReturnType<typeof useStepLinkField>;
