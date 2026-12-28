import { useEffect, useMemo, useState } from 'react';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { isFolded3dFigure } from '../folded/foldedFigureCapabilities';
import { ensureCpSheetIndex, peekCpSheetIndex } from '../sheets/cpSheetIndex';
import { heldFaceRowOf, type HeldFaceRow } from './heldFaceRow';

/** A figure's Held face row as a surface shows it, and whether the canvas pick is armed for it. */
export interface HeldFaceRowState {
  /** What the row says (`heldFaceRowOf`); null for a 3D figure, which has no row, or with no document. */
  readonly row: HeldFaceRow | null;
  /** The canvas pick is armed for this figure: Pick and Hold still are drawn pressed. */
  readonly picking: boolean;
}

/**
 * Figure `figure`'s Held face row, for the surfaces that show it — the
 * Properties pane's row, the floating toolbar's Hold still, the dot on the
 * crease pattern — kept current as the document, the sheets' spots and the
 * pick move.
 *
 * The row needs the document's sheet index, which is built on demand: this
 * asks for it once per crease geometry and reads the row again when it lands,
 * so Pick never waits on `no-index` for longer than the index takes. Computed
 * from its inputs rather than selected, so a store change that touches none
 * of them costs nothing.
 */
export function useHeldFaceRow(figure: OristudioCpFoldedFigureEntry): HeldFaceRowState {
  const document = useWorkspaceStore((state) => state.oristudioCpDocument?.document ?? null);
  const spots = useWorkspaceStore((state) => state.oristudioCpHeldSpots);
  const picking = useWorkspaceStore(
    (state) => state.oristudioCpHeldFacePick?.figureId === figure.id
  );
  const flat = !isFolded3dFigure(figure);
  const indexed = useSheetIndexLanded(flat ? document : null);
  const { sourceBounds, sourceLineIds, heldAt, status, snapshot, layerOrder } = figure;
  const row = useMemo(
    () =>
      flat && document ? heldFaceRowOf(document, peekCpSheetIndex(document), spots, figure) : null,
    // Keyed on what the row reads of the figure, not the entry, which a drag
    // replaces on every frame; and on `indexed`, which says the index came
    // in, as `peekCpSheetIndex` reads it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      flat,
      document,
      spots,
      sourceBounds,
      sourceLineIds,
      heldAt,
      status,
      snapshot,
      layerOrder,
      indexed,
    ]
  );
  return useMemo(() => ({ row, picking }), [row, picking]);
}

/**
 * Build `document`'s sheet index if it is not built, and answer the document
 * it last landed for, so a reader of `peekCpSheetIndex` renders again then.
 */
function useSheetIndexLanded(
  document: OristudioCpDocumentSnapshot | null
): OristudioCpDocumentSnapshot | null {
  const [landed, setLanded] = useState<OristudioCpDocumentSnapshot | null>(null);
  useEffect(() => {
    if (!document || peekCpSheetIndex(document)) return;
    let live = true;
    void ensureCpSheetIndex(document).then((index) => {
      // None built (no kernel to ask): nothing new to read.
      if (live && index) setLanded(document);
    });
    return () => {
      live = false;
    };
  }, [document]);
  return landed;
}
