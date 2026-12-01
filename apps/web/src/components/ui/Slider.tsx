import type { Ref } from 'react';

interface SliderProps {
  id?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  'aria-label'?: string;
  /**
   * What the value means, for a slider whose number is not the whole answer —
   * "2.5% of the sheet" rather than "2.5". Screen readers read it in place of
   * the number.
   */
  'aria-valuetext'?: string;
  className?: string;
  /**
   * Where the fill starts: the low end by default; a value in the middle — a
   * turn's 0° on a slider from −180° to 180° — fills from there to the thumb,
   * either way.
   */
  fillFrom?: number;
  /**
   * The track's paint in place of the accent fill up to the value: `transparent`
   * for a caller that draws its own track under the input (`SliderRow`'s range).
   */
  background?: string;
  /**
   * The underlying input, for callers that need the native `change` event —
   * React's `onChange` maps to `input`, so a drag cannot be told from its end
   * without it.
   */
  ref?: Ref<HTMLInputElement>;
}

/** The track's background: the accent from `from` to `to`, as percentages of its length. */
function fillBetween(from: number, to: number): string {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  return `linear-gradient(to right, var(--border-subtle) 0% ${low}%, var(--accent-primary) ${low}% ${high}%, var(--border-subtle) ${high}% 100%)`;
}

/**
 * A range slider with an accent-colored fill up to the current value. Reads the
 * value synchronously in the change handler, so callers get a plain number
 * (no synthetic-event pooling pitfalls).
 */
export function Slider({
  id,
  min,
  max,
  step = 1,
  value,
  onChange,
  disabled = false,
  'aria-label': ariaLabel,
  'aria-valuetext': ariaValueText,
  className = '',
  fillFrom,
  background,
  ref,
}: SliderProps) {
  const percentOf = (at: number) => (max > min ? ((at - min) / (max - min)) * 100 : 0);
  const fillPercent = percentOf(value);
  return (
    <input
      ref={ref}
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-valuetext={ariaValueText}
      className={`ui-slider ${className}`.trim()}
      onChange={(event) => onChange(Number(event.target.value))}
      style={{
        background:
          background ??
          (fillFrom === undefined
            ? `linear-gradient(to right, var(--accent-primary) 0% ${fillPercent}%, var(--border-subtle) ${fillPercent}% 100%)`
            : fillBetween(percentOf(fillFrom), fillPercent)),
      }}
    />
  );
}

Slider.displayName = 'Slider';
