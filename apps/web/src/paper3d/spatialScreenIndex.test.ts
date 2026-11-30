import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  barycentric,
  spatialPlaneSide,
  type Point,
  type Point3,
} from '@oristudio/layer-spread';
import {
  cameraUniforms,
  projectViewPoint,
  toViewSpace,
  type CameraUniforms,
} from '@treemaker/origami-simulator';
import spreadStrip from '../../../../tests/fixtures/fold-angle-3d/spread-strip.render.json';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import {
  prepareSpatialMaterial,
  spatialMaterialMesh,
  type SpatialMaterial,
  type SpatialSpreadSolution,
} from './folded3dMaterial';
import type { Folded3dMesh } from './folded3dMesh';
import {
  pickSpatialMesh,
  projectSpatialMesh,
  spatialCreaseDepthBias,
} from './folded3dSpatialScene';
import { FOLDED_3D_CREASE_DEPTH_BIAS } from './folded3dWindow';
import { spatialScreenIndex, type SheetPoint } from './spatialScreenIndex';

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  '__fixtures__',
  'material'
);
const NAMES = [
  'hinge_90',
  'strip_coupled',
  'pinwheel',
  'pinwheel_cyclic',
  'box_90',
  'spikes_small',
];

function fixture(name: string): OristudioCpFolded3dRenderModel {
  if (name === 'spread-strip')
    return spreadStrip as OristudioCpFolded3dRenderModel;
  return JSON.parse(
    readFileSync(join(FIXTURES, `${name}.rendermodel.json`), 'utf8')
  ) as OristudioCpFolded3dRenderModel;
}

/** A hand-made spread, so a warped pose is tested as well as the rest pose. */
function solution(prepared: SpatialMaterial, warp: boolean): SpatialSpreadSolution {
  return {
    version: 'spatial-vector-v1',
    status: 'Solved',
    constraint_residual: 0,
    mean_gap: 0.1,
    max_order_violation: 0,
    displacements: prepared.source.positions.map((_, i) =>
      warp ? [0.01 * i, -0.005 * i, 0.002 * i] : [0, 0, 0]
    ),
  };
}

interface Case {
  name: string;
  model: OristudioCpFolded3dRenderModel;
  prepared: SpatialMaterial;
  mesh: Folded3dMesh;
  sheet: SheetPoint[];
}

function caseOf(name: string, warp = false): Case {
  const model = fixture(name);
  const prepared = prepareSpatialMaterial(model);
  const mesh = spatialMaterialMesh(model, prepared, solution(prepared, warp), 1);
  return { name, model, prepared, mesh, sheet: model.material!.sheet };
}

const VIEWS: [number, number][] = [
  [Math.PI / 4, -0.955],
  [0.3, -0.4],
  [2.1, 0.7],
  [Math.PI, -2.5],
  [-1.2, -1.45],
];

function cameraAt(mesh: Folded3dMesh, yaw: number, pitch: number): CameraUniforms {
  return cameraUniforms({ yaw, pitch, zoom: 1 }, mesh.center, mesh.radius, 512, 384);
}

