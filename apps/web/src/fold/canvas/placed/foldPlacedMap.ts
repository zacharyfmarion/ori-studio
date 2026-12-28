/**
 * The folded pane's map of a 3D state (`implementation-plans/fold-3d-folds.md`,
 * "The 3D paper core", Fold's side; "Folding a 3D model", Picking the line):
 * the {@link FoldPaneSpreadMap} contract on the 3D picture, read through the
 * core's screen index (`paper3d/spatialScreenIndex.ts`), or on the skins
 * fallback through the skins the eye sees (`foldPlacedPictureQueries.ts`), at
 * the camera the frame on screen was drawn with (`onFrame`'s, #702). `under`, `sheet` and
 * `segment` are what the picks, the hover, the overlays and the letters read;
 * `planeOf` and `visible` are what a 3D state adds to them.
 *
 * **Its frame is the pane's**, the frame the 2D camera draws
 * (`CpSurfacePaperFrame.view`): a drawn pixel is placed where the 2D camera
 * puts that pixel. Pan, zoom and a turn of the 2D camera move the 3D picture
 * with the 2D frame (the principal point, the scale and the roll,
 * `foldPlacedCamera`), so where a point of the paper lies in the pane's frame
 * depends only on the orbit and the mesh: projected sheet units, one per sheet
 * unit at the pivot's depth. The map is built once per settled orbit and never
 * on pan or zoom; and anew when the layers' spread moves the paper (the mesh
 * drawn, `FoldPlacedDrawn.mesh`).
 *
 * A plane's own frame (`fromPlane`, `toPlane`) is the plane at rest: with the
 * layers spread, its layers stand a little off it, each by its own amount.
 *
 * Faces and planes are the render model's (`FoldSpatialScene.render`), its
 * planes the state's own (Fold's plane index is the render model's). Sheet
 * points are Fold's; the material's are the kernel's, through the payload's
 * `model_to_kernel`.
 *
 * Pure: no React, no DOM, no worker.
 */
import {
  cursorRay,
  projectViewPoint,
  toViewSpace,
  type CameraUniforms,
} from '@treemaker/origami-simulator';
import type { Point } from '../../../lib/geometry';
import { faceNormal, planeFrame } from '../../../paper3d/folded3dModelReader';
import { toSimBasis, type Folded3dMesh } from '../../../paper3d/folded3dMesh';
import type { FoldPaperSide, SheetPoint } from '../../document/foldSequenceDocument';
import type { FoldPlaneFrame, FoldSpatialScene } from '../../engine/foldEngineSpatialWire';
import type { FoldDrawnPoint, FoldPaneSpreadMap } from '../foldPaneSpreadMap';
import { sheetGrid } from '../sheetGrid';
import type { FoldPlacedMesh } from './foldPlacedMesh';
import {
  foldMaterialQueries,
  foldSkinsQueries,
  type FoldPictureDrawn,
} from './foldPlacedPictureQueries';
import {
  applyMat3,
  dot,
  foldTableShrink,
  kernelToModel,
  type FoldKernelFrame,
  type FoldPlacedPivot,
  type Vec3,
} from './foldPlacedCamera';

/** The frame on screen, as the 3D layer drew it: what the map is built at. */
export interface FoldPlacedDrawn {
  /** The camera the frame was drawn with (`Folded3dMeshRuntime`'s `onFrame`, or the main-thread picture's). */
  camera: CameraUniforms;
  /** The pivot the camera was asked about (`foldMeshPivot`): where the pane's frame and the picture meet. */
  pivot: FoldPlacedPivot;
  /** The 2D camera's turn on screen, radians: the angle of its frame's x axis in device px. */
  turn: number;
  /**
   * The mesh as the frame drew it: the state's own (`FoldPlacedMesh.mesh`),
   * or, with its layers spread, the spread mesh posed at the amount drawn
   * (`foldPosedMesh`). The same faces either way; the map finds them where
   * they are drawn.
   */
  mesh: Folded3dMesh;
}

/** A face's paper at a place in space: the face, and its own sheet point there. */
export interface FoldPaperAt {
  face: number;
  sheet: SheetPoint;
}

/** The paper drawn at a point of the pane. */
export interface FoldPlacedPaper {
  /** The render model's face. */
  face: number;
  plane: number;
  /** Fold's sheet point there. */
  sheet: SheetPoint;
  /** The side of the face that faces the eye there. */
  seen: FoldPaperSide;
}

