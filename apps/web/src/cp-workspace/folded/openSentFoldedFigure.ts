/**
 * Edit's side of a 3D Send to Edit from Fold
 * (`implementation-plans/fold-3d-folds.md`, "Downstream", "Send to Edit"):
 * the creases have just been merged into the canvas (Import (add), which
 * may have moved them), and Edit opens them in its own 3D figure with the
 * layer order Fold sent, drawn rather than searched for.
 *
 * - **Which creases.** The lines the merge added: the ones after
 *   `addedFrom` (`lastOristudioCpImportAddPlacement`), read straight after
 *   the merge.
 * - **Where the order lies.** Its witnesses, and its cells' outlines (the
 *   cells Fold checked its order on, which the figure stacks), are in the
 *   sent text's coordinates. The merge moves the creases by a translation
 *   (beside what the canvas holds, or centred on a blank one), so each is
 *   moved by the same one: the added lines' box against the text's.
 * - **One entry of its own,** "Fold model", after the merge's.
 *
 * Edit's export blocks for a pattern with creases short of flat apply as to
 * any such pattern (`lib/supersetFeatures.ts`).
 */
import type { TFunction } from 'i18next';
import type { OristudioCpFold3dGivenOrder } from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  lastOristudioCpImportAddPlacement,
  type OristudioCpModelBox,
} from '../../store/workspaceStore/oristudioCpRuntime';
import { foldCreasesWithGivenOrder } from './foldedFigureVerbs';

/** A send's figure: its order, and the box of the sent text's lines. */
export interface SentFoldedFigure {
  order: OristudioCpFold3dGivenOrder;
  /** `[minX, minY, maxX, maxY]` of every line in the sent text. */
  bounds: readonly [number, number, number, number];
}

/**
 * `order` with every witness, and every cell's outline, moved as the merge
 * moved the creases: by the translation that takes the sent lines' box
 * (`sent`) to the added lines' (`placed`).
 */
export function placedSentOrder(
  order: OristudioCpFold3dGivenOrder,
  sent: SentFoldedFigure['bounds'],
  placed: OristudioCpModelBox
): OristudioCpFold3dGivenOrder {
  const dx = placed.minX - sent[0];
  const dy = placed.minY - sent[1];
  const moved = ([x, y]: [number, number]): [number, number] => [x + dx, y + dy];
  return {
    faces: order.faces.map(moved),
    orders: order.orders.map(([f, g, s]) => [f, g, s]),
    ...(order.cells
      ? { cells: order.cells.map(([faces, ring]) => [[...faces], ring.map(moved)]) }
      : {}),
  };
}

/** The line ids a merge added to a document of `lineCount` lines: those after `addedFrom`. */
export function sentLineIds(addedFrom: number, lineCount: number): number[] {
  const ids: number[] = [];
  for (let id = addedFrom + 1; id <= lineCount; id += 1) ids.push(id);
  return ids;
}

/**
 * Fold the creases a send just merged in 3D with the order it carried, as
 * one "Fold model" entry. False when nothing was merged to fold, or the fold
 * made no figure (which has said why, as any fold does).
 */
export async function openSentFoldedFigure(sent: SentFoldedFigure, t: TFunction): Promise<boolean> {
  const placement = lastOristudioCpImportAddPlacement();
  const lineCount =
    useWorkspaceStore.getState().oristudioCpDocument?.document.crease_pattern.line_segments.length;
  if (!placement?.bounds || lineCount === undefined) return false;
  const lineIds = sentLineIds(placement.addedFrom, lineCount);
  if (lineIds.length === 0) return false;
  const folded = await foldCreasesWithGivenOrder(
    lineIds,
    placedSentOrder(sent.order, sent.bounds, placement.bounds),
    t
  );
  return folded === true;
}
