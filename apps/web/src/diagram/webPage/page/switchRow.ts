import { button, make } from './element';
import styles from './switchRow.module.css';

/** Something that is on or off, under its name. */
export function switchRow(label: string, onPress: () => void) {
  const element = button(
    { class: styles.row, role: 'switch', 'aria-checked': 'false' },
    onPress,
    label,
    make('i', { class: styles.track })
  );
  return {
    element,
    show: (isOn: boolean) => element.setAttribute('aria-checked', String(isOn)),
  };
}

/** A few of them, one under the other. */
export const switchSection = (...rows: (HTMLElement | null)[]): HTMLElement =>
  make('section', { class: styles.section }, ...rows);