export interface FoldPlacedMap extends FoldPaneSpreadMap {
  /** Which picture it reads: the material mesh, or the skins fallback (`foldPlacedPictureQueries`). */
  readonly kind: FoldPlacedMesh['kind'];
  readonly kernel: FoldKernelFrame;
  /** How many planes the state's paper lies in. */
  readonly planes: number;
  /** The frontmost paper at a point of the pane, by the GPU's rule; null off the paper. */
  paperAt(drawn: Point): FoldPlacedPaper | null;
  /** The faces whose paper holds a sheet point (two along a crease), in face order. */
  facesAt(sheet: SheetPoint): number[];
  /**
   * The paper at the place in space where `face` holds `sheet`: every face
   * whose paper passes through that place — inside it, along an edge or at a
   * corner — with its own sheet point there, in face order; `face` among
   * them. Where faces of several planes meet, each of those planes passes
   * through the place. Empty when `face` does not hold `sheet`.
   */
  touching(face: number, sheet: SheetPoint): FoldPaperAt[];
  /** The faces of one plane. */
  planeFaces(plane: number): readonly number[];
  /** A face's outline in Fold's sheet points. */
  faceRing(face: number): readonly SheetPoint[];
  /** The side of a face that faces the eye, at its middle. */
  seen(face: number): FoldPaperSide;
  /** Whether a face's front faces its plane's render frame up (the side its cells' stacks read from). */
  facesUp(face: number): boolean;
  /** Whether the eye sees a plane from the side its render frame calls up (its cell stacks' top). */
  seesUp(plane: number): boolean;
  /** Where the pane draws a sheet point on paper of `plane`; null when no face of that plane holds it. */
  sheetIn(plane: number, sheet: SheetPoint): Point | null;
  /**
   * Where the pane draws a sheet point of one face, where the frame drew that
   * face (with the layers spread, its own layer's place); null when the face
   * does not hold it, or it lies behind the eye.
   */
  sheetOn(face: number, sheet: SheetPoint): Point | null;
  /** Whether one face's paper at a sheet point is the paper drawn there: no nearer paper covers it. */
  visibleOn(face: number, sheet: SheetPoint): boolean;
  /** Whether the paper of `plane` at a sheet point is drawn there; false when none of that plane holds it. */
  visibleIn(plane: number, sheet: SheetPoint): boolean;
  /** Where the pane draws a point of a plane given in its frame (Fold's, `FoldPlaneFrame`); null behind the eye. */
  fromPlane(frame: FoldPlaneFrame, point: Point): Point | null;
  /** Where the line of sight through a point of the pane meets a plane, in its frame; null when it never does in front of the eye. */
  toPlane(frame: FoldPlaneFrame, drawn: Point): Point | null;
  /** A sheet point strictly inside a face, beside `near`: what a 3D step names its face by (`on`). */
  inside(face: number, near: SheetPoint): SheetPoint;
}

/** A pixel of the drawn frame in the pane's frame, and back (see the module notes). */
export interface FoldPlacedPixels {
  toPane(px: readonly [number, number]): Point;
  toDrawn(point: Point): [number, number];
}

/**
 * The pane's frame against the drawn frame's pixels. The 2D camera draws a
 * point `q` of its frame at `origin + E q`, with `E = s R(turn) diag(1, −1)`;
 * the 3D camera draws the pivot at its principal point, and one pane unit at
 * the pivot's depth is `scale · kernelPerUnit · shrink` drawn pixels
 * (`foldPlacedCamera`'s zoom correction). So a drawn pixel's place in the
 * pane's frame is the pivot's plus that offset turned back.
 */
export function foldPlacedPixels(drawn: FoldPlacedDrawn): FoldPlacedPixels {
  const { camera, pivot, turn } = drawn;
  const unit = camera.scale * pivot.kernelPerUnit * foldTableShrink(pivot);
  const cx = camera.width / 2 + (camera.principal?.[0] ?? 0);
  const cy = camera.height / 2 + (camera.principal?.[1] ?? 0);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const [px, py] = pivot.display;
  return {
    toPane: ([x, y]) => {
      const dx = (x - cx) / unit;
      const dy = (y - cy) / unit;
      return { x: px + c * dx + s * dy, y: py + s * dx - c * dy };
    },
    toDrawn: ({ x, y }) => {
      const qx = x - px;
      const qy = y - py;
      return [cx + unit * (c * qx + s * qy), cy + unit * (s * qx - c * qy)];
    },
  };
}

