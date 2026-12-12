import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DiagramPoseStage } from './DiagramPoseStage';

/**
 * Pose's view cube clears the bar at the foot of the step's stage: on a phone
 * the bar can wrap to three rows, 162 px tall, and the cube, placed 34 px
 * above the view's 56 px foot, was under it whole, so it could not be seen or
 * pressed. The rects are the ones measured in Chromium at 390 × 844. Over the
 * view, no readout of the camera's angles (Zach, 2026-12-12).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rect = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});
/** The view, 56 px above the stage's foot at y = 799, and the cube where its bottom-left placement puts it, unlifted. */
const VIEW = rect(0, 60, 390, 743);
const CUBE = rect(30, 647, 92, 709);
/** The bar on a phone, three rows; and a desktop's one row, in the view's foot. */
const BAR_PHONE = rect(12, 625, 378, 787);
const BAR_ONE_ROW = rect(12, 747, 378, 787);

let root: Root;
let host: HTMLDivElement;
let rects: Map<string, ReturnType<typeof rect>>;

beforeEach(() => {
  rects = new Map([
    ['view', VIEW],
    ['cube', CUBE],
    ['bar', BAR_PHONE],
  ]);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    const key = this.dataset.status !== undefined ? 'view' : (this.dataset.box ?? '');
    const box = rects.get(key) ?? rect(0, 0, 0, 0);
    return {
      ...box,
      x: box.left,
      y: box.top,
      width: box.right - box.left,
      height: box.bottom - box.top,
      toJSON: () => ({}),
    } as DOMRect;
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

/** The step's stage, as the detail lays it out: the view, and the bar floating at its foot after it. */
function show() {
  act(() =>
    root.render(
      <div data-step-stage="">
        <DiagramPoseStage status="ready" ghost={null}>
          {(canvasClassName, viewCubeCorner) => (
            <>
              <canvas className={canvasClassName} />
              {viewCubeCorner(<div data-box="cube" />)}
            </>
          )}
        </DiagramPoseStage>
        <div data-viewport-toolbar="" data-box="bar" />
      </div>
    )
  );
  return host.querySelector<HTMLElement>('[data-fold-cube-corner]');
}

it('raises the view cube clear of a bar wrapped over it, as a phone’s is', () => {
  // The bar reaches 118 px up from the view's foot; the cube's box is raised by as much.
  expect(show()?.style.bottom).toBe('118px');
});

it('leaves the cube where it is over a bar of one row, in the view’s foot', () => {
  rects.set('bar', BAR_ONE_ROW);
  expect(show()?.style.bottom).toBe('0px');
});

it('says no camera angles over the view', () => {
  show();
  expect(host.querySelector('[data-viewport-status-readout]')).toBeNull();
  expect(host.textContent).not.toMatch(/Yaw|Pitch/);
});
