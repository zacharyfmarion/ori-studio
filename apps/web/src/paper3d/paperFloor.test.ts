import { describe, expect, it } from 'vitest';
import { floorPlacement, paperFloorSource } from './paperFloor';
import { cameraAt } from './paperFloor.testSupport';
import type { OrbitAngles } from './roomCamera';

/**
 * The floor's source (`implementation-plans/fold-3d-hold-still.md`, L31): it
 * follows each frame painted, at the camera it was painted with. Its height,
 * placement and fade are pinned in Fold's frames, beside Fold's code
 * (`fold/canvas/placed/foldFloor.test.ts`).
 */

describe('the floor with each frame painted (L31)', () => {
  const at = (angles: OrbitAngles) => cameraAt(angles);
  const A = at({ yaw: 0.2, pitch: -0.8, roll: 0 });
  const B = at({ yaw: 0.5, pitch: -0.9, roll: 0 });

  it('follows each frame painted, at its camera, from what was asked with it: never ahead of the paper', () => {
    const source = paperFloorSource();
    let told = 0;
    source.subscribe(() => {
      told += 1;
    });
    source.asked(A.camera.rotation, A.room, -100);
    source.asked(B.camera.rotation, B.room, -50);
    expect(source.shown()).toBeNull();
    // The worker is a frame behind: the first camera's frame comes in after the second was asked for.
    source.painted(A.camera);
    expect(source.shown()).toEqual(floorPlacement(A.camera, A.room, -100));
    source.painted(B.camera);
    expect(source.shown()).toEqual(floorPlacement(B.camera, B.room, -50));
    expect(told).toBe(2);
    // A camera asked for before the one painted is never painted now; one never asked for draws nothing.
    source.painted(A.camera);
    source.painted(at({ yaw: 1, pitch: -1, roll: 0 }).camera);
    expect(source.shown()).toEqual(floorPlacement(B.camera, B.room, -50));
    expect(told).toBe(2);
    // The same camera painted again, moved by a pan: drawn at it.
    const panned = { ...B.camera, principal: [90, 40] as const };
    source.painted(panned);
    expect(source.shown()).toEqual(floorPlacement(panned, B.room, -50));
    expect(told).toBe(3);
  });

  it('tells two asks of one camera apart by the mesh and spread drawn: the earlier frame at the earlier height', () => {
    const source = paperFloorSource();
    const mesh = {};
    const other = {};
    // One camera, asked for at one spread, then at another (the paper reaches lower), then for the next step's mesh.
    source.asked(A.camera.rotation, A.room, -100, { mesh, amount: 1 });
    source.asked(A.camera.rotation, A.room, -140, { mesh, amount: 2 });
    source.asked(A.camera.rotation, A.room, -60, { mesh: other, amount: 2 });
    // The worker was a frame behind: the first spread's frame comes in after both were asked for.
    source.painted(A.camera, { mesh, amount: 1 });
    expect(source.shown()).toEqual(floorPlacement(A.camera, A.room, -100));
    source.painted(A.camera, { mesh, amount: 2 });
    expect(source.shown()).toEqual(floorPlacement(A.camera, A.room, -140));
    source.painted(A.camera, { mesh: other, amount: 2 });
    expect(source.shown()).toEqual(floorPlacement(A.camera, A.room, -60));
    // A frame of a scene never asked for at that camera moves nothing.
    source.painted(A.camera, { mesh, amount: 1 });
    expect(source.shown()).toEqual(floorPlacement(A.camera, A.room, -60));
    // A frame that says nothing of its scene takes the newest ask of its camera, as before.
    const unsaid = paperFloorSource();
    unsaid.asked(A.camera.rotation, A.room, -100, { mesh, amount: 1 });
    unsaid.asked(A.camera.rotation, A.room, -140, { mesh, amount: 2 });
    unsaid.painted(A.camera);
    expect(unsaid.shown()).toEqual(floorPlacement(A.camera, A.room, -140));
  });

  it('tells no one when a frame shows the floor where it is, and goes with the 3D picture', () => {
    const source = paperFloorSource();
    let told = 0;
    source.subscribe(() => {
      told += 1;
    });
    source.asked(A.camera.rotation, A.room, -100);
    source.painted(A.camera);
    source.painted({ ...A.camera });
    expect(told).toBe(1);
    // A picture on screen at once (the main-thread one, a flat picture turned): placed with it.
    source.placed(B.camera, B.room, -50);
    expect(source.shown()).toEqual(floorPlacement(B.camera, B.room, -50));
    source.placed(B.camera, B.room, -50);
    expect(told).toBe(2);
    source.clear();
    expect(source.shown()).toBeNull();
    expect(told).toBe(3);
    // Nothing asked before it is drawn after it.
    source.painted(A.camera);
    expect(source.shown()).toBeNull();
    source.clear();
    expect(told).toBe(3);
  });
});
