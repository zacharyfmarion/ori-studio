/**
 * The frame the rings' tests draw them in, and where a ring's point lands in
 * it. Shared by the rings' tests here (`turnRings.test.ts`) and the ones that
 * draw them at Fold's front view (`fold/tools/rotate/foldRotateRings.test.ts`),
 * which this core's tests may not import
 * (`implementation-plans/pose-floor-rotation.md`, L17).
 */
import { projectViewPoint, type CameraUniforms } from '@treemaker/origami-simulator';
import { applyMat3, type Vec3 } from '../roomCamera';
import { turnRingFrame, type TurnRing } from './turnGimbal';
import type { TurnRingsDrawn } from './turnRings';

/** A frame 800 × 600 device px, 100 px a world unit, the eye 4 units out. */
export const CAMERA: CameraUniforms = {
  center: [0, 0, 0],
  rotation: [1, 0, 0, 0, 1, 0, 0, 0, -1],
  scale: 100,
  width: 800,
  height: 600,
  depthRange: 10,
  camDist: 4,
};

/** A ring's radius in world units: 112 px on screen where it crosses the centre's depth. */
export const RADIUS = 1.12;

/** Where a ring's point at angle `t` (radians) is drawn, as the rings place it. */
export function drawnAt(
  drawn: Pick<TurnRingsDrawn, 'camera' | 'room' | 'radius' | 'turn'>,
  ring: TurnRing,
  t: number
): [number, number] {
  const frame = turnRingFrame(drawn.turn, ring);
  const display: Vec3 = [
    Math.cos(t) * frame.u[0] + Math.sin(t) * frame.w[0],
    Math.cos(t) * frame.u[1] + Math.sin(t) * frame.w[1],
    Math.cos(t) * frame.u[2] + Math.sin(t) * frame.w[2],
  ];
  const view = applyMat3(drawn.room, display);
  return projectViewPoint(
    [view[0] * drawn.radius, view[1] * drawn.radius, view[2] * drawn.radius],
    drawn.camera
  );
}
