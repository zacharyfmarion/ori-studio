import { act, useLayoutEffect, type RefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cameraUniforms,
  projectViewPoint,
  toViewSpace,
  type CameraUniforms,
} from '@treemaker/origami-simulator';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { withRollAbsorbed, type SimulatorOrbitView } from '../../paper3d/orbit/simulatorOrbit';
import { floorHeight, floorPlacement, floorUp } from '../../paper3d/paperFloor';
import { dot, IDENTITY, roomRotation, type Vec3 } from '../../paper3d/roomCamera';
import { TURN_NONE } from '../../paper3d/turn/turnGimbal';
import { turnRingRadiusIn, turnRingsDrawn } from '../../paper3d/turn/turnRings';
import { FRAMING_EASE_MS } from '../../simulator/framingFollow';
import type { SimulatorViewportHandle } from '../../simulator/SimulatorViewport';
import { DEFAULT_SIMULATED_VIEW } from '../document/diagramDocument';
import { openPoseTurnOf } from './openPoseTurn';
import { poseTurnOrient } from './poseTurn';
import {
  simulatedFloorSource,
  useSimulatedPoseRoom,
  type FloorClock,
  type SimulatedPoseRoom,
} from './useSimulatedPoseRoom';

/**
 * The floor and the rings on a Simulated step's live view
 * (`implementation-plans/diagram-simulated-copy-view-and-turn-model.md`,
 * part B). The solver is this file's: each camera is asked as the view's
 * `pushCamera` asks it, and each frame says what the worker says of it, the
 * camera it was drawn with (`cameraUniforms`) and, on some, the paper as it
 * was measured. The floor is checked against `floorPlacement`, which
 * `paperFloor.test.ts` pins.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VIEW: SimulatorOrbitView = { ...DEFAULT_SIMULATED_VIEW };
const RADIUS = 1;

/** The camera a frame of `view` is drawn with, the framing about `center`. */
const drawn = (
  view: SimulatorOrbitView,
  center: [number, number, number] = [0, 0, 0],
  radius = RADIUS
): CameraUniforms => cameraUniforms(view, center, radius, 800, 600);

/** The way up of a model no turn moved. */
const UP: Vec3 = floorUp(IDENTITY);
const along = (by: number): Vec3 => [UP[0] * by, UP[1] * by, UP[2] * by];

/**
 * A paper whose lowest point, no turn moving it, is `lowest`; the rest of it
 * is a little above, off to one side. The tests' heights are ones a float32,
 * which a paper is, holds exactly.
 */
const paperDownTo = (lowest: number): Float32Array => {
  const low = along(lowest);
  const high = along(lowest + 0.5);
  return new Float32Array([...low, high[0] + 0.5, high[1] + 0.5, high[2] + 0.5, ...high]);
};

/** The floor of a frame of `view` with its height `at` in the paper's own axes. */
function floorAt(view: SimulatorOrbitView, camera: CameraUniforms, at: number) {
  const kept = withRollAbsorbed(view);
  const up = floorUp(kept.orient ?? IDENTITY);
  return floorPlacement(
    camera,
    roomRotation({ yaw: kept.yaw, pitch: kept.pitch, roll: 0 }),
    at - dot(up, camera.center)
  );
}

/** A screen whose frames come when a test says, and the time with them. */
function screen() {
  let at = 1000;
  let ids = 0;
  const waiting = new Map<number, () => void>();
  const clock: FloorClock = {
    now: () => at,
    next: (run) => {
      ids += 1;
      waiting.set(ids, run);
      return ids;
    },
    cancel: (id) => void waiting.delete(id),
  };
  return {
    clock,
    waiting,
    pass: (ms: number) => {
      at += ms;
    },
    /** The screen's next frame, 16 ms on: whatever asked for it runs. */
    tick: () => {
      at += 16;
      const runs = [...waiting.values()];
      waiting.clear();
      for (const run of runs) run();
    },
  };
}

