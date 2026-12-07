import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { GestureSlider } from '../GestureSlider';
import { FieldRow } from './FieldRow';
import styles from './SliderRow.module.css';

/** How a value reached the caller: moved on the slider (a drag or a key), or typed into the exact field. */
export type SliderRowInput = 'slider' | 'typed';

/**
 * How a slider row hands its value over. Either the caller follows the drag —
 * `onChange` on every move, its own undo bracket opened and closed by the
 * gesture callbacks — or the row holds the drag itself and hands over only
 * where it is let go (`onCommit`), once per drag and once per keyboard step:
 * for a value whose every change is costly, as a page setting that packs the
 * pages again is.
 */
type SliderRowValue =
  | {
      onChange: (value: number) => void;
      /** Opens the caller's undo bracket; `false` refuses the drag (see `GestureSlider`). */
      onGestureStart?: () => boolean | void;
      onGestureCommit?: (label: string) => void;
      commitLabel?: string;
      onCommit?: undefined;
      onDrag?: undefined;
    }
  | {
      /**
       * The value where a drag was let go, a key stepped it to, or an exact
       * value was typed (`exact`); never the value it started at.
       */
      onCommit: (value: number, input: SliderRowInput) => void;
      /** The value under a held drag as it moves, for a cheap picture of it; null once it is let go. */
      onDrag?: (value: number | null) => void;
      onChange?: undefined;
      onGestureStart?: undefined;
      onGestureCommit?: undefined;
      commitLabel?: undefined;
    };

/** A value a drag snaps to: drawn as a tick on the track, `strong` for the one that matters most. */
export interface SliderRowDetent {
  value: number;
  /** Said on hover over its tick. */
  title?: string;
  strong?: boolean;
}

/**
 * A slider with a readout in a row, recording one undo entry per drag through
 * {@link GestureSlider}. A caller with nothing to record (an app-wide
 * preference) omits the gesture callbacks; the protocol stays uniform so a
 * renderer never has to know which rows are document edits.
 *
 * Three options draw the track themselves (the Fold angle's, plan D7):
 *
 * - `range`, the part of `min`–`max` a value may take: only it has a track,
 *   past it a hairline whose hover says why (`blocked`), and every value —
 *   dragged, stepped or typed — is clamped into it, so End stops at its end;
 * - `detents`, which a drag snaps to when near (keys still step exactly);
 * - `exact`, which makes the readout a button that opens, in its own place
 *   and size, a field for an exact value: Enter sets it, clamped as a drag is,
 *   and Escape puts the readout back. Such a row is laid out for its slider:
 *   the readout just wide enough for its widest value (`exact.widest`), the
 *   label as wide as its words, and the slider the rest.
 *
 * Shift with an arrow steps by `bigStep`, and `onEnter` is Enter on the
 * slider itself — a tool's commit, since a slider keeps its keys from the
 * workspace's shortcuts. `wrap` is for a turn (the Diagram's Rotation), whose
 * ends are one value: a value typed or stepped past one end comes round from
 * the other, as 370° is 10°, where any other row stops it at the end.
 */
