import type { CameraUniforms, Mat3 } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { IDENTITY, rotationAbout } from '../roomCamera';
import { TURN_NONE } from './turnGimbal';
import { turnRingsSource } from './turnRingsSource';

const cameraTurned = (angle: number): CameraUniforms => ({
  center: [0, 0, 0],
  rotation: rotationAbout([0, 1, 0], angle),
  scale: 100,
  width: 800,
  height: 600,
  depthRange: 10,
  camDist: 4,
});

const ROOM_A: Mat3 = rotationAbout([1, 0, 0], 0.2);
const ROOM_B: Mat3 = rotationAbout([1, 0, 0], 0.4);

describe('the rings with each frame painted (section 5)', () => {
  it('draws a frame at the camera it was painted with, from what was asked with that camera', () => {
    const source = turnRingsSource();
    let told = 0;
    source.subscribe(() => {
      told += 1;
    });
    const first = cameraTurned(0.1);
    const second = cameraTurned(0.2);
    source.asked(first.rotation, ROOM_A, TURN_NONE, 1);
    source.asked(second.rotation, ROOM_B, { frontBack: 10, leftRight: 0, spin: 0 }, 2);
    // The worker is a frame behind: the first camera's frame comes in after the second was asked for.
    source.painted(first);
    expect(source.drawn()?.camera).toBe(first);
    expect(source.drawn()?.room).toBe(ROOM_A);
    expect(source.drawn()?.radius).toBe(1);
    source.painted(second);
    expect(source.drawn()?.room).toBe(ROOM_B);
    expect(source.drawn()?.turn.frontBack).toBe(10);
    expect(told).toBe(2);
    // A camera asked for before the one painted is never painted now.
    source.painted(first);
    expect(source.drawn()?.room).toBe(ROOM_B);
    expect(told).toBe(2);
  });

  it('draws no frame of a camera asked for before the rings were up, and nothing once cleared', () => {
    const source = turnRingsSource();
    source.painted(cameraTurned(0.3));
    expect(source.drawn()).toBeNull();
    const camera = cameraTurned(0.3);
    source.asked(camera.rotation, IDENTITY, TURN_NONE, 1);
    source.painted(camera);
    expect(source.drawn()).not.toBeNull();
    // The same camera painted again (a pan) draws again.
    source.painted({ ...camera, principal: [5, 0] });
    expect(source.drawn()?.camera.principal).toEqual([5, 0]);
    source.clear();
    expect(source.drawn()).toBeNull();
    source.painted(camera);
    expect(source.drawn()).toBeNull();
  });

  it('tells no one when a frame would draw the rings as they are: the camera they are at, from an equal ask', () => {
    const source = turnRingsSource();
    let told = 0;
    source.subscribe(() => {
      told += 1;
    });
    const first = cameraTurned(0.1);
    source.asked(first.rotation, ROOM_A, TURN_NONE, 1);
    source.painted(first);
    const shown = source.drawn();
    expect(told).toBe(1);
    // An orbit's move: the pane asks for the next camera and says the frame on screen was painted.
    const second = cameraTurned(0.2);
    source.asked(second.rotation, ROOM_B, TURN_NONE, 1);
    source.painted(first);
    // The worker paints the first camera again, as a copy (a frame comes in by message).
    source.painted({
      ...first,
      rotation: [...first.rotation] as unknown as Mat3,
      center: [...first.center] as [number, number, number],
    });
    expect(told).toBe(1);
    expect(source.drawn()).toBe(shown);
    // Its own frame comes in: drawn at it.
    source.painted(second);
    expect(told).toBe(2);
    expect(source.drawn()?.camera).toBe(second);
  });

  it('draws the frame on screen again when what was asked with its rotation changed, or any of its camera did', () => {
    const source = turnRingsSource();
    let told = 0;
    source.subscribe(() => {
      told += 1;
    });
    const camera = cameraTurned(0.3);
    source.asked(camera.rotation, ROOM_A, TURN_NONE, 1);
    source.painted(camera);
    // Asked again at the same rotation in another room (Set upright: the picture stays, the eye goes to the front).
    source.asked(camera.rotation, ROOM_B, TURN_NONE, 1);
    source.painted(camera);
    expect(source.drawn()?.room).toBe(ROOM_B);
    const turned = { frontBack: 0, leftRight: 5, spin: 0 };
    source.asked(camera.rotation, ROOM_B, turned, 1);
    source.painted(camera);
    expect(source.drawn()?.turn).toBe(turned);
    source.asked(camera.rotation, ROOM_B, turned, 2);
    source.painted(camera);
    expect(source.drawn()?.radius).toBe(2);
    expect(told).toBe(4);
    // An equal room, a new array: nothing to draw.
    source.asked(camera.rotation, [...ROOM_B] as unknown as Mat3, { ...turned }, 2);
    source.painted(camera);
    expect(told).toBe(4);
    // Any field of the camera: its zoom, its size, a lens shift (a pan).
    source.painted({ ...camera, scale: 120 });
    source.painted({ ...camera, scale: 120, width: 801 });
    source.painted({ ...camera, scale: 120, width: 801, principal: [0, 4] });
    expect(told).toBe(7);
    expect(source.drawn()?.camera.principal).toEqual([0, 4]);
  });

  it('sizes the rings by the frame painted when asked to, as a framing that follows its model moves between the two', () => {
    const source = turnRingsSource();
    let told = 0;
    source.subscribe(() => {
      told += 1;
    });
    const camera = cameraTurned(0.3);
    const radiusOf = ({ camDist }: CameraUniforms) => camDist / 2;
    source.asked(camera.rotation, ROOM_A, TURN_NONE, radiusOf);
    source.painted(camera);
    expect(source.drawn()?.radius).toBe(2);
    // The model folds, the framing with it: the same ask, a frame framed closer.
    source.painted({ ...camera, camDist: 3 });
    expect(source.drawn()?.radius).toBe(1.5);
    expect(told).toBe(2);
    source.painted({ ...camera, camDist: 3 });
    expect(told).toBe(2);
  });

  it('matches a painted camera to the one asked for to 1e-12', () => {
    const source = turnRingsSource();
    const camera = cameraTurned(0.5);
    source.asked(camera.rotation, IDENTITY, TURN_NONE, 1);
    const off = (by: number): CameraUniforms => ({
      ...camera,
      rotation: camera.rotation.map((value, k) =>
        k === 0 ? value + by : value
      ) as unknown as Mat3,
    });
    source.painted(off(1e-9));
    expect(source.drawn()).toBeNull();
    source.painted(off(1e-13));
    expect(source.drawn()).not.toBeNull();
  });
});
