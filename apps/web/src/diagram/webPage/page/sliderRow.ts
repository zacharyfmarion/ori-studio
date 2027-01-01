import { make } from './element';
import { range } from './range';
import styles from './sliderRow.module.css';

/** A slider with where it stands after it, and what it is before it: that is left out where it says so anyway. */
export function sliderRow(
  name: string,
  onMove: (to: number) => void,
  { isNamed = true }: { isNamed?: boolean } = {}
) {
  const slider = range(name, 'plain', onMove);
  // The slider itself tells it to whoever does not see it.
  const value = make('span', { class: styles.value, 'aria-hidden': 'true' });
  return {
    element: make(
      'div',
      { class: styles.row, 'data-named': isNamed },
      isNamed && make('span', { class: styles.name, 'aria-hidden': 'true' }, name),
      make('div', { class: styles.slider }, slider.element),
      value
    ),
    /** As `range` shows it. */
    show(to: number, text: string, steps?: number) {
      if (value.textContent !== text) value.textContent = text;
      slider.show(to, text, steps);
    },
  };
}
