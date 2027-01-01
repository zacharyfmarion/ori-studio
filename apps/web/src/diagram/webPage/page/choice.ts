import styles from './choice.module.css';
import { button, make } from './element';

/** A few things side by side, one of them chosen. */
export function choice<Value extends string>(
  label: string,
  options: readonly (readonly [value: Value, text: string])[],
  onPick: (value: Value) => void
) {
  const buttons = options.map(([value, text]) =>
    button({ class: styles.option, value }, () => onPick(value), text)
  );
  return {
    element: make('div', { class: styles.choice, role: 'group', 'aria-label': label }, ...buttons),
    show(chosen: Value | null) {
      for (const one of buttons) one.setAttribute('aria-pressed', String(one.value === chosen));
    },
  };
}
