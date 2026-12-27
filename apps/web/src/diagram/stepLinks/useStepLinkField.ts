import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { trackDiagramStepLinkChanged, type DiagramStepLinkPlace } from '../../analytics';
import type { TextFieldMark } from '../../components/ui/fieldRows';
import { usePendingText } from '../../components/ui/fieldRows';
import { isCoarsePointerSurface } from '../../platform/pointerSurface';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  followed,
  hasBrokenLink,
  plainText,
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
  /** The step the pointer, or an arrow key, is at. */
  readonly over: string | null;
}

/** The list of steps, for its view (`DiagramStepLinkList`). */
export interface StepLinkList {
  /** The steps a number can name, in order: every one but the text's own. */
  readonly choices: readonly string[];
  /** The number of each step of the diagram, by id. */
  readonly numbers: ReadonlyMap<string, number>;
  /** The first and the last step named, by number, as a click here would leave them; null for none yet. */
  readonly range: readonly [number, number] | null;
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

/** What a number needs a space from: a word, or the end of one. Chinese, Japanese and Korean write on. */
const WORD_BEFORE = /[\d\p{Script=Latin}\p{Script=Cyrillic}.,;:!?)\]]$/u;
const WORD_AFTER = /^[\d\p{Script=Latin}\p{Script=Cyrillic}(]/u;

/** `at` with a space of its own either side where a number goes in, at the caret or for a `#`, against a word. */
function roomFor(linked: LinkedText, at: TextSpan): { linked: LinkedText; at: TextSpan } {
  const { text } = linked;
  const here = text.slice(at.start, at.end);
  if (here !== '' && here !== '#') return { linked, at };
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
  onCommit: (linked: LinkedText, session: number) => void;
}) {
  const kept = useWorkspaceStore((state) => state.diagram?.stepLinks?.[textId]);
  const order = useWorkspaceStore((state) => (state.diagram ? stepOrder(state.diagram) : NO_STEPS));
  const value = useMemo(() => (kept ? followed(kept, words) : plainText(words)), [kept, words]);
  // A callout that is only a number names a step, as a repeat's does; a label's "3" is its own.
  const context = useMemo(() => ({ order, alone: place === 'callout' }), [order, place]);
  const text = usePendingText<LinkedText>({ value, idleMs, same: sameLinkedText, onCommit });
  const [list, setList] = useState<OpenList | null>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  /** A number typed that more may be coming to (`Typed.unfinished`). */
  const unfinished = useRef<number | null>(null);
  /** The caret has been in the field, so it says where a number goes. */
  const visited = useRef(false);
  /** Typing linked a number in this sitting: counted once. */
  const counted = useRef(false);
  /** Where the caret goes once the field shows a text that is not what was typed. */
  const caret = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (caret.current === null) return;
    const at = caret.current;
    caret.current = null;
    field.current?.setSelectionRange(at, at);
  });

  if (list && list.text !== text.shown.text) setList(null);
  const { steps, half, over } = list ?? { steps: null, half: false, over: null };
  // The range a click would make, shown before it is made.
  const shown =
    list && half && steps && over !== null
      ? withLink(text.shown, list.at, { from: steps.from, to: over }, order, list.between)
      : text.shown;
  const marks: TextFieldMark[] = shown.links.map(({ start, end, steps: named }) => ({
    start,
    end,
    tone: named ? 'accent' : 'warning',
  }));

  const openOn = (
    at: TextSpan & { between?: string },
    named: LinkedSteps | null,
    linked: boolean,
    now = text.shown.text
  ) =>
    setList({
      text: now,
      at: { start: at.start, end: at.end },
      steps: named,
      between: at.between ?? '',
      linked,
      half: false,
      over: null,
    });

  const openFromButton = () => {
    if (list) return close();
    const element = field.current;
    if (!element) return;
    const { links, text: now } = text.shown;
    const at = visited.current ? Math.min(element.selectionStart, now.length) : now.length;
    // A finger's keyboard would cover the list it is about to choose from.
    if (!isCoarsePointerSurface()) {
      element.focus({ preventScroll: true });
      element.setSelectionRange(at, at);
    }
    const isAt = ({ start, end }: TextSpan) => start <= at && end >= at;
    const link = links.find(isAt) ?? links.find((each) => each.steps === null);
    if (link) return openOn(link, link.steps, true);
    const number = numbersIn(now).find(isAt);
    if (!number) return openOn({ start: at, end: at }, null, false);
    const [from, to] = [order[number.first - 1], order[number.last - 1]];
    openOn(number, from && to ? { from, to } : null, false);
  };

  /** The list shut: what was picked in it is an undo step of its own, not the start of what is typed next. */
  const close = () => {
    if (half) text.end();
    setList(null);
  };

  const choose = (id: string) => {
    if (!list) return;
    const from = half && steps ? steps.from : id;
    const { linked, at } = roomFor(text.shown, list.at);
    const next = withLink(linked, at, { from, to: id }, order, list.between);
    const link = next.links.find(({ start }) => start === at.start)!;
    unfinished.current = null;
    // A visit to the list is an undo step of its own.
    if (!half) text.end();
    text.change(next);
    text.commit();
    if (document.activeElement === field.current) caret.current = link.end;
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
    text.change(withoutLink(text.shown, list.at.start));
    text.end();
    setList(null);
    trackDiagramStepLinkChanged('unlinked', place);
  };

  const choices = useMemo(() => order.filter((id) => id !== stepId), [order, stepId]);
  const numbers = useMemo(() => new Map(order.map((id, index) => [id, index + 1])), [order]);
  const last = half && over !== null ? over : (steps?.to ?? null);
  const ends = steps && last !== null ? [numbers.get(steps.from), numbers.get(last)] : [];
  const [first, final] = ends;

  const moveOver = (by: 1 | -1) => {
    if (!list || choices.length === 0) return;
    const at = choices.indexOf(over ?? steps?.to ?? '');
    const start =
      at < 0 ? choices.indexOf(nearest(order, choices, stepId) ?? choices[0]!) - by : at;
    const next = choices[Math.min(Math.max(start + by, 0), choices.length - 1)]!;
    setList({ ...list, over: next });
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
      text.begin();
    },
    onBlur: (element: HTMLInputElement | HTMLTextAreaElement) => {
      // The window lost focus, not the field: it is still there to come back to, at the number it was at.
      if (document.activeElement === element) return text.end();
      const linked = finished(text.shown, unfinished.current, context);
      unfinished.current = null;
      if (linked !== text.shown) {
        text.change(linked);
        if (!counted.current) trackDiagramStepLinkChanged('typed', place);
      }
      text.end();
      setList(null);
    },
    onChange: (
      next: string,
      element: HTMLInputElement | HTMLTextAreaElement,
      composing: boolean
    ) => {
      const at = element.selectionStart ?? next.length;
      const typing = typed(shown, next, at, unfinished.current, context);
      // An input method's words are its own until it is done with them: only their links change.
      const linked =
        composing && typing.linked.text !== next ? followed(shown, next) : typing.linked;
      unfinished.current = typing.unfinished;
      if (half) text.end();
      if (linked.text !== next) caret.current = typing.caret;
      text.change(linked);
      if (typing.links && !counted.current) {
        counted.current = true;
        trackDiagramStepLinkChanged('typed', place);
      }
      const hash = next.length > shown.text.length && linked.text[typing.caret - 1] === '#';
      if (hash && !composing)
        openOn({ start: typing.caret - 1, end: typing.caret }, null, false, linked.text);
      else setList(null);
    },
    /** A click: on a linked number it opens the list, elsewhere it closes it. */
    onPress: (mark: TextFieldMark | null) => {
      const link = mark && text.shown.links.find(({ start }) => start === mark.start);
      if (half) text.end();
      if (link) openOn(link, link.steps, true);
      else setList(null);
    },
    /** The list's keys, while it is open: the arrows, Enter and Escape. */
    onKey: ({ key }: { key: string }): boolean => {
      if (!list) return false;
      if (key === 'ArrowDown' || key === 'ArrowUp') moveOver(key === 'ArrowDown' ? 1 : -1);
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
          unlink: list.linked && !half ? unlink : null,
          close,
        } satisfies StepLinkList)
      : null,
  };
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
