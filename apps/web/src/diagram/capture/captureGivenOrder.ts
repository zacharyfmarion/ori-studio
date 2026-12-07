/**
 * The layer order Fold sent with a pattern's creases, for a Diagram capture
 * of them (`implementation-plans/fold-3d-folds.md`, "Send to Edit", D11, and
 * the Phase 3 checklist: "the Diagram's capture of a 3D pattern folds with a
 * given order"). A 3D Send to Edit lands the creases and Edit's figure of
 * them, which keeps Fold's order on its snapshot (`given_order`) and folds
 * with it again whenever it is reopened, never with a search's. A Diagram
 * step linked to those creases draws them the same way: the order of the
 * figure whose creases are exactly the ones the step folds — the figure's
 * own creases, read again from where it was folded, as Edit's refold reads
 * them (`reselectFoldableLineIds`). Any other creases have no order given,
 * and are searched as before.
 *
 * Pure.
 */
import { reselectFoldableLineIds } from '../../cp-workspace/folded/foldedFigureStaleness';
import { resolveFoldRoute } from '../../cp-workspace/folded/foldRoute';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFold3dGivenOrder,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import type { CaptureGivenOrder } from './captureFolded';

const key = (lineIds: readonly number[]) => [...lineIds].sort((a, b) => a - b).join(',');

/** The order Edit's figures were given with their creases, looked up by the creases a capture folds in `document`. */
export function figuresGivenOrder(
  document: OristudioCpDocumentSnapshot,
  figures: readonly Pick<OristudioCpFoldedFigureEntry, 'folded3d' | 'sourceBounds'>[]
): CaptureGivenOrder {
  return (lineIds) => {
    const wanted = key(lineIds);
    for (const figure of figures) {
      const given = figure.folded3d?.given_order;
      if (!given || !figure.sourceBounds) continue;
      const route = resolveFoldRoute(
        document,
        reselectFoldableLineIds(document, figure.sourceBounds)
      );
      if (route.kind !== 'spatial' || key(route.lineIds) !== wanted) continue;
      try {
        return JSON.parse(given) as OristudioCpFold3dGivenOrder;
      } catch {
        // Text that does not read: Edit's own refold refuses it too, and the capture searches.
      }
    }
    return null;
  };
}
