/**
 * The faces of the scene on screen, as Collapse reads them
 * (`implementation-plans/fold-collapse-new-creases.md`): each face's folded
 * outline and its outline on the sheet, its map between the two, which side it
 * shows, and the creases that bound it. They are read once per scene and kept
 * for as long as the scene is.
 *
 * Two questions are asked of them:
 *
 * - **Which face is on top** at a point of the folded pane: the first of the
 *   scene's cells there that holds it, as the folded pane paints them.
 * - **Which faces a line crosses**, the engine's test, mirrored so the tool and
 *   the engine agree (`crates/oristudio-fold/src/fold/chosen.rs`, `crossed`).
 *   A face is crossed when its outline has corners strictly on both sides of
 *   the line and the line runs inside it for longer than the tolerance. A
 *   face the line only runs along the side of is not crossed: along a folded
 *   edge or the paper's edge, folding there bends nothing. The one exception
 *   is a flat crease between two faces of one layer: folding along it folds
 *   that layer, so the line counts as running through the layer there.
 *
 * Pure: no React, no store, no engine.
 */
import { StackHitIndex } from '../../cp-workspace/picking/stackHitIndex';
import type { Point } from '../../lib/geometry';
import type { FoldModelLine } from '../document/foldSequenceDocument';
import type { FoldIsometry, FoldScene } from '../engine/foldEngineWire';
import type { OristudioCpFoldedPaperEdgeKind } from '../../engine/oristudioCpTypes';
import {
  alongLine,
  chordOfConvex,
  insideConvex,
  invertIsometry,
  sideOf,
} from '../canvas/foldCanvasGeometry';
import { sheetGrid, type SheetBox } from '../canvas/sheetGrid';
import { SAME } from './creaseCollapseStretches';

/** A box: least x, least y, greatest x, greatest y. */
export type CollapseBox = SheetBox;

/** One side of a face: in the folded figure and on the sheet, and what bounds it there. */
export interface CollapseFaceEdge {
  scene: readonly [Point, Point];
  sheet: readonly [Point, Point] | null;
  kind: OristudioCpFoldedPaperEdgeKind;
}

/** One face of the scene on screen. */
export interface CollapseFace {
  face: number;
  /** Its folded outline, in the scene frame. */
  outline: readonly Point[];
  /** Its outline on the sheet; null when the scene could not name its corners. */
  ring: readonly Point[] | null;
  /** Sheet to scene, and back. */
  transform: FoldIsometry;
  inverse: FoldIsometry;
  /** It shows its front. */
  frontUp: boolean;
  /** The boxes round its outlines; null for an outline with no corners. */
  box: CollapseBox | null;
  sheetBox: CollapseBox | null;
  edges: readonly CollapseFaceEdge[];
}

/** A scene's faces, read once (see the module docs). */
export interface CollapseFaces {
  scene: FoldScene;
  /** By face index; null for a face with no map from the sheet. */
  faces: readonly (CollapseFace | null)[];
  stacks: StackHitIndex;
  /** The face on top at a point of the folded pane; null off the paper. */
  topAt: (p: Point) => number | null;
  /** The faces whose sheet outline may hold a sheet point, in face order. */
  facesAtSheet: (p: Point) => readonly number[];
}

function boxOf(points: readonly Point[]): CollapseBox | null {
  if (points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX, minY, maxX, maxY];
}

/** Whether two boxes, the first widened by `pad`, meet. */
export function boxesMeet(box: CollapseBox, other: CollapseBox, pad = SAME): boolean {
  return (
    other[2] >= box[0] - pad &&
    other[0] <= box[2] + pad &&
    other[3] >= box[1] - pad &&
    other[1] <= box[3] + pad
  );
}

/** The box round a segment. */
export function segmentBox(a: Point, b: Point): CollapseBox {
  return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
}

function faceOf(scene: FoldScene, f: number): CollapseFace | null {
  const face = scene.faces[f];
  const transform = scene.face_transforms[f];
  if (!face || !transform) return null;
  const outline = face.outline ?? [];
  const corners = (face.points ?? []).map((vertex) => scene.sheet_points[vertex]);
  const ring =
    corners.length > 0 && corners.every((p) => p !== undefined) ? (corners as Point[]) : null;
  // `edges[i]` runs from outline corner i, which is sheet point `points[i]`.
  const edges = (face.edges ?? []).map((edge, i) => ({
    scene: [edge.from, edge.to] as const,
    sheet:
      ring && ring.length === outline.length
        ? ([ring[i]!, ring[(i + 1) % ring.length]!] as const)
        : null,
    kind: edge.kind,
  }));
  return {
    face: f,
    outline,
    ring,
    transform,
    inverse: invertIsometry(transform),
    frontUp: transform[0] * transform[4] - transform[1] * transform[3] > 0,
    box: boxOf(outline),
    sheetBox: ring ? boxOf(ring) : null,
    edges,
  };
}

