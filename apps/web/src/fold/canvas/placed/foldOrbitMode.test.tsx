import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  bindCpSurfaceInput,
  type CpSurfaceOrbit,
} from '../../../cp-workspace/surface/cpSurfaceInput';
import type { UserCamera } from '../../../cp-workspace/renderer/camera';
import { useOrbitCamera, type OrbitCamera } from '../../../paper3d/orbit/useOrbitCamera';
import { FOLD_ORBIT_INPUT } from './foldOrbitInput';

/**
 * The folded pane's opt-in orbit mode (D9), end to end through the pane's
 * input (`cpSurfaceInput`) and the shared orbit camera with Fold's input
 * policy: a drag past 4 px orbits and picks nothing, a click inside the slop
 * picks on release, ⌘-drag and middle-drag pan, the wheel zooms, a second
 * finger hands the gesture to the pinch; a flat state keeps drag-to-pan, and
 * a surface that does not opt in (References, the Layer order dialog) keeps
 * the input it always had.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

/** The orbit camera with Fold's policy, as the pane holds it. */
function orbitCamera(): OrbitCamera {
  const result: { current: OrbitCamera | null } = { current: null };
  function Probe() {
    const camera = useOrbitCamera({
      initialView: { yaw: 0, pitch: 0, zoom: 1 },
      onView: () => undefined,
      interactive: true,
      input: FOLD_ORBIT_INPUT,
      perfSurface: 'fold-pane-test',
    });
    useLayoutEffect(() => {
      result.current = camera;
    });
    return null;
  }
  act(() => root?.render(<Probe />));
  return result.current!;
}

interface Bound {
  canvas: HTMLCanvasElement;
  picks: (number | null)[];
  camera: UserCamera;
  orbit: OrbitCamera;
  orbitOn: { value: boolean };
}

/** A canvas with the input bound, its 2D camera, and the orbit while it is on. */
function bound(options: { optIn?: boolean } = {}): Bound {
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 600;
  canvas.setPointerCapture = () => undefined;
  canvas.releasePointerCapture = () => undefined;
  canvas.hasPointerCapture = () => true;
  canvas.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: 800,
    height: 600,
    right: 800,
    bottom: 600,
    x: 0,
    y: 0,
    toJSON: () => null,
  });
  document.body.append(canvas);
  const picks: (number | null)[] = [];
  const camera: UserCamera = { centerX: 0, centerY: 0, zoom: 1, rotation: 0 };
  const orbit = orbitCamera();
  const orbitOn = { value: true };
  const input: CpSurfaceOrbit = {
    down: (event) => orbit.pointer.down(event),
    move: (event) => orbit.pointer.move(event),
    up: (event) => orbit.pointer.up(event),
    cancel: () => orbit.pointer.cancel(),
  };
  bindCpSurfaceInput<number>(canvas, {
    camera: () => camera,
    render: () => undefined,
    wheelGesture: () => 'zoom',
    hitAt: () => 7,
    hover: () => undefined,
    setDragging: () => undefined,
    pick: (hit) => picks.push(hit),
    ...(options.optIn === false ? {} : { orbit: () => (orbitOn.value ? input : null) }),
  });
  return { canvas, picks, camera, orbit, orbitOn };
}

type Press = { id?: number; button?: number; meta?: boolean; type?: string };

function press(
  canvas: HTMLCanvasElement,
  path: readonly [number, number][],
  { id = 1, button = 0, meta = false, type = 'mouse' }: Press = {}
) {
  const at = ([x, y]: readonly [number, number]) => ({
    pointerId: id,
    pointerType: type,
    button,
    buttons: button === 1 ? 4 : 1,
    metaKey: meta,
    clientX: x,
    clientY: y,
    bubbles: true,
  });
  canvas.dispatchEvent(new PointerEvent('pointerdown', at(path[0]!)));
  for (const point of path.slice(1))
    canvas.dispatchEvent(new PointerEvent('pointermove', at(point)));
  canvas.dispatchEvent(new PointerEvent('pointerup', at(path.at(-1)!)));
}

