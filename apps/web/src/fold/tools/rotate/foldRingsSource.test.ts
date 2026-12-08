import type { CameraUniforms, Mat3 } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { IDENTITY, rotationAbout } from '../../canvas/placed/foldPlacedCamera';
import { foldRingsSource } from './foldRingsSource';
import { FOLD_TURN_NONE } from './foldTurnGimbal';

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
    const source = foldRingsSource();
    let told = 0;
    source.subscribe(() => {
      told += 1;
    });
    const first = cameraTurned(0.1);
    const second = cameraTurned(0.2);
    source.asked(first.rotation, ROOM_A, FOLD_TURN_NONE, 1);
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
    const source = foldRingsSource();
    source.painted(cameraTurned(0.3));
    expect(source.drawn()).toBeNull();
    const camera = cameraTurned(0.3);
    source.asked(camera.rotation, IDENTITY, FOLD_TURN_NONE, 1);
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

  it('matches a painted camera to the one asked for to 1e-12', () => {
    const source = foldRingsSource();
    const camera = cameraTurned(0.5);
    source.asked(camera.rotation, IDENTITY, FOLD_TURN_NONE, 1);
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
