/**
 * What a Collapse holds still, as the panes show it and a click picks it
 * (`implementation-plans/fold-collapse-hold-still.md`, D1–D2).
 *
 * The engine names the paper that moves as one against the step on screen —
 * each piece by one sheet point inside each of its faces — the piece held
 * still, and the point whose paper holds still (`FoldCollapseHeld`). Read
 * here on the scene shown, the Collapse it previews:
 *
 * - **The pieces, face by face** ({@link collapseHoldPieces}): the face of the
 *   scene each point lies in. Read only when every point lies in a face of its
 *   own and every face holds one: while another scene is still shown — the
 *   step on screen before the first preview lands, whose faces the new lines
 *   have not cut — nothing is read, so nothing is lit on paper the answer
 *   does not name.
 * - **What a click takes** ({@link collapseHoldHit}): the sheet point under the
 *   pointer — where it is on the crease pattern, the top face's on the folded
 *   pane — and the piece it is on. Nothing off the paper.
 * - **What is lit** ({@link collapseHoldRegions}): each piece where the pane
 *   draws it, its faces on the sheet or the cells of the folded form its paper
 *   lies in; the piece held still as picked, in the face-pick ink.
 * - **The dot** ({@link collapseHeldDots}): the middle of the face held still,
 *   on both panes, as Edit and the Layer order dialog mark the face they hold.
 * - **What `fold step added` says it held** ({@link collapseHoldKind}).
 *
 * Pure: no React, no store, no engine.
 */
import type { FoldStepCollapseHold } from '../../analytics';
import { insideConvex } from '../../cp-workspace/picking/polygonContains';
import type { Rgba } from '../../cp-workspace/renderer/types';
import type { Point } from '../../lib/geometry';
import {
  applyIsometry,
  polygonArea,
  polygonCentroid,
  toPair,
  toPoint,
} from '../canvas/foldCanvasGeometry';
import type { FoldOverlayDot, FoldOverlayRegions } from '../canvas/foldPaneOverlays';
import type { FoldCollapseHoldHit, FoldHit, FoldPaneId } from '../canvas/foldPicking';
import type { SheetPoint } from '../document/foldSequenceDocument';
import type { FoldCollapseHeld } from '../engine/foldEngineIoWire';
import type { FoldScene } from '../engine/foldEngineWire';
import { collapseFacesOf, type CollapseFaces } from './creaseCollapseFaces';

/** How near a face's outline on the sheet a point may lie and be on it: the scene's own (`sheetFaceAt`). */
const ON_FACE = 1e-7;

/** A face of no more area than this on the sheet is a sliver the engine names no point in. */
const NO_AREA = 1e-12;

/** CSS px: the dot on the face held still, as Edit's and the Layer order dialog's (`HELD_FACE_DOT_PX`). */
export const COLLAPSE_HELD_DOT_RADIUS = 4;

/** The engine's pieces read on one scene (see the module docs). */
export interface FoldCollapseHoldPieces {
  scene: FoldScene;
  /** By piece, the scene's faces it is. */
  faces: readonly (readonly number[])[];
  /** By face of the scene, the piece it is in. */
  pieceOf: readonly number[];
  /** The piece held still. */
  held: number;
  /** The face held still: the scene's face under the point whose paper holds still; null when it lies on none. */
  heldFace: number | null;
}

/** The faces whose outline on the sheet holds `p`, in face order. */
function facesHolding(faces: CollapseFaces, p: Point): number[] {
  return faces.facesAtSheet(p).filter((f) => {
    const ring = faces.faces[f]?.ring;
    return !!ring && insideConvex(ring, p, ON_FACE);
  });
}

/**
 * The pieces `held` names, face by face on `scene`; null unless every point
 * lies in a face of its own and every face of the scene holds one (see the
 * module docs).
 */
export function collapseHoldPieces(
  scene: FoldScene,
  held: FoldCollapseHeld
): FoldCollapseHoldPieces | null {
  const faces = collapseFacesOf(scene);
  const pieceOf = scene.faces.map(() => -1);
  const byPiece: number[][] = [];
  for (const [k, points] of held.pieces.entries()) {
    const mine: number[] = [];
    for (const point of points) {
      const [face] = facesHolding(faces, toPoint(point));
      if (face === undefined || pieceOf[face] !== -1) return null;
      pieceOf[face] = k;
      mine.push(face);
    }
    byPiece.push(mine);
  }
  // A face no point names is paper the answer does not know: another scene's. One of no
  // area is no paper, and the engine names none.
  const unnamed = (k: number, f: number) => {
    const ring = faces.faces[f]?.ring;
    return k === -1 && !!ring && polygonArea(ring) > NO_AREA;
  };
  if (pieceOf.some(unnamed)) return null;
  if (!(held.piece >= 0 && held.piece < byPiece.length)) return null;
  // On a crease, the face on the piece held: the paper the engine keeps.
  const under = facesHolding(faces, toPoint(held.at));
  const heldFace = under.find((f) => pieceOf[f] === held.piece) ?? under[0] ?? null;
  return { scene, faces: byPiece, pieceOf, held: held.piece, heldFace };
}

