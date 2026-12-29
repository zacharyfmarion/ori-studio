import { describe, expect, it } from 'vitest';
import { defaultSpreadStep } from '../zoom/zoom.fixtures';
import { paperFacesOnce, type StepFaces } from '../zoom/zoomImprint';
import { facesSeenOver } from './seenOver';

type Ring = StepFaces['drawn'][number];
const box = (left: number, top: number, right: number, bottom: number): Ring => [
  [left, top],
  [right, top],
  [right, bottom],
  [left, bottom],
];
const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };

describe('a picture of the parts of its faces that show', () => {
  it('has a face over each other that it is seen within the outline of', () => {
    // A strip across a sheet, and a flap over both.
    const drawn = [box(0, 0, 100, 100), box(0, 40, 100, 60), box(45, 30, 55, 70)];
    const pieces = [
      { face: 2, ring: box(45, 30, 55, 70) },
      { face: 1, ring: box(0, 40, 45, 60) },
      { face: 1, ring: box(55, 40, 100, 60) },
      { face: 0, ring: box(0, 0, 100, 30) },
      { face: 0, ring: box(0, 30, 45, 40) },
    ];
    expect(facesSeenOver({ pieces, drawn, bounds })).toEqual([
      [1, 0],
      [2, 0],
      [2, 1],
    ]);
  });

  it('has no face over one that it meets along a side, or laps by less than a picture keeps', () => {
    const drawn = [box(0, 0, 50, 100), box(49.995, 0, 100, 100)];
    const pieces = drawn.map((ring, face) => ({ face, ring }));
    expect(facesSeenOver({ pieces, drawn, bounds })).toEqual([]);
  });

  it('says so both ways of two that are each seen on the other', () => {
    // Two strips that cross twice, woven: over there and under here.
    const drawn = [box(0, 0, 100, 100), box(40, 0, 60, 100)];
    const pieces = [
      { face: 0, ring: box(0, 0, 100, 50) },
      { face: 1, ring: box(40, 50, 60, 100) },
    ];
    expect(facesSeenOver({ pieces, drawn, bounds })).toEqual([
      [0, 1],
      [1, 0],
    ]);
  });

  it('is what layers spread a little are kept as', () => {
    const faces = paperFacesOnce(defaultSpreadStep())!;
    expect(faces.clipped).toBe(true);
    expect(facesSeenOver(faces)).toEqual([[0, 1]]);
  });
});
