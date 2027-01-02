import {
  useCallback,
  useLayoutEffect,
  useRef,
  type ChangeEvent,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { useMergeRefs } from '@floating-ui/react';
import { isCoarsePointerSurface } from '../../../platform/pointerSurface';
import { TOUCH_LABEL_HOLD_MS, TOUCH_LABEL_SLOP_PX } from '../useTouchLabel';
import { isComposingKey } from './isComposingKey';
import styles from './TextField.module.css';

/** A stretch of a field's text to tint: something there is more than words. */
export interface TextFieldMark {
  readonly start: number;
  readonly end: number;
  readonly tone: 'accent' | 'warning';
}

/** How a text field looks and stands (`TextField`), whoever holds its text. */
export interface TextFieldLook {
  id?: string;
  /** Its name where no `<label>` points at it. */
  label?: string;
  lines: 'one' | 'wrap' | 'many';
  /** How tall a `many` field stands. */
  rows?: number;
  /** No box, and its place's own type: a field standing where its text was read. */
  bare?: boolean;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  maxLength?: number;
  describedBy?: string;
  /** A `wrap` or `many` field itself, for a caller that puts the focus in it. */
  fieldRef?: Ref<HTMLTextAreaElement>;
  /** Called after Escape leaves the field. */
  onEscape?: () => void;
}

/**
 * A text field in the panes' look, its text held by its caller: the box, how
 * many lines it takes and the keys that leave it. `TextField` is the one that
 * holds its own typing.
 *
 * `marks` tints stretches of a `wrap` or `many` field's text. A field draws
 * its words in one colour, so the tints are drawn behind it, under the same
 * words laid out the same way and unseen: the caret, the selection and the
 * words stay the field's own.
 *
 * Each line of its text reads the way its letters do, from right to left for
 * Arabic (`dir="auto"`), whichever way the app does.
 */
export function TextFieldBox({
  id,
  label,
  value,
  lines,
  rows = 3,
  bare = false,
  placeholder,
  disabled = false,
  readOnly = false,
  maxLength,
  describedBy,
  fieldRef,
  marks,
  list,
  onChange,
  onFocus,
  onBlur,
  onKey,
  onPress,
  onEscape,
  ...data
}: TextFieldLook & {
  value: string;
  /** Given, even empty, by a field that ever has any, so its box stays the same one. */
  marks?: readonly TextFieldMark[];
  /** The list of choices open for the field, by its id, and the one its keys are at. */
  list?: { id: string; activeId?: string };
  /** What is typed, the field it is in, and whether an input method is still composing it. */
  onChange?: (
    value: string,
    field: HTMLInputElement | HTMLTextAreaElement,
    composing: boolean
  ) => void;
  onFocus?: () => void;
  onBlur?: (field: HTMLInputElement | HTMLTextAreaElement) => void;
  /** A key before the field's own: true where it was taken. */
  onKey?: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => boolean;
  /** A click in a field with `marks`: on one of them, or on none. */
  onPress?: (mark: TextFieldMark | null) => void;
} & { [data: `data-${string}`]: string | undefined }) {
  const common = {
    ...data,
    id,
    className: styles.field,
    'data-lines': lines,
    'data-bare': bare || undefined,
    'data-marked': marks ? '' : undefined,
    'aria-label': label,
    'aria-describedby': describedBy,
    'aria-haspopup': list ? ('listbox' as const) : undefined,
    'aria-controls': list?.id,
    'aria-activedescendant': list?.activeId,
    dir: 'auto',
    value,
    placeholder,
    disabled,
    readOnly,
    maxLength,
    onFocus,
    onBlur: onBlur
      ? (event: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) =>
          onBlur(event.currentTarget)
      : undefined,
    onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (readOnly || isComposingKey(event)) return;
      if (onKey?.(event)) {
        event.preventDefault();
        return;
      }
      const leaves =
        event.key === 'Escape' ||
        (event.key === 'Enter' && (lines !== 'many' || event.metaKey || event.ctrlKey));
      if (!leaves) return;
      event.preventDefault();
      event.currentTarget.blur();
      if (event.key === 'Escape') onEscape?.();
    },
  };
  const composing = (event: Event) => (event as InputEvent).isComposing === true;
  if (lines === 'one') {
    return (
      <input
        {...common}
        type="text"
        onChange={(event) =>
          onChange?.(event.target.value, event.target, composing(event.nativeEvent))
        }
      />
    );
  }
  const area = {
    ...common,
    rows: lines === 'wrap' ? 1 : rows,
    onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
      const text = event.target.value;
      onChange?.(
        lines === 'wrap' ? text.replace(/[\r\n]+/g, ' ') : text,
        event.target,
        composing(event.nativeEvent)
      );
    },
  };
  return marks ? (
    <MarkedArea
      {...area}
      text={value}
      marks={marks}
      lines={lines}
      bare={bare}
      areaRef={fieldRef}
      onPress={onPress}
    />
  ) : (
    <textarea {...area} ref={fieldRef} />
  );
}