describe('the orbit mode on a 3D state', () => {
  it('turns the model under a drag past the 4 px slop, and picks nothing', () => {
    const { canvas, picks, camera, orbit } = bound();
    press(canvas, [
      [100, 100],
      [102, 100],
      [140, 120],
    ]);
    expect(orbit.view().yaw).not.toBe(0);
    expect(orbit.view().pitch).not.toBe(0);
    expect(camera).toEqual({ centerX: 0, centerY: 0, zoom: 1, rotation: 0 });
    expect(picks).toEqual([]);
  });

  it('picks on release for a click inside the slop, turning nothing', () => {
    const { canvas, picks, orbit } = bound();
    press(canvas, [
      [100, 100],
      [102, 101],
    ]);
    expect(picks).toEqual([7]);
    expect(orbit.view()).toMatchObject({ yaw: 0, pitch: 0 });
  });

  it('pans on a ⌘-drag and a middle-drag, which never pick', () => {
    const cmd = bound();
    press(
      cmd.canvas,
      [
        [100, 100],
        [160, 130],
      ],
      { meta: true }
    );
    expect(cmd.camera.centerX).not.toBe(0);
    expect(cmd.orbit.view()).toMatchObject({ yaw: 0, pitch: 0 });
    const middle = bound();
    press(
      middle.canvas,
      [
        [100, 100],
        [101, 100],
      ],
      { button: 1 }
    );
    press(
      middle.canvas,
      [
        [100, 100],
        [150, 140],
      ],
      { button: 1 }
    );
    expect(middle.camera.centerX).not.toBe(0);
    expect(middle.orbit.view()).toMatchObject({ yaw: 0, pitch: 0 });
    expect(middle.picks).toEqual([]);
  });

  it('zooms the pane’s own camera on the wheel', () => {
    const { canvas, camera, orbit } = bound();
    canvas.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: -120,
        clientX: 400,
        clientY: 300,
        bubbles: true,
        cancelable: true,
      })
    );
    expect(camera.zoom).toBeGreaterThan(1);
    expect(orbit.view().zoom).toBe(1);
  });

  it('turns under one finger, a tap picks, and a second finger takes the gesture to the pinch', () => {
    const one = bound();
    press(
      one.canvas,
      [
        [100, 100],
        [160, 100],
      ],
      { type: 'touch' }
    );
    expect(one.orbit.view().yaw).not.toBe(0);
    press(
      one.canvas,
      [
        [300, 300],
        [301, 301],
      ],
      { type: 'touch', id: 2 }
    );
    expect(one.picks).toEqual([7]);

    const two = bound();
    const at = (id: number, x: number, y: number) => ({
      pointerId: id,
      pointerType: 'touch',
      button: 0,
      clientX: x,
      clientY: y,
      bubbles: true,
    });
    two.canvas.dispatchEvent(new PointerEvent('pointerdown', at(1, 300, 300)));
    two.canvas.dispatchEvent(new PointerEvent('pointerdown', at(2, 400, 300)));
    two.canvas.dispatchEvent(new PointerEvent('pointermove', at(2, 500, 300)));
    expect(two.camera.zoom).toBeGreaterThan(1);
    two.canvas.dispatchEvent(new PointerEvent('pointerup', at(2, 500, 300)));
    two.canvas.dispatchEvent(new PointerEvent('pointerup', at(1, 300, 300)));
    expect(two.orbit.view()).toMatchObject({ yaw: 0, pitch: 0 });
    expect(two.orbit.pointer.active()).toBe(false);
    expect(two.picks).toEqual([]);
  });
});

describe('a flat state, and a surface without the orbit mode', () => {
  it('keeps drag-to-pan on a flat state, the middle button panning too', () => {
    const { canvas, camera, orbit, orbitOn, picks } = bound();
    orbitOn.value = false;
    press(canvas, [
      [100, 100],
      [150, 100],
    ]);
    expect(camera.centerX).not.toBe(0);
    expect(orbit.view()).toMatchObject({ yaw: 0, pitch: 0 });
    const panned = camera.centerX;
    press(
      canvas,
      [
        [100, 100],
        [150, 100],
      ],
      { button: 1 }
    );
    expect(camera.centerX).not.toBe(panned);
    expect(picks).toEqual([]);
  });

  it('leaves a surface that does not opt in as it was: the middle button does nothing', () => {
    const { canvas, camera } = bound({ optIn: false });
    press(
      canvas,
      [
        [100, 100],
        [150, 100],
      ],
      { button: 1 }
    );
    expect(camera.centerX).toBe(0);
  });
});