const read = new WeakMap<FoldScene, CollapseFaces>();

/** A scene's faces (see the module docs), read once per scene. */
export function collapseFacesOf(scene: FoldScene): CollapseFaces {
  const known = read.get(scene);
  if (known) return known;
  const faces = scene.faces.map((_, f) => faceOf(scene, f));
  const stacks = new StackHitIndex(scene.subfaces, { convex: true });
  const near = sheetGrid(
    faces.map((face) => face?.sheetBox ?? null),
    1e-7
  );
  const answer: CollapseFaces = {
    scene,
    faces,
    stacks,
    // The cells near the point, then the folded pane's own test on each in the scene's
    // order: the face a linear scan of the cells has always answered.
    topAt: (p) => {
      for (const cell of stacks.cellsAt(p, 0)) {
        const entry = stacks.cells[cell]!;
        if (insideConvex(entry.polygon, p, -1e-9)) return entry.stack[0] ?? null;
      }
      return null;
    },
    facesAtSheet: (p) => near([p.x, p.y]),
  };
  read.set(scene, answer);
  return answer;
}

/** Whether two faces lie in one layer: the same map from the sheet. */
export function sameTransform(p: FoldIsometry, q: FoldIsometry): boolean {
  return p.every((value, i) => Math.abs(value - q[i]!) < 1e-9);
}

/**
 * Where a line crosses a face, or runs along one of its flat creases, within
 * `[t0, t1]` of the line (`alongLine`'s parameter); null otherwise. See the
 * module docs for which faces a line crosses. `polygon` and `flats` are the
 * face's outline and flat creases in the line's frame.
 */
export function crossedChord(
  polygon: readonly Point[],
  flats: readonly (readonly [Point, Point])[],
  line: FoldModelLine,
  t0: number,
  t1: number
): readonly [number, number] | null {
  let ahead = false;
  let behind = false;
  for (const corner of polygon) {
    const d = sideOf(line, corner);
    if (d > SAME) ahead = true;
    else if (d < -SAME) behind = true;
  }
  if (ahead && behind) {
    const chord = chordOfConvex(polygon, line, SAME);
    if (!chord) return null;
    const lo = Math.max(chord[0], t0);
    const hi = Math.min(chord[1], t1);
    return hi - lo > SAME ? [lo, hi] : null;
  }
  for (const [a, b] of flats) {
    if (Math.abs(sideOf(line, a)) > SAME || Math.abs(sideOf(line, b)) > SAME) continue;
    const ta = alongLine(line, a);
    const tb = alongLine(line, b);
    const lo = Math.max(Math.min(ta, tb), t0);
    const hi = Math.min(Math.max(ta, tb), t1);
    if (hi - lo > SAME) return [lo, hi];
  }
  return null;
}

/** A face's flat creases in the scene. */
export function flatsInScene(face: CollapseFace): (readonly [Point, Point])[] {
  return face.edges.flatMap((edge) => (edge.kind === 'flat' ? [edge.scene] : []));
}

/** A face's flat creases on the sheet. */
export function flatsOnSheet(face: CollapseFace): (readonly [Point, Point])[] {
  return face.edges.flatMap((edge) => (edge.kind === 'flat' && edge.sheet ? [edge.sheet] : []));
}

/** A point just inside a polygon beside `p`: `p` moved a little toward the polygon's middle. */
export function insideBeside(polygon: readonly Point[], p: Point): Point {
  const centre = polygon.reduce(
    (sum, q) => ({ x: sum.x + q.x / polygon.length, y: sum.y + q.y / polygon.length }),
    { x: 0, y: 0 }
  );
  const toward = Math.hypot(centre.x - p.x, centre.y - p.y) || 1;
  return {
    x: p.x + ((centre.x - p.x) / toward) * 1e-4,
    y: p.y + ((centre.y - p.y) / toward) * 1e-4,
  };
}
