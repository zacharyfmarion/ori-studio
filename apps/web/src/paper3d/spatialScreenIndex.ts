/**
 * The 3D paper core's CPU queries behind a screen index: what is drawn at a
 * screen point, where a sheet point is drawn, and whether it is visible
 * (`implementation-plans/fold-3d-folds.md`, "The 3D paper core", Queries).
 *
 * Everything here reads one {@link projectSpatialMesh} of the mesh, the one
 * place camera maths lives, and answers from its projected triangles. The
 * index buckets those triangles in screen space, so a question visits the
 * paper near its point rather than every face: a pick, a visibility query and
 * a sheet point's place each cost what the stack under that point costs.
 *
 * **What it needs from the camera.** The eye: `center`, `rotation`, `camDist`
 * and `depthRange`, which move every projected point relative to every other
 * and the near and far planes. `scale`, `width` and `height` only place the
 * image on the page, so {@link SpatialScreenIndex.at} answers for a camera
 * that differs in those alone without a rebuild — a zoom or a resize. Any
 * other field refuses the reuse, so a principal point joins that list only
 * once it lands as an image-plane offset (`IMAGE_PLANE_FIELDS`).
 *
 * DOM-free, store-free, React-free, and pure.
 */

import {
  coveringTriangles,
  createWinner,
  faceWeights,
  type Point,
  type Point3,
  type SpreadInput,
  type SpreadPick,
  type Triangle,
  type WinnerQuery,
} from '@oristudio/layer-spread';
import {
  projectViewPoint,
  type CameraUniforms,
} from '@treemaker/origami-simulator';
import type { Folded3dMesh } from './folded3dMesh';
import {
  projectSpatialMesh,
  spatialCreaseDepthBias,
  spatialScreenWeights,
  spatialSourceWeights,
  type SpatialProjection,
} from './folded3dSpatialScene';
import {
  gridTriangles,
  prefixCounts,
  screenGrid,
  type ScreenGrid,
} from './spatialScreenGrid';

/** A point of the unfolded sheet, in the render model's `material.sheet` units. */
export type SheetPoint = readonly [number, number];

/** What is drawn at a screen point: the answer `pickSpatialMesh` gives, and its sheet point. */
export interface SpatialSheetPick {
  face: number;
  /** The material triangle, an index into `mesh.topology.faceIndices` / 3. */
  triangle: number;
  /** Perspective-correct weights on that triangle's corners. */
  weights: Point3;
  /** The projection's depth: the reciprocal eye distance, larger nearer. */
  depth: number;
  sheet: Point;
}

/** Where a sheet point of one face is drawn. */
export interface SpatialDrawnPoint {
  face: number;
  /**
   * The sheet point placed: the one asked about, or, for one that lay a hair
   * outside the face, the point of its outline beside it.
   */
  sheet: Point;
  /** Screen pixels, under the camera of the index that placed it. */
  point: Point;
  depth: number;
  /** The material triangle it lies in, and its weights there. */
  triangle: number;
  weights: Point3;
  /** The projected triangle it lies in, and its screen weights there. */
  projected: number;
  screenWeights: Point3;
}

export interface SpatialScreenIndex {
  /** The camera this index answers in. */
  readonly camera: CameraUniforms;
  /** The projection the index is built from, in the pixels of the camera it was built at. */
  readonly projection: SpatialProjection;
  /** The source plane a face lies in. */
  planeOf(face: number): number;
  /** The frontmost paper at a screen point, by the GPU's rule; null on empty paper. */
  pick(point: Point): SpatialSheetPick | null;
  /**
   * Where a sheet point of `face` is drawn, or null when the face does not
   * hold it or the near or far plane clipped it away (behind the camera).
   */
  drawn(face: number, sheet: SheetPoint): SpatialDrawnPoint | null;
  /**
   * Whether a point this index's {@link drawn} placed is the paper drawn
   * there: no nearer paper covers it. In its own plane the plane's layer
   * order decides, not depth; across planes, depth, within the GPU's crease
   * depth bias, so a point is visible where a crease drawn through it would be
   * inked. Paper that holds the same sheet point (the other face on a shared
   * crease) never covers it, but a point on a hinge is covered by either
   * plane's paper.
   */
  visible(drawn: SpatialDrawnPoint): boolean;
  /** This index under a camera that moves only the image (see the module note), or null. */
  at(camera: CameraUniforms): SpatialScreenIndex | null;
}

