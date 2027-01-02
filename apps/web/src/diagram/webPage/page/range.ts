import { make, measure } from './element';
import styles from './range.module.css';

/** One that goes smoothly has this many places, and goes from end to end in so many presses of an arrow key. */
const PLACES = 1000;
const PRESSES = 20;
const KEYS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
};

/** A slider from 0 to 1. A fold's is a dashed line that turns solid, with the model's own paper on it. */
export function range(label: string, look: 'fold' | 'plain', onMove: (to: number) => void) {
  const element = make('input', {
    ...{ class: styles.range, 'data-look': look, 'aria-label': label },
    ...{ type: 'range', min: 0, max: PLACES, value: 0 },
  });
  let at = 0;
  let presses = PRESSES;
  element.addEventListener('input', () => {
    at = Number(element.value) / Number(element.max);
    onMove(at);
  });
  element.addEventListener('keydown', (event) => {
    const way = KEYS[event.key];
    if (!way || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    at = Math.min(1, Math.max(0, at + way / presses));
    onMove(at);
  });
  return {
    element,
    /** `text` is what is said of it there. One with `steps` is at one of them, and goes from each to the next. */
    show(next: number, text: string, steps?: number) {
      const places = steps ?? PLACES;
      presses = steps ?? PRESSES;
      at = steps ? Math.round(next * steps) / steps : next;
      element.max = String(places);
      element.value = String(Math.round(at * places));
      element.setAttribute('aria-valuetext', text);
      measure(element, { at });
    },
  };
}