/** Every case's cameras, including one whose eye is inside the model. */
function camerasOf(mesh: Folded3dMesh): CameraUniforms[] {
  const views = VIEWS.map(([yaw, pitch]) => cameraAt(mesh, yaw, pitch));
  return [...views, { ...views[1]!, camDist: 0.6 * mesh.radius }];
}

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random screen points over the projection and around it, every projected corner and every edge midpoint. */
function probes(mesh: Folded3dMesh, camera: CameraUniforms, seed: number): Point[] {
  const { positions, triangles } = projectSpatialMesh(mesh, camera).projected;
  const xs = positions.map((p) => p[0]),
    ys = positions.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = 0.1 * Math.max(x1 - x0, y1 - y0, 1);
  const next = random(seed);
  const out: Point[] = Array.from({ length: 300 }, () => [
    x0 - pad + next() * (x1 - x0 + 2 * pad),
    y0 - pad + next() * (y1 - y0 + 2 * pad),
  ]);
  for (const ids of triangles)
    ids.forEach((v, k) => {
      const a = positions[v]!,
        b = positions[ids[(k + 1) % 3]!]!;
      out.push([a[0], a[1]], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    });
  return out;
}

function sheetOf(c: Case, triangle: number, weights: readonly number[]): Point {
  const ids = [0, 1, 2].map((k) => c.mesh.topology.faceIndices[3 * triangle + k]!);
  return [0, 1].map((axis) =>
    ids.reduce((s, v, k) => s + weights[k]! * c.sheet[v]![axis]!, 0)
  ) as Point;
}

/** A face's material triangles, as `faceIndices` triangle numbers. */
function trianglesOf(c: Case, face: number): number[] {
  const range = c.mesh.spatial!.ranges[face]!;
  return Array.from(
    { length: range.faceIndexCount / 3 },
    (_, i) => range.faceIndexStart / 3 + i
  );
}

/** Where the mesh puts a material triangle's point, projected independently of the index. */
function projectedAt(c: Case, camera: CameraUniforms, triangle: number, weights: readonly number[]) {
  const world = [0, 1, 2].map((axis) =>
    [0, 1, 2].reduce(
      (s, k) =>
        s +
        weights[k]! *
          c.mesh.positions[3 * c.mesh.topology.faceIndices[3 * triangle + k]! + axis]!,
      0
    )
  ) as Point3;
  const view = toViewSpace(world[0], world[1], world[2], camera);
  return { view, point: projectViewPoint(view, camera), depth: 1 / (camera.camDist - view[2]) };
}

const CASES = [...NAMES, 'spread-strip'];

describe('the screen index picks what pickSpatialMesh picks', () => {
  it.each(CASES)('%s: every probe, every camera, at rest and spread', (name) => {
    let picked = 0;
    for (const warp of [false, true]) {
      const c = caseOf(name, warp);
      camerasOf(c.mesh).forEach((camera, k) => {
        const index = spatialScreenIndex(c.mesh, camera, c.sheet);
        for (const point of probes(c.mesh, camera, 17 + k)) {
          const expected = pickSpatialMesh(c.mesh, camera, point);
          const got = index.pick(point);
          if (!expected) {
            expect(got).toBeNull();
            continue;
          }
          picked++;
          expect(got).not.toBeNull();
          const { sheet, ...rest } = got!;
          expect(rest).toEqual(expected);
          expect(sheet).toEqual(sheetOf(c, expected.triangle, expected.weights));
        }
      });
    }
    expect(picked).toBeGreaterThan(100);
  });

  it('answers nothing off the paper, and nothing for a point that is not one', () => {
    const c = caseOf('box_90');
    const index = spatialScreenIndex(c.mesh, cameraAt(c.mesh, 0.3, -0.4), c.sheet);
    expect(index.pick([-1e6, -1e6])).toBeNull();
    expect(index.pick([Number.NaN, 10])).toBeNull();
  });

  it('refuses sheet points that do not match the mesh', () => {
    const c = caseOf('box_90');
    expect(() =>
      spatialScreenIndex(c.mesh, cameraAt(c.mesh, 0.3, -0.4), c.sheet.slice(1))
    ).toThrow('Sheet points do not match the mesh');
  });
});

describe('a zoom or a resize reuses the index; any other camera change does not', () => {
  it.each(NAMES)('%s', (name) => {
    const c = caseOf(name);
    const camera = cameraAt(c.mesh, 0.3, -0.4);
    const index = spatialScreenIndex(c.mesh, camera, c.sheet);
    const zoomed = { ...camera, scale: camera.scale * 2.5, width: 800, height: 600 };
    const reused = index.at(zoomed)!;
    expect(reused).not.toBeNull();
    expect(reused.camera).toBe(zoomed);
    const fresh = spatialScreenIndex(c.mesh, zoomed, c.sheet);
    const next = random(5);
    for (let i = 0; i < 300; i++) {
      const point: Point = [next() * 800, next() * 600];
      const expected = pickSpatialMesh(c.mesh, zoomed, point);
      const got = reused.pick(point);
      expect(got?.face).toBe(expected?.face);
      expect(got?.triangle).toBe(expected?.triangle);
      if (got && expected) {
        got.weights.forEach((w, k) => expect(w).toBeCloseTo(expected.weights[k]!, 9));
        expect(got.depth).toBeCloseTo(expected.depth, 12);
      }
    }
    for (let face = 0; face < c.mesh.spatial!.ranges.length; face++) {
      const triangle = trianglesOf(c, face)[0]!;
      const sheet = sheetOf(c, triangle, [0.2, 0.3, 0.5]);
      const a = reused.drawn(face, sheet)!,
        b = fresh.drawn(face, sheet)!;
      expect(a.point[0]).toBeCloseTo(b.point[0], 8);
      expect(a.point[1]).toBeCloseTo(b.point[1], 8);
      expect(reused.visible(a)).toBe(fresh.visible(b));
    }
    expect(index.at({ ...camera, rotation: cameraAt(c.mesh, 0.31, -0.4).rotation })).toBeNull();
    expect(index.at({ ...camera, camDist: camera.camDist * 2 })).toBeNull();
    expect(index.at({ ...camera, center: [1, 0, 0] })).toBeNull();
    expect(reused.at(camera)!.pick([256, 192])).toEqual(index.pick([256, 192]));
  });
});

describe('where a sheet point is drawn', () => {
  it.each(CASES)('%s: through the projection, perspective-correct, every face', (name) => {
    const c = caseOf(name, true);
    for (const camera of camerasOf(c.mesh).slice(0, VIEWS.length)) {
      const index = spatialScreenIndex(c.mesh, camera, c.sheet);
      const next = random(3);
      for (let face = 0; face < c.mesh.spatial!.ranges.length; face++)
        for (const triangle of trianglesOf(c, face)) {
          const raw = [next(), next(), next()];
          const weights = raw.map((w) => w / (raw[0]! + raw[1]! + raw[2]!));
          const sheet = sheetOf(c, triangle, weights);
          const placed = index.drawn(face, sheet)!;
          expect(placed).not.toBeNull();
          const expected = projectedAt(c, camera, triangle, weights);
          expect(placed.point[0]).toBeCloseTo(expected.point[0], 6);
          expect(placed.point[1]).toBeCloseTo(expected.point[1], 6);
          expect(placed.depth).toBeCloseTo(expected.depth, 9);
          expect(placed.face).toBe(face);
          expect(placed.sheet[0]).toBeCloseTo(sheet[0], 9);
          expect(placed.sheet[1]).toBeCloseTo(sheet[1], 9);
          // A visible point is the paper a pick finds there.
          const picked = index.pick(placed.point)!;
          const back = Math.hypot(picked.sheet[0] - sheet[0], picked.sheet[1] - sheet[1]);
          if (index.visible(placed)) expect(back).toBeLessThan(1e-6 * c.model.span);
          else expect(back).toBeGreaterThan(1e-6 * c.model.span);
        }
    }
  });

  it('answers null for a point the face does not hold, and for a face that is not one', () => {
    const c = caseOf('box_90');
    const index = spatialScreenIndex(c.mesh, cameraAt(c.mesh, 0.3, -0.4), c.sheet);
    const elsewhere = sheetOf(c, trianglesOf(c, 1)[0]!, [1 / 3, 1 / 3, 1 / 3]);
    expect(index.drawn(0, elsewhere)).toBeNull();
    expect(index.drawn(0, [1e9, 1e9])).toBeNull();
    expect(index.drawn(-1, elsewhere)).toBeNull();
    expect(index.drawn(c.mesh.spatial!.ranges.length, elsewhere)).toBeNull();
    expect(index.drawn(0.5, elsewhere)).toBeNull();
  });

  it.each(NAMES)('%s: null behind the near plane, placed in front of it', (name) => {
    const c = caseOf(name);
    const camera = camerasOf(c.mesh).at(-1)!;
    const near = camera.camDist * 0.1,
      far = camera.camDist + 2 * camera.depthRange;
    const index = spatialScreenIndex(c.mesh, camera, c.sheet);
    const next = random(11);
    const seen = { kept: 0, clipped: 0 };
    for (let face = 0; face < c.mesh.spatial!.ranges.length; face++)
      for (const triangle of trianglesOf(c, face))
        for (let i = 0; i < 12; i++) {
          const raw = [next(), next(), next()];
          const weights = raw.map((w) => w / (raw[0]! + raw[1]! + raw[2]!));
          const expected = projectedAt(c, camera, triangle, weights);
          const eye = camera.camDist - expected.view[2];
          // Leave the clip planes themselves alone: either answer is right there.
          if (Math.abs(eye - near) < 1e-6 || Math.abs(eye - far) < 1e-6) continue;
          const placed = index.drawn(face, sheetOf(c, triangle, weights));
          if (eye < near || eye > far) {
            expect(placed).toBeNull();
            seen.clipped++;
          } else {
            expect(placed!.point[0]).toBeCloseTo(expected.point[0], 6);
            expect(placed!.point[1]).toBeCloseTo(expected.point[1], 6);
            seen.kept++;
          }
        }
    expect(seen.kept).toBeGreaterThan(0);
    if (name === 'box_90' || name === 'spikes_small') expect(seen.clipped).toBeGreaterThan(0);
  });
});

describe('whether a sheet point is visible', () => {
  /**
   * The payload's own answer for coplanar paper: each cell's stack, top first
   * about its plane's normal, so the eye's side of the plane names the layer
   * it sees. Every other layer of the stack is covered there.
   */
  it.each(NAMES)('%s: a stacked cell shows its top layer and covers the rest', (name) => {
    const c = caseOf(name);
    const { model, prepared } = c;
    let covered = 0;
    for (const camera of camerasOf(c.mesh).slice(0, VIEWS.length)) {
      const index = spatialScreenIndex(c.mesh, camera, c.sheet);
      const eye = camera.center.map(
        (v, i) => v + camera.camDist * camera.rotation[6 + i]!
      ) as Point3;
      for (const cell of prepared.input.cells) {
        const plane = index.planeOf(cell.faces[0]!);
        const frame = model.plane_frames.slice(12 * plane, 12 * plane + 12);
        const top =
          spatialPlaneSide(c.mesh.spatial!.planes[plane]!, eye) === 'front'
            ? cell.faces[0]!
            : cell.faces.at(-1)!;
        // The middle of one of the cell's triangles, in the model's own frame.
        const world = [0, 1, 2].map(
          (axis) =>
            prepared.center[axis]! +
            (prepared.scale * cell.ring.reduce((s, p) => s + p[axis]!, 0)) / 3
        );
        const uv = (p: readonly number[]): Point => [
          p.reduce((s, v, i) => s + v * frame[6 + i]!, 0),
          p.reduce((s, v, i) => s + v * frame[9 + i]!, 0),
        ];
        for (const face of cell.faces) {
          const sheet = sheetOfWorld(c, face, uv(world), uv);
          const placed = index.drawn(face, sheet)!;
          expect(placed).not.toBeNull();
          const shown = index.visible(placed);
          if (face !== top) {
            expect(shown).toBe(false);
            covered++;
          } else expect(shown).toBe(index.pick(placed.point)!.face === top);
        }
      }
    }
    const stacks = prepared.input.cells.some((cell) => cell.faces.length > 1);
    expect(covered > 0).toBe(stacks);
    if (name.startsWith('pinwheel') || name === 'box_90') expect(stacks).toBe(true);
  });

  it.each(CASES)('%s: a point on a crease is one point of paper, from either face', (name) => {
    const c = caseOf(name);
    const faces = c.model.material!.faces;
    const holders = new Map<string, number[]>();
    faces.forEach((ring, f) =>
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!;
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        holders.set(key, [...(holders.get(key) ?? []), f]);
      })
    );
    let creases = 0;
    for (const camera of camerasOf(c.mesh).slice(0, VIEWS.length)) {
      const index = spatialScreenIndex(c.mesh, camera, c.sheet);
      for (const [key, shared] of holders) {
        if (shared.length !== 2) continue;
        const [a, b] = key.split(':').map(Number) as [number, number];
        for (const t of [0.25, 0.5, 0.75]) {
          const sheet: Point = [
            c.sheet[a]![0] + t * (c.sheet[b]![0] - c.sheet[a]![0]),
            c.sheet[a]![1] + t * (c.sheet[b]![1] - c.sheet[a]![1]),
          ];
          const [one, two] = shared.map((f) => index.drawn(f, sheet)!);
          expect(one).not.toBeNull();
          expect(two).not.toBeNull();
          expect(Math.hypot(one!.point[0] - two!.point[0], one!.point[1] - two!.point[1])).toBeLessThan(1e-7);
          expect(index.visible(one!)).toBe(index.visible(two!));
          // A hair across the crease, the first face still places it, on the crease.
          const dx = c.sheet[b]![0] - c.sheet[a]![0],
            dy = c.sheet[b]![1] - c.sheet[a]![1],
            length = Math.hypot(dx, dy);
          const hair = 1e-8 * c.model.span;
          const across = [1, -1]
            .map((side): Point => [
              sheet[0] + (side * hair * -dy) / length,
              sheet[1] + (side * hair * dx) / length,
            ])
            .find((p) => index.drawn(shared[1]!, p)?.sheet.every((v, i) => Math.abs(v - p[i]!) < 1e-11 * c.model.span));
          const off = index.drawn(shared[0]!, across!)!;
          expect(off).not.toBeNull();
          const fromLine =
            Math.abs((off.sheet[0] - c.sheet[a]![0]) * dy - (off.sheet[1] - c.sheet[a]![1]) * dx) / length;
          expect(fromLine).toBeLessThan(1e-11 * c.model.span);
          expect(Math.hypot(off.sheet[0] - sheet[0], off.sheet[1] - sheet[1])).toBeLessThan(1e-7 * c.model.span);
          expect(index.visible(off)).toBe(index.visible(one!));
          creases++;
        }
      }
    }
    expect(creases).toBeGreaterThan(0);
  });

  it('shows both faces of a 90° hinge along it from every side', () => {
    const c = caseOf('hinge_90');
    for (const camera of camerasOf(c.mesh).slice(0, VIEWS.length)) {
      const index = spatialScreenIndex(c.mesh, camera, c.sheet);
      const [a, b] = c.model.material!.faces[0]!.filter((v) =>
        c.model.material!.faces[1]!.includes(v)
      ) as [number, number];
      const middle: Point = [
        (c.sheet[a]![0] + c.sheet[b]![0]) / 2,
        (c.sheet[a]![1] + c.sheet[b]![1]) / 2,
      ];
      expect(index.visible(index.drawn(0, middle)!)).toBe(true);
      expect(index.visible(index.drawn(1, middle)!)).toBe(true);
    }
  });

  it('reads the plane of every face from the payload', () => {
    for (const name of NAMES) {
      const c = caseOf(name);
      const index = spatialScreenIndex(c.mesh, cameraAt(c.mesh, 0.3, -0.4), c.sheet);
      for (let f = 0; f < c.model.face_count; f++)
        expect(index.planeOf(f)).toBe(c.model.face_attr[4 * f]);
    }
  });
});

