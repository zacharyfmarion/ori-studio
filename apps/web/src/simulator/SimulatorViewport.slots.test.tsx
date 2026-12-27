import { act, createRef, type PointerEvent as ReactPointerEvent } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  DEFAULT_SIMULATOR_VIEW,
  SimulatorViewport,
  type SimulatorViewportHandle,
  type SimulatorViewportProps,
  type SimulatorViewportToolInput,
} from './SimulatorViewport';
import { DEFAULT_SIMULATOR_SETTINGS } from '../lib/simulatorSettings';
import { DEFAULT_PAPER_STYLE } from '../lib/paper/paperStyle';
import type { PointerGesture } from '../lib/pointerGesture';
import { folded3dWindowRenderSettings, folded3dWindowView } from '../paper3d/folded3dWindow';
import {
  SIMULATOR_ORBIT_SENSITIVITY,
  type SimulatorOrbitView,
} from '../paper3d/orbit/simulatorOrbit';

/**
 * The viewport's two optional slots (`implementation-plans/pose-floor-rotation.md`,
 * section 7): a pointer gesture its host lends it, asked before the tool and the
 * orbit, whose presses hold the camera's drag; and layers over the paper, under
 * the view cube. With neither, each of the surfaces that draw it runs as it
 * always has.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type PushCamera = (view: SimulatorOrbitView, width: number, height: number) => void;
/** What a test gives the viewport: the rest have stand-ins, and the camera always goes to `pushCamera`. */
type ViewportProps = Pick<SimulatorViewportProps, 'canvasKey' | 'interactive' | 'gpuActive'> &
  Partial<
    Omit<SimulatorViewportProps, 'ref' | 'pushCamera' | 'canvasKey' | 'interactive' | 'gpuActive'>
  >;

const S = SIMULATOR_ORBIT_SENSITIVITY;
const FOLDED = folded3dWindowView(null);
const FOLDED_SETTINGS = folded3dWindowRenderSettings({
  style: DEFAULT_PAPER_STYLE,
  displayStyle: 'Paper5',
  devicePixelRatio: 1,
});
const VIEW_CUBE = '[role="group"][aria-label="View cube"]';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let pushCamera: Mock<PushCamera>;
let onOrbitGesture: Mock<(active: boolean) => void>;
let onToolGesture: Mock<SimulatorViewportToolInput['onGesture']>;
const handle = createRef<SimulatorViewportHandle>();

function render(props: ViewportProps) {
  act(() => {
    root?.render(
      <SimulatorViewport
        ref={handle}
        onCanvasChange={() => {}}
        viewSettings={DEFAULT_SIMULATOR_SETTINGS}
        paperStyle={DEFAULT_PAPER_STYLE}
        pushRenderSettings={() => {}}
        ariaLabel="viewport"
        {...props}
        pushCamera={pushCamera}
      />
    );
  });
  // Mounting pushes the opening camera; the tests are about what input adds to it.
  pushCamera.mockClear();
}

function canvas(): HTMLCanvasElement {
  const element = host?.querySelector('canvas');
  if (!element) throw new Error('no canvas');
  return element;
}

function send(type: string, x: number, init: Partial<PointerEventInit> = {}): PointerEvent {
  const event = new PointerEvent(type, {
    pointerId: 1,
    clientX: x,
    clientY: 100,
    button: 0,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    canvas().dispatchEvent(event);
  });
  return event;
}

/** A primary drag from `from` to `to`, released there. */
function drag(from: number, to: number, init: Partial<PointerEventInit> = {}) {
  send('pointerdown', from, init);
  send('pointermove', to, init);
  send('pointerup', to, init);
}

function doubleClick() {
  act(() => {
    canvas().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  });
}

/** The camera the viewport pushed last. */
function lastView(): SimulatorOrbitView {
  const view = pushCamera.mock.calls.at(-1)?.[0];
  if (!view) throw new Error('no camera pushed');
  return view;
}

const said = () => onOrbitGesture.mock.calls.map(([active]) => active);

/** What the viewport renders, in order: the canvas, the marquee, the cube, or whatever else is there. */
function layers(): string[] {
  return Array.from(host?.children ?? []).map((element) => {
    if (element instanceof HTMLCanvasElement) return 'canvas';
    if (element.matches(VIEW_CUBE)) return 'cube';
    if (element.matches('div[hidden][aria-hidden="true"]') && element.childElementCount === 0)
      return 'marquee';
    return element.outerHTML;
  });
}

