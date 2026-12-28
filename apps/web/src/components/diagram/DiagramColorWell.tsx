import { RotateCcw } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { isAnnotationColor } from '../../diagram/annotate/annotationColors';
import { nextColorPick } from '../../diagram/annotate/colorPicks';
import { chosenValue, MIXED, type Shared } from '../../diagram/annotate/sharedValue';
import { IconButton } from '../ui/IconButton';
import { openColorPicker } from '../ui/openColorPicker';
import styles from './DiagramColorWell.module.css';

/**
 * A shade's colour, in Layers and in the tool hint (Zach, 2026-12-15): a well
 * showing the colour — its swatch and what it is, Auto or the colour's hex —
 * that opens the engine's colour picker on that colour, so a colour picked by
 * hand is changed where it is rather than chosen again from a list. Auto's
 * swatch is the tone it lays on each side of the paper, split corner to
 * corner, and where the picker starts from it.
 *
 * Beside it, while a colour is picked, a reset back to Auto. The well is as
 * wide whatever it shows, and the reset comes and goes without moving it:
 * before it in a Layers row (`row`), whose fields sit at the row's end — the
 * Layers inspector's resets are on the left for that — its room held while
 * the colour is Auto, as a narrow pane has none to give it; and after it in
 * the tool hint (`hint`), whose controls start at its left, in room to spare.
 *
 * With `several`, it is several shades' together: where their colours differ
 * it reads "Mixed", its swatch empty, and the reset puts them all back to Auto.
 *
 * `onChange` gets null for Auto and, while the picker is up, each colour it
 * moves to with `pick` naming that opening of it: the same for every move, so
 * a caller can make one undo step and one count of them.
 */
export function DiagramColorWell({
  value,
  several = false,
  auto,
  label,
  variant,
  disabled = false,
  onChange,
}: {
  /** The colour picked by hand; null for Auto. */
  value: Shared<string | null>;
  /** It stands for several shades: it holds room for "Mixed" whatever it shows, as it does for the rest. */
  several?: boolean;
  /** The tones Auto lays on the paper's front and back. */
  auto: { front: string; back: string };
  /** What the colour is of: the well's name, and the reset's. */
  label: string;
  variant: 'row' | 'hint';
  disabled?: boolean;
  onChange: (color: string | null, pick?: number) => void;
}) {
  const { t } = useTranslation();
  const well = useRef<HTMLButtonElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const pick = useRef(0);
  const autoName = t('panels:diagram.annotations.colorAuto', 'Auto');
  const mixedName = t('common:fieldRow.mixed', 'Mixed');
  const color = chosenValue(value);
  const shown = value === MIXED ? mixedName : (color ?? autoName);
  const tones =
    auto.front === auto.back
      ? auto.front
      : `linear-gradient(135deg, ${auto.front} 50%, ${auto.back} 50%)`;
  const swatch = value === MIXED ? 'none' : (color ?? tones);
  const resetName = t('common:colorField.resetNamed', 'Reset {{label}} to default', { label });
  const reset = value !== null && (
    <IconButton
      size="sm"
      title={resetName}
      aria-label={resetName}
      disabled={disabled}
      onClick={() => {
        onChange(null);
        // The reset goes with the colour: the focus to the well, not lost with it.
        well.current?.focus({ preventScroll: true });
      }}
    >
      <RotateCcw size={14} aria-hidden="true" />
    </IconButton>
  );
  return (
    <span className={styles.root} data-variant={variant}>
      {variant === 'row' &&
        (reset || <span className={styles.slot} aria-hidden="true" data-reset-slot="" />)}
      <span className={styles.well}>
        <button
          ref={well}
          type="button"
          className={styles.button}
          aria-label={t('panels:diagram.annotations.colorWell', '{{label}}: {{value}}', {
            label,
            value: shown,
          })}
          disabled={disabled}
          onClick={() => {
            if (!input.current) return;
            pick.current = nextColorPick();
            // The focus stays on the well: a picker leaves it on its hidden input, which owns every key (`isShortcutEditingTarget`).
            openColorPicker(input.current, { focusInput: false });
          }}
        >
          <span className={styles.swatch} style={{ background: swatch }} aria-hidden="true" />
          {/* As wide as Auto's name or any colour's hex, whichever is wider: the well keeps its width as its colour changes. */}
          <span className={styles.value} data-auto={autoName}>
            <span className={styles.text}>{shown}</span>
            {several && (
              <span className={styles.room} aria-hidden="true">
                {mixedName}
              </span>
            )}
          </span>
        </button>
        {/* The engine's picker, laid invisibly over the well so it opens beside it; reached through the well, never by Tab. */}
        <input
          ref={input}
          className={styles.picker}
          type="color"
          tabIndex={-1}
          aria-hidden="true"
          value={color ?? auto.front}
          disabled={disabled}
          onChange={(event) => {
            const next = event.currentTarget.value;
            if (isAnnotationColor(next)) onChange(next, pick.current);
          }}
        />
      </span>
      {variant === 'hint' && reset}
    </span>
  );
}