export function SliderRow({
  label,
  help,
  value,
  min,
  max,
  step = 1,
  disabled,
  nested,
  divider,
  title,
  format,
  onChange,
  onGestureStart,
  onGestureCommit,
  commitLabel,
  onCommit,
  onDrag,
  onReset,
  ariaLabel,
  valueText,
  range,
  blocked,
  detents,
  bigStep,
  exact,
  onEnter,
  wrap = false,
}: {
  label: string;
  /** What the setting does, behind a help mark beside its label (`FieldRow.help`). */
  help?: string;
  /** The slider's accessible name, when the row's label says less out of its section ("Amount"). */
  ariaLabel?: string;
  /** What a value means, read in place of the bare number: "5% of the model" for a 5. */
  valueText?: (value: number) => string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  /** A step in, for an option that qualifies the one above it (`FieldRow.nested`). */
  nested?: boolean;
  /** The rule under the row (`FieldRow.divider`). */
  divider?: boolean;
  title?: string;
  /** The readout beside the thumb; defaults to the value with the step's decimals. */
  format?: (value: number) => string;
  onReset?: () => void;
  /** The values a value may take, within `min`–`max`; past them the track is a hairline. Absent for all of them. */
  range?: { from: number; to: number };
  /** Why a value below or above `range` cannot be taken, said on hover over its hairline. */
  blocked?: { below?: string; above?: string };
  detents?: readonly SliderRowDetent[];
  /** Shift+arrow's step; the arrows alone take `step`. */
  bigStep?: number;
  /**
   * The readout opens a field for an exact value: the field's name, the
   * button's hover, the value as the field shows it, and the value whose text
   * is the widest the row shows, readout and field — `max` where absent — which
   * the box is sized for: 179.99 for a Fold angle that shows "179.99°".
   */
  exact?: { label: string; title?: string; text?: (value: number) => string; widest?: number };
  /** Enter on the slider. */
  onEnter?: () => void;
  /** A turn: typed and Shift-stepped values past an end come round from the other; a drag still stops there. */
  wrap?: boolean;
} & SliderRowValue) {
  const lower = Math.max(min, range?.from ?? min);
  const upper = Math.min(max, range?.to ?? max);
  const clamp = (next: number) => Math.min(upper, Math.max(lower, next));
  const turn = upper - lower;
  // A value set at once comes round on a turn's slider: 370° is 10°, −90° is 270°.
  const comeRound = (next: number) =>
    wrap && turn > 0 ? lower + ((((next - lower) % turn) + turn) % turn) : clamp(next);
  // A drag snaps to a detent near it; a key steps past one.
  const dragging = useRef(false);
  const snap = (next: number) => {
    if (!dragging.current || !detents) return next;
    const near = (max - min) / 60;
    let best: number | null = null;
    for (const detent of detents) {
      if (
        Math.abs(detent.value - next) <= near &&
        (best === null || Math.abs(detent.value - next) < Math.abs(best - next))
      )
        best = detent.value;
    }
    return best ?? next;
  };
  const settle = (next: number) => clamp(snap(next));
  const held = useHeldDrag(value, onCommit, onDrag);
  const shown = onCommit ? held.value : value;
  const formatted = format ?? defaultFormat(step);
  const fieldText = (at: number) => exact?.text?.(at) ?? String(at);
  const drawsTrack = range !== undefined || detents !== undefined;
  const sliderRef = useRef<HTMLDivElement | null>(null);

  /** A value set at once, not dragged: a Shift+arrow step, or one typed. */
  const handOver = (next: number, input: SliderRowInput) => {
    const at = comeRound(next);
    if (onCommit) {
      if (at !== value) onCommit(at, input);
      return;
    }
    if (onGestureStart?.() === false) return;
    onChange?.(at);
    onGestureCommit?.(commitLabel ?? '');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'range') return;
    dragging.current = false;
    if (event.key === 'Enter' && onEnter) {
      event.preventDefault();
      onEnter();
      return;
    }
    if (bigStep === undefined || !event.shiftKey) return;
    const sign =
      event.key === 'ArrowUp' || event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowDown' || event.key === 'ArrowLeft'
          ? -1
          : 0;
    if (sign === 0) return;
    event.preventDefault();
    handOver(shown + sign * bigStep, 'slider');
  };

  const slider = (
    <GestureSlider
      className={drawsTrack ? styles.input : styles.slider}
      background={drawsTrack ? 'transparent' : undefined}
      aria-label={ariaLabel ?? label}
      aria-valuetext={valueText?.(shown)}
      min={min}
      max={max}
      step={step}
      value={shown}
      disabled={disabled}
      onChange={
        onCommit ? (next) => held.move(settle(next)) : (next) => (onChange ?? noop)(settle(next))
      }
      onGestureStart={onCommit ? held.start : (onGestureStart ?? noop)}
      onGestureCommit={
        onCommit
          ? () => {
              dragging.current = false;
              held.end();
            }
          : (labelled) => {
              dragging.current = false;
              (onGestureCommit ?? noop)(labelled);
            }
      }
      commitLabel={commitLabel ?? ''}
    />
  );
  const at = (next: number) => (max > min ? (next - min) / (max - min) : 0);
  return (
    <FieldRow
      label={label}
      help={help}
      kind="slider"
      disabled={disabled}
      nested={nested}
      divider={divider}
      title={title}
      // An exact readout is narrow, and its row gives the slider the room the label does not need.
      className={exact ? styles.exactRow : undefined}
      readout={
        exact ? (
          <ExactReadout
            text={formatted(shown)}
            edit={fieldText(shown)}
            widest={{
              readout: formatted(exact.widest ?? max),
              field: fieldText(exact.widest ?? max),
            }}
            label={exact.label}
            title={exact.title}
            disabled={disabled}
            onSet={(typed) => handOver(typed, 'typed')}
            onClosed={(set) => {
              if (set)
                sliderRef.current?.querySelector<HTMLInputElement>('input[type="range"]')?.focus();
            }}
          />
        ) : (
          // As wide as the wider of the slider's ends, whatever it shows, so a
          // value with more digits never moves the slider under a drag.
          <span className={styles.readout} data-min={formatted(min)} data-max={formatted(max)}>
            <span className={styles.readoutValue}>{formatted(shown)}</span>
          </span>
        )
      }
      onReset={onReset}
    >
      {drawsTrack ? (
        <div
          ref={sliderRef}
          className={styles.rail}
          data-slider-rail=""
          onPointerDown={() => {
            dragging.current = true;
          }}
          onKeyDown={onKeyDown}
        >
          <span className={styles.hairline} aria-hidden="true" />
          {upper >= lower && (
            <>
              <span
                className={styles.track}
                data-slider-track=""
                aria-hidden="true"
                style={span(at(lower), at(upper))}
              />
              <span
                className={styles.fill}
                aria-hidden="true"
                style={span(at(lower), at(Math.max(lower, shown)))}
              />
            </>
          )}
          {detents
            ?.filter(
              (detent) =>
                detent.value > min &&
                detent.value < max &&
                detent.value >= lower &&
                detent.value <= upper
            )
            .map((detent) => (
              <span
                key={detent.value}
                className={styles.tick}
                data-slider-detent={detent.value}
                data-strong={detent.strong ? '' : undefined}
                data-on-fill={detent.value <= shown ? '' : undefined}
                title={detent.title}
                aria-hidden="true"
                style={place(at(detent.value))}
              />
            ))}
          {slider}
          {lower > min && (
            <span
              className={styles.blocked}
              data-slider-blocked="below"
              data-under-thumb={shown < lower ? '' : undefined}
              title={blocked?.below}
              style={{ left: 0, ...edge('right', 1 - at(lower)) }}
            />
          )}
          {upper < max && (
            <span
              className={styles.blocked}
              data-slider-blocked="above"
              data-under-thumb={shown > upper ? '' : undefined}
              title={blocked?.above}
              style={{ right: 0, ...edge('left', at(upper)) }}
            />
          )}
        </div>
      ) : (
        slider
      )}
    </FieldRow>
  );
}

