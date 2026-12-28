/**
 * The cameras the floor is placed in by its tests: the core's own, about a
 * mesh of radius {@link RADIUS}. Shared by the floor's tests
 * (`paperFloor.test.ts`) and the ones that place it in Fold's frames
 * (`fold/canvas/placed/foldFloor.test.ts`), which this core's tests may not
 * import (`implementation-plans/pose-floor-rotation.md`, L17).
 */
import { cameraUniforms, type Mat3 } from '@treemaker/origami-simulator';
import { IDENTITY, roomRotation, type OrbitAngles } from './roomCamera';

/** The eye's distance in frame radii, as `cameraUniforms` stands it back. */
export const DISTANCE_FACTOR = 3.2;
export const RADIUS = 260;
export const CAM_DIST = RADIUS * DISTANCE_FACTOR;

/** A camera as the core builds one (`cameraUniforms`), and the room its orbit turns (`roomRotation`). */
export function cameraAt(angles: OrbitAngles, orient: Mat3 = IDENTITY, zoom = 1.3) {
  const camera = cameraUniforms(
    { ...angles, zoom, orient },
    [0, 0, 0],
    RADIUS,
    1600,
    1200,
    [37, -21]
  );
  return { camera, room: roomRotation(angles) };
}
