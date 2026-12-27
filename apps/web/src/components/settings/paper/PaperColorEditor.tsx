import { memo, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Pipette } from 'lucide-react';
import { useEventCallback } from '../../../hooks/useEventCallback';
import { parseHex, type Hex } from '../../../lib/paper/paperStyle';
import { Button } from '../../ui/Button';
import { useModalFullScreen } from '../../ui/ModalFrame';
import { openColorPicker } from '../../ui/openColorPicker';
import { paperSwatchLabel, type PaperSwatch } from './paperSwatches';
import { useTypedText } from './useTypedText';
import styles from './PaperColorEditor.module.css';

/**
 * A colour of a style: a few to press, its hex to type or paste, and More… for any other, in the
 * picker the browser has.
 */
export function PaperColorEditor({
  label,
  value,
  swatches,
  onChange,
}: {
  /** What the colour is of. */
  label: string;
  value: Hex;
  swatches: readonly PaperSwatch[];
  /** `run` for a colour the picker passes through as it is dragged. */
  onChange: (color: Hex, options?: { run?: boolean }) => void;
}) {
  const { t } = useTranslation();
  const phone = useModalFullScreen('window');
  const picker = useRef<HTMLInputElement>(null);
  const pick = useEventCallback((color: Hex) => onChange(color));
  return (
    <div className={styles.editor}>
      <Swatches
        label={label}
        swatches={swatches}
        picked={swatches.find(({ color }) => color === value) ?? null}
        onPick={pick}
      />
      <div className={styles.other}>
        <HexField value={value} onChange={onChange} />
        <span className={styles.more}>
          <Button
            size="sm"
            variant={phone ? 'secondary' : 'ghost'}
            onClick={() => {
              if (picker.current) openColorPicker(picker.current, { focusInput: false });
            }}
          >
            <Pipette size={14} aria-hidden="true" />
            {t('dialogs:settings.paper.color.more', 'More…')}
          </Button>
          {/* Under the button, where the browser puts its picker. */}
          <input
            ref={picker}
            type="color"
            tabIndex={-1}
            aria-label={t('dialogs:settings.paper.color.custom', 'Any other color')}
            value={value}
            onChange={(event) => onChange(event.currentTarget.value, { run: true })}
          />
        </span>
      </div>
    </div>
  );
}

const Swatches = memo(function Swatches({
  label,
  swatches,
  picked,
  onPick,
}: {
  label: string;
  swatches: readonly PaperSwatch[];
  /** The one that is the colour now, or null: a drag from one colour to another leaves them be. */
  picked: PaperSwatch | null;
  onPick: (color: Hex) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.swatches} role="group" aria-label={label}>
      {swatches.map((swatch) => {
        const { name, color } = swatch;
        const swatchLabel = paperSwatchLabel(t, name);
        return (
          <button
            key={name}
            type="button"
            className={styles.swatch}
            aria-label={swatchLabel}
            title={swatchLabel}
            aria-pressed={swatch === picked}
            onClick={() => onPick(color)}
          >
            <span style={{ background: color }} />
          </button>
        );
      })}
    </div>
  );
});

/** `#rrggbb` from what was typed or pasted: with or without its `#`, or the short form. */
function hexFrom(text: string): Hex | undefined {
  const digits = text.trim().replace(/^#/, '');
  return parseHex(
    `#${/^[0-9a-f]{3}$/i.test(digits) ? [...digits].map((digit) => digit + digit).join('') : digits}`
  );
}

/** The colour's hex, changed as soon as what is typed is one. */
function HexField({ value, onChange }: { value: Hex; onChange: (color: Hex) => void }) {
  const { t } = useTranslation();
  const take = (color: Hex | undefined) => {
    if (color && color !== value) onChange(color);
  };
  const { field, setTyped } = useTypedText(value.toUpperCase(), (typed) => take(hexFrom(typed)));
  // Changed from elsewhere (a swatch, an undo), it says the new one.
  useEffect(() => {
    setTyped((typed) => (typed !== null && hexFrom(typed) === value ? typed : null));
  }, [setTyped, value]);
  return (
    <input
      {...field}
      type="text"
      className={styles.hex}
      aria-label={t('dialogs:settings.paper.color.hex', 'Hex color')}
      spellCheck={false}
      autoCapitalize="none"
      autoComplete="off"
      autoCorrect="off"
      onChange={(event) => {
        field.onChange(event);
        const text = event.currentTarget.value;
        // A short one could be the start of a long one: not until it is left.
        if (text.trim().replace(/^#/, '').length === 6) take(hexFrom(text));
      }}
    />
  );
}