/**
 * A gesture shaped like Fold's rings (`useFoldRotateRings`): it takes a primary
 * press left of x = 50, where the rings are, and follows that one pointer until
 * it lets go; everything else it leaves. `drop` is Escape or a second finger:
 * the drag is gone while its pointer is still down, and its release is no
 * longer the gesture's to take.
 */
function ringsLike() {
  let held: number | null = null;
  const gesture = {
    down: vi.fn((event: ReactPointerEvent) => {
      if (held !== null || event.button !== 0 || event.clientX >= 50) return false;
      held = event.pointerId;
      return true;
    }),
    move: vi.fn((event: ReactPointerEvent) => held === event.pointerId),
    end: vi.fn((event: ReactPointerEvent) => {
      if (held !== event.pointerId) return false;
      held = null;
      return true;
    }),
    drop: () => {
      held = null;
    },
  } satisfies PointerGesture & { drop: () => void };
  return gesture;
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  pushCamera = vi.fn<PushCamera>();
  onOrbitGesture = vi.fn<(active: boolean) => void>();
  onToolGesture = vi.fn();
  // jsdom implements no pointer capture.
  const element = HTMLElement.prototype as unknown as Record<string, unknown>;
  element.setPointerCapture = () => {};
  element.releasePointerCapture = () => {};
  element.hasPointerCapture = () => false;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  const element = HTMLElement.prototype as unknown as Record<string, unknown>;
  delete element.setPointerCapture;
  delete element.releasePointerCapture;
  delete element.hasPointerCapture;
});

/**
 * Each surface that draws the viewport, with the props it passes it (and
 * neither slot): what a drag does there — orbit, the tool's, or nothing on a
 * surface that takes no presses — and what it renders around its canvas.
 */
