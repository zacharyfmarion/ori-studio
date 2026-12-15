/**
 * Collapse on a 3D preview (`implementation-plans/fold-collapse-fold-angles.md`,
 * D7, D8): what the folded pane picks, lights and holds still while the
 * Collapse previewed lands in 3D, read through the 3D pane's own picks — the
 * plane under the pointer as a flat scene (`foldPlacedPicking.ts`), and the
 * picture's map at the frame it settled on (`FoldPlacedMap`).
 *
 * - **The pieces on a plane** ({@link collapsePlanePieceIndex}): the plane's
 *   flat scene feeds `collapsePieceIndex` as the flat pane's scene does. Each
 *   image is kept where the eye sees it, placed face by face where the frame
 *   drew that face (`foldPlacedVisibleSegment`, the rule Repeat's axes and a
 *   vertex fold's guides keep), and read from the side of its face the eye
 *   sees. So the piece a click takes is the one drawn under the pointer, and
 *   it lights where it is drawn: a hidden stretch would land on other paper
 *   in front of it.
 * - **What the crease pattern's hover sets, on the model**
 *   ({@link collapseLitPlaced}): each piece where the eye sees it.
 * - **The paper held still** ({@link collapseHoldPiecesPlaced}): the engine's
 *   pieces read on the picture's faces, as `collapseHoldPieces` reads them on
 *   a flat scene; what a click holds ({@link collapseHoldHitPlaced}); the
 *   pieces' faces on the crease pattern ({@link collapseHoldRegionsPlaced})
 *   and on the model, as the 3D pane's tool fills light faces
 *   ({@link collapseHoldTintPlaced}); and the face held's dot on both panes
 *   ({@link collapseHeldDotsPlaced}).
 *
 * Pure: no React, no store, no engine.
 */
import type { Rgba } from '../../cp-workspace/renderer/types';
import type { Point } from '../../lib/geometry';
import { polygonArea, polygonCentroid, toPoint } from '../canvas/foldCanvasGeometry';
import type { FoldOverlayDot, FoldOverlayRegions } from '../canvas/foldPaneOverlays';
import type {
  FoldCollapseHoldHit,
  FoldHit,
  FoldPaneId,
  FoldPickIndex,
} from '../canvas/foldPicking';
import type { FoldPlacedMap } from '../canvas/placed/foldPlacedMap';
import type { FoldPlacedRegionTint } from '../canvas/placed/foldPlacedOverlays';
import { foldPlacedVisibleSegment } from '../canvas/placed/foldPlacedVisibleSegment';
import type { SheetPoint } from '../document/foldSequenceDocument';
import type { FoldCollapseHeld } from '../engine/foldEngineIoWire';
import type { FoldPlacedScene, FoldScene } from '../engine/foldEngineWire';
import { COLLAPSE_HELD_DOT_RADIUS } from './creaseCollapseHold';
import { collapsePieceIndex, type FoldCollapsePieceIndex } from './creaseCollapsePieces';
import type { FoldCollapseNewLine } from './creaseCollapseStretches';

/** A face of no more area than this on the sheet is a sliver the engine names no point in (as `collapseHoldPieces`). */
const NO_AREA = 1e-12;

/**
 * The pieces of `parent` (the step on screen) with `newLines` drawn on it,
 * read on one plane of a 3D preview: `plane` is its index, as the 3D pane's
 * picks hold it, and `map` the picture's at the frame it settled on.
 */
export function collapsePlanePieceIndex(
  parent: FoldScene,
  plane: FoldPickIndex,
  map: FoldPlacedMap,
  newLines: readonly FoldCollapseNewLine[] = []
): FoldCollapsePieceIndex {
  return collapsePieceIndex(parent, plane.scene, newLines, {
    seen: (face, a, b) => foldPlacedVisibleSegment(map, face, a, b),
    frontUp: (face) => map.seen(face) === 'front',
  });
}

/**
 * Where the 3D pane draws what a click on `piece` sets, with `lying` the
 * pieces set with it: each piece's stretches the eye sees, on the paper of
 * either side of it, in the pane's frame. The crease pattern's hover lit on
 * the model while Crease through all layers sets several.
 */
export function collapseLitPlaced(
  map: FoldPlacedMap,
  index: FoldCollapsePieceIndex,
  piece: number,
  lying: readonly { piece: number }[] = []
): (readonly [Point, Point])[] {
  const each = [piece, ...lying.map((one) => one.piece).filter((k) => k !== piece)];
  return each.flatMap((k) => {
    const found = index.pieces[k];
    if (!found) return [];
    const a = toPoint(found.sheet[0]);
    const b = toPoint(found.sheet[1]);
    // The faces either side of a crease hold it in one place: the first whose paper is seen there draws it.
    for (const face of map.facesAt([(a.x + b.x) / 2, (a.y + b.y) / 2])) {
      const seen = foldPlacedVisibleSegment(map, face, a, b);
      if (seen.length > 0) return seen;
    }
    return [];
  });
}

/** The engine's pieces read on a 3D preview's picture (see the module notes). */
export interface FoldCollapseHoldPlaced {
  /** The map they are read through: the picture's at the frame it settled on. */
  map: FoldPlacedMap;
  /** By piece, the picture's faces it is (its render model's). */
  faces: readonly (readonly number[])[];
  /** By piece, the same faces by the engine's ids: what the 3D pane's fills name. */
  ids: readonly (readonly number[])[];
  /** By face of the picture, the piece it is in. */
  pieceOf: readonly number[];
  /** The piece held still. */
  held: number;
  /** The face under the point whose paper holds still; null when it lies on none. */
  heldFace: number | null;
}

