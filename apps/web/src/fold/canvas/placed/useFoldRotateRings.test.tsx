import { act, useEffect, type PointerEvent } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CameraUniforms } from '@treemaker/origami-simulator';
import type { FoldStateSummary } from '../../engine/foldEngineWire';
import { TURN_NONE } from '../../../paper3d/turn/turnGimbal';
import { turnRingsDrawn } from '../../../paper3d/turn/turnRings';
import type { TurnRingsBinding } from '../../../paper3d/turn/turnRingsSource';
import { useTurnRings } from '../../../paper3d/turn/useTurnRings';
import {
  FOLD_TURN_RINGS_TARGET,
  cancelFoldRingDrag,
  dropFoldTurn,
  foldTurnPending,
  releaseFoldRing,
  setFoldTurnRing,
  takeFoldRing,
  type FoldTurnPicture,
} from '../../tools/rotate/foldTurnPending';
import { FOLD_FRONT_VIEW, foldOrbitRotation } from './foldPlacedCamera';

/**
 * The rings under the pointer (`paper3d/turn/useTurnRings.ts`) on Fold's
 * folded pane: bound to Fold's pending turn, with its store as the target
 * (`FOLD_TURN_RINGS_TARGET`), at Fold's front view. These need Fold's pending
 * store and named views, which the core's tests may not import
 * (`implementation-plans/pose-floor-rotation.md`, L17), so they stay beside
 * Fold's code; the hook's target is tested beside it (`useTurnRings.test.tsx`).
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
 * At the level front view, no turn: left/right a circle of 112 px about (400, 300), the others edge-on
 * through the centre, as stage 1–4 drew them straight on (section 15).
 */
const DRAWN = turnRingsDrawn(CAMERA, foldOrbitRotation(FOLD_FRONT_VIEW), 1.12, TURN_NONE);

const PICTURE: FoldTurnPicture = {
  sequence: 'fold-a',
  cursor: 'fstep-1',
  summary: {} as FoldStateSummary,
};

/** Left/right's circle at `degrees` clockwise from its top, `out` px outside it. */
function onCircle(degrees: number, out = 0): [number, number] {
  const radians = (degrees * Math.PI) / 180;
  return [400 + (112 + out) * Math.sin(radians), 300 - (112 + out) * Math.cos(radians)];
}

/** The pending turn's store, as the pane binds the rings to it. */
function binding(): TurnRingsBinding & { turned: ReturnType<typeof vi.fn> } {
  const turned = vi.fn((ring: 'frontBack' | 'leftRight' | 'spin', degrees: number) =>
    setFoldTurnRing(PICTURE, ring, degrees, 'rings')
  );
  return {
    drawn: () => DRAWN,
    subscribe: () => () => undefined,
    covered: () => false,
    take: (ring) => takeFoldRing(PICTURE, ring),
    turn: turned,
    release: releaseFoldRing,
    turned,
  };
}

const target = {
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  setPointerCapture: vi.fn(),
  hasPointerCapture: () => true,
  releasePointerCapture: vi.fn(),
};

function pointer(
  [x, y]: readonly [number, number],
  extra: Partial<{
    pointerId: number;
    pointerType: string;
    button: number;
    buttons: number;
    shiftKey: boolean;
    type: string;
    currentTarget: typeof target;
  }> = {}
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
    currentTarget: target,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...extra,
  } as unknown as PointerEvent;
}

let host: HTMLDivElement;
let root: Root;
let rings: ReturnType<typeof useTurnRings>;

function Harness({ bound }: { bound: TurnRingsBinding | null }) {
  const value = useTurnRings(bound, FOLD_TURN_RINGS_TARGET);
  useEffect(() => {
    rings = value;
  });
  return null;
}

const mount = (bound: TurnRingsBinding | null) => act(() => root.render(<Harness bound={bound} />));

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  dropFoldTurn();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  dropFoldTurn();
});

