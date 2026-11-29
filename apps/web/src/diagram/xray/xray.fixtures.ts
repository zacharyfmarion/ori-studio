import { face, sceneOf } from '../../lib/paper/paperScene.fixtures';
import type { ScenePoint } from '../../lib/paper/paperScene';
import type { DiagramPaperFaces, DiagramStep } from '../document/diagramDocument';
import { storedSceneJson } from '../document/diagramFile';
import { cpStep } from '../document/diagramSteps.fixtures';
import { FLAT } from '../annotate/pictureSnap.fixtures';

/** A square from `a` to `b`, corner for corner the way a ring turns on the page. */
const square = (a: number, b: number): ScenePoint[] => [
  [a, a],
  [b, a],
  [b, b],
  [a, b],
];

/**
 * A hand-built flat fold of three layers, its stored scene in the fixture
 * sheet's 100 px (a scene px a hundredth of a picture unit): the paper's whole
 * square at the back (face 0, level 2); a small square in the middle, buried —
 * the stored scene, with no spread, drops it (face 2, level 1); and over both
 * a larger square on top (face 1, level 0), its corners clear of the buried
 * one's. Each face on the paper is its ring on the picture a hundredth the
 * size, so each shows the paper's front; the top one's turned over, its back.
 */
export function stackedStep(): DiagramStep {
  const rings = { back: square(0, 100), top: square(20, 60), buried: square(30, 50) };
  const scene = sceneOf([
    face([rings.back], { face: 0, side: 'front', outline: 'edge' }),
    face([rings.top], { face: 1, side: 'back', outline: 'edge' }),
  ]);
  const points: [number, number, number, number][] = [];
  const ring = (picture: ScenePoint[], mirrored: boolean) =>
    picture.map(([x, y]) => {
      points.push([mirrored ? -x / 100 : x / 100, y / 100, x, y]);
      return points.length - 1;
    });
  const faces: DiagramPaperFaces = {
    points,
    rings: [ring(rings.back, false), ring(rings.top, true), ring(rings.buried, false)],
    levels: [2, 0, 1],
  };
  const sceneJson = storedSceneJson(scene);
  if (sceneJson === null) throw new Error('a scene the file refuses');
  return cpStep('step-stacked', FLAT, {
    kind: 'scene',
    sceneJson,
    paperScale: 1,
    styleKey: null,
    key: 'scene-stacked',
    paperFaces: JSON.stringify(faces),
  });
}

