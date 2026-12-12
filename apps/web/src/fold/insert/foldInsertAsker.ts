/**
 * Where an insert under way asks what it must (`implementation-plans/fold-insert-step.md`,
 * D3, D8, D9): its review, and whether to insert anyway once it has failed. A verb
 * with a window of its own — the fold tools, Repeat, Rotate, Collapse,
 * Adjust order, Unfold to step — asks in that window (`window`); one with
 * none — Turn over, a turn from a menu or a key, one file's Import CP — in
 * the insert's own small dialog (`dialog`). Both draw the same ask
 * (`foldInsertAsk`).
 *
 * `runFoldInsert` claims it for its run, and lets it go as the run ends.
 * Null while none runs, and for an insert run some other way: the window
 * asks then, as it always has.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export type FoldInsertAsker = 'window' | 'dialog';

interface FoldInsertAskerState {
  readonly asks: FoldInsertAsker | null;
}

const asker = createStore<FoldInsertAskerState>(() => ({ asks: null }));

const KEPT = (): void => undefined;

/**
 * Claim where the insert starting now asks. Returns the release. One
 * insert runs at a time (D5): a claim while another stands is the claim of
 * an insert the session turns down as busy, and changes nothing.
 */
export function claimFoldInsertAsker(asks: FoldInsertAsker): () => void {
  if (asker.getState().asks !== null) return KEPT;
  asker.setState({ asks });
  return () => asker.setState({ asks: null });
}

/** Where the insert under way asks; null while none runs through `runFoldInsert`. */
export function foldInsertAsks(): FoldInsertAsker | null {
  return asker.getState().asks;
}

/** {@link foldInsertAsks}, for a surface that draws the ask. */
export function useFoldInsertAsks(): FoldInsertAsker | null {
  return useStore(asker, (state) => state.asks);
}