/** A point of a plane's frame (Fold's, `FoldPlaneFrame`) in the model frame. */
export function foldPlanePoint(frame: FoldPlaneFrame, [x, y]: readonly [number, number]): Vec3 {
  return [
    frame.origin[0] + x * frame.u[0] + y * frame.v[0],
    frame.origin[1] + x * frame.u[1] + y * frame.v[1],
    frame.origin[2] + x * frame.u[2] + y * frame.v[2],
  ];
}

/** A model point in the mesh's basis (the renderer's, relative to the mesh's centroid). */
function modelToMesh(built: Pick<FoldPlacedMesh, 'kernel' | 'centroid'>, model: Vec3): Vec3 {
  const { kernel, centroid } = built;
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
}

/**
 * Where the pane draws a point of the model frame in the frame `drawn` of
 * the mesh `built` (its kernel and centroid): a point in space, on paper or
 * not, through the camera that frame used. Null behind the eye.
 */
export function foldPlacedModelProjector(
  drawn: FoldPlacedDrawn,
  built: Pick<FoldPlacedMesh, 'kernel' | 'centroid'>
): (model: Vec3) => Point | null {
  const pixels = foldPlacedPixels(drawn);
  const { camera } = drawn;
  return (model) => {
    const view = toViewSpace(...modelToMesh(built, model), camera);
    if (camera.camDist - view[2] <= 1e-9 * camera.camDist) return null;
    return pixels.toPane(projectViewPoint(view, camera));
  };
}

/** Fold's sheet point of a material (kernel) sheet point, and back. */
function sheetFrames(kernel: FoldKernelFrame): {
  toFold: (material: readonly number[]) => SheetPoint;
  toMaterial: (sheet: SheetPoint) => SheetPoint;
} {
  const { scale, linear, offset } = kernel;
  return {
    toFold: (material) => {
      const model = kernelToModel(kernel, [material[0] ?? 0, material[1] ?? 0, 0]);
      return [model[0], model[1]];
    },
    toMaterial: ([x, y]) => {
      const k = applyMat3(linear, [x * scale, y * scale, 0]);
      return [k[0] + offset[0], k[1] + offset[1]];
    },
  };
}

/** A sheet point this close to a face's outline, in sheet units, is on it. */
const ON_FACE = 1e-7;
/** How far toward its middle a point naming a face is taken, as a share of the way. */
const INSIDE_SHARE = 0.01;

function insideConvexRing(
  ring: readonly SheetPoint[],
  [x, y]: SheetPoint,
  epsilon: number
): boolean {
  let sign = 0;
  for (let k = 0; k < ring.length; k += 1) {
    const [ax, ay] = ring[k]!;
    const [bx, by] = ring[(k + 1) % ring.length]!;
    const length = Math.hypot(bx - ax, by - ay);
    if (!(length > 0)) continue;
    const cross = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / length;
    if (Math.abs(cross) <= epsilon) continue;
    const side = Math.sign(cross);
    if (sign === 0) sign = side;
    else if (side !== sign) return false;
  }
  return ring.length >= 3;
}

/**
 * A face as the flat paper it is, in the model frame: one corner's sheet
 * point and place, and where the sheet's x and y axes run from there. Paper
 * does not stretch, so one isometry takes the face's sheet into space.
 */
interface FaceSpace {
  corner: SheetPoint;
  at: Vec3;
  ex: Vec3;
  ey: Vec3;
}

/** Off a face's plane by more than this, in the model frame's units (the sheet's), a place is not on its paper. */
const OFF_PAPER = 1e-7;

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** `x · a + y · b`. */
const combine = (a: Vec3, x: number, b: Vec3, y: number): Vec3 => [
  a[0] * x + b[0] * y,
  a[1] * x + b[1] * y,
  a[2] * x + b[2] * y,
];

