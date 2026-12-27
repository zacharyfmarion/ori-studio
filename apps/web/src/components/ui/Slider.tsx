import type { CSSProperties, Ref } from 'react';
import styles from './Slider.module.css';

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
  /** `lg` for a phone: the same track, as tall to press as a touch target, with a thumb to match. */
  size?: 'md' | 'lg';
  className?: string;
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
  size = 'md',
  className = '',
  background,
  ref,
}: SliderProps) {
  const fillPercent = max > min ? ((value - min) / (max - min)) * 100 : 0;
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
      className={`${styles.slider} ${className}`.trim()}
      data-size={size === 'lg' ? size : undefined}
      onChange={(event) => onChange(Number(event.target.value))}
      style={
        {
          '--track':
            background ??
            `linear-gradient(to right, var(--accent-primary) 0% ${fillPercent}%, var(--border-subtle) ${fillPercent}% 100%)`,
        } as CSSProperties
      }
    />
  );
}

Slider.displayName = 'Slider';
