import { describe, expect, it } from 'vitest';
import { TINT } from '../../../cp-workspace/renderer/fillTint';
import { FOLDED_3D_FACE_ATTR_STRIDE } from '../../../engine/oristudioCpTypes';
import type { Point } from '../../../lib/geometry';
import { toSimBasis } from '../../../paper3d/folded3dMesh';
import type { FoldModelLine, SheetPoint } from '../../document/foldSequenceDocument';
import type { FoldPlaneFrame } from '../../engine/foldEngineSpatialWire';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import type { FoldPickIndex } from '../foldPicking';
import { applyMat3, dot, rotationAbout, type FoldKernelFrame, type Vec3 } from './foldPlacedCamera';
import type { FoldPlacedMap } from './foldPlacedMap';
import {
  FOLD_OTHER_PLANES_DIM,
  foldPlacedDimFills,
  foldPlacedLocatedLines,
  foldPlacedMovingClip,
  foldPlacedToolFills,
} from './foldPlacedOverlays';

/**
 * The tool's overlays on a 3D state (`foldPlacedOverlays.ts`): the tool's
 * tint as fills on the mesh, paper off the picked plane dimmed a little, and
 * the located line placed face by face.
 */

describe('the tool’s overlays on a 3D state', () => {
  it('dims every face off the planes a pick may be made on toward the ground, and nothing before a pick', () => {
    const faceAttr = [0, 1, 0, 2].flatMap((plane) => [plane, 0, 0, 0]);
    expect(FOLDED_3D_FACE_ATTR_STRIDE).toBe(4);
    const scene = {
      spatial: { render: { face_count: 4, face_attr: faceAttr } },
    } as unknown as FoldPlacedScene;
    const fills = foldPlacedDimFills(scene, [0], '#204060')!;
    expect(fills).toHaveLength(1);
    expect(fills[0]!.faces).toEqual([1, 3]);
    expect(fills[0]!.mix).toBe(FOLD_OTHER_PLANES_DIM);
    expect(fills[0]!.color.map((c) => Math.round(c * 255))).toEqual([0x20, 0x40, 0x60]);
    // A first pick where planes 0 and 2 meet: the paper of both stays lit.
    expect(foldPlacedDimFills(scene, [0, 2], '#204060')![0]!.faces).toEqual([1]);
    expect(foldPlacedDimFills(scene, null, '#204060')).toBeNull();
    expect(foldPlacedDimFills(null, [0], '#204060')).toBeNull();
  });
});

/** A seeded stream of numbers in [-1, 1): the same points every run. */
function stream(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return (s / 4294967296) * 2 - 1;
  };
}

describe('the moving set’s tint on the mesh: the fold line’s side, at rest', () => {
  // A kernel frame with a scale, a turn and an offset, and a centroid, as a payload's are.
  const kernel: FoldKernelFrame = {
    scale: 2.5,
    linear: rotationAbout([0.6, 0, 0.8], 0.7),
    offset: [0.3, -1.2, 0.4],
  };
  const centroid = [0.9, -0.4, 0.25] as const;
  // A standing plane: through (0.5, 0, 0), its frame's u up the sheet and v up out of the table.
  const frame: FoldPlaneFrame = { origin: [0.5, 0, 0], u: [0, 1, 0], v: [0, 0, 1], up: [1, 0, 0] };
  /** A model point where the mesh holds it at rest: the sim basis, about the centroid, as `foldPlacedMesh` builds it. */
  const inMesh = (model: Vec3): Vec3 => {
    const k = applyMat3(kernel.linear, [
      model[0] * kernel.scale,
      model[1] * kernel.scale,
      model[2] * kernel.scale,
    ]);
    return toSimBasis([
      k[0] + kernel.offset[0] - centroid[0],
      k[1] + kernel.offset[1] - centroid[1],
      k[2] + kernel.offset[2] - centroid[2],
    ]);
  };
  /** The flat painter's side of a model point: the line's, read in the plane's frame. */
  const flatSide = (line: FoldModelLine, model: Vec3) => {
    const rel: Vec3 = [
      model[0] - frame.origin[0],
      model[1] - frame.origin[1],
      model[2] - frame.origin[2],
    ];
    return line.n[0] * dot(rel, frame.u) + line.n[1] * dot(rel, frame.v) - line.d;
  };

  it('takes in the mesh exactly the points of the plane on the side that moves, and cuts the plane at the line', () => {
    const random = stream(7);
    const line: FoldModelLine = { n: [0.6, 0.8], d: 0.35 };
    for (const sign of [1, -1] as const) {
      const [nx, ny, nz, w] = foldPlacedMovingClip(frame, line, sign, { kernel, centroid })!;
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 12);
      for (let k = 0; k < 200; k += 1) {
        // On the plane and off it (a spread lifts a layer along the normal, where the cut holds).
        const model: Vec3 = [0.5 + random() * 0.2, random(), random()];
        const at = inMesh(model);
        const clip = nx * at[0] + ny * at[1] + nz * at[2] + w;
        const side = sign * flatSide(line, model);
        if (Math.abs(side) > 1e-9) expect(Math.sign(clip)).toBe(Math.sign(side));
        // A signed distance in kernel units: the plane is cut where the line is.
        expect(clip).toBeCloseTo(side * kernel.scale, 9);
      }
    }
  });
});