/** A face's {@link FaceSpace}, from its corners' sheet points and places; null for a face with no area. */
function faceSpace(ring: readonly SheetPoint[], places: readonly Vec3[]): FaceSpace | null {
  const corner = ring[0];
  const at = places[0];
  if (!corner || !at || ring.length < 3 || places.length !== ring.length) return null;
  // The corner farthest from the first, then the one farthest off the line through both: the edges that pin the axes best.
  const from = (k: number): SheetPoint => [ring[k]![0] - corner[0], ring[k]![1] - corner[1]];
  let far = 0;
  for (let k = 1; k < ring.length; k += 1)
    if (Math.hypot(...from(k)) > Math.hypot(...from(far))) far = k;
  const e1 = from(far);
  let wide = 0;
  let area = 0;
  for (let k = 1; k < ring.length; k += 1) {
    const [x, y] = from(k);
    const cross = Math.abs(e1[0] * y - e1[1] * x);
    if (cross > area) [wide, area] = [k, cross];
  }
  if (!(area > 1e-12)) return null;
  const e2 = from(wide);
  const p1 = minus(places[far]!, at);
  const p2 = minus(places[wide]!, at);
  // The sheet's axes in space: the corner's two edges, `e1 → p1` and `e2 → p2`, solved for where (1, 0) and (0, 1) go.
  const det = e1[0] * e2[1] - e1[1] * e2[0];
  return {
    corner,
    at,
    ex: combine(p1, e2[1] / det, p2, -e1[1] / det),
    ey: combine(p1, -e2[0] / det, p2, e1[0] / det),
  };
}

/** Where a face's sheet point lies in space. */
function placeOn(space: FaceSpace, [x, y]: SheetPoint): Vec3 {
  const offset = combine(space.ex, x - space.corner[0], space.ey, y - space.corner[1]);
  return [space.at[0] + offset[0], space.at[1] + offset[1], space.at[2] + offset[2]];
}

/** The face's sheet point at a place in space; null when the place is off the face's plane. */
function sheetAt(space: FaceSpace, place: Vec3): SheetPoint | null {
  const d = minus(place, space.at);
  const [xx, xy, yy] = [dot(space.ex, space.ex), dot(space.ex, space.ey), dot(space.ey, space.ey)];
  const det = xx * yy - xy * xy;
  if (!(det > 0)) return null;
  const [px, py] = [dot(space.ex, d), dot(space.ey, d)];
  const a = (yy * px - xy * py) / det;
  const b = (xx * py - xy * px) / det;
  const off = Math.hypot(...minus(d, combine(space.ex, a, space.ey, b)));
  return off <= OFF_PAPER ? [space.corner[0] + a, space.corner[1] + b] : null;
}

/** A sheet point this near one of a face's corners is that corner, exactly. */
function atCorner(ring: readonly SheetPoint[], sheet: SheetPoint): SheetPoint {
  return (
    ring.find((corner) => Math.hypot(corner[0] - sheet[0], corner[1] - sheet[1]) <= ON_FACE) ??
    sheet
  );
}

/**
 * The map of `scene`'s 3D picture as the frame `drawn` shows it: on the
 * material mesh through the core's screen index, and on the skins fallback
 * through the skins the eye sees (`foldPlacedPictureQueries`). Null for a
 * scene with no material, which the engine always sends. `built` names the
 * frames (kernel, centroid) and the path; the paper is where `drawn.mesh`
 * has it.
 */
