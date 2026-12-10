import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cameraUniforms } from '@treemaker/origami-simulator';
import { floorTransform, paperFloorSource } from '../../paper3d/paperFloor';
import { roomRotation, type OrbitAngles } from '../../paper3d/roomCamera';
import { PAPER_FLOOR_SIDE, PaperFloor } from './PaperFloor';

/**
 * The floor's layer (`implementation-plans/fold-3d-hold-still.md`, L31–L34),
 * laid on a pane as Fold's 3D pane lays it, or on a stage as Pose's 3D view
 * does: its square placed outside React, one write of its style each time a
 * painted frame moves the floor and none when one does not; hidden where no
 * floor is drawn; nothing anyone presses or reads.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The pane's box, CSS px, that the frame (twice as many device px) is stretched over. */
const BOX = { width: 800, height: 600 };

/**
 * The top view: the orbit at its home, whose room is the display's own, the
 * eye straight down. Fold names it `FOLD_TOP_VIEW`, which the shared
 * components may not import (`implementation-plans/pose-floor-rotation.md`, L17).
 */
const TOP_VIEW: OrbitAngles = { yaw: 0, pitch: 0, roll: 0 };

/** A frame's camera as the core builds one, and the room its orbit turns. */
function frameAt(angles: OrbitAngles) {
  const camera = cameraUniforms({ ...angles, zoom: 1.2 }, [0, 0, 0], 260, 1600, 1200, [12, -8]);
  return { camera, room: roomRotation(angles) };
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    ...BOX,
    left: 0,
    top: 0,
    right: BOX.width,
    bottom: BOX.height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.restoreAllMocks();
});

describe('PaperFloor', () => {
  it('writes its square’s style once for each painted frame that moves the floor, and never for one that leaves it', () => {
    const source = paperFloorSource();
    act(() => root?.render(<PaperFloor floor={source} ground="pane" />));
    const plane = host!.querySelector<HTMLElement>('[data-fold-floor-plane]')!;
    // The counter is the test's: the app keeps none.
    const observer = new MutationObserver(() => undefined);
    observer.observe(plane, { attributes: true, attributeFilter: ['style'] });
    const writes = () => observer.takeRecords().length;
    // Nothing painted yet: no floor, and the square left as its module hides it.
    expect(plane.getAttribute('style')).toBeNull();
    // A drag's frames, each painted a frame after it was asked for, the worker's way: one write each.
    const frames = [0.2, 0.26, 0.32, 0.38, 0.44].map((yaw) =>
      frameAt({ yaw, pitch: -0.8, roll: 0 })
    );
    frames.forEach(({ camera, room }, k) => {
      source.asked(camera.rotation, room, -90);
      if (k > 0) source.painted(frames[k - 1]!.camera);
    });
    source.painted(frames.at(-1)!.camera);
    expect(writes()).toBe(frames.length);
    // Where the last frame shows it: its matrix onto the pane's box, and its fade.
    const shown = source.shown()!;
    expect(plane.style.display).toBe('block');
    expect(plane.style.width).toBe(`${PAPER_FLOOR_SIDE}px`);
    expect(plane.style.transform).toBe(floorTransform(shown, BOX, PAPER_FLOOR_SIDE));
    expect(plane.style.opacity).toBe(String(shown.opacity));
    // The worker's redraw of the same frame, a late frame of a camera since passed, one never asked: no write.
    source.painted(frames.at(-1)!.camera);
    source.painted(frames[1]!.camera);
    source.painted(frameAt({ yaw: 2, pitch: -1, roll: 0 }).camera);
    expect(writes()).toBe(0);
    // Turned to the top view: hidden in one write, and nothing more while the eye stays there.
    const top = frameAt(TOP_VIEW);
    source.asked(top.camera.rotation, top.room, -90);
    source.painted(top.camera);
    expect(writes()).toBe(1);
    expect(plane.getAttribute('style')).toBe('');
    source.painted({ ...top.camera, principal: [40, 30] });
    expect(writes()).toBe(0);
    observer.disconnect();
  });

  it('is the pane’s ground and nothing anyone presses, reads or reaches by keyboard', () => {
    act(() => root?.render(<PaperFloor floor={paperFloorSource()} ground="pane" />));
    const floor = host!.querySelector<HTMLElement>('[data-fold-floor]')!;
    expect(floor.dataset.ground).toBe('pane');
    expect(floor.getAttribute('aria-hidden')).toBe('true');
    expect(floor.querySelector('[role], [tabindex], button, input')).toBeNull();
  });

  it('on a stage, takes the stage’s look and places its square as on a pane (pose-floor-rotation L18)', () => {
    const source = paperFloorSource();
    act(() => root?.render(<PaperFloor floor={source} ground="stage" />));
    const floor = host!.querySelector<HTMLElement>('[data-fold-floor]')!;
    const plane = host!.querySelector<HTMLElement>('[data-fold-floor-plane]')!;
    // The look is its module's, by this attribute alone: the placing is the same code on either ground.
    expect(floor.dataset.ground).toBe('stage');
    expect(floor.getAttribute('aria-hidden')).toBe('true');
    expect(floor.querySelector('[role], [tabindex], button, input')).toBeNull();
    const { camera, room } = frameAt({ yaw: 0.3, pitch: -0.8, roll: 0 });
    source.asked(camera.rotation, room, -90);
    source.painted(camera);
    const shown = source.shown()!;
    expect(plane.style.display).toBe('block');
    expect(plane.style.transform).toBe(floorTransform(shown, BOX, PAPER_FLOOR_SIDE));
    expect(plane.style.opacity).toBe(String(shown.opacity));
  });
});