/** Fields that place the image without moving the eye. */
const IMAGE_PLANE_FIELDS: ReadonlySet<string> = new Set([
  'scale',
  'width',
  'height',
]);

/** Two sheet points this close, as a fraction of the sheet's span, are one point of paper. */
const SAME_SHEET_POINT = 1e-7;

interface IndexCore {
  mesh: Folded3dMesh;
  built: CameraUniforms;
  projection: SpatialProjection;
  sheet: readonly SheetPoint[];
  grid: ScreenGrid;
  win: WinnerQuery;
  planeOf: Int32Array;
  /** Per material triangle, its first projected triangle; one more than the triangle count. */
  firstProjected: Int32Array;
  /** Per face, its material triangles as a one-face spread input, built on first use. */
  faceInputs: (SpreadInput | undefined)[];
  depthBias: number;
  sameSheet: number;
  /** Per material triangle, its sheet bounds: `minX, minY, maxX, maxY`. */
  sheetBoxes: Float64Array;
}

/** A pixel map between the index's camera and the one it answers in: `live = origin + scale * (built - builtOrigin)`. */
interface ImageMap {
  builtOrigin: Point;
  origin: Point;
  scale: Point;
}

/**
 * Index `mesh` as drawn under `camera`.
 *
 * `sheet` is each material vertex's sheet point — the render model's
 * `material.sheet`, whose order the spatial mesh's first vertices keep.
 * `mesh.positions` are taken as drawn, so a spread is a posed mesh, as
 * {@link projectSpatialMesh} takes it.
 */
export function spatialScreenIndex(
  mesh: Folded3dMesh,
  camera: CameraUniforms,
  sheet: readonly SheetPoint[]
): SpatialScreenIndex {
  const projection = projectSpatialMesh(mesh, camera);
  const spatial = mesh.spatial!;
  const { faceIndices } = mesh.topology;
  for (const v of faceIndices)
    if (v >= sheet.length) throw new Error('Sheet points do not match the mesh');
  const planeOf = new Int32Array(spatial.ranges.length).fill(-1);
  spatial.planes.forEach((plane, p) =>
    plane.faces.forEach((face) => {
      planeOf[face] = p;
    })
  );
  const firstProjected = prefixCounts(
    faceIndices.length / 3,
    projection.sourceTriangles
  );
  const sheetBoxes = new Float64Array((faceIndices.length / 3) * 4);
  for (let t = 0; t < faceIndices.length / 3; t++) {
    const corners = [0, 1, 2].map((k) => sheet[faceIndices[3 * t + k]!]!);
    sheetBoxes[4 * t] = Math.min(...corners.map((p) => p[0]));
    sheetBoxes[4 * t + 1] = Math.min(...corners.map((p) => p[1]));
    sheetBoxes[4 * t + 2] = Math.max(...corners.map((p) => p[0]));
    sheetBoxes[4 * t + 3] = Math.max(...corners.map((p) => p[1]));
  }
  const core: IndexCore = {
    mesh,
    built: camera,
    projection,
    sheet,
    grid: screenGrid(projection.projected.positions, projection.projected.triangles),
    win: createWinner(projection.projected.visibility),
    planeOf,
    firstProjected,
    faceInputs: [],
    depthBias: spatialCreaseDepthBias(camera),
    sameSheet: SAME_SHEET_POINT * Math.max(mesh.sheet, 1e-12),
    sheetBoxes,
  };
  return view(core, camera, null);
}

function view(
  core: IndexCore,
  camera: CameraUniforms,
  map: ImageMap | null
): SpatialScreenIndex {
  const toBuilt = (p: Point): Point =>
    map
      ? [
          map.builtOrigin[0] + (p[0] - map.origin[0]) / map.scale[0],
          map.builtOrigin[1] + (p[1] - map.origin[1]) / map.scale[1],
        ]
      : p;
  const toLive = (p: Point): Point =>
    map
      ? [
          map.origin[0] + (p[0] - map.builtOrigin[0]) * map.scale[0],
          map.origin[1] + (p[1] - map.builtOrigin[1]) * map.scale[1],
        ]
      : p;
  return {
    camera,
    projection: core.projection,
    planeOf: (face) => core.planeOf[face] ?? -1,
    pick: (point) => pick(core, toBuilt(point)),
    drawn: (face, sheet) => {
      const placed = drawn(core, face, sheet);
      return placed && { ...placed, point: toLive(placed.point) };
    },
    visible: (placed) => visible(core, placed, toBuilt(placed.point)),
    at: (next) => {
      if (!sameEye(core.built, next)) return null;
      const built = imageFrame(core.built),
        live = imageFrame(next);
      const scale: Point = [
        live.unit[0] / built.unit[0],
        live.unit[1] / built.unit[1],
      ];
      if (!scale.every((s) => Number.isFinite(s) && s !== 0)) return null;
      return view(core, next, {
        builtOrigin: built.origin,
        origin: live.origin,
        scale,
      });
    },
  };
}

