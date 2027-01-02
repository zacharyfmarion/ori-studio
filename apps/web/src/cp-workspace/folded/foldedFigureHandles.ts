/**
 * Ownership of folded-figure wasm handles.
 *
 * A folded figure's *drawing* needs only its `renderSnapshot`, which is plain
 * data — that is why a reopened `.osf` renders its figures with `handle: null`.
 * The handle is needed to run *further* kernel operations on a figure: recolour,
 * change display style, advance the fold case, duplicate.
 *
 * That distinction is what makes handle lifetime interesting once folded figures
 * are undoable. Freeing on delete would make delete/undo silently downgrade a
 * figure: it comes back and draws correctly, but its kernel-backed menu items
 * are dead until it is re-folded. So freeing becomes a function of
 * *reachability* rather than of the delete action — a handle lives as long as
 * any live entry or any history entry still refers to it, and is freed when the
 * last reference goes (typically when the entry scrolls off the undo stack).
 *
 * Cost is small for a **flat** handle: roughly 0.6 KiB per crease-pattern
 * segment, and only *deleted* figures are retained beyond their live entry — an
 * ordinary edit mutates the existing handle rather than allocating a second one.
 *
 * A **3D** handle is a different cost class, and the flat figure is not a guide
 * to it. Measured with a counting allocator over the committed fixtures and the
 * admitted corpus: a `Fold3dSession` is 23.7 KiB at 23 segments, 596 KiB at 420,
 * 1.79 MiB at 941 and **10.7 MiB at 5,010** (`origamisimulator`, the largest
 * model the gate admits). Per-segment cost climbs with size rather than holding —
 * 885 B/segment at 5 segments, 2,237 B/segment at 5,010 — so no "N KiB per
 * segment" rule read off a small fixture is safe to extrapolate. The flat
 * control on the same harness reproduces the 0.6 KiB figure above (656 B/segment
 * on `solution_sample_1.cp`).
 *
 * The **render model is not the bulk of it**, which is worth stating because it
 * is the obvious thing to reach for: it is 7.8% of the session at every size
 * measured (145 KiB of 1.79 MiB, 849 KiB of 10.7 MiB). Dropping it from history
 * entries would recover a twelfth. The bulk is the arrangement, the census and
 * the per-component search state, and shedding those means dropping the session
 * and re-folding on restore — which 3D can do exactly, since its payload is
 * bit-identical across refolds of the same segments, but which is a behaviour
 * change rather than a bound. It is not done; the plan's Phase 8 records the
 * measurement so the decision is takeable rather than guessed.
 *
 * The exposure that number bounds is narrow: only *deleted* figures are retained
 * beyond their live entry, so it takes deleting many large 3D figures inside one
 * undo window (`MAX_CP_HISTORY`) to accumulate, and the largest corpus files are
 * refused by the admission gate before a session is ever allocated.
 */

import { createHandleCounts } from '../../lib/handleCounts';
import { dropFolded3dAuxLines, resetFolded3dAuxLines } from './folded3dAuxLines';
import { dropFolded3dRenderModel, resetFolded3dRenderModels } from './folded3dRenderModels';
import { clearAllFolded3dOrbits } from './folded3dRuntime';
import { dropFoldedFlatScene, resetFoldedFlatScenes } from './foldedFlatScenes';
import {
  dropSolutionFrontier,
  resetSolutionFrontiers,
  seedSolutionFrontier,
  startSolutionFrontier,
} from './foldedSolutionFrontiers';

/**
 * The references to Edit's engine's handles, whose generation moves on when
 * {@link resetFoldedFigureHandles} closes or replaces a document.
 */
const handles = createHandleCounts((handle) => {
  // A 3D figure's geometry is reachable only through its handle, so it goes at
  // the same moment. Keeping it alive past the session it describes would leak
  // a quarter of a megabyte per figure that scrolled off the undo stack. The
  // flat figure's paper scene is the same kind of thing for the same reason.
  dropFolded3dRenderModel(handle);
  dropFolded3dAuxLines(handle);
  dropFoldedFlatScene(handle);
  // How far its layer-order search reached belongs to this session alone; the
  // next fold the kernel gives the slot to has found nothing yet.
  dropSolutionFrontier(handle);
  return freeHandle(handle);
});

/**
 * The actual free. Injected so the store can supply its runtime binding without
 * this module importing the wasm layer (and so tests can observe frees).
 */
export type FreeFoldedFigureHandle = (handle: number) => Promise<void> | void;

