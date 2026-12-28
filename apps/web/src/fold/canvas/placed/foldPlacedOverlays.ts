/**
 * The tool's overlays on a 3D state (`implementation-plans/fold-3d-folds.md`,
 * "The 3D paper core", step 6; "Folding a 3D model"): what the flat painter
 * draws into the paper on a flat state, on the 3D picture instead.
 *
 * - **On the mesh** (the core's per-face fills, #702): the moving set's tint
 *   — its picked plane's faces cut at the fold line, paper it carries off the
 *   plane whole — the layers a tuck may go against, paper of other planes
 *   than the picks' dimmed a little, and a refused fold's faces in refused
 *   ink. They turn with the model in every frame of an orbit and lie on the
 *   paper wherever the layers' spread puts it, on either drawer: the
 *   main-thread picture cuts its faces where the GPU cuts them
 *   (`foldPlacedCpuScene`).
 * - **Over the picture**: the located line, placed face by face where the
 *   frame on screen drew each face's paper (`FoldPlacedMap.sheetOn`), so it
 *   lies on the spread paper as drawn.
 *
 * Pure: no React, no store, no engine.
 */
import { TINT } from '../../../cp-workspace/renderer/fillTint';
import type { Point } from '../../../lib/geometry';
import type { Rgba } from '../../../cp-workspace/renderer/types';
import { FOLDED_3D_FACE_ATTR_STRIDE } from '../../../engine/oristudioCpTypes';
import { toSimBasis } from '../../../paper3d/folded3dMesh';
import type {
  SpatialFaceClip,
  SpatialFaceFill,
  SpatialFaceFills,
} from '../../../paper3d/spatialFaceFills';
import type { FoldModelLine, SheetPoint } from '../../document/foldSequenceDocument';
import type { FoldPlaneFrame } from '../../engine/foldEngineSpatialWire';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import { lineAcrossPaper } from '../../tools/foldStepBuilder';
import { applyIsometry, chordOfConvex, invertIsometry, pointOnLine } from '../foldCanvasGeometry';
import type { FoldPaneSpreadMap } from '../foldPaneSpreadMap';
import type { FoldPickIndex } from '../foldPicking';
import { applyMat3, dot, type FoldKernelFrame, type Vec3 } from './foldPlacedCamera';
import type { FoldPlacedMap } from './foldPlacedMap';

/** How far paper of other planes is mixed toward the pane's ground once a plane is picked: a little. */
export const FOLD_OTHER_PLANES_DIM = 0.35;

/**
 * A line located on the picked plane (in its frame, the index's scene frame)
 * across that plane's paper, where the pane draws the plane at rest; null off
 * the paper, or for an index of no plane.
 */
export function foldPlacedLocatedLine(
  index: FoldPickIndex,
  sceneLine: FoldModelLine
): [Point, Point] | null {
  const toPane = index.placed?.toPane;
  const across = toPane ? lineAcrossPaper(index, sceneLine) : null;
  if (!toPane || !across) return null;
  const a = toPane(across[0]);
  const b = toPane(across[1]);
  return a && b ? [a, b] : null;
}

/**
 * The same line face by face, on the paper as the frame on screen drew it:
 * across each of the plane's cells, on the face of its stack the eye sees
 * there (the top of the stack where none is seen, as under paper of another
 * plane), placed through that face (`FoldPlacedMap.sheetOn`). With the layers
 * at rest every face of a stack lies in the plane and the pieces join into
 * the line across the paper; with them spread, each piece lies on its own
 * layer, which one frame of the plane cannot place. Null off the paper.
 */
export function foldPlacedLocatedLines(
  index: FoldPickIndex,
  map: FoldPlacedMap,
  sceneLine: FoldModelLine
): [Point, Point][] | null {
  if (!index.placed) return null;
  const pieces: [Point, Point][] = [];
  const sheetOf = (face: number, at: Point): SheetPoint | null => {
    const transform = index.scene.face_transforms[face];
    if (!transform) return null;
    const sheet = applyIsometry(invertIsometry(transform), at);
    return [sheet.x, sheet.y];
  };
  for (const cell of index.subfaces) {
    const chord = cell.stack.length > 0 ? chordOfConvex(cell.polygon, sceneLine) : null;
    if (!chord) continue;
    const a = pointOnLine(sceneLine, chord[0]);
    const b = pointOnLine(sceneLine, chord[1]);
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const seen = cell.stack.find((face) => {
      const sheet = sheetOf(face, middle);
      return sheet !== null && map.visibleOn(face, sheet);
    });
    const face = seen ?? cell.stack[0]!;
    const ends = [sheetOf(face, a), sheetOf(face, b)];
    const p = ends[0] ? map.sheetOn(face, ends[0]) : null;
    const q = ends[1] ? map.sheetOn(face, ends[1]) : null;
    if (p && q) pieces.push([p, q]);
  }
  return pieces.length > 0 ? pieces : null;
}