function pick(core: IndexCore, point: Point): SpatialSheetPick | null {
  const picked = core.win(covering(core, point));
  if (!picked) return null;
  const weights = spatialSourceWeights(
    core.projection,
    picked.triangle,
    picked.weights
  );
  const triangle = core.projection.sourceTriangles[picked.triangle]!;
  return {
    face: picked.face,
    triangle,
    weights,
    depth: picked.depth,
    sheet: sheetPointOf(core, triangle, weights),
  };
}

function drawn(
  core: IndexCore,
  face: number,
  sheet: SheetPoint
): SpatialDrawnPoint | null {
  const input = faceInput(core, face);
  if (!input) return null;
  const hit = faceWeights(input, face, [sheet[0], sheet[1]]);
  if (!hit) return null;
  const range = core.mesh.spatial!.ranges[face]!;
  const triangle = range.faceIndexStart / 3 + input.triangles.indexOf(hit.ids);
  // Onto the triangle: a point the face holds only within the sheet
  // tolerance is placed on its outline, never past a clip edge.
  const clamped = hit.weights.map((w) => Math.max(w, 0));
  const total = clamped.reduce((s, w) => s + w, 0);
  const weights = clamped.map((w) => w / total) as Point3;
  const { positions, triangles } = core.projection.projected;
  for (
    let projected = core.firstProjected[triangle]!;
    projected < core.firstProjected[triangle + 1]!;
    projected++
  ) {
    const screenWeights = spatialScreenWeights(
      core.projection,
      projected,
      weights
    );
    if (!screenWeights) continue;
    const at = [0, 1, 2].map((axis) =>
      triangles[projected]!.reduce(
        (s, v, k) => s + screenWeights[k]! * positions[v]![axis]!,
        0
      )
    );
    return {
      face,
      sheet: sheetPointOf(core, triangle, weights),
      point: [at[0]!, at[1]!],
      depth: at[2]!,
      triangle,
      weights,
      projected,
      screenWeights,
    };
  }
  return null;
}

/**
 * A sheet point is one point of paper however many faces hold it: on a
 * crease, both faces it divides, and every holder is at the same depth. So it
 * is visible when no plane draws other paper nearer there, and in every plane
 * that holds it the layer order leaves a holder on top. Within one plane any
 * holder will do: either face of a 180° fold can show its edge. Across planes
 * each one must: a hinge is inked only where both of its planes leave it
 * uncovered (`spatialInkOwnership`), so coplanar paper in either plane buries
 * it, whatever the other plane shows.
 *
 * `own` stays a candidate even where `covering` misses its triangle (roundoff
 * on a sliver past the pick's tolerance), so its own plane is always one the
 * order is asked about, rather than one passed for want of a candidate.
 *
 * Where a plane's order blocks every layer at the point (a cycle), the GPU
 * falls back to depth: it fills with the nearest layer and inks the creases
 * of every layer level with it (`spatialMeshRenderer`, the cycle's ink mask),
 * and the vector scene's line clipper does the same. Level paper is not
 * nearer paper, so each of those layers is visible here, as its creases are,
 * though a pick returns only one of them.
 */
