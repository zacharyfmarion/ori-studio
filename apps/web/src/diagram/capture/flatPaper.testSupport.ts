/**
 * Flat paper for the view carry's tests: a square folded in half along
 * x = 0, posed on a picture and read back as a flat capture keeps it
 * (`pageOfPaperFaces`). `poseCarry.test.ts` builds the same book fold for
 * itself, and is left as it was.
 *
 * Nothing here may be exported as `then`: a module namespace with one is a
 * thenable, and the test runner's import of it never settles.
 */
import type { DiagramPaperFaces } from '../document/diagramDocument';
import { pageOfPaperFaces, type PaperMap } from './poseCarry';

export type Point = [number, number];
/** Where a fold or a pose puts a point of the paper. */
export type Place = (point: Point) => Point;

/** A clockwise turn on the page (y down), about the origin. */
export const turned =
  (degrees: number): Place =>
  ([x, y]) => {
    const r = (degrees * Math.PI) / 180;
    return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
  };

/** The page mirrored left to right: the back of a flat fold (`REAR_PASS`). */
export const mirrored: Place = ([x, y]) => [-x, y];

/** One place after another. */
const inOrder =
  (...places: Place[]): Place =>
  (point) =>
    places.reduce((at, place) => place(at), point);

/** A flat pose on the page: its side's mirror, then its clockwise turn. */
export const posed = (side: 'front' | 'back', degrees: number): Place =>
  inOrder(side === 'back' ? mirrored : (point) => point, turned(degrees));

/** A face: its corners on the paper, and where its fold lays each. */
export interface Face {
  paper: Point[];
  place: Place;
}

const LEFT: Point[] = [
  [-50, -50],
  [0, -50],
  [0, 50],
  [-50, 50],
];
const RIGHT: Point[] = [
  [0, -50],
  [50, -50],
  [50, 50],
  [0, 50],
];

/**
 * A 100-unit square folded in half along x = 0, as the kernel holds it from
 * one half: that half where it lies, the other laid over it, mirrored.
 */
export function bookFold(held: 'left' | 'right'): Face[] {
  return held === 'left'
    ? [
        { paper: LEFT, place: (p) => p },
        { paper: RIGHT, place: mirrored },
      ]
    : [
        { paper: LEFT, place: mirrored },
        { paper: RIGHT, place: (p) => p },
      ];
}

/** The same square not folded: both halves where they lie. */
export function unfolded(): Face[] {
  return [
    { paper: LEFT, place: (p) => p },
    { paper: RIGHT, place: (p) => p },
  ];
}

/** `faces` with every face moved by `place` after its fold: the paper moved between two folds. */
export function movedFaces(faces: Face[], place: Place): Face[] {
  return faces.map((face) => ({ ...face, place: inOrder(face.place, place) }));
}

/** Faces as a flat capture keeps them on its picture: the paper, then the posed, unspread picture. */
export function storedFaces(faces: Face[], pose: Place = (p) => p): DiagramPaperFaces {
  const points: [number, number, number, number][] = [];
  const rings = faces.map(({ paper, place }) =>
    paper.map((corner) => {
      const [u, v] = pose(place(corner));
      points.push([corner[0], corner[1], u * 4, v * 4]);
      return points.length - 1;
    })
  );
  return { points, rings, levels: faces.map(() => 0) };
}

/** A page: faces posed on a picture, read back as a capture keeps them. */
export function page(faces: Face[], pose?: Place): PaperMap {
  return pageOfPaperFaces(storedFaces(faces, pose))!;
}