/**
 * The pieces `held` names, face by face on the 3D preview `scene` drawn
 * through `map`; null unless every point lies in a face of its own and every
 * face of the picture holds one — while another preview is still shown,
 * nothing is read (see `collapseHoldPieces`).
 */
export function collapseHoldPiecesPlaced(
  map: FoldPlacedMap,
  scene: FoldPlacedScene,
  held: FoldCollapseHeld
): FoldCollapseHoldPlaced | null {
  const { face_ids: engineIds, render } = scene.spatial;
  const pieceOf = Array.from({ length: render.face_count }, () => -1);
  const byPiece: number[][] = [];
  for (const points of held.pieces) {
    const mine: number[] = [];
    for (const point of points) {
      const [face] = map.facesAt(point);
      if (face === undefined || pieceOf[face] !== -1) return null;
      pieceOf[face] = byPiece.length;
      mine.push(face);
    }
    byPiece.push(mine);
  }
  // A face no point names is paper the answer does not know: another preview's. One of no area is no paper.
  const unnamed = (k: number, face: number) =>
    k === -1 && polygonArea(map.faceRing(face).map(toPoint)) > NO_AREA;
  if (pieceOf.some(unnamed)) return null;
  if (!(held.piece >= 0 && held.piece < byPiece.length)) return null;
  // On a crease, the face on the piece held: the paper the engine keeps.
  const under = map.facesAt(held.at);
  const heldFace = under.find((face) => pieceOf[face] === held.piece) ?? under[0] ?? null;
  const ids = byPiece.map((faces) =>
    faces.flatMap((face) => {
      const id = engineIds[face];
      return id === undefined ? [] : [id];
    })
  );
  return { map, faces: byPiece, ids, pieceOf, held: held.piece, heldFace };
}

/**
 * What a click at `at` on `pane` holds still on a 3D preview: on the crease
 * pattern the sheet point under it, where the picture has paper; on the
 * folded pane the sheet point of the paper the plane under the pointer draws
 * there (`plane`, its index). With the piece it is on, once `pieces` are read
 * through `map`. Null off the paper.
 */
export function collapseHoldHitPlaced(
  map: FoldPlacedMap,
  pieces: FoldCollapseHoldPlaced | null,
  pane: FoldPaneId,
  at: Point,
  plane: FoldPickIndex | null
): FoldCollapseHoldHit | null {
  const paper = pane === 'crease-pattern' ? onSheet(map, at) : (plane?.spread?.under(at) ?? null);
  if (!paper) return null;
  const piece = pieces?.map === map ? (pieces.pieceOf[paper.face] ?? -1) : -1;
  return { sheet: paper.sheet, piece: piece >= 0 ? piece : null };
}

/** The picture's face holding a point of the crease pattern, and the point; null off the paper. */
function onSheet(map: FoldPlacedMap, at: Point): { face: number; sheet: SheetPoint } | null {
  const sheet: SheetPoint = [at.x, at.y];
  const [face] = map.facesAt(sheet);
  return face === undefined ? null : { face, sheet };
}

/**
 * The pieces lit on the crease pattern while the Hold still pin is pressed,
 * as `collapseHoldRegions` lights them: each piece's faces, the piece held
 * picked and the one under the pointer lit, in `ink`. The 3D pane has none:
 * its paper is lit on the model ({@link collapseHoldTintPlaced}).
 */
export function collapseHoldRegionsPlaced(
  pieces: FoldCollapseHoldPlaced,
  ink: Rgba
): Readonly<Partial<Record<FoldPaneId, FoldOverlayRegions>>> {
  const polygons = pieces.faces.map((faces) =>
    faces.flatMap((face) => {
      const ring = pieces.map.faceRing(face);
      return ring.length >= 3 ? [ring.map(toPoint)] : [];
    })
  );
  const at = (hit: FoldHit) => hit.collapseHold?.piece ?? null;
  return { 'crease-pattern': { polygons, picked: pieces.held, at, ink } };
}

/**
 * The pieces lit on the model while the Hold still pin is pressed, for the 3D
 * pane's tool fills: the piece held picked, and `hovered` — the piece under
 * the pointer on that pane — lit when it is another, in `ink`.
 */
export function collapseHoldTintPlaced(
  pieces: FoldCollapseHoldPlaced,
  hovered: number | null,
  ink: Rgba
): FoldPlacedRegionTint {
  return {
    picked: pieces.ids[pieces.held] ?? [],
    hovered: hovered === null || hovered === pieces.held ? [] : (pieces.ids[hovered] ?? []),
    ink,
  };
}

/**
 * The dot in the middle of the face held still, as `collapseHeldDots` puts
 * it: on the crease pattern, and on the 3D pane where the frame drew that
 * point of the face, when the eye sees it there. Null when the point held
 * lies on no face of the picture.
 */
export function collapseHeldDotsPlaced(
  pieces: FoldCollapseHoldPlaced,
  fill: Rgba,
  stroke: Rgba
): Readonly<Partial<Record<FoldPaneId, FoldOverlayDot>>> | null {
  const face = pieces.heldFace;
  const ring = face === null ? [] : pieces.map.faceRing(face).map(toPoint);
  if (face === null || ring.length < 3) return null;
  const middle = polygonCentroid(ring);
  const sheet: SheetPoint = [middle.x, middle.y];
  const drawn = pieces.map.visibleOn(face, sheet) ? pieces.map.sheetOn(face, sheet) : null;
  const dot = (at: Point): FoldOverlayDot => ({
    at,
    radius: COLLAPSE_HELD_DOT_RADIUS,
    fill,
    stroke,
  });
  return { 'crease-pattern': dot(middle), ...(drawn ? { folded: dot(drawn) } : {}) };
}