describe('the floor under a simulated model', () => {
  function floored() {
    const time = screen();
    const floor = simulatedFloorSource(time.clock);
    const ask = (view: SimulatorOrbitView) => floor.ask(view, withRollAbsorbed(view));
    return { time, floor, ask };
  }

  it('is under the paper with the first frame, at the camera that frame was drawn with', () => {
    const { time, floor, ask } = floored();
    ask(VIEW);
    expect(floor.layer.shown()).toBeNull();
    const camera = drawn(VIEW, [0.1, -0.2, 0.3]);
    floor.painted({ camera, measured: paperDownTo(-0.75) });
    expect(floor.layer.shown()).not.toBeNull();
    expect(floor.layer.shown()).toEqual(floorAt(VIEW, camera, -0.75));
    // Where it belongs, with nothing to carry on.
    expect(time.waiting.size).toBe(0);
  });

  it('moves with the frame a camera paints, never when it is asked for, and by no camera it was not asked for with', () => {
    const { floor, ask } = floored();
    ask(VIEW);
    const first = drawn(VIEW);
    floor.painted({ camera: first, measured: paperDownTo(-0.75) });
    const turned = { ...VIEW, yaw: 2 };
    ask(turned);
    expect(floor.layer.shown()).toEqual(floorAt(VIEW, first, -0.75));
    // The worker is a frame behind.
    floor.painted({ camera: { ...first }, measured: null });
    expect(floor.layer.shown()).toEqual(floorAt(VIEW, first, -0.75));
    const second = drawn(turned);
    floor.painted({ camera: second, measured: null });
    expect(floor.layer.shown()).toEqual(floorAt(turned, second, -0.75));
    floor.painted({ camera: drawn({ ...VIEW, yaw: -2 }), measured: null });
    expect(floor.layer.shown()).toEqual(floorAt(turned, second, -0.75));
  });

  it('glides to each lowest point the paper is measured at, and gets there though the frames have stopped', () => {
    const { time, floor, ask } = floored();
    ask(VIEW);
    floor.painted({ camera: drawn(VIEW), measured: paperDownTo(-0.75) });
    // Folded on, measured lower: the floor sets off from where it is, the framing already moved.
    time.pass(16);
    const camera = drawn(VIEW, [0, 0.2, 0]);
    floor.painted({ camera, measured: paperDownTo(-1) });
    expect(floor.layer.shown()!.homography[5]).toBeCloseTo(
      floorAt(VIEW, camera, -0.75)!.homography[5],
      6
    );
    // Between measures it is on its way, at the pace the framing eases.
    time.pass(100);
    floor.painted({ camera, measured: null });
    const onItsWay = -1 + 0.25 * Math.exp(-100 / FRAMING_EASE_MS);
    expect(floor.layer.shown()!.homography[5]).toBeCloseTo(
      floorAt(VIEW, camera, onItsWay)!.homography[5],
      6
    );
    // The model rests: no more frames, and the floor finishes on the screen's own, exactly under the paper.
    let ticks = 0;
    while (time.waiting.size > 0 && ticks < 200) {
      time.tick();
      ticks += 1;
    }
    expect(floor.layer.shown()!.homography[5]).toBeCloseTo(
      floorAt(VIEW, camera, -1)!.homography[5],
      6
    );
    // Within about a second of the last measure: seven times the framing's pace, at most.
    expect(ticks * 16).toBeLessThan(7 * FRAMING_EASE_MS);
  });

  it('is under the model in its new pose in the very frame a turn shows it: a turn moves no paper', () => {
    const { time, floor, ask } = floored();
    ask(VIEW);
    const paper = paperDownTo(-0.75);
    floor.painted({ camera: drawn(VIEW), measured: paper });
    const orient = poseTurnOrient({ frontBack: 90, leftRight: 0, spin: 0 }, undefined)!;
    const turned: SimulatorOrbitView = { ...VIEW, orient };
    ask(turned);
    const camera = drawn(turned);
    floor.painted({ camera, measured: null });
    const lowest = floorHeight({ positions: paper, center: [0, 0, 0] }, floorUp(orient))!;
    expect(lowest).not.toBeCloseTo(-0.75, 2);
    expect(floor.layer.shown()).toEqual(floorAt(turned, camera, lowest));
    expect(time.waiting.size).toBe(0);
  });

  it('stays level under a Shift-drag’s roll, which turns the model on it', () => {
    const { floor, ask } = floored();
    const paper = paperDownTo(-0.75);
    const rolled: SimulatorOrbitView = { ...VIEW, roll: 0.6 };
    ask(rolled);
    const camera = drawn(rolled);
    floor.painted({ camera, measured: paper });
    const up = floorUp(withRollAbsorbed(rolled).orient!);
    const lowest = floorHeight({ positions: paper, center: [0, 0, 0] }, up)!;
    expect(floor.layer.shown()).toEqual(floorAt(rolled, camera, lowest));
  });

  it('goes with the view, and is there at once when it is back, wherever the paper is by then', () => {
    const { time, floor, ask } = floored();
    ask(VIEW);
    floor.painted({ camera: drawn(VIEW), measured: paperDownTo(-0.75) });
    time.pass(16);
    floor.painted({ camera: drawn(VIEW), measured: paperDownTo(-1) });
    expect(time.waiting.size).toBe(1);
    floor.hide();
    expect(floor.layer.shown()).toBeNull();
    expect(time.waiting.size).toBe(0);
    const camera = drawn(VIEW);
    floor.painted({ camera, measured: paperDownTo(-0.25) });
    expect(floor.layer.shown()).toEqual(floorAt(VIEW, camera, -0.25));
    expect(time.waiting.size).toBe(0);
  });

  it('has nothing to go by in a frame that names no camera, or before the paper is measured', () => {
    const { floor, ask } = floored();
    ask(VIEW);
    floor.painted({ camera: null, measured: paperDownTo(-0.75) });
    expect(floor.layer.shown()).toBeNull();
    const another = floored();
    another.ask(VIEW);
    another.floor.painted({ camera: drawn(VIEW), measured: null });
    expect(another.floor.layer.shown()).toBeNull();
  });
});