describe('the rings under the pointer (L3–L5)', () => {
  it('takes a ring within 6 px for a mouse and 22 px for a finger; elsewhere the press orbits', () => {
    const bound = binding();
    mount(bound);
    const gesture = rings.gesture!;
    expect(gesture.down(pointer(onCircle(45, 10), { type: 'pointerdown' }))).toBe(false);
    expect(gesture.down(pointer(onCircle(45, 5), { type: 'pointerdown' }))).toBe(true);
    expect(rings.focus.focus()).toMatchObject({ ring: 'leftRight', dragging: true });
    expect(gesture.end(pointer(onCircle(45, 5), { type: 'pointerup' }))).toBe(true);

    expect(
      gesture.down(
        pointer(onCircle(45, 20), { type: 'pointerdown', pointerType: 'touch', pointerId: 2 })
      )
    ).toBe(true);
    gesture.end(
      pointer(onCircle(45, 20), { type: 'pointerup', pointerType: 'touch', pointerId: 2 })
    );
    // A finger lifted lights nothing.
    expect(rings.focus.focus()).toBeNull();
    // Only the primary button takes a ring.
    expect(gesture.down(pointer(onCircle(45), { type: 'pointerdown', button: 2 }))).toBe(false);
  });

  it('reaches 6 CSS px on a pane half the frame’s size: two drawn px a CSS px', () => {
    mount(binding());
    const gesture = rings.gesture!;
    const half = {
      ...target,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }),
    };
    // `out` CSS px outside left/right's circle, which is 56 CSS px about (200, 150) on this pane.
    const at = (out: number): [number, number] => {
      const [x, y] = onCircle(45, out * 2);
      return [x / 2, y / 2];
    };
    const press = (out: number) =>
      gesture.down(pointer(at(out), { type: 'pointerdown', currentTarget: half }));
    expect(press(7)).toBe(false);
    expect(press(5)).toBe(true);
    expect(rings.focus.focus()).toMatchObject({ ring: 'leftRight', dragging: true });
    gesture.end(pointer(at(5), { type: 'pointerup', currentTarget: half }));
  });

  it('sets the ring to where it was taken plus the sweep, in whole degrees, or 15° steps with Shift', () => {
    const bound = binding();
    act(() => setFoldTurnRing(PICTURE, 'leftRight', 10, 'fields'));
    mount(bound);
    const gesture = rings.gesture!;
    // Taken 45° round the circle, away from the other rings, its angle 10°.
    expect(gesture.down(pointer(onCircle(45), { type: 'pointerdown' }))).toBe(true);
    expect(foldTurnPending().getState().dragging).toEqual({ ring: 'leftRight', start: 10 });
    gesture.move(pointer(onCircle(75.4)));
    expect(foldTurnPending().getState().turn.leftRight).toBe(40);
    gesture.move(pointer(onCircle(75.4), { shiftKey: true }));
    expect(foldTurnPending().getState().turn.leftRight).toBe(45);
    // Round past a half turn, wrapped.
    gesture.move(pointer(onCircle(220)));
    expect(foldTurnPending().getState().turn.leftRight).toBe(-175);
    gesture.end(pointer(onCircle(220), { type: 'pointerup' }));
    expect(foldTurnPending().getState().dragging).toBeNull();
    expect(rings.focus.focus()).toMatchObject({ ring: 'leftRight', dragging: false });
  });

  it('puts the ring back on Esc, and the rest of that drag does nothing', () => {
    const bound = binding();
    mount(bound);
    const gesture = rings.gesture!;
    gesture.down(pointer(onCircle(45), { type: 'pointerdown' }));
    gesture.move(pointer(onCircle(65)));
    expect(foldTurnPending().getState().turn.leftRight).toBe(20);
    act(() => void cancelFoldRingDrag());
    expect(foldTurnPending().getState().turn.leftRight).toBe(0);
    bound.turned.mockClear();
    expect(gesture.move(pointer(onCircle(105)))).toBe(true);
    expect(bound.turned).not.toHaveBeenCalled();
    expect(foldTurnPending().getState().turn.leftRight).toBe(0);
    expect(gesture.end(pointer(onCircle(105), { type: 'pointerup' }))).toBe(true);
  });

  it('puts the ring back when a second finger comes down, and lets the fingers orbit', () => {
    const bound = binding();
    mount(bound);
    const gesture = rings.gesture!;
    const finger = { pointerType: 'touch', pointerId: 7 };
    gesture.down(pointer(onCircle(45), { ...finger, type: 'pointerdown' }));
    gesture.move(pointer(onCircle(70), finger));
    expect(foldTurnPending().getState().turn.leftRight).toBe(25);
    expect(
      gesture.down(pointer([100, 100], { pointerType: 'touch', pointerId: 8, type: 'pointerdown' }))
    ).toBe(false);
    expect(foldTurnPending().getState().turn.leftRight).toBe(0);
    expect(foldTurnPending().getState().dragging).toBeNull();
    expect(rings.focus.focus()).toBeNull();
    // The first finger's moves orbit now.
    expect(gesture.move(pointer(onCircle(40), finger))).toBe(false);
  });

  it('lights the ring a mouse hovers, never a finger’s, and nothing once the pointer leaves', () => {
    mount(binding());
    const gesture = rings.gesture!;
    gesture.move(pointer(onCircle(45, 3), { buttons: 0 }));
    expect(rings.focus.focus()).toMatchObject({ ring: 'leftRight', dragging: false });
    rings.focus.leave();
    expect(rings.focus.focus()).toBeNull();
    gesture.move(pointer(onCircle(45, 3), { buttons: 0, pointerType: 'touch' }));
    expect(rings.focus.focus()).toBeNull();
  });

  it('offers no gesture without rings', () => {
    mount(null);
    expect(rings.gesture).toBeUndefined();
  });
});
