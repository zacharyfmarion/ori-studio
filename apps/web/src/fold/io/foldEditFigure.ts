/**
 * "Start from Edit's folded figure" (plan D16): which of Edit's folded
 * figures a Fold sequence starts from, and its picture as the engine takes
 * it — the CP kernel's folded paper scene of the solution Edit shows — with
 * the spot it is held by (`implementation-plans/hold-still-face.md`, build
 * decision 12), so that a sequence it starts holds the same face still.
 *
 * A figure qualifies when it is flat, folded and solved: a 3D figure has no
 * flat layer order, and one that found no solution has none to carry over.
 * The figure the user last worked on (Edit's active one) wins; otherwise the
 * newest that qualifies.
 */

import type {
  OristudioCpFold3dGivenOrder,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import type { FoldEditFigureImport } from './foldImportFlow';
import { foldHeldOnPaper, foldScenePaperBounds } from './foldHeldSpot';

export type FoldStartingFigureSource = {
  oristudioCpFoldedFigures: readonly OristudioCpFoldedFigureEntry[];
  oristudioCpActiveFoldedFigureId: string | null;
};

/** Whether a figure has a flat, solved layer order to start from. */
export function isFoldStartingFigure(
  figure: OristudioCpFoldedFigureEntry
): figure is OristudioCpFoldedFigureEntry & { handle: number } {
  return !figure.folded3d && figure.handle !== null && figure.snapshot?.outcome === 'Solved';
}

/** The figure a sequence starts from, or null when Edit has none. */
export function foldStartingFigure(
  state: FoldStartingFigureSource
): (OristudioCpFoldedFigureEntry & { handle: number }) | null {
  const figures = state.oristudioCpFoldedFigures;
  const active = figures.find((figure) => figure.id === state.oristudioCpActiveFoldedFigureId);
  if (active && isFoldStartingFigure(active)) return active;
  for (let index = figures.length - 1; index >= 0; index -= 1) {
    const figure = figures[index];
    if (figure && isFoldStartingFigure(figure)) return figure;
  }
  return null;
}

/**
 * The starting figure's paper scene, read when the import runs, with the spot
 * the figure is held by — its sheet's picked spot when it was folded or held
 * again (`heldAt`), measured on the scene's own faces, which are in the same
 * crease-pattern coordinates. No spot for a figure that holds the middle of
 * its paper, or one saved before held faces. Null when Edit has no figure to
 * start from — or the kernel has nothing to draw for it.
 */
export async function foldStartingFigureImport(
  state: FoldStartingFigureSource,
  paperScene: (handle: number) => Promise<OristudioCpFoldedPaperScene | null>
): Promise<FoldEditFigureImport | null> {
  const figure = foldStartingFigure(state);
  const scene = figure ? await paperScene(figure.handle) : null;
  if (!figure || !scene) return null;
  const bounds = figure.heldAt ? foldScenePaperBounds(scene) : null;
  const held = figure.heldAt && bounds ? foldHeldOnPaper(figure.heldAt, bounds) : null;
  return { scene, ...(held ? { held } : {}) };
}

/** How many of Edit's figures' orders an import of Edit's pattern carries at most. */
export const FOLD_CARRIED_ORDERS_MAX = 8;

/**
 * The layer orders Edit's 3D figures were given with their creases — a 3D
 * Send to Edit from Fold — which an Import CP of Edit's pattern carries
 * beside the creases (`implementation-plans/fold-3d-folds.md`, Import CP of
 * a pattern with fold angles): the figure the user last worked on first,
 * then the newest, at most {@link FOLD_CARRIED_ORDERS_MAX}. Their witnesses
 * are in Edit's document coordinates, the coordinates Edit's FOLD export of
 * its lines writes. The engine takes the first whose witnesses name the
 * imported faces and whose order its gate accepts, so a figure of other
 * creases costs nothing. A figure searched rather than given keeps none,
 * and one that does not read is left out.
 */
export function foldEditGivenOrders(
  state: FoldStartingFigureSource
): OristudioCpFold3dGivenOrder[] {
  const figures = state.oristudioCpFoldedFigures;
  const active = figures.filter((figure) => figure.id === state.oristudioCpActiveFoldedFigureId);
  const rest = figures
    .filter((figure) => figure.id !== state.oristudioCpActiveFoldedFigureId)
    .reverse();
  const orders: OristudioCpFold3dGivenOrder[] = [];
  for (const figure of [...active, ...rest]) {
    const text = figure.folded3d?.given_order;
    if (!text) continue;
    try {
      const order = JSON.parse(text) as unknown;
      if (isGivenOrder(order)) orders.push(order);
    } catch {
      // Not an order this build reads: the import goes on without it.
    }
    if (orders.length >= FOLD_CARRIED_ORDERS_MAX) break;
  }
  return orders;
}

function isGivenOrder(value: unknown): value is OristudioCpFold3dGivenOrder {
  if (!value || typeof value !== 'object') return false;
  const { faces, orders } = value as Record<string, unknown>;
  return Array.isArray(faces) && Array.isArray(orders);
}
