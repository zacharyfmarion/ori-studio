import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { PAPER_PRESET_NAME_MAX_LENGTH } from '../../../lib/paper/paperPresets';
import { useTypedText } from './useTypedText';

/** A style's name, to change. Left empty, it is what it was. */
export function PaperStyleNameField({
  name,
  onRename,
  onDone,
  onKeyedOut,
  takesFocus,
  className,
  quiet = false,
}: {
  name: string;
  onRename: (name: string) => void;
  /** The field was left, whatever came of it. */
  onDone?: () => void;
  /** It was left by Enter or Escape: for the keyboard to go on from something else. */
  onKeyedOut?: () => void;
  /** Asked after each render: true to put the keyboard in the field, its text selected. */
  takesFocus?: () => boolean;
  className?: string;
  /** For the caller's own look: `data-quiet`. */
  quiet?: boolean;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  // What the list calls it comes back as `name`: another style may have the one typed.
  const { field } = useTypedText(name, (typed) => {
    const to = typed.trim();
    if (to && to !== name) onRename(to);
  });
  useEffect(() => {
    if (!takesFocus?.()) return;
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  });
  return (
    <input
      {...field}
      ref={input}
      type="text"
      className={className}
      data-quiet={quiet || undefined}
      aria-label={t('dialogs:settings.paper.styles.name', 'Style name')}
      maxLength={PAPER_PRESET_NAME_MAX_LENGTH}
      autoComplete="off"
      spellCheck={false}
      onBlur={() => {
        field.onBlur();
        onDone?.();
      }}
      onKeyDown={(event) => {
        field.onKeyDown(event);
        if (!onKeyedOut || document.activeElement === event.currentTarget) return;
        // Or the same key would press what the keyboard goes on from.
        event.preventDefault();
        onKeyedOut();
      }}
    />
  );
}