const SITES: readonly {
  site: string;
  props: () => ViewportProps;
  drag: 'orbits' | 'tool' | 'nothing';
}[] = [
  {
    site: 'Pose’s 3D view (DiagramPose3dView)',
    props: () => ({
      canvasKey: 'diagram-pose-3d',
      interactive: true,
      gpuActive: true,
      bitmapPresent: true,
      transparentBackground: true,
      creaseWidthReferenceEdge: 1024,
      creaseWidthShrinkExponent: 1,
      creaseWidthGrows: true,
      renderSettings: FOLDED_SETTINGS,
      viewCube: true,
      initialView: FOLDED,
      onOrbitGesture,
      perfSurface: 'diagram-pose',
    }),
    drag: 'orbits',
  },
  {
    site: 'Pose’s Simulated view (DiagramPoseSimulatedView)',
    props: () => ({
      canvasKey: 'diagram-pose-simulated',
      interactive: true,
      gpuActive: true,
      bitmapPresent: true,
      transparentBackground: true,
      creaseWidthReferenceEdge: 1024,
      creaseWidthShrinkExponent: 1,
      creaseWidthGrows: true,
      viewCube: true,
      initialView: DEFAULT_SIMULATOR_VIEW,
      perfSurface: 'diagram-pose-simulated',
    }),
    drag: 'orbits',
  },
  {
    site: 'Pose’s connected Spread view in perspective (DiagramSpreadView)',
    props: () => ({
      canvasKey: 'connected-spread',
      interactive: true,
      gpuActive: true,
      bitmapPresent: true,
      transparentBackground: true,
      viewCube: true,
      initialView: FOLDED,
      renderSettings: FOLDED_SETTINGS,
      perfSurface: 'diagram-pose',
    }),
    drag: 'orbits',
  },
  {
    site: 'Pose’s connected Spread view laid flat (DiagramSpreadView), whose drag is the stage’s reveal',
    props: () => ({
      canvasKey: 'connected-spread',
      interactive: false,
      gpuActive: true,
      bitmapPresent: true,
      transparentBackground: true,
      viewCube: false,
      initialView: FOLDED,
      renderSettings: FOLDED_SETTINGS,
      perfSurface: 'diagram-pose',
    }),
    drag: 'nothing',
  },
  {
    site: 'Simulate’s pane with a tool in hand (SimulatorPanel)',
    props: () => ({
      canvasKey: 'gl:0',
      interactive: true,
      gpuActive: true,
      viewCube: true,
      toolInput: {
        mode: 'pick-faces',
        cursor: 'crosshair',
        enabled: true,
        onGesture: onToolGesture,
      },
      perfSurface: 'simulate-panel',
      className: 'simulator-canvas',
    }),
    drag: 'tool',
  },
  {
    site: 'Simulate’s pane under Orbit (SimulatorPanel)',
    props: () => ({
      canvasKey: 'gl:0',
      interactive: true,
      gpuActive: false,
      viewCube: false,
      toolInput: { mode: 'orbit', cursor: 'grab', enabled: true, onGesture: onToolGesture },
      perfSurface: 'simulate-panel',
      className: 'simulator-canvas',
    }),
    drag: 'orbits',
  },
  {
    site: 'Edit’s 3D window (Folded3dWindowLayer), which the crease pattern turns',
    props: () => ({
      canvasKey: 'folded-3d',
      interactive: false,
      gpuActive: true,
      bitmapPresent: true,
      minDeviceSize: 96,
      transparentBackground: true,
      creaseWidthReferenceEdge: 360,
      creaseWidthShrinkExponent: 1,
      renderSettings: FOLDED_SETTINGS,
      initialView: FOLDED,
    }),
    drag: 'nothing',
  },
  {
    site: 'The inline simulation (InlineSimulationLayer)',
    props: () => ({
      canvasKey: 'bitmap',
      interactive: true,
      claimsWheel: () => true,
      gpuActive: true,
      bitmapPresent: true,
      minDeviceSize: 64,
      transparentBackground: true,
      creaseWidthReferenceEdge: 360,
      creaseWidthShrinkExponent: 1,
      perfSurface: 'inline-window',
    }),
    drag: 'orbits',
  },
  {
    site: 'The OBJ preview’s spread (ObjSpreadPreview)',
    props: () => ({
      canvasKey: 'obj-spread',
      interactive: true,
      gpuActive: true,
      bitmapPresent: true,
      transparentBackground: true,
      viewCube: true,
      initialView: FOLDED,
      renderSettings: FOLDED_SETTINGS,
      perfSurface: 'paper-export-obj',
    }),
    drag: 'orbits',
  },
  {
    site: 'The OBJ preview’s 3D view (ObjSpreadPreview)',
    props: () => ({
      canvasKey: 'obj-spread-3d',
      interactive: true,
      gpuActive: true,
      bitmapPresent: true,
      transparentBackground: true,
      viewCube: true,
      initialView: folded3dWindowView({ yaw: 0.3, pitch: -0.4, zoom: 1.2 }),
      renderSettings: FOLDED_SETTINGS,
      perfSurface: 'paper-export-obj-3d',
    }),
    drag: 'orbits',
  },
];

describe('SimulatorViewport with neither slot, on each surface that draws it', () => {
  it.each(SITES)('$site: renders and turns as it always has', ({ props, drag: does }) => {
    const shape = props();
    render(shape);
    expect(layers()).toEqual([
      'canvas',
      ...(shape.toolInput ? ['marquee'] : []),
      ...(shape.viewCube ? ['cube'] : []),
    ]);

    drag(120, 180);
    const opening = shape.initialView ?? DEFAULT_SIMULATOR_VIEW;
    if (does === 'orbits') {
      // Dragging right lowers the yaw by the shared sensitivity, as ever.
      expect(lastView().yaw).toBeCloseTo(opening.yaw - 60 * S, 12);
      if (shape.onOrbitGesture) expect(said()).toEqual([true, false]);
      // A double click under Orbit puts the view back.
      doubleClick();
      expect(lastView()).toMatchObject({ yaw: opening.yaw, pitch: opening.pitch });
    } else if (does === 'tool') {
      expect(pushCamera).not.toHaveBeenCalled();
      expect(onToolGesture).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'box' }),
        expect.anything()
      );
      // Two clicks the tool has answered, not a reset.
      doubleClick();
      expect(pushCamera).not.toHaveBeenCalled();
    } else {
      expect(pushCamera).not.toHaveBeenCalled();
    }
  });
});