function visible(
  core: IndexCore,
  placed: SpatialDrawnPoint,
  point: Point
): boolean {
  const own: SpreadPick = {
    face: placed.face,
    triangle: placed.projected,
    weights: placed.screenWeights,
    depth: placed.depth,
  };
  // The face's own other triangles stay in: a spread can lay a face over itself.
  const candidates = [own, ...covering(core, point)];
  const holders = new Set(
    candidates.filter((c) => c === own || samePaper(core, c, placed.sheet))
  );
  const planes = new Map<number, SpreadPick[]>();
  for (const c of candidates) {
    const plane = core.planeOf[c.face]!;
    const group = planes.get(plane);
    if (group) group.push(c);
    else planes.set(plane, [c]);
  }
  // What each plane draws here, by the GPU's rule, hides the point when it
  // is other paper nearer by more than the crease bias: across planes that
  // is the depth test, in one plane an unordered neighbour (an outline, or a
  // spread). Paper level with it never hides it.
  const limit = own.depth + core.depthBias;
  for (const group of planes.values()) {
    const shown = core.win(group);
    if (shown && !holders.has(shown) && shown.depth > limit) return false;
  }
  // In each plane that holds it, the layer order hides it whatever the depths
  // say. Holders taken as infinitely near and other paper as infinitely far,
  // only the order can keep every holder from winning.
  for (const group of planes.values()) {
    if (!group.some((c) => holders.has(c))) continue;
    const top = core.win(
      group.map((c) => ({
        ...c,
        depth: holders.has(c) ? Infinity : -Infinity,
      }))
    );
    if (top?.depth !== Infinity) return false;
  }
  return true;
}

/** Whether a candidate is the paper of `sheet`: its own sheet point there is that one. */
function samePaper(core: IndexCore, c: SpreadPick, sheet: Point): boolean {
  const triangle = core.projection.sourceTriangles[c.triangle]!;
  const box = core.sheetBoxes,
    tolerance = core.sameSheet;
  if (
    sheet[0] < box[4 * triangle]! - tolerance ||
    sheet[1] < box[4 * triangle + 1]! - tolerance ||
    sheet[0] > box[4 * triangle + 2]! + tolerance ||
    sheet[1] > box[4 * triangle + 3]! + tolerance
  )
    return false;
  const at = sheetPointOf(
    core,
    triangle,
    spatialSourceWeights(core.projection, c.triangle, c.weights)
  );
  return Math.hypot(at[0] - sheet[0], at[1] - sheet[1]) <= tolerance;
}

function covering(core: IndexCore, point: Point): SpreadPick[] {
  const ids = gridTriangles(core.grid, point);
  return ids.length
    ? coveringTriangles(core.projection.projected, point, ids)
    : [];
}

function sheetPointOf(
  core: IndexCore,
  triangle: number,
  weights: Readonly<Point3>
): Point {
  const { faceIndices } = core.mesh.topology;
  let x = 0,
    y = 0;
  for (let k = 0; k < 3; k++) {
    const p = core.sheet[faceIndices[3 * triangle + k]!]!;
    x += weights[k]! * p[0];
    y += weights[k]! * p[1];
  }
  return [x, y];
}

function faceInput(core: IndexCore, face: number): SpreadInput | null {
  const range = core.mesh.spatial!.ranges[face];
  if (!Number.isInteger(face) || !range) return null;
  let input = core.faceInputs[face];
  if (!input) {
    const { faceIndices } = core.mesh.topology;
    const triangles: Triangle[] = [];
    for (
      let i = range.faceIndexStart;
      i < range.faceIndexStart + range.faceIndexCount;
      i += 3
    )
      triangles.push([faceIndices[i]!, faceIndices[i + 1]!, faceIndices[i + 2]!]);
    // Only what `faceWeights` reads: the sheet, and this face's triangles.
    input = {
      xy: core.sheet as Point[],
      triangles,
      triangleFaces: triangles.map(() => face),
    } as unknown as SpreadInput;
    core.faceInputs[face] = input;
  }
  return input;
}

function sameEye(a: CameraUniforms, b: CameraUniforms): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (IMAGE_PLANE_FIELDS.has(key)) continue;
    const x = (a as unknown as Record<string, unknown>)[key],
      y = (b as unknown as Record<string, unknown>)[key];
    if (JSON.stringify(x) !== JSON.stringify(y)) return false;
  }
  return true;
}

/** Where a camera puts the view-space origin, and how far one view unit goes, at the depth where perspective is one. */
function imageFrame(camera: CameraUniforms): { origin: Point; unit: Point } {
  const origin = projectViewPoint([0, 0, 0], camera),
    corner = projectViewPoint([1, 1, 0], camera);
  return {
    origin,
    unit: [corner[0] - origin[0], corner[1] - origin[1]],
  };
}