describe('the tool’s tint as fills on the mesh', () => {
  // Faces 0–3 by the render model, ids 10–13 by the engine; faces 0 and 1 on plane 0, 2 on plane 1, 3 on plane 2.
  const scene = {
    spatial: {
      face_ids: [10, 11, 12, 13],
      render: { face_count: 4, face_attr: [0, 0, 1, 2].flatMap((plane) => [plane, 0, 0, 0]) },
    },
  } as unknown as FoldPlacedScene;
  const accent = [0.2, 0.5, 0.9, 0.8] as const;
  const clip = [1, 0, 0, -0.5] as const;

  it('cuts what moves on its plane at the line, lights paper carried off it whole, and the flap under the pointer over it', () => {
    const fills = foldPlacedToolFills(
      scene,
      { moving: { faces: [10, 11, 12], hovered: [11, 12], plane: 0, clip }, targets: null },
      accent
    );
    expect(fills).toEqual([
      { faces: [0, 1], color: [0.2, 0.5, 0.9], mix: 0.8 * TINT.moving, clip },
      { faces: [2], color: [0.2, 0.5, 0.9], mix: 0.8 * TINT.moving },
      { faces: [1], color: [0.2, 0.5, 0.9], mix: 0.8 * TINT.emphasis, clip },
      { faces: [2], color: [0.2, 0.5, 0.9], mix: 0.8 * TINT.emphasis },
    ]);
    // With no side to cut the plane's faces at, none of them is lit whole: only the paper carried off it.
    const uncut = foldPlacedToolFills(
      scene,
      { moving: { faces: [10, 11, 12], hovered: [], plane: 0, clip: null }, targets: null },
      accent
    );
    expect(uncut).toEqual([{ faces: [2], color: [0.2, 0.5, 0.9], mix: 0.8 * TINT.moving }]);
  });

  it('lights a tuck’s targets whole under what moves, faintly and the taken brighter, and names no face the state has not', () => {
    const fills = foldPlacedToolFills(
      scene,
      { moving: null, targets: { listed: [12, 13, 99], taken: [13] } },
      accent
    );
    expect(fills).toEqual([
      { faces: [2, 3], color: [0.2, 0.5, 0.9], mix: 0.8 * TINT.faint },
      { faces: [3], color: [0.2, 0.5, 0.9], mix: 0.8 * TINT.picked },
    ]);
    expect(foldPlacedToolFills(scene, { moving: null, targets: null }, accent)).toEqual([]);
  });

  it('lights the region picked and the one under the pointer whole, over the other tints, in their own ink as a flat pane does', () => {
    const facePick = [0.65, 0.55, 0.98, 1] as const;
    const fills = foldPlacedToolFills(
      scene,
      {
        moving: null,
        targets: { listed: [13], taken: [] },
        regions: { picked: [10, 11], hovered: [12, 99], ink: facePick },
      },
      accent
    );
    expect(fills).toEqual([
      { faces: [3], color: [0.2, 0.5, 0.9], mix: 0.8 * TINT.faint },
      { faces: [0, 1], color: [0.65, 0.55, 0.98], mix: TINT.picked },
      { faces: [2], color: [0.65, 0.55, 0.98], mix: TINT.hover },
    ]);
    // With no ink of their own, in the accent.
    expect(
      foldPlacedToolFills(
        scene,
        { moving: null, targets: null, regions: { picked: [12], hovered: [] } },
        accent
      )
    ).toEqual([{ faces: [2], color: [0.2, 0.5, 0.9], mix: 0.8 * TINT.picked }]);
  });
});

describe('the located line on the paper as drawn', () => {
  // Two cells of one plane along x, each a stack of two faces (top first); every face's sheet is its plane frame.
  const square = (x0: number): Point[] => [
    { x: x0, y: 0 },
    { x: x0 + 1, y: 0 },
    { x: x0 + 1, y: 1 },
    { x: x0, y: 1 },
  ];
  const index = {
    scene: {
      face_transforms: [
        [1, 0, 0, 0, 1, 0],
        [1, 0, 0, 0, 1, 0],
        [1, 0, 0, 0, 1, 0],
        [1, 0, 0, 0, 1, 0],
      ],
    },
    subfaces: [
      { polygon: square(0), stack: [0, 1] },
      { polygon: square(1), stack: [2, 3] },
    ],
    placed: {
      plane: 0,
      frame: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], up: [0, 0, 1] },
      toPane: (point: Point) => point,
    },
  } as unknown as FoldPickIndex;
  /** The spread drawn: each face's paper lifted by its own amount; `seen` the faces the eye sees. */
  const mapOf = (seen: ReadonlySet<number>): FoldPlacedMap =>
    ({
      sheetOn: (face: number, [x, y]: SheetPoint) => ({ x, y: y + face * 0.01 }),
      visibleOn: (face: number) => seen.has(face),
    }) as unknown as FoldPlacedMap;
  const line: FoldModelLine = { n: [0, 1], d: 0.5 };

  it('lies cell by cell on the layer the eye sees there, each piece where the frame drew that layer', () => {
    const pieces = foldPlacedLocatedLines(index, mapOf(new Set([1, 2])), line)!;
    expect(pieces).toHaveLength(2);
    const [first, second] = pieces;
    // The first cell's piece on face 1 (seen there), the second's on face 2: neither on the plane at rest.
    expect([first![0].x, first![1].x].sort()).toEqual([0, 1]);
    for (const end of first!) expect(end.y).toBeCloseTo(0.51, 12);
    expect([second![0].x, second![1].x].sort()).toEqual([1, 2]);
    for (const end of second!) expect(end.y).toBeCloseTo(0.52, 12);
  });

  it('takes the top of a stack the eye cannot see there, as under paper of another plane, and nothing off the paper', () => {
    const pieces = foldPlacedLocatedLines(index, mapOf(new Set()), line)!;
    expect(pieces.map((piece) => piece[0].y)).toEqual([0.5, 0.52]);
    expect(foldPlacedLocatedLines(index, mapOf(new Set()), { n: [0, 1], d: 3 })).toBeNull();
  });
});