let freeHandle: FreeFoldedFigureHandle = () => {};

/** Install the free implementation. Called once, from the store slice. */
export function setFoldedFigureHandleFree(free: FreeFoldedFigureHandle): void {
  freeHandle = free;
}

/**
 * A handle the kernel just made, taken by the live list: one reference, and
 * how far its layer-order search has reached — only what the fold reports,
 * or, for a duplicate (`copyFrom`, its original's handle), as far as the
 * session it is a copy of (`foldedSolutionFrontiers.ts`).
 */
export function adoptFoldedFigureHandle(
  handle: number,
  { copyFrom }: { copyFrom?: number | null } = {}
): void {
  if (copyFrom === undefined) startSolutionFrontier(handle);
  else seedSolutionFrontier(handle, copyFrom);
  retainFoldedFigureHandle(handle);
}

/**
 * A handle the kernel just made for a press that keeps it a while with no
 * figure holding it: the Layer order dialog's own fold, or a reopened figure's
 * fold until it is the figure's. Adopted into the count. The returned release
 * lets go of it once, and only in the generation of handles it was adopted in:
 * a document replaced meanwhile freed it with every other, and the kernel may
 * have given its slot to the new document's next fold by then. A press that
 * hands the fold to a figure instead never calls it.
 */
export function adoptTransientFoldedFigureHandle(handle: number): () => void {
  adoptFoldedFigureHandle(handle);
  const epoch = handles.epoch();
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (handles.epoch() === epoch) releaseFoldedFigureHandle(handle);
  };
}

/** Take a reference to `handle`. No-op for a figure that has none yet. */
export function retainFoldedFigureHandle(handle: number | null | undefined): void {
  handles.retain(handle);
}

/** Retain every handle in a figure list (a history entry taking ownership). */
export function retainFoldedFigureHandles(figures: readonly { handle: number | null }[]): void {
  for (const figure of figures) retainFoldedFigureHandle(figure.handle);
}

/** Drop a reference, freeing the handle when the last one goes ({@link createHandleCounts}). */
export function releaseFoldedFigureHandle(handle: number | null | undefined): void {
  handles.release(handle);
}

/** Release every handle in a figure list (a history entry being evicted). */
export function releaseFoldedFigureHandles(figures: readonly { handle: number | null }[]): void {
  for (const figure of figures) releaseFoldedFigureHandle(figure.handle);
}

/** Current reference count, for tests and diagnostics. */
export function foldedFigureHandleRefCount(handle: number): number {
  return handles.count(handle);
}

/** Which teardown generation the live handles belong to (`HandleCounts.epoch`). */
export function foldedFigureHandleEpoch(): number {
  return handles.epoch();
}

/**
 * Free every handle still held, then drop all bookkeeping — for closing or
 * replacing a document, and for test isolation.
 *
 * This used to drop the bookkeeping *without* freeing, on the stated grounds
 * that closing a document took the session's handles with it. It does not:
 * `CpSession::free_document` nulls the document slot only, and folded figures
 * live in their own arena that nothing else empties. So every handle reachable
 * only from bookkeeping — which after a close is all of them, including the ones
 * held by undo entries rather than by a live figure — stayed allocated in the
 * wasm heap for the tab's lifetime, at up to 10.7 MiB a session.
 *
 * Freeing here cannot double-free: `handles` is the only record of what is
 * outstanding, and it is cleared in the same breath, so nothing can release one
 * of these afterwards.
 */
export function resetFoldedFigureHandles(): Promise<void> {
  const freed = handles.reset();
  resetHandleTables();
  // Awaitable so a caller replacing a document can let the kernel settle before
  // folding into it again; safe to ignore, which every other caller does.
  return freed;
}

/**
 * Drop all bookkeeping and free nothing, for an engine that crashed. The one
 * that replaces it numbers its handles from 0 again, so a free would let go of
 * a figure folded since.
 */
export function forgetFoldedFigureHandles(): void {
  handles.forget();
  resetHandleTables();
}

/** Everything kept beside a handle. */
function resetHandleTables(): void {
  resetFolded3dRenderModels();
  resetFolded3dAuxLines();
  resetFoldedFlatScenes();
  resetSolutionFrontiers();
  // The other 3D side table, torn down at the same point and for the same
  // reason: a live orbit frame outliving its document would draw a figure at a
  // camera no entry in the store has.
  clearAllFolded3dOrbits();
}