/** A rectangle from (`x0`, `y0`) to (`x1`, `y1`), corner for corner the way a ring turns on the page. */
export const rect = (x0: number, y0: number, x1: number, y1: number): ScenePoint[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/**
 * A hand-built flat fold of five faces whose stored order puts two faces that
 * never meet the other way round from a face it dropped between them (review
 * of 18e): `back` (face 1, level 2) at the back; `buried` (face 4, level 1)
 * over part of it, dropped — the stored scene, with no spread, keeps only the
 * faces that show; and three on top (level 0): `cover` (face 3) over both,
 * `beside` (face 0) over the buried one's other end and clear of `back`, edge
 * to edge with `cover`, and `apart` (face 2) clear of them all. The stored
 * order, [beside, back, apart, cover], is a true one — `beside` never meets
 * `back` — but chained face to face it would put `beside` before `back`, which
 * must come before `buried`, which must come before `beside`.
 */
export function knotStep(): DiagramStep {
  const rings = {
    beside: rect(42, 0, 70, 40),
    back: rect(0, 0, 40, 40),
    apart: rect(75, 60, 95, 90),
    cover: rect(10, 5, 42, 35),
    buried: rect(20, 10, 60, 30),
  };
  const scene = sceneOf([
    face([rings.beside], { face: 0, side: 'front', outline: 'edge' }),
    face([rings.back], { face: 1, side: 'front', outline: 'edge' }),
    face([rings.apart], { face: 2, side: 'front', outline: 'edge' }),
    face([rings.cover], { face: 3, side: 'front', outline: 'edge' }),
  ]);
  const points: [number, number, number, number][] = [];
  const ring = (picture: ScenePoint[]) =>
    picture.map(([x, y]) => {
      points.push([x / 100, y / 100, x, y]);
      return points.length - 1;
    });
  const faces: DiagramPaperFaces = {
    points,
    rings: [ring(rings.beside), ring(rings.back), ring(rings.apart), ring(rings.cover), ring(rings.buried)],
    levels: [0, 2, 0, 0, 1],
  };
  const sceneJson = storedSceneJson(scene);
  if (sceneJson === null) throw new Error('a scene the file refuses');
  return cpStep('step-knot', FLAT, {
    kind: 'scene',
    sceneJson,
    paperScale: 1,
    styleKey: null,
    key: 'scene-knot',
    paperFaces: JSON.stringify(faces),
  });
}

/** {@link clippedSpreadStep}'s faces where its spread draws them, whole. */
export const CLIPPED_DRAWN = { bottom: rect(0, 0, 96, 46), top: rect(4, 4, 100, 50) };

/**
 * A hand-built fold in half, spread by Default, as its capture stores it: the
 * stored scene keeps each face only as the pieces of it that show, cut apart
 * where other paper covers them and in no painter's order, with each face's
 * whole drawn ring beside it (`DiagramPaperFaces.drawn`). The bottom half
 * (face 0, level 1) shows the paper's front; the half folded over it (face 1,
 * level 0) its back. Unspread, the two lie on one rectangle; the spread draws
 * the top one 4 px right of and below the bottom one. The stored scene draws
 * the top face first, as two triangles, then the strips of the bottom one that
 * show along its top and left edges, the first of them at the far right.
 */
export function clippedSpreadStep(): DiagramStep {
  const unspread = rect(2, 2, 98, 48);
  const scene = sceneOf([
    face([[[4, 4], [100, 4], [100, 50]]], { face: 1, side: 'back' }),
    face([[[4, 4], [100, 50], [4, 50]]], { face: 1, side: 'back' }),
    face([rect(80, 0, 96, 4)], { face: 0, side: 'front' }),
    face([rect(0, 0, 80, 4)], { face: 0, side: 'front' }),
    face([rect(0, 4, 4, 46)], { face: 0, side: 'front' }),
  ]);
  const points: [number, number, number, number][] = [];
  const ring = (picture: ScenePoint[], mirrored: boolean) =>
    picture.map(([x, y]) => {
      points.push([mirrored ? -x / 100 : x / 100, y / 100, x, y]);
      return points.length - 1;
    });
  const faces: DiagramPaperFaces = {
    points,
    rings: [ring(unspread, false), ring(unspread, true)],
    levels: [1, 0],
    triangles: [
      [[0, 1, 2], [0, 2, 3]],
      [[0, 1, 2], [0, 2, 3]],
    ],
    drawn: [CLIPPED_DRAWN.bottom, CLIPPED_DRAWN.top],
  };
  const sceneJson = storedSceneJson(scene);
  if (sceneJson === null) throw new Error('a scene the file refuses');
  return cpStep(
    'step-clipped',
    {
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 0,
      foldCase: 1,
      spread: { kind: 'connected', version: 1, amount: 0.14, reveal: [0.8, 0.6] },
    },
    { kind: 'scene', sceneJson, paperScale: 1, styleKey: null, key: 'scene-clipped', paperFaces: JSON.stringify(faces) }
  );
}

/** A face of a hand-built flat fold: its ring in the fixture sheet's px, its level, and whether the stored scene draws it. */
export interface HandFace {
  ring: ScenePoint[];
  level: number;
  /** Drawn by the stored scene, which with no spread keeps only the faces that show; dropped when false. */
  shows?: boolean;
}

/**
 * A hand-built flat fold with no spread, its stored scene in the fixture
 * sheet's 100 px: `faces` by number, the stored scene drawing those that show
 * in the order given, back to front, each the paper's front; each face on the
 * paper its ring on the picture a hundredth the size.
 */
export function handFold(key: string, faces: readonly HandFace[]): DiagramStep {
  const scene = sceneOf(
    faces.flatMap(({ ring, shows = true }, index) => (shows ? [face([ring], { face: index, side: 'front', outline: 'edge' })] : []))
  );
  const points: [number, number, number, number][] = [];
  const rings = faces.map(({ ring }) =>
    ring.map(([x, y]) => {
      points.push([x / 100, y / 100, x, y]);
      return points.length - 1;
    })
  );
  const sceneJson = storedSceneJson(scene);
  if (sceneJson === null) throw new Error('a scene the file refuses');
  return cpStep(`step-${key}`, FLAT, {
    kind: 'scene',
    sceneJson,
    paperScale: 1,
    styleKey: null,
    key: `scene-${key}`,
    paperFaces: JSON.stringify({ points, rings, levels: faces.map(({ level }) => level) } satisfies DiagramPaperFaces),
  });
}

/**
 * Zach's report on #447 (18g): two flaps side by side, edge to edge at
 * x = 50, each two layers — a top face (`L1`, `R1`, level 0) over a face of
 * its own, which the stored scene drops (`L2`, `R2`, level 1) — both on one
 * base (level 2). A window across their edge, read at one point as R3-13 A
 * read it, took only the flap at its centre, then the layer under that flap,
 * and never the other flap.
 */
export const FLAPS = { base: 0, L1: 1, R1: 2, L2: 3, R2: 4 } as const;

export function flapsStep(): DiagramStep {
  return handFold('flaps', [
    { ring: rect(0, 0, 100, 100), level: 2 },
    { ring: rect(10, 20, 50, 80), level: 0 },
    { ring: rect(50, 20, 90, 80), level: 0 },
    { ring: rect(15, 25, 50, 75), level: 1, shows: false },
    { ring: rect(50, 25, 85, 75), level: 1, shows: false },
  ]);
}