describe('SimulatorViewport gesture', () => {
  it('asks the gesture first on a press, a move and a release, and an event it takes goes no further', () => {
    const gesture = ringsLike();
    render({ canvasKey: 'gl', interactive: true, gpuActive: true, gesture, onOrbitGesture });

    drag(20, 80);
    expect(gesture.down).toHaveBeenCalledOnce();
    expect(gesture.move).toHaveBeenCalledOnce();
    expect(gesture.end).toHaveBeenCalledOnce();
    expect(gesture.move.mock.calls[0]?.[0].clientX).toBe(80);
    // The orbit never had it: the camera did not move.
    expect(pushCamera).not.toHaveBeenCalled();

    // A press it leaves orbits, as without it; its move and release were still asked first.
    drag(120, 180);
    expect(gesture.down).toHaveBeenCalledTimes(2);
    expect(gesture.move).toHaveBeenCalledTimes(2);
    expect(gesture.end).toHaveBeenCalledTimes(2);
    expect(lastView().yaw).toBeCloseTo(DEFAULT_SIMULATOR_VIEW.yaw - 60 * S, 12);
  });

  it('is asked before the tool in hand, which gets only the presses it leaves', () => {
    const gesture = ringsLike();
    render({
      canvasKey: 'gl',
      interactive: true,
      gpuActive: true,
      gesture,
      toolInput: {
        mode: 'pick-faces',
        cursor: 'crosshair',
        enabled: true,
        onGesture: onToolGesture,
      },
    });

    drag(20, 40);
    expect(onToolGesture).not.toHaveBeenCalled();
    drag(120, 180);
    expect(onToolGesture).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'box' }),
      expect.anything()
    );
  });

  it('holds the camera’s drag from a press it takes until that pointer lets go, however it lets go', () => {
    const gesture = ringsLike();
    render({ canvasKey: 'gl', interactive: true, gpuActive: true, gesture, onOrbitGesture });

    // Released: let go. The capture lost after the release says nothing more.
    send('pointerdown', 20);
    expect(said()).toEqual([true]);
    send('pointermove', 30);
    expect(said()).toEqual([true]);
    send('pointerup', 30);
    expect(said()).toEqual([true, false]);
    send('lostpointercapture', 30);
    expect(said()).toEqual([true, false]);

    // Cancelled by the browser: let go.
    send('pointerdown', 20);
    send('pointercancel', 20);
    expect(said()).toEqual([true, false, true, false]);

    // Its capture lost with no release to come: the gesture is told, as the orbit is, and lets go.
    send('pointerdown', 20, { pointerId: 2 });
    send('lostpointercapture', 20, { pointerId: 9 });
    expect(said()).toEqual([true, false, true, false, true]);
    send('lostpointercapture', 20, { pointerId: 2 });
    expect(said()).toEqual([true, false, true, false, true, false]);
    expect(gesture.end.mock.calls.at(-1)?.[0].type).toBe('lostpointercapture');

    // Dropped early (Escape, a second finger): the release is no longer the gesture's, and still lets go,
    // with nothing handed to the orbit, which never had the press.
    send('pointerdown', 20);
    gesture.drop();
    send('pointermove', 90);
    send('pointerup', 90);
    expect(said()).toEqual([true, false, true, false, true, false, true, false]);
    expect(pushCamera).not.toHaveBeenCalled();
  });

  it('holds through an orbit by another pointer, and lets go once both are up', () => {
    const gesture = ringsLike();
    render({ canvasKey: 'gl', interactive: true, gpuActive: true, gesture, onOrbitGesture });

    send('pointerdown', 20, { pointerId: 1, pointerType: 'touch' });
    send('pointerdown', 120, { pointerId: 2, pointerType: 'touch' });
    send('pointermove', 180, { pointerId: 2, pointerType: 'touch' });
    send('pointerup', 180, { pointerId: 2, pointerType: 'touch' });
    expect(lastView().yaw).toBeCloseTo(DEFAULT_SIMULATOR_VIEW.yaw - 60 * S, 12);
    expect(said()).toEqual([true]);
    send('pointerup', 20, { pointerId: 1, pointerType: 'touch' });
    expect(said()).toEqual([true, false]);
  });

  it('lets go when the gesture is taken away under a press it holds, at that press’s release', () => {
    const gesture = ringsLike();
    const shape = { canvasKey: 'gl', interactive: true, gpuActive: true, onOrbitGesture } as const;
    render({ ...shape, gesture });
    send('pointerdown', 20);
    expect(said()).toEqual([true]);
    render(shape);
    send('pointerup', 20);
    expect(said()).toEqual([true, false]);
    expect(pushCamera).not.toHaveBeenCalled();
  });

  it('lets go when the viewport goes away under a press it holds', () => {
    render({
      canvasKey: 'gl',
      interactive: true,
      gpuActive: true,
      gesture: ringsLike(),
      onOrbitGesture,
    });
    send('pointerdown', 20);
    act(() => root?.unmount());
    root = null;
    expect(said()).toEqual([true, false]);
  });

  it('does not put the view back on a double click whose presses it took', () => {
    render({ canvasKey: 'gl', interactive: true, gpuActive: true, gesture: ringsLike() });
    act(() => handle.current?.zoomBy(2));
    const zoomed = lastView().zoom;
    expect(zoomed).not.toBe(DEFAULT_SIMULATOR_VIEW.zoom);

    // Both presses the gesture's.
    drag(20, 20);
    drag(20, 20);
    doubleClick();
    expect(lastView().zoom).toBe(zoomed);
    // One of them: still the gesture's.
    drag(20, 20);
    drag(120, 120);
    doubleClick();
    expect(lastView().zoom).toBe(zoomed);
    // Neither: the orbit's, which puts the view back.
    drag(120, 120);
    drag(120, 120);
    doubleClick();
    expect(lastView().zoom).toBe(DEFAULT_SIMULATOR_VIEW.zoom);
  });

  it('is not asked while the viewport takes no presses', () => {
    const gesture = ringsLike();
    render({ canvasKey: 'gl', interactive: false, gpuActive: true, gesture, onOrbitGesture });
    send('pointerdown', 20);
    expect(gesture.down).not.toHaveBeenCalled();
    expect(said()).toEqual([]);
  });
});

