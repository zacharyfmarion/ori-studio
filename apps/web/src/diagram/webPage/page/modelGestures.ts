/** Turns, zooms and slides the model by mouse, trackpad and fingers. */
import type { DiagramPlayer } from '../../player/diagramPlayer';

type Hands = Pick<DiagramPlayer, 'canTurn' | 'turnBy' | 'zoomBy' | 'slideBy' | 'resetView'>;

/** A drag this long, in CSS pixels, turns it half round; across all of a smaller canvas. */
const HALF_TURN = 520;
/** How much nearer a wheel brings it for each pixel, and two fingers on a trackpad, which report fewer. */
const WHEEL = { wheel: 0.0018, pinch: 0.01 };

/** `onTurn` is called each time the model is turned. */
export function followHands(canvas: HTMLCanvasElement, player: Hands, onTurn: () => void): void {
  const fingers = new Map<number, { x: number; y: number }>();
  const ratio = () => canvas.width / Math.max(1, canvas.clientWidth);
  const zoom = (by: number, x: number, y: number) => player.zoomBy(by, x * ratio(), y * ratio());
  const slide = (x: number, y: number) => player.slideBy(x * ratio(), y * ratio());

  const letGo = ({ pointerId }: PointerEvent) => {
    fingers.delete(pointerId);
    if (fingers.size === 0) delete canvas.dataset.held;
  };

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
    canvas.dataset.held = '';
  });

  canvas.addEventListener('pointermove', (event) => {
    const was = fingers.get(event.pointerId);
    if (!was) return;
    // Of a button that went up over a menu nobody tells.
    if (event.buttons === 0) return letGo(event);
    const now = { x: event.offsetX, y: event.offsetY };
    const [x, y] = [now.x - was.x, now.y - was.y];
    const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
    fingers.set(event.pointerId, now);
    if (other) {
      const [before, after] = [was, now].map((at) => Math.hypot(at.x - other.x, at.y - other.y));
      zoom(after! / Math.max(1, before!), (now.x + other.x) / 2, (now.y + other.y) / 2);
      slide(x / 2, y / 2);
    } else if (event.shiftKey) {
      slide(x, y);
    } else if (player.canTurn) {
      const across = Math.min(canvas.clientWidth, canvas.clientHeight, HALF_TURN);
      player.turnBy((x * Math.PI) / across, (y * Math.PI) / across);
      onTurn();
    }
  });

  canvas.addEventListener('pointerup', letGo);
  canvas.addEventListener('pointercancel', letGo);

  canvas.addEventListener('dblclick', () => player.resetView());
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      // A pinch on a trackpad comes as a wheel with Ctrl held.
      const pace = event.ctrlKey ? WHEEL.pinch : WHEEL.wheel;
      zoom(Math.exp(-event.deltaY * pace), event.offsetX, event.offsetY);
    },
    { passive: false }
  );
  followPinch(canvas, zoom);
}

/** Safari on a Mac tells of a pinch in events of its own, and would have the whole page grow. */
function followPinch(
  canvas: HTMLCanvasElement,
  zoom: (by: number, x: number, y: number) => void
): void {
  // On a touch screen the two fingers are told of as pointers too.
  if (navigator.maxTouchPoints > 0) return;
  let scale = 1;
  const follow = (event: Event) => {
    event.preventDefault();
    const pinch = event as MouseEvent & { scale: number };
    const { left, top } = canvas.getBoundingClientRect();
    if (event.type === 'gesturestart') scale = 1;
    zoom(pinch.scale / scale, pinch.clientX - left, pinch.clientY - top);
    scale = pinch.scale;
  };
  canvas.addEventListener('gesturestart', follow);
  canvas.addEventListener('gesturechange', follow);
}