describe('the visibility rule on two sheets the test lays out', () => {
  // Two large triangles facing the eye, the second nearer by `gap` in the
  // projection's depth; sheet points apart, so neither is the other's paper.
  const camera: CameraUniforms = {
    center: [0, 0, 0],
    rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    width: 200,
    height: 200,
    camDist: 3.2,
    scale: 70,
    depthRange: 2,
  };
  const bias = spatialCreaseDepthBias(camera);
  function sheets(gap: number, samePlane: boolean, order: [number, number][] = []) {
    const c = caseOf('hinge_90');
    const near = camera.camDist - 1 / (1 / camera.camDist + gap);
    const triangle = (z: number) => [-1, -1, z, 1, -1, z, 0, 1, z];
    c.mesh.positions = Float32Array.from([...triangle(0), ...triangle(near)]);
    c.mesh.topology = {
      faceIndices: Uint32Array.from([0, 1, 2, 3, 4, 5]),
      edgeIndices: new Uint32Array(),
      edgeAssignments: new Uint8Array(),
      textureDim: 3,
    };
    const plane = (faces: number[]) => ({
      normal: [0, 0, 1] as Point3,
      origin: [0, 0, 0] as Point3,
      faces,
      groups: faces,
      orders: order,
      witnesses: [],
    });
    c.mesh.spatial = {
      ranges: [0, 3].map((faceIndexStart) => ({
        faceIndexStart,
        faceIndexCount: 3,
        edgeStart: 0,
        edgeCount: 0,
      })),
      planes: samePlane ? [plane([0, 1])] : [plane([0]), plane([1])],
      triangleFaces: [0, 1],
      edgeFaces: [],
    };
    const sheet: SheetPoint[] = [
      [0, 0],
      [100, 0],
      [50, 100],
      [200, 0],
      [300, 0],
      [250, 100],
    ];
    c.mesh.sheet = 300;
    return spatialScreenIndex(c.mesh, camera, sheet);
  }
  const middleOf = (face: number): SheetPoint => (face === 0 ? [50, 40] : [250, 40]);

  it('uses the GPU crease bias, in the projection depth unit', () => {
    const near = camera.camDist * 0.1,
      far = camera.camDist + 2 * camera.depthRange;
    expect(FOLDED_3D_CREASE_DEPTH_BIAS).toBe(1e-5);
    expect(bias).toBeCloseTo(1e-5 / ((2 * far * near) / (far - near)), 15);
  });

  it('across planes: paper nearer by less than the bias does not cover; by more, it does', () => {
    for (const [gap, shown] of [
      [0.5 * bias, true],
      [2 * bias, false],
      [-2 * bias, true],
    ] as const) {
      const index = sheets(gap, false);
      const back = index.drawn(0, middleOf(0))!;
      expect(index.visible(back)).toBe(shown);
      expect(index.visible(index.drawn(1, middleOf(1))!)).toBe(gap > -bias);
    }
  });

  it('in one plane: the layer order decides, not the depth', () => {
    // Face 0 above face 1 ([lower, upper]), though face 1 is the nearer by far.
    const index = sheets(1e3 * bias, true, [[1, 0]]);
    expect(index.visible(index.drawn(0, middleOf(0))!)).toBe(true);
    expect(index.visible(index.drawn(1, middleOf(1))!)).toBe(false);
    expect(index.pick(index.drawn(0, middleOf(0))!.point)!.face).toBe(0);
    // Unordered, the nearer one shows, as two survivors do on the GPU.
    const loose = sheets(1e3 * bias, true);
    expect(loose.visible(loose.drawn(0, middleOf(0))!)).toBe(false);
    expect(loose.visible(loose.drawn(1, middleOf(1))!)).toBe(true);
  });
});

/** The sheet point of `face` at a point of its plane, given in the plane's (u, v). */
function sheetOfWorld(
  c: Case,
  face: number,
  at: Point,
  uv: (p: readonly number[]) => Point
): Point {
  const positions = c.model.material!.positions;
  let best: { triangle: number; weights: Point3; least: number } | null = null;
  for (const triangle of trianglesOf(c, face)) {
    const corners = [0, 1, 2].map((k) =>
      uv(positions[c.mesh.topology.faceIndices[3 * triangle + k]!]!)
    ) as [Point, Point, Point];
    const weights = barycentric(...corners, at);
    if (!weights) continue;
    const least = Math.min(...weights);
    if (!best || least > best.least) best = { triangle, weights, least };
  }
  expect(best!.least).toBeGreaterThan(-1e-6);
  return sheetOf(c, best!.triangle, best!.weights);
}