export function foldPlacedMap(
  scene: FoldSpatialScene,
  built: FoldPlacedMesh,
  drawn: FoldPlacedDrawn
): FoldPlacedMap | null {
  const { kernel } = built;
  const { mesh } = drawn;
  const render = scene.render;
  const material = render.material;
  if (!material) return null;
  const index =
    built.kind === 'material'
      ? foldMaterialQueries(render, mesh, drawn.camera)
      : foldSkinsQueries(render, mesh, drawn.camera, built.centroid);
  if (!index) return null;
  const frames = sheetFrames(kernel);
  const pixels = foldPlacedPixels(drawn);
  const faceCount = render.face_count;

  // Each face's ring in Fold's sheet points, its sheet bounds, and its plane.
  const rings = material.faces.map((ring) =>
    ring.map((v) => frames.toFold(material.sheet[v] ?? [0, 0]))
  );
  const boxes = rings.map((ring) => {
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
  });
  const planes = Math.max(0, render.plane_count);
  const faces: number[][] = Array.from({ length: planes }, () => []);
  for (let face = 0; face < faceCount; face += 1) faces[index.planeOf(face)]?.push(face);

  // The eye, in the mesh's basis (the renderer's, centroid-relative): the
  // view's depth axis, the rotation's third row, at the eye's distance.
  const { camera } = drawn;
  const back: Vec3 = [camera.rotation[6], camera.rotation[7], camera.rotation[8]];
  const eye: Vec3 = [
    camera.center[0] + back[0] * camera.camDist,
    camera.center[1] + back[1] * camera.camDist,
    camera.center[2] + back[2] * camera.camDist,
  ];
  const facing = (normal: Vec3, at: Vec3): boolean =>
    dot(toSimBasis([normal[0], normal[1], normal[2]]), [
      eye[0] - at[0],
      eye[1] - at[1],
      eye[2] - at[2],
    ]) > 0;
  const middleOf = (face: number): Vec3 => {
    const ring = material.faces[face] ?? [];
    const sum = ring.reduce<[number, number, number]>(
      (s, v) => {
        const p = index.vertex(v);
        return [s[0] + p[0], s[1] + p[1], s[2] + p[2]];
      },
      [0, 0, 0]
    );
    const n = Math.max(1, ring.length);
    return [sum[0] / n, sum[1] / n, sum[2] / n];
  };
  const seenOf: (FoldPaperSide | undefined)[] = [];
  const seen = (face: number): FoldPaperSide =>
    (seenOf[face] ??= facing(faceNormal(render, face), middleOf(face)) ? 'front' : 'back');
  const seesUp = (plane: number): boolean => {
    const at = faces[plane]?.[0];
    return at === undefined ? true : facing(planeFrame(render, plane).up, middleOf(at));
  };

  // The faces near a sheet point: their sheet bounds, widened by what `facesAt` counts as on a face.
  const grid = sheetGrid(boxes, ON_FACE);
  const facesAt = (sheet: SheetPoint): number[] => {
    const holding: number[] = [];
    for (const face of grid(sheet)) {
      const box = boxes[face]!;
      if (
        sheet[0] < box[0] - ON_FACE ||
        sheet[0] > box[2] + ON_FACE ||
        sheet[1] < box[1] - ON_FACE ||
        sheet[1] > box[3] + ON_FACE
      )
        continue;
      if (insideConvexRing(rings[face]!, sheet, ON_FACE)) holding.push(face);
    }
    return holding.sort((a, b) => a - b);
  };
  // Each face as flat paper in the model frame, read the first time it is asked for: the state's own places, not the layers' spread.
  const spaces: (FaceSpace | null | undefined)[] = [];
  const spaceOf = (face: number): FaceSpace | null => {
    let space = spaces[face];
    if (space === undefined) {
      const places = (material.faces[face] ?? []).map((v) =>
        kernelToModel(kernel, material.positions[v] ?? [0, 0, 0])
      );
      space = faceSpace(rings[face] ?? [], places);
      spaces[face] = space;
    }
    return space;
  };
  const touching = (face: number, sheet: SheetPoint): FoldPaperAt[] => {
    const space = face >= 0 && face < faceCount ? spaceOf(face) : null;
    if (!space || !insideConvexRing(rings[face] ?? [], sheet, ON_FACE)) return [];
    const place = placeOn(space, sheet);
    // The paper holding the same sheet point is joined to it there; any other paper only passes through the place.
    const holding = new Set(facesAt(sheet));
    const out: FoldPaperAt[] = [];
    for (let other = 0; other < faceCount; other += 1) {
      if (holding.has(other)) {
        out.push({ face: other, sheet });
        continue;
      }
      const each = spaceOf(other);
      const ring = rings[other] ?? [];
      const at = each ? sheetAt(each, place) : null;
      if (at && insideConvexRing(ring, at, ON_FACE))
        out.push({ face: other, sheet: atCorner(ring, at) });
    }
    return out;
  };
  const placedOn = (face: number, sheet: SheetPoint): FoldPictureDrawn | null =>
    index.drawn(face, frames.toMaterial(sheet));
  const toPane = (placed: FoldPictureDrawn | null): Point | null =>
    placed ? pixels.toPane(placed.point) : null;
  const drawnOn = (holders: readonly number[], sheet: SheetPoint): Point | null => {
    for (const face of holders) {
      const at = toPane(placedOn(face, sheet));
      if (at) return at;
    }
    return null;
  };
  const visibleOn = (holders: readonly number[], sheet: SheetPoint): boolean => {
    for (const face of holders) {
      const placed = placedOn(face, sheet);
      if (placed) return placed.visible();
    }
    return false;
  };

  const paperAt = (point: Point): FoldPlacedPaper | null => {
    const hit = index.pick(pixels.toDrawn(point));
    if (!hit) return null;
    return {
      face: hit.face,
      plane: index.planeOf(hit.face),
      sheet: frames.toFold(hit.sheet),
      seen: facing(faceNormal(render, hit.face), hit.at) ? 'front' : 'back',
    };
  };

  // A point of a plane's frame in the mesh's basis, and back.
  const planeToMesh = (frame: FoldPlaneFrame, point: readonly [number, number]): Vec3 =>
    modelToMesh(built, foldPlanePoint(frame, point));
  const project = foldPlacedModelProjector(drawn, built);
  const meshToModel = (p: Vec3): Vec3 =>
    kernelToModel(kernel, [
      p[0] + built.centroid[0],
      -p[2] + built.centroid[1],
      p[1] + built.centroid[2],
    ]);

  const map: FoldPlacedMap = {
    kind: built.kind,
    kernel,
    planes,
    perspective: true,
    paperAt,
    facesAt,
    touching,
    planeFaces: (plane) => faces[plane] ?? [],
    faceRing: (face) => rings[face] ?? [],
    seen,
    facesUp: (face) =>
      face >= 0 &&
      face < faceCount &&
      dot(faceNormal(render, face), planeFrame(render, index.planeOf(face)).up) > 0,
    seesUp,
    sheet: (point) => drawnOn(facesAt(point), point),
    sheetIn: (plane, point) =>
      drawnOn(
        facesAt(point).filter((face) => index.planeOf(face) === plane),
        point
      ),
    sheetOn: (face, point) => toPane(placedOn(face, point)),
    visibleOn: (face, point) => placedOn(face, point)?.visible() ?? false,
    segment: (ends, [a, b]) => [map.sheet(ends[0]) ?? a, map.sheet(ends[1]) ?? b],
    under: (point): FoldDrawnPoint | null => {
      const paper = paperAt(point);
      // No flat scene frame: the point is where it is drawn.
      return paper ? { face: paper.face, scene: point, sheet: paper.sheet } : null;
    },
    planeOf: (face) => index.planeOf(face),
    visible: (point) => visibleOn(facesAt(point), point),
    visibleIn: (plane, point) =>
      visibleOn(
        facesAt(point).filter((face) => index.planeOf(face) === plane),
        point
      ),
    fromPlane: (frame, point) => project(foldPlanePoint(frame, [point.x, point.y])),
    toPlane: (frame, point) => {
      const [px, py] = pixels.toDrawn(point);
      const ray = cursorRay({ x: px, y: py }, camera);
      const origin = planeToMesh(frame, [0, 0]);
      const up = toSimBasis(applyMat3(kernel.linear, frame.up));
      const along = dot(ray.direction, up);
      if (Math.abs(along) < 1e-12) return null;
      const t =
        dot([origin[0] - ray.origin[0], origin[1] - ray.origin[1], origin[2] - ray.origin[2]], up) /
        along;
      if (!(t > 0)) return null;
      const model = meshToModel([
        ray.origin[0] + t * ray.direction[0],
        ray.origin[1] + t * ray.direction[1],
        ray.origin[2] + t * ray.direction[2],
      ]);
      const rel: Vec3 = [
        model[0] - frame.origin[0],
        model[1] - frame.origin[1],
        model[2] - frame.origin[2],
      ];
      return { x: dot(rel, frame.u), y: dot(rel, frame.v) };
    },
    inside: (face, near) => {
      const ring = rings[face] ?? [];
      const n = Math.max(1, ring.length);
      const middle = ring.reduce<[number, number]>(
        (s, p) => [s[0] + p[0] / n, s[1] + p[1] / n],
        [0, 0]
      );
      return [
        near[0] + (middle[0] - near[0]) * INSIDE_SHARE,
        near[1] + (middle[1] - near[1]) * INSIDE_SHARE,
      ];
    },
  };
  return map;
}