describe('SimulatorViewport gesture on a surface with tools (Pose’s Simulated view)', () => {
  const surface = { canvasKey: 'gl', interactive: true, gpuActive: true } as const;
  const tool = (mode: SimulatorViewportToolInput['mode']): SimulatorViewportToolInput => ({
    mode,
    cursor: mode === 'orbit' ? 'grab' : 'crosshair',
    enabled: true,
    onGesture: onToolGesture,
  });
  const finger = (pointerId: number) => ({ pointerId, pointerType: 'touch' });

  it('makes a pinch of a second finger while the gesture has the first: the gesture is told, the tool gets nothing', () => {
    const gesture = ringsLike();
    render({ ...surface, gesture, toolInput: tool('pick-faces'), onOrbitGesture });
    send('pointerdown', 20, finger(1));
    send('pointermove', 40, finger(1));
    expect(gesture.move).toHaveBeenCalledOnce();
    send('pointerdown', 140, finger(2));
    expect(gesture.down.mock.calls.map(([event]) => event.pointerId)).toEqual([1, 2]);
    // It puts back what it had in hand, as Fold's rings do, and hears no more of either finger.
    gesture.drop();
    send('pointermove', 240, finger(2));
    expect(lastView().zoom).toBeGreaterThan(DEFAULT_SIMULATOR_VIEW.zoom);
    expect(lastView()).toMatchObject({
      yaw: DEFAULT_SIMULATOR_VIEW.yaw,
      pitch: DEFAULT_SIMULATOR_VIEW.pitch,
    });
    expect(gesture.move).toHaveBeenCalledOnce();
    // A third finger joins the pinch: not the gesture's either, wherever it lands.
    send('pointerdown', 10, finger(3));
    expect(gesture.down).toHaveBeenCalledTimes(2);

    // The press it took holds the camera's drag until its own finger lifts, as on any surface.
    send('pointerup', 240, finger(2));
    send('pointerup', 10, finger(3));
    expect(said()).toEqual([true]);
    send('pointerup', 40, finger(1));
    expect(said()).toEqual([true, false]);
    expect(onToolGesture).not.toHaveBeenCalled();

    // All up: one finger is a press again, the gesture's on its rings and the tool's off them.
    drag(20, 40, finger(4));
    expect(gesture.down).toHaveBeenCalledTimes(3);
    expect(onToolGesture).not.toHaveBeenCalled();
    drag(120, 180, finger(5));
    expect(onToolGesture).toHaveBeenCalledOnce();
  });

  it.each(['pick-faces', 'orbit'] as const)(
    'makes a pinch of a second finger where the gesture would take it, while a press under %s has the first',
    (mode) => {
      const gesture = ringsLike();
      render({ ...surface, gesture, toolInput: tool(mode) });
      send('pointerdown', 140, finger(1));
      send('pointermove', 150, finger(1));
      pushCamera.mockClear();
      send('pointerdown', 40, finger(2));
      // Offered the first press only, which it left: it had nothing in hand to put back.
      expect(gesture.down).toHaveBeenCalledOnce();
      const { yaw } = pushCamera.mock.calls.at(-1)?.[0] ?? { yaw: null };
      send('pointermove', 10, finger(2));
      expect(lastView().zoom).toBeGreaterThan(DEFAULT_SIMULATOR_VIEW.zoom);
      if (yaw !== null) expect(lastView().yaw).toBe(yaw);
      send('pointerup', 10, finger(2));
      send('pointerup', 150, finger(1));
      expect(onToolGesture).not.toHaveBeenCalled();
    }
  );

  it('counts off a finger the gesture held whose capture is lost, so the next one is a press of its own', () => {
    const gesture = ringsLike();
    render({ ...surface, gesture, toolInput: tool('pick-faces') });
    send('pointerdown', 20, finger(1));
    send('lostpointercapture', 20, finger(1));
    drag(120, 180, finger(2));
    expect(onToolGesture).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'box' }),
      expect.anything()
    );
  });

  it('shows the gesture’s hand over what it would take and on what it holds, and the tool’s cursor elsewhere', () => {
    let hand: 'grab' | 'grabbing' | null = null;
    const gesture = { ...ringsLike(), cursor: () => hand };
    render({ ...surface, gesture, toolInput: tool('pick-faces') });
    expect(canvas().style.cursor).toBe('crosshair');
    hand = 'grab';
    send('pointermove', 30);
    expect(canvas().style.cursor).toBe('grab');
    hand = 'grabbing';
    send('pointerdown', 20);
    expect(canvas().style.cursor).toBe('grabbing');
    hand = null;
    send('pointerup', 20);
    expect(canvas().style.cursor).toBe('crosshair');

    // With no tools the canvas keeps its stylesheet's cursor, as the 3D view's does.
    render({ ...surface, gesture });
    hand = 'grab';
    send('pointermove', 30);
    expect(canvas().style.cursor).toBe('');
  });
});