/**
 * What a click at `at` on `pane` holds still: the sheet point under it — on
 * the crease pattern where it is, on the folded pane the top face's — and the
 * piece it is on, when `pieces` are read on `scene`. Null off the paper.
 */
export function collapseHoldHit(
  scene: FoldScene,
  pieces: FoldCollapseHoldPieces | null,
  pane: FoldPaneId,
  at: Point
): FoldCollapseHoldHit | null {
  const paper = paperAt(collapseFacesOf(scene), pane, at);
  if (!paper) return null;
  const piece = pieces?.scene === scene ? (pieces.pieceOf[paper.face] ?? -1) : -1;
  return { sheet: toPair(paper.sheet), piece: piece >= 0 ? piece : null };
}

/** The face under `at` on `pane`, and the sheet point there; null off the paper. */
function paperAt(
  faces: CollapseFaces,
  pane: FoldPaneId,
  at: Point
): { face: number; sheet: Point } | null {
  if (pane === 'crease-pattern') {
    const face = facesHolding(faces, at)[0];
    return face === undefined ? null : { face, sheet: at };
  }
  const face = faces.topAt(at);
  const top = face === null ? null : faces.faces[face];
  return face === null || !top ? null : { face, sheet: applyIsometry(top.inverse, at) };
}

/**
 * The pieces lit on each pane while the Hold still pin is pressed, the piece
 * held still picked and the one under the pointer lit
 * (`FoldCollapseHoldHit.piece`), in `ink`: on the crease pattern each piece's
 * faces; on the folded pane each cell of the folded form with paper of the
 * piece in its stack, once however many of its layers lie there, as a fan's
 * region is lit. A piece's faces drawn one by one would darken the tint
 * wherever its layers stack, until the paper under it no longer shows.
 */
export function collapseHoldRegions(
  pieces: FoldCollapseHoldPieces,
  ink: Rgba
): Readonly<Record<FoldPaneId, FoldOverlayRegions>> {
  const faces = collapseFacesOf(pieces.scene);
  const at = (hit: FoldHit) => hit.collapseHold?.piece ?? null;
  const sheet = pieces.faces.map((list) =>
    list.flatMap((f) => {
      const ring = faces.faces[f]?.ring;
      return ring && ring.length >= 3 ? [ring] : [];
    })
  );
  const folded = pieces.faces.map((): (readonly Point[])[] => []);
  for (const cell of faces.stacks.cells) {
    if (cell.polygon.length < 3) continue;
    for (const k of new Set(cell.stack.map((f) => pieces.pieceOf[f] ?? -1)))
      folded[k]?.push(cell.polygon);
  }
  return {
    folded: { polygons: folded, picked: pieces.held, at, ink },
    'crease-pattern': { polygons: sheet, picked: pieces.held, at, ink },
  };
}

/**
 * What a Collapse holds still, as `fold step added` names it (`hold`): a
 * point picked with the pin; else, with none picked, the paper the step
 * before kept still (the engine's `root` piece) or other paper. An answer
 * that names no pieces keeps the step before's paper, as the engine does.
 */
export function collapseHoldKind(
  picked: SheetPoint | null,
  answered: FoldCollapseHeld | null
): FoldStepCollapseHold {
  if (picked) return 'picked';
  return answered && answered.piece !== answered.root ? 'default_other' : 'default_root';
}

/**
 * The dot in the middle of the face held still, on each pane: in `fill`,
 * ringed in `stroke`. Null when the point held lies on no face of the scene.
 */
export function collapseHeldDots(
  pieces: FoldCollapseHoldPieces,
  fill: Rgba,
  stroke: Rgba
): Readonly<Record<FoldPaneId, FoldOverlayDot>> | null {
  const face =
    pieces.heldFace === null ? null : collapseFacesOf(pieces.scene).faces[pieces.heldFace];
  if (!face?.ring || face.ring.length < 3 || face.outline.length < 3) return null;
  const dot = (at: Point): FoldOverlayDot => ({
    at,
    radius: COLLAPSE_HELD_DOT_RADIUS,
    fill,
    stroke,
  });
  return {
    folded: dot(polygonCentroid(face.outline)),
    'crease-pattern': dot(polygonCentroid(face.ring)),
  };
}
