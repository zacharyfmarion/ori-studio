import { describe, expect, it } from 'vitest';
import { foldStep3dDetails } from './foldStep3dTracking';
import { isTablePlane } from './placed/foldTablePlane';

/** A plane through height `z`, its up tilted `tilt` radians from +z about the x axis. */
const plane = (tilt: number, z = 0) => ({
  origin: [0.5, 0.5, z] as [number, number, number],
  up: [0, -Math.sin(tilt), Math.cos(tilt)] as [number, number, number],
});

describe('the plane a 3D step was picked on, as fold step added says it', () => {
  it('is the table only when level and at z = 0 within Edit’s tolerances (D12)', () => {
    expect(isTablePlane(plane(0))).toBe(true);
    // Turned over, still the table.
    expect(isTablePlane({ origin: [0, 0, 0], up: [0, 0, -1] })).toBe(true);
    // Within Edit's angle (1e-7 rad) and distance (1e-6 of the sheet).
    expect(isTablePlane(plane(5e-8, 5e-7))).toBe(true);
    // Past them: a plane tilted 1e-6 rad is not level, however near 1 its up's z reads.
    expect(isTablePlane(plane(1e-6))).toBe(false);
    expect(isTablePlane(plane(0, 2e-6))).toBe(false);
    // A flap standing at 90°.
    expect(isTablePlane(plane(Math.PI / 2))).toBe(false);
  });

  it('says a 3D step’s angle and plane, and nothing of a flat-only step', () => {
    expect(foldStep3dDetails({ kind: 'valley' }, false, null)).toBeUndefined();
    expect(foldStep3dDetails({ kind: 'precrease', angle: 90 }, true, plane(0))).toBeUndefined();
    expect(foldStep3dDetails({ kind: 'valley', angle: 90 }, false, null)).toEqual({
      angle: 'deg90',
      plane: 'table',
    });
    expect(foldStep3dDetails({ kind: 'mountain', angle: 45 }, true, plane(Math.PI / 2))).toEqual({
      angle: 'deg45',
      plane: 'raised',
    });
    expect(foldStep3dDetails({ kind: 'valley' }, true, plane(0))).toEqual({
      angle: 'flat',
      plane: 'table',
    });
    // On 3D paper with no pick's plane, the plane is left unsaid.
    expect(foldStep3dDetails({ kind: 'valley', angle: 135 }, true, null)).toEqual({
      angle: 'deg135',
    });
  });
});