describe('Turn Model on a simulated model', () => {
  /** One triangle about the origin, square to the default view's eye, so it covers the middle of the frame. */
  const TRIANGLES = {
    indices: new Uint32Array([0, 1, 2]),
    faceGroups: new Int32Array([0]),
    vertexCount: 3,
  };
  const COVERING = (() => {
    const { rotation } = drawn(VIEW);
    const right = rotation.slice(0, 3);
    const up = rotation.slice(3, 6);
    const point = (x: number, y: number) => right.map((value, k) => value * x + up[k]! * y);
    return new Float32Array([...point(-0.4, -0.4), ...point(0.4, -0.4), ...point(0, 0.5)]);
  })();
  const STORED: FoldedFigureCamera = { ...DEFAULT_SIMULATED_VIEW };

  let host: HTMLDivElement;
  let root: Root;
  let room: SimulatedPoseRoom;
  /** Every camera the viewport was told to show. */
  const setView = vi.fn<(view: SimulatorOrbitView) => void>();
  const viewportRef = {
    current: { setView } as unknown as SimulatorViewportHandle,
  } satisfies RefObject<SimulatorViewportHandle>;

  type Props = Omit<Parameters<typeof useSimulatedPoseRoom>[0], 'viewportRef'>;
  const PROPS: Props = {
    stepId: 'step-s',
    turnModel: true,
    live: true,
    triangles: TRIANGLES,
    stored: STORED,
  };

  function Probe(props: Props) {
    const value = useSimulatedPoseRoom({ ...props, viewportRef });
    useLayoutEffect(() => {
      room = value;
    });
    return null;
  }
  const show = (props: Partial<Props> = {}) =>
    act(() => root.render(<Probe {...PROPS} {...props} />));
  /** The view asks for a camera and its frame comes in, the paper measured with it when given. */
  const paint = (view: SimulatorOrbitView, measured: Float32Array | null = null) => {
    const camera = drawn(view);
    act(() => {
      room.ask(view);
      room.painted({ camera, measured });
    });
    return camera;
  };
  const rings = () => room.turn.source.binding.drawn();

  beforeEach(() => {
    setView.mockReset();
    // The viewport shows it and pushes its camera, whose frame comes in.
    setView.mockImplementation((view) => void paint(view));
    host = document.createElement('div');
    root = createRoot(host);
  });
  afterEach(() => act(() => root.unmount()));

  it('stands the rings round the framing of each frame, in step with it', () => {
    show();
    const camera = paint(VIEW, COVERING);
    expect(room.turn.up).toBe(true);
    const level = roomRotation({ yaw: VIEW.yaw, pitch: VIEW.pitch, roll: 0 });
    expect(rings()).toEqual(turnRingsDrawn(camera, level, turnRingRadiusIn(camera), TURN_NONE));
    // The model folds and the framing closes in on it: the rings with it, no camera asked anew.
    const closer = drawn(VIEW, [0, 0.1, 0], 0.6);
    act(() => room.painted({ camera: closer, measured: null }));
    expect(rings()!.camera).toBe(closer);
    expect(rings()!.radius).toBeCloseTo(0.6 * 1.12, 12);
  });

  it('comes up on a model at rest, which sends no more frames, and waits for one with no model yet', () => {
    show({ turnModel: false });
    const camera = paint(VIEW, COVERING);
    expect(room.turn.up).toBe(false);
    expect(room.turn.gesture).toBeUndefined();
    expect(rings()).toBeNull();
    // Its floor is known already: the rings and it come on together.
    expect(room.floor.shown()).not.toBeNull();
    show();
    expect(room.turn.up).toBe(true);
    expect(room.turn.gesture).toBeDefined();
    expect(rings()!.camera).toBe(camera);
    show({ triangles: null });
    expect(room.turn.up).toBe(false);
    expect(rings()).toBeNull();
  });

  it('turns the model by the view’s camera, its yaw, pitch and zoom kept, and says what turned it', () => {
    show();
    paint(VIEW, COVERING);
    expect(openPoseTurnOf('step-s')?.turn).toEqual(TURN_NONE);
    act(() => openPoseTurnOf('step-s')!.setRing('spin', 30));
    const turn = { frontBack: 0, leftRight: 0, spin: 30 };
    expect(setView).toHaveBeenCalledOnce();
    const [view] = setView.mock.calls[0]!;
    expect(view).toMatchObject({ yaw: VIEW.yaw, pitch: VIEW.pitch, zoom: VIEW.zoom });
    expect(view.orient).toEqual(poseTurnOrient(turn, undefined));
    expect(room.turn.source.turned()).toBe('fields');
    expect(openPoseTurnOf('step-s')?.turn).toEqual(turn);
    // Saved, as leaving Pose saves it: the step's own camera, nothing turned since.
    show({ stored: { ...STORED, orient: view.orient! } });
    expect(room.turn.source.turned()).toBeUndefined();
    expect(openPoseTurnOf('step-s')?.turn).toEqual(turn);
  });

  it('asks the last paper measured whether it covers a far half, and never one of another model', () => {
    show();
    const camera = paint(VIEW, COVERING);
    const covered = (at: readonly [number, number, number]) =>
      room.turn.source.binding.covered(
        rings()!,
        projectViewPoint(toViewSpace(...at, camera), camera)
      );
    const off = [COVERING[0]! * 2, COVERING[1]! * 2, COVERING[2]! * 2] as const;
    expect(covered([0, 0, 0])).toBe(true);
    expect(covered(off)).toBe(false);
    // Another pattern loads, the paper still the last one's: nothing to go by until its own first frame.
    const larger = {
      indices: new Uint32Array([0, 1, 2, 1, 3, 2]),
      faceGroups: new Int32Array([0, 1]),
      vertexCount: 4,
    };
    show({ triangles: larger });
    expect(covered([0, 0, 0])).toBe(false);
    act(() => room.painted({ camera, measured: new Float32Array([...COVERING, 5, 5, 5]) }));
    expect(covered([0, 0, 0])).toBe(true);
  });

  it('takes the rings and the floor down with the view', () => {
    show();
    paint(VIEW, COVERING);
    expect(room.floor.shown()).not.toBeNull();
    show({ live: false });
    expect(room.floor.shown()).toBeNull();
    expect(rings()).toBeNull();
    // Back up: with the next frame, asked for again as the viewport comes back.
    show();
    paint(VIEW, COVERING);
    expect(room.floor.shown()).not.toBeNull();
    expect(rings()).not.toBeNull();
  });
});