/**
 * The side of a fold line its paper moves on, as a clipped fill takes it
 * (`SpatialFaceClip`): the plane through the line and the picked plane's
 * normal, in the mesh's own basis at rest (`built`: its kernel frame and
 * centroid, as `foldPlacedMesh` builds it). `line` is in the picked plane's
 * frame (`frame`), and its `sign` side moves (`foldMovingTint`'s rule); so
 * the clip cuts the plane's faces at the line, wherever a spread moves them.
 */
export function foldPlacedMovingClip(
  frame: FoldPlaneFrame,
  line: FoldModelLine,
  sign: 1 | -1,
  built: { kernel: FoldKernelFrame; centroid: readonly [number, number, number] }
): SpatialFaceClip | null {
  // In the model: side(X) = M·X − W, M = n.x u + n.y v, W = M·O + d.
  const [nx, ny] = line.n;
  const { u, v } = frame;
  const m: Vec3 = [nx * u[0] + ny * v[0], nx * u[1] + ny * v[1], nx * u[2] + ny * v[2]];
  const w = dot(m, frame.origin) + line.d;
  // In the mesh: X_mesh = S(s L X + o − c), S orthogonal; s·side(X) = S(L M)·X_mesh + (L M)·(c − o) − s W.
  const { kernel, centroid } = built;
  const lm = applyMat3(kernel.linear, m);
  const normal = toSimBasis(lm);
  const length = Math.hypot(normal[0], normal[1], normal[2]);
  if (!(length > 0)) return null;
  const offset =
    dot(lm, [
      centroid[0] - kernel.offset[0],
      centroid[1] - kernel.offset[1],
      centroid[2] - kernel.offset[2],
    ]) -
    kernel.scale * w;
  const k = sign / length;
  return [normal[0] * k, normal[1] * k, normal[2] * k, offset * k];
}

/**
 * Paper picked among region by region, as a flat pane lights its regions
 * (`FoldOverlayRegions`): the region picked and the one under the pointer,
 * each whole, by the engine's face ids, in `ink` (the accent when absent).
 * Collapse's paper held still, while the Hold still pin picks it.
 */
export interface FoldPlacedRegionTint {
  picked: readonly number[];
  hovered: readonly number[];
  ink?: Rgba;
}

/** What the tool lights on a 3D state, faces by the engine's ids (`FoldAnalysis.moving`, a tuck's targets). */
export interface FoldPlacedToolTint {
  /** Material faces of a two-layer squash under the pointer. */
  walls?: readonly number[] | null;
  /** What a located fold moves, and the flap under the pointer, cut at the fold line on the picked plane by `clip`. */
  moving: {
    faces: readonly number[];
    hovered: readonly number[];
    plane: number;
    clip: SpatialFaceClip | null;
  } | null;
  /** The layers a tuck may go against, and the ones taken. */
  targets: { listed: readonly number[]; taken: readonly number[] } | null;
  /** Paper picked among by region. */
  regions?: FoldPlacedRegionTint | null;
}

/**
 * The tool's tint on a 3D state as fills on the mesh (see the module notes),
 * bottom to top as the flat painter lays them (`foldTargetsTint`, then
 * `foldMovingTint`, then the regions a click picks among): the targets whole,
 * faintly and the taken brighter; what moves, on its plane cut to the moving
 * side and carried off it whole; the flap under the pointer brighter over
 * it; the region picked, and the one under the pointer fainter. In `accent`
 * (the regions in their own ink), at the flat tints' strengths. Empty for
 * nothing lit.
 */