/** A field over its own words, laid out again behind it and unseen but for the ground under the marked ones. */
function MarkedArea({
  text,
  marks,
  lines,
  bare,
  areaRef,
  onPress,
  ...area
}: {
  text: string;
  marks: readonly TextFieldMark[];
  lines: 'wrap' | 'many';
  bare: boolean;
  areaRef: Ref<HTMLTextAreaElement> | undefined;
  onPress: ((mark: TextFieldMark | null) => void) | undefined;
} & Omit<
  ComponentPropsWithoutRef<'textarea'>,
  'onScroll' | 'onClick' | 'onPointerDown' | 'onPointerUp'
>) {
  const field = useRef<HTMLTextAreaElement | null>(null);
  const words = useRef<HTMLSpanElement | null>(null);
  const setField = useMergeRefs([field, areaRef]);
  const scrollAlong = useCallback(() => {
    if (field.current && words.current) words.current.scrollTop = field.current.scrollTop;
  }, []);
  useLayoutEffect(scrollAlong);
  const press = (event: MouseEvent<HTMLTextAreaElement>) => {
    const { selectionStart, selectionEnd } = event.currentTarget;
    // One that ends a selection is not on what it selected.
    const at = selectionStart === selectionEnd ? markUnder(words.current!, event) : -1;
    onPress?.(marks[at] ?? null);
  };
  /** Where a finger went down, and when. */
  const finger = useRef<{ x: number; y: number; at: number } | null>(null);
  const fingerDown = ({ pointerType, clientX: x, clientY: y, timeStamp: at }: PointerEvent) => {
    finger.current = pointerType === 'mouse' ? null : { x, y, at };
  };
  // iOS sends no click for a tap beside the caret, so a finger's tap is a press
  // as it lifts. The click any other tap sends after it is the same press again.
  // A disabled field has no clicks, and is not pressed by a finger either.
  const fingerUp = (event: PointerEvent<HTMLTextAreaElement>) => {
    const down = finger.current;
    finger.current = null;
    if (!down || area.disabled || event.timeStamp - down.at > TOUCH_LABEL_HOLD_MS) return;
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
    if (moved <= TOUCH_LABEL_SLOP_PX) press(event);
  };
  return (
    <span className={styles.marked} data-bare={bare || undefined}>
      <span
        ref={words}
        className={styles.words}
        data-lines={lines}
        data-bare={bare || undefined}
        dir="auto"
        aria-hidden="true"
      >
        {tinted(text, marks)}
      </span>
      <textarea
        {...area}
        ref={setField}
        onScroll={scrollAlong}
        onPointerDown={fingerDown}
        onPointerUp={fingerUp}
        onClick={press}
      />
    </span>
  );
}

/** How far past its words a tint is drawn (`.tint`), a whole px as a pointer counts them. */
const TINT_REACH_PX = 2;

/**
 * Which mark a press is on, by its place among them, or -1; a finger may miss
 * by a little. By where it is drawn and not by the caret, which a press puts at
 * the nearest gap between two letters, and iOS at the end of a word or the
 * start of the next.
 */
function markUnder(words: HTMLElement, { clientX: x, clientY: y }: MouseEvent): number {
  let nearest = -1;
  let within = isCoarsePointerSurface() ? TOUCH_LABEL_SLOP_PX : TINT_REACH_PX;
  [...words.children].forEach((mark, index) => {
    for (const { left, right, top, bottom } of mark.getClientRects()) {
      const away = Math.max(left - x, x - right, top - y, y - bottom, 0);
      if (away > within || (away === within && nearest >= 0)) continue;
      nearest = index;
      within = away;
    }
  });
  return nearest;
}

/** `text` with each of `marks` a tint of its own, in order. */
function tinted(text: string, marks: readonly TextFieldMark[]): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const { start, end, tone } of marks) {
    parts.push(
      text.slice(at, start),
      <mark key={start} className={styles.tint} data-text-mark={tone}>
        {text.slice(start, end)}
      </mark>
    );
    at = end;
  }
  // A line break at the end is a line of the field's: a character after it holds that line here.
  parts.push(`${text.slice(at)}\u200b`);
  return parts;
}
