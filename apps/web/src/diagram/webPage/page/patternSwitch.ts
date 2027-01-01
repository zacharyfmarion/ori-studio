import { button, make } from './element';
import styles from './patternSwitch.module.css';

/** Shows and hides the crease pattern. */
export function patternSwitch(label: string, onPress: () => void) {
  const row = button(
    { class: styles.row, role: 'switch', 'aria-checked': 'false' },
    onPress,
    label,
    make('i', { class: styles.track })
  );
  return {
    element: make('section', { class: styles.section }, row),
    show: (isOn: boolean) => row.setAttribute('aria-checked', String(isOn)),
  };
}
