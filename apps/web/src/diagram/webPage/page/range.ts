import { make, measure } from './element';
import styles from './range.module.css';

const POSITIONS = 1000;
/** How far an arrow key takes it. */
const KEYS: Readonly<Record<string, number>> = {
  ArrowRight: 0.05,
  ArrowUp: 0.05,
  ArrowLeft: -0.05,
  ArrowDown: -0.05,
};

/** A slider from 0 to 1. A fold's is a dashed line that turns solid, with the model's own paper on it. */
export function range(label: string, look: 'fold' | 'plain', onMove: (to: number) => void) {
  const element = make('input', {
    ...{ class: styles.range, 'data-look': look, 'aria-label': label },
    ...{ type: 'range', min: 0, max: POSITIONS, value: 0 },
  });
  let at = 0;
  element.addEventListener('input', () => {
    at = Number(element.value) / POSITIONS;
    onMove(at);
  });
  element.addEventListener('keydown', (event) => {
    const by = KEYS[event.key];
    if (!by || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    at = Math.min(1, Math.max(0, at + by));
    onMove(at);
  });
  return {
    element,
    /** `text` is what is said of it there. */
    show(next: number, text: string) {
      at = next;
      element.value = String(Math.round(at * POSITIONS));
      element.setAttribute('aria-valuetext', text);
      measure(element, { at });
    },
  };
}
