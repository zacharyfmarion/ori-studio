// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { followHands } from './modelGestures';

const player = {
  canTurn: true,
  turnBy: vi.fn<(yaw: number, pitch: number) => void>(),
  zoomBy: vi.fn<(by: number, x: number, y: number) => void>(),
  slideBy: vi.fn<(x: number, y: number) => void>(),
  resetView: vi.fn<() => void>(),
};
let canvas: HTMLCanvasElement;

beforeEach(() => {
  vi.clearAllMocks();
  canvas = document.createElement('canvas');
  Object.assign(canvas, { width: 800, height: 400, setPointerCapture: () => undefined });
  Object.defineProperties(canvas, { clientWidth: { value: 400 }, clientHeight: { value: 200 } });
  followHands(canvas, player, () => undefined);
});

/** jsdom lays nothing out, so an event says where on the canvas it is. */
const point = (kind: 'down' | 'move' | 'up', x: number, y: number, more: object = {}) =>
  canvas.dispatchEvent(
    Object.assign(new Event(`pointer${kind}`), {
      ...{ pointerId: 1, button: 0, buttons: kind === 'up' ? 0 : 1, shiftKey: false },
      ...{ offsetX: x, offsetY: y, ...more },
    })
  );

describe('the model in hand', () => {
  it('is turned half round by a drag across the canvas, and not by a pointer over it', () => {
    point('move', 10, 10, { buttons: 0 });
    point('down', 50, 50);
    point('move', 250, 50);
    point('up', 250, 50);
    point('move', 300, 50, { buttons: 0 });
    expect(player.turnBy.mock.calls).toEqual([[Math.PI, 0]]);
  });

  it('is let go of where nobody said that the button is up, as after a menu', () => {
    point('down', 50, 50);
    expect(canvas.dataset.held).toBe('');
    point('move', 90, 50, { buttons: 0 });
    expect(canvas.dataset.held).toBeUndefined();
    point('move', 130, 50, { buttons: 0 });
    expect(player.turnBy).not.toHaveBeenCalled();
  });

  it('comes closer as two fingers part, about what is between them, in the canvas’s own pixels', () => {
    point('down', 100, 100);
    point('down', 200, 100, { pointerId: 2 });
    point('move', 300, 100, { pointerId: 2 });
    expect(player.zoomBy.mock.calls).toEqual([[2, 400, 200]]);
    expect(player.slideBy.mock.calls).toEqual([[100, 0]]);
    expect(player.turnBy).not.toHaveBeenCalled();
  });
});
