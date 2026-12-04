import { cpLinesByIds } from '../../cp-workspace/folded/foldedFigureStaleness';
import { heldPointOfSheet } from '../../cp-workspace/held/heldSpots';
import {
  regionReferenceFor,
  type RegionReference,
} from '../../cp-workspace/regions/regionReference';
import { chooseRegionCreases } from '../../cp-workspace/regions/regionCreases';
import { ensureCpSheetIndex } from '../../cp-workspace/sheets/cpSheetIndex';
import { CREASE_PATTERN_DOCUMENT_ID } from '../../lib/nativeProjectDesigns';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  exportOristudioCpDocumentAsFold,
  exportOristudioCpCreasesAsFold,
} from '../../store/workspaceStore/oristudioCpRuntime';
import type { FoldProjectCpImport } from '../io/foldImportFlow';
import { foldHeldOnPaper } from '../io/foldHeldSpot';
import { foldEditGivenOrders } from '../io/foldEditFigure';
import { canonicalJson } from '../document/foldDigest';
import { projectCpRevision } from './projectCpRevision';

/** Capture once. An editor change after capture leaves the saved revision
 * alone; a different project, sequence edit or cursor move cancels the transaction.
 * The sheet's picked spot travels with it (`held`), measured on the sheet's
 * outline box, which is the box of the border its FOLD export draws: an
 * import onto the flat sheet holds that face still, as Edit's folds of the
 * sheet do (`implementation-plans/hold-still-face.md`, build decision 12). */
export async function projectCpImport(
  stepId?: string,
  region?: RegionReference
): Promise<FoldProjectCpImport | null> {
  const before = useWorkspaceStore.getState();
  const cp = before.oristudioCpDocument;
  const sequence = before.foldSequences[0]?.document;
  const node = stepId ? sequence?.steps.find((step) => step.id === stepId) : undefined;
  if (
    !cp ||
    (stepId &&
      (node?.op?.kind !== 'cp-jump' || node.op.source?.documentId !== CREASE_PATTERN_DOCUMENT_ID))
  )
    return null;
  const revision = projectCpRevision(cp.document);
  const saved = node?.op?.kind === 'cp-jump' ? node.op.source : undefined;
  const selected = saved?.region ?? region;
  // The sheet the link names, found in the sheet index every link is made in, as a Diagram step's is.
  const index = selected ? await ensureCpSheetIndex(cp.document) : null;
  const choice = selected
    ? chooseRegionCreases(
        cp.document,
        { kind: 'segment', region: selected },
        index,
        saved?.region ? { fingerprint: saved.revision, drawn: true } : null
      )
    : null;
  if (choice && choice.status !== 'found') return null;
  const creases = choice?.status === 'found' ? choice.creases : null;
  const spot =
    creases && index
      ? heldPointOfSheet(cp.document, index, creases.sheet.id, before.oristudioCpHeldSpots)
      : null;
  const held = creases && spot ? foldHeldOnPaper(spot, creases.sheet.bounds) : null;
  const text = creases
    ? await exportOristudioCpCreasesAsFold(
        cp.document.crease_pattern,
        cpLinesByIds(cp.document, creases.scopedLineIds)
      )
    : await exportOristudioCpDocumentAsFold();
  const after = useWorkspaceStore.getState();
  if (
    after.projectLoadId !== before.projectLoadId ||
    after.oristudioCpDocument?.loadSerial !== cp.loadSerial ||
    !after.oristudioCpDocument ||
    projectCpRevision(after.oristudioCpDocument.document) !== revision
  )
    return null;
  const expected = node?.op?.kind === 'cp-jump' ? node.op : null;
  const current = () => {
    const now = useWorkspaceStore.getState();
    return (
      now.projectLoadId === before.projectLoadId &&
      now.foldLoadId === before.foldLoadId &&
      now.foldSequences === before.foldSequences &&
      now.foldReader === before.foldReader
    );
  };
  // The orders Edit's 3D figures were given by a Send to Edit: a pattern with creases folded short
  // of flat comes back as the 3D state Fold sent, with Fold's order rather than a search's.
  const orders = foldEditGivenOrders(before);
  return {
    source: { format: 'fold', text, ...(orders.length > 0 ? { orders } : {}) },
    link: {
      documentId: CREASE_PATTERN_DOCUMENT_ID,
      revision: creases?.drawnFingerprint ?? revision,
      ...(creases ? { region: regionReferenceFor(creases.sheet) } : {}),
    },
    ...(held ? { held } : {}),
    ...(expected?.up ? { up: expected.up } : {}),
    current,
    ...(node && expected
      ? {
          at: node.parent,
          replace: (landed) => {
            if (!current()) return false;
            // A fresh resolution can land the exact saved revision and order.
            // That is successful without manufacturing an undo entry.
            if (
              canonicalJson(expected) === canonicalJson(landed.op) &&
              'expect' in node &&
              node.expect === landed.fingerprint
            )
              return true;
            return useWorkspaceStore
              .getState()
              .updateFoldCollapse(
                node.id,
                expected,
                landed.op,
                landed.fingerprint,
                before.foldLoadId
              );
          },
        }
      : {}),
  };
}
