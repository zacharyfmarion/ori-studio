import { describe, expect, it } from 'vitest';
import type { DiagramPaperFaces } from './diagramDocument';
import { readPaperFaces, storedPaperFaces } from './paperFacesFile';

/** Two faces of four corners each, the second with no ring: the smallest faces a capture keeps. */
const FACES: DiagramPaperFaces = {
  points: [
    [0, 0, 0, 0],
    [1, 0, 10, 0],
    [1, 1, 10, 10],
    [0, 1, 0, 10],
  ],
  rings: [[0, 1, 2, 3], []],
  levels: [0, 1],
};

describe('a capture’s faces in the file: their aux creases (Revision 3, R3-16b B)', () => {
  it('reads them back as they were written, none or many', () => {
    for (const creases of [
      [],
      [
        [0, 1, 2, 3, 4, 0],
        [1, 0.5, 0.25, 8, 9.75, 3],
      ],
    ] as DiagramPaperFaces['creases'][]) {
      const faces = { ...FACES, creases };
      expect(readPaperFaces(storedPaperFaces(faces))).toEqual({
        faces,
        json: JSON.stringify(faces),
      });
    }
    // A capture made before they were kept has none, and reads as it always did.
    expect(readPaperFaces(JSON.stringify(FACES))).toEqual({
      faces: FACES,
      json: JSON.stringify(FACES),
    });
  });

  it('drops faces whose creases are damage: a face past the rings, a count, a point or an end that is not one', () => {
    for (const crease of [
      [2, 0, 0, 1, 1, 0],
      [-1, 0, 0, 1, 1, 0],
      [0.5, 0, 0, 1, 1, 0],
      [0, 0, 0, 1, 1],
      [0, 0, 0, 1, 1, 0, 0],
      [0, 0, 'x', 1, 1, 0],
      [0, 0, 0, null, 1, 0],
      [0, 0, 0, 1, 1, 4],
      [0, 0, 0, 1, 1, 1.5],
    ]) {
      expect(
        readPaperFaces(JSON.stringify({ ...FACES, creases: [crease] })),
        JSON.stringify(crease)
      ).toBeNull();
    }
    expect(readPaperFaces(JSON.stringify({ ...FACES, creases: {} }))).toBeNull();
  });
});
