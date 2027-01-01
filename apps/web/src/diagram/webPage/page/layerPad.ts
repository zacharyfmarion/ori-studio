import type { PlanePoint } from '../../player/recordedDiagram';
import { make, mark, measure } from './element';
import styles from './layerPad.module.css';

const KEYS: Readonly<Record<string, PlanePoint>> = {
  ArrowLeft: [-0.15, 0],
  ArrowRight: [0.15, 0],
  ArrowUp: [0, -0.15],
  ArrowDown: [0, 0.15],
};
/** From the rim to where the dot can go, which is half as wide as the dot is, in CSS pixels. */
const RIM = 12;

/** A round pad that says which way the layers open: pointed at with a dot, which is 1 from the middle at the rim. */
export function layerPad(label: string, onPoint: (at: PlanePoint) => void) {
  const element = make(
    'div',
    { class: styles.pad, role: 'slider', tabindex: 0, 'aria-label': label },
    make('i', { class: styles.line }),
    make('i', { class: styles.dot })
  );
  let at: PlanePoint = [0, 0];

  const pointTo = ({ clientX, clientY }: PointerEvent) => {
    const { left, top, width } = element.getBoundingClientRect();
    const reach = width / 2 - RIM;
    onPoint([(clientX - left - width / 2) / reach, (clientY - top - width / 2) / reach]);
  };
  element.addEventListener('pointerdown', (event) => {
    element.setPointerCapture(event.pointerId);
    pointTo(event);
  });
  element.addEventListener('pointermove', (event) => {
    if (element.hasPointerCapture(event.pointerId)) pointTo(event);
  });
  element.addEventListener('keydown', (event) => {
    const by = KEYS[event.key];
    if (!by || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    onPoint([at[0] + by[0], at[1] + by[1]]);
  });

  return {
    element,
    /** An axis goes through the middle to both sides. */
    show(next: PlanePoint, isAxis: boolean) {
      at = next;
      const [x, y] = at;
      const [turn, long] = [Math.atan2(y, x), Math.hypot(x, y)];
      mark(element, 'axis', isAxis);
      measure(element, { x, y, long });
      element.style.setProperty('--turn', `${turn.toFixed(4)}rad`);
      const degrees = Math.round((-turn * 180) / Math.PI);
      element.setAttribute('aria-valuemin', '-180');
      element.setAttribute('aria-valuemax', '180');
      element.setAttribute('aria-valuenow', String(degrees));
      element.setAttribute('aria-valuetext', `${degrees}°, ${Math.round(100 * long)}%`);
    },
  };
}
