import { act, useEffect, type PointerEvent } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraUniforms } from '@treemaker/origami-simulator';
import { rotationAbout } from '../roomCamera';
import { TURN_NONE } from './turnGimbal';
import { turnRingsDrawn } from './turnRings';
import type { TurnRingsBinding } from './turnRingsSource';
import { useTurnRings, type TurnRingsTarget } from './useTurnRings';

/**
 * The rings' gesture and the target its caller passes (`useTurnRings.ts`):
 * the drag asks the target whether the ring is still in hand, and a second
 * finger puts it back through it. How the gesture reaches, drags, snaps and
 * hovers is pinned with Fold's pending turn as the target
 * (`fold/canvas/placed/useFoldRotateRings.test.tsx`), which this core's tests
 * may not import (`implementation-plans/pose-floor-rotation.md`, L17).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A frame drawn at the pane's own size: one drawn px a CSS px. */
const CAMERA: CameraUniforms = {
  center: [0, 0, 0],
  rotation: [1, 0, 0, 0, 1, 0, 0, 0, -1],
  scale: 100,
  width: 800,
  height: 600,
  depthRange: 10,
  camDist: 4,
};

/**
 * The room seen level from the front, Rx(−90°): left/right a circle of 112 px
 * about (400, 300), the others edge-on through the centre.
 */
const DRAWN = turnRingsDrawn(CAMERA, rotationAbout([1, 0, 0], -Math.PI / 2), 1.12, TURN_NONE);

/** Left/right's circle at `degrees` clockwise from its top. */
function onCircle(degrees: number): [number, number] {
  const radians = (degrees * Math.PI) / 180;
  return [400 + 112 * Math.sin(radians), 300 - 112 * Math.cos(radians)];
}

function binding(): TurnRingsBinding & { turned: ReturnType<typeof vi.fn> } {
  const turned = vi.fn();
  return {
    drawn: () => DRAWN,
    subscribe: () => () => undefined,
    covered: () => false,
    take: () => 0,
    turn: turned,
    release: vi.fn(),
    turned,
  };
}

/** A target holding the ring while `held.now` says so. */
function targetOf() {
  const held = { now: true };
  const cancelDrag = vi.fn(() => {
    held.now = false;
  });
  const target: TurnRingsTarget = { dragging: () => held.now, cancelDrag };
  return { target, held, cancelDrag };
}

const element = {
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  setPointerCapture: vi.fn(),
  hasPointerCapture: () => true,
  releasePointerCapture: vi.fn(),
};

function pointer(
  [x, y]: readonly [number, number],
  extra: Partial<{ pointerId: number; pointerType: string; type: string }> = {}
): PointerEvent {
  return {
    clientX: x,
    clientY: y,
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    buttons: 1,
    shiftKey: false,
    type: 'pointermove',
    currentTarget: element,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...extra,
  } as unknown as PointerEvent;
}

let host: HTMLDivElement;
let root: Root;
let rings: ReturnType<typeof useTurnRings>;

function Harness({ bound, target }: { bound: TurnRingsBinding; target: TurnRingsTarget }) {
  const value = useTurnRings(bound, target);
  useEffect(() => {
    rings = value;
  });
  return null;
}

const mount = (bound: TurnRingsBinding, target: TurnRingsTarget) =>
  act(() => root.render(<Harness bound={bound} target={target} />));

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the rings’ target', () => {
  it('turns the ring through the binding while the target holds it', () => {
    const bound = binding();
    const { target } = targetOf();
    mount(bound, target);
    const gesture = rings.gesture!;
    expect(gesture.down(pointer(onCircle(45), { type: 'pointerdown' }))).toBe(true);
    expect(gesture.move(pointer(onCircle(75.4)))).toBe(true);
    expect(bound.turned).toHaveBeenLastCalledWith('leftRight', 30);
  });

  it('does nothing more with a drag once the target holds no ring, as after Esc', () => {
    const bound = binding();
    const { target, held } = targetOf();
    mount(bound, target);
    const gesture = rings.gesture!;
    gesture.down(pointer(onCircle(45), { type: 'pointerdown' }));
    held.now = false;
    expect(gesture.move(pointer(onCircle(75.4)))).toBe(true);
    expect(bound.turned).not.toHaveBeenCalled();
    expect(gesture.end(pointer(onCircle(75.4), { type: 'pointerup' }))).toBe(true);
  });

  it('puts the ring back through the target when a second finger comes down', () => {
    const bound = binding();
    const { target, cancelDrag } = targetOf();
    mount(bound, target);
    const gesture = rings.gesture!;
    const finger = { pointerType: 'touch', pointerId: 7 };
    gesture.down(pointer(onCircle(45), { ...finger, type: 'pointerdown' }));
    expect(cancelDrag).not.toHaveBeenCalled();
    expect(
      gesture.down(pointer([100, 100], { pointerType: 'touch', pointerId: 8, type: 'pointerdown' }))
    ).toBe(false);
    expect(cancelDrag).toHaveBeenCalledTimes(1);
    expect(rings.focus.focus()).toBeNull();
    // The first finger's moves orbit now.
    expect(gesture.move(pointer(onCircle(40), finger))).toBe(false);
  });

  it('offers the open hand over a ring, the closed one while it holds one, and none elsewhere', () => {
    const bound = binding();
    const { target } = targetOf();
    mount(bound, target);
    const gesture = rings.gesture!;
    const hover = (at: readonly [number, number]) => gesture.move({ ...pointer(at), buttons: 0 });
    expect(gesture.cursor!()).toBeNull();
    hover(onCircle(45));
    expect(gesture.cursor!()).toBe('grab');
    gesture.down(pointer(onCircle(45), { type: 'pointerdown' }));
    expect(gesture.cursor!()).toBe('grabbing');
    // Off the circle, still in hand.
    gesture.move(pointer([600, 100]));
    expect(gesture.cursor!()).toBe('grabbing');
    gesture.end(pointer(onCircle(60), { type: 'pointerup' }));
    hover([100, 100]);
    expect(gesture.cursor!()).toBeNull();
  });

  it('builds the gesture once for a binding and a target, however often the pane renders', () => {
    const bound = binding();
    const { target } = targetOf();
    mount(bound, target);
    const first = rings.gesture;
    mount(bound, target);
    expect(rings.gesture).toBe(first);
  });
});