describe('SimulatorViewport overlay', () => {
  it('lays the overlay over the paper and the marquee, and under the view cube', () => {
    render({
      canvasKey: 'gl',
      interactive: true,
      gpuActive: true,
      viewCube: true,
      toolInput: {
        mode: 'pick-faces',
        cursor: 'crosshair',
        enabled: true,
        onGesture: onToolGesture,
      },
      overlay: <div data-near-rings="" />,
    });
    expect(layers()).toEqual(['canvas', 'marquee', '<div data-near-rings=""></div>', 'cube']);
  });

  it('lays it straight over the canvas on a surface with no tools and no cube, adding no box around it', () => {
    render({
      canvasKey: 'gl',
      interactive: true,
      gpuActive: true,
      overlay: (
        <>
          <div data-near-rings="" />
          <div data-pill="" />
        </>
      ),
    });
    expect(layers()).toEqual([
      'canvas',
      '<div data-near-rings=""></div>',
      '<div data-pill=""></div>',
    ]);
  });
});

describe('SimulatorViewport view cube corner', () => {
  it('places the cube in the host’s box for it, last, as it places the cube without one', () => {
    render({
      canvasKey: 'gl',
      interactive: true,
      gpuActive: true,
      viewCube: true,
      overlay: <div data-near-rings="" />,
      viewCubeCorner: (cube) => <div data-corner="">{cube}</div>,
    });
    const corner = host!.lastElementChild!;
    expect(corner.matches('[data-corner]')).toBe(true);
    expect(corner.firstElementChild?.matches(VIEW_CUBE)).toBe(true);
    expect(layers().slice(0, 2)).toEqual(['canvas', '<div data-near-rings=""></div>']);
  });

  it('places nothing without a cube', () => {
    render({
      canvasKey: 'gl',
      interactive: true,
      gpuActive: true,
      viewCubeCorner: (cube) => <div data-corner="">{cube}</div>,
    });
    expect(layers()).toEqual(['canvas']);
  });
});
