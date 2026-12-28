import { useRef, type CSSProperties, type Ref } from 'react';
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
 *
 * Chrome on Android moves a slider to a finger the moment it comes down, also
 * when it is there to scroll. That first value waits here until the finger
 * slides or lifts, and is dropped when it scrolls.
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
  /** A finger that has not slid yet, and the value it came down on, once there is one. */
  const landed = useRef<{ value: number | null } | null>(null);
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
      onPointerDown={({ pointerType }) => {
        landed.current = pointerType === 'touch' ? { value: null } : null;
      }}
      onPointerUp={() => {
        const waiting = landed.current?.value ?? null;
        landed.current = null;
        if (waiting !== null) onChange(waiting);
      }}
      onPointerCancel={() => {
        landed.current = null;
      }}
      onChange={(event) => {
        const next = Number(event.target.value);
        if (landed.current && landed.current.value === null) {
          landed.current.value = next;
          return;
        }
        landed.current = null;
        onChange(next);
      }}
      style={
        {
          '--track':
            background ??
            `linear-gradient(to right, var(--accent-primary) 0% ${fillPercent}%, var(--slider-track) ${fillPercent}% 100%)`,
        } as CSSProperties
      }
    />
  );
}

Slider.displayName = 'Slider';