/** A mark at a fraction of the track: the thumb's centre travels half a thumb in from each end. */
function place(fraction: number): CSSProperties {
  return { '--at': fraction } as CSSProperties;
}

function span(from: number, to: number): CSSProperties {
  return { '--from': from, '--to': to } as CSSProperties;
}

/**
 * A hairline's end a thumb's half beyond the range's end, so the thumb at the
 * end of the range is never under it: `side` is the edge it is measured from.
 */
function edge(side: 'left' | 'right', fraction: number): CSSProperties {
  return { [side]: `calc(var(--thumb) + (100% - var(--thumb)) * ${fraction})` } as CSSProperties;
}

/**
 * The readout as a button that opens, in its place and at its size, a field
 * for an exact value, its text selected: Enter sets what it holds (`onSet`),
 * Escape puts the readout back, and leaving it sets it as Enter does. Closed
 * with the text it opened with, it sets nothing, so a value finer than the
 * field shows (a Rotation stop at 37.147°, shown 37.1) stays where it is.
 *
 * Both sit in one box as wide as the widest text the row shows in it
 * (`widest`), so neither a longer value nor opening the field moves the slider.
 */
function ExactReadout({
  text,
  edit,
  widest,
  label,
  title,
  disabled,
  onSet,
  onClosed,
}: {
  text: string;
  edit: string;
  widest: { readout: string; field: string };
  label: string;
  title?: string;
  disabled?: boolean;
  onSet: (value: number) => void;
  onClosed: (set: boolean) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // The text the field opened with: closed holding it, the field sets nothing.
  const opened = useRef('');
  const field = useRef<HTMLInputElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const closing = useRef(false);
  const open = draft !== null;
  useEffect(() => {
    if (!open) return;
    closing.current = false;
    field.current?.focus();
    field.current?.select();
  }, [open]);
  const close = (set: boolean) => {
    if (closing.current) return;
    closing.current = true;
    const typed =
      draft === null || draft === opened.current ? NaN : Number.parseFloat(draft.replace(',', '.'));
    setDraft(null);
    if (set && Number.isFinite(typed)) onSet(typed);
    onClosed(set);
    if (!set) requestAnimationFrame(() => button.current?.focus());
  };
  return (
    <span className={styles.exactBox} data-widest={widest.readout} data-widest-field={widest.field}>
      {open ? (
        <input
          ref={field}
          className={styles.exact}
          data-slider-exact="field"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          // As narrow as it can be: the box, not the field, says how wide it is.
          size={1}
          aria-label={label}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              close(true);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              close(false);
            }
          }}
          onBlur={() => close(true)}
        />
      ) : (
        <button
          ref={button}
          type="button"
          className={styles.exact}
          data-slider-exact="readout"
          aria-label={`${label}: ${text}`}
          title={title}
          disabled={disabled}
          onClick={() => {
            opened.current = edit;
            setDraft(edit);
          }}
        >
          {text}
        </button>
      )}
    </span>
  );
}

/**
 * A drag the row holds until it is let go: the value it shows meanwhile, and
 * the gesture's three callbacks, the last handing the value over once —
 * unless it ends where it began. Inert for a row whose caller follows the drag.
 */
function useHeldDrag(
  value: number,
  onCommit: ((value: number, input: SliderRowInput) => void) | undefined,
  onDrag: ((value: number | null) => void) | undefined
) {
  const [moved, setMoved] = useState<number | null>(null);
  const latest = useRef<number | null>(null);
  return {
    value: moved ?? value,
    start() {
      latest.current = value;
    },
    move(next: number) {
      latest.current = next;
      setMoved(next);
      onDrag?.(next);
    },
    end() {
      const next = latest.current;
      latest.current = null;
      setMoved(null);
      onDrag?.(null);
      if (next !== null && next !== value) onCommit?.(next, 'slider');
    },
  };
}

/** Show as many decimals as the step implies, so a 0.05 step does not read "0.7000000001". */
export function formatSliderValue(value: number, step: number): string {
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return value.toFixed(decimals);
}

function defaultFormat(step: number): (value: number) => string {
  return (value) => formatSliderValue(value, step);
}

function noop(): void {}