export function foldPlacedToolFills(
  scene: FoldPlacedScene,
  tint: FoldPlacedToolTint,
  accent: Rgba
): SpatialFaceFill[] {
  const { render, face_ids: ids } = scene.spatial;
  const faceOf = new Map(ids.map((id, face) => [id, face]));
  const drawn = (named: readonly number[]) =>
    [...new Set(named)].flatMap((id) => {
      const face = faceOf.get(id);
      return face === undefined ? [] : [face];
    });
  const fills: SpatialFaceFill[] = [];
  const add = (
    faces: readonly number[],
    strength: number,
    clip?: SpatialFaceClip,
    ink: Rgba = accent
  ) => {
    if (faces.length > 0)
      fills.push({
        faces,
        color: [ink[0], ink[1], ink[2]],
        mix: ink[3] * strength,
        ...(clip ? { clip } : {}),
      });
  };
  if (tint.targets) {
    add(drawn(tint.targets.listed), TINT.faint);
    add(drawn(tint.targets.taken), TINT.picked);
  }
  if (tint.walls) add(drawn(tint.walls), TINT.emphasis);
  const moving = tint.moving;
  if (moving) {
    const onPlane = (face: number) =>
      (render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE] ?? -1) === moving.plane;
    const lay = (faces: readonly number[], strength: number) => {
      // The plane's faces the line crosses move on one side of it (with no side to cut at, none is lit
      // rather than the whole face); paper carried off the plane moves whole.
      if (moving.clip) add(faces.filter(onPlane), strength, moving.clip);
      add(
        faces.filter((face) => !onPlane(face)),
        strength
      );
    };
    lay(drawn(moving.faces), TINT.moving);
    lay(drawn(moving.hovered), TINT.emphasis);
  }
  const regions = tint.regions;
  if (regions) {
    add(drawn(regions.picked), TINT.picked, undefined, regions.ink);
    add(drawn(regions.hovered), TINT.hover, undefined, regions.ink);
  }
  return fills;
}

/**
 * The creases a refused fold names as holding its paper, on each pane ("Held
 * paper": "the crease that holds the paper is marked"): on the crease
 * pattern where they lie on the sheet, on the 3D picture where `map` draws
 * their ends. A crease the map cannot place is left off the picture.
 */
export function foldPlacedHeldLines(
  scene: Pick<FoldPlacedScene, 'creases'> | null,
  edges: readonly number[] | undefined,
  map: FoldPaneSpreadMap | null
): { folded: [Point, Point][]; creasePattern: [Point, Point][] } {
  const folded: [Point, Point][] = [];
  const creasePattern: [Point, Point][] = [];
  if (!scene || !edges?.length) return { folded, creasePattern };
  const held = new Set(edges);
  for (const crease of scene.creases) {
    if (!held.has(crease.id)) continue;
    creasePattern.push([
      { x: crease.from.x, y: crease.from.y },
      { x: crease.to.x, y: crease.to.y },
    ]);
    const a = map?.sheet([crease.from.x, crease.from.y]) ?? null;
    const b = map?.sheet([crease.to.x, crease.to.y]) ?? null;
    if (a && b) folded.push([a, b]);
  }
  return { folded, creasePattern };
}

/** How strongly the faces a refusal names are inked over their paper on the picture: the flat painter's refused tint. */
export const FOLD_REFUSED_MIX = 0.32;

/**
 * The faces a refused fold names (by id, as the engine names them) inked in
 * `danger` on the 3D picture, as the flat painter inks them over a flat
 * state's paper (`refusedFaceInks`). Null for none.
 */
export function foldPlacedRefusedFills(
  scene: FoldPlacedScene | null,
  faces: readonly number[] | undefined,
  danger: Rgba | null
): SpatialFaceFills | null {
  if (!scene || !faces?.length || !danger) return null;
  const named = new Set(faces);
  const drawn = scene.spatial.face_ids.flatMap((id, face) => (named.has(id) ? [face] : []));
  return drawn.length > 0
    ? [{ faces: drawn, color: [danger[0], danger[1], danger[2]], mix: FOLD_REFUSED_MIX }]
    : null;
}

/** `#rrggbb` as 0..1 channels. */
function channels(hex: string): [number, number, number] {
  const value = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1] ?? '808080';
  return [0, 2, 4].map((at) => parseInt(value.slice(at, at + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
}

/**
 * Every face of `scene` off `planes`, mixed a little toward the pane's ground
 * (`ground`, `#rrggbb`): once a pick is in, the paper of every plane the fold
 * cannot happen in steps back — with the first pick's plane, those a line
 * still being located from points may yet take (`foldPlacedOpenPlanes`).
 * Null with no pick, or no paper off them.
 */
export function foldPlacedDimFills(
  scene: FoldPlacedScene | null,
  planes: readonly number[] | null,
  ground: string | null
): SpatialFaceFills | null {
  if (!scene || planes === null || ground === null) return null;
  const render = scene.spatial.render;
  const faces: number[] = [];
  for (let face = 0; face < render.face_count; face += 1) {
    const plane = render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE];
    if (plane !== undefined && !planes.includes(plane)) faces.push(face);
  }
  return faces.length > 0 ? [{ faces, color: channels(ground), mix: FOLD_OTHER_PLANES_DIM }] : null;
}
