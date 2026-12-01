/**
 * The face a linked step's fold holds still
 * (`implementation-plans/hold-still-face.md`, build decision 11): the face
 * that stays where the crease pattern draws it, front toward the reader, with
 * every other face folded around it. A step's turn, side and layer order are
 * relative to it.
 *
 * A step records how it was held (`DiagramCpSource.held`): the middle of its
 * sheet's paper, or its sheet's picked spot. Every capture of a link made now
 * records one. A step captured before held faces records none and keeps
 * folding from face 1, its picture as it was, until its sheet's spot is
 * picked: then it shows out of date ({@link heldCurrent}), and a Refresh
 * holds the spot, keeping the step's turn and side numbers and the layer
 * order it shows (`captureHold.ts`).
 *
 * - **A capture** ({@link stepFoldPlan}) brings the step to its sheet's hold
 *   (`sheet`: Refresh, Refresh all, Show as, Relink to its own sheet,
 *   Duplicate as), records it for a link made now (`new`), or keeps the
 *   step's own (`step`: what the Layer order dialog opened on the step
 *   analysed, and a turn it left).
 * - **Pose** and the step's Layer order dialog fold from the step's own hold
 *   ({@link stepOwnHold}), so what they show is its picture; Refresh is what
 *   moves it.
 * - **Only a fold is held.** A crease-pattern or simulated picture folds
 *   nothing in the kernel: its capture keeps the step's hold as it was (the
 *   pose it remembers for its folded picture is relative to it), and its
 *   link never goes out of date for a hold.
 *
 * Pure: no store, no kernel.
 */
import { heldSpotOfSheet, type HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { FACE_ONE, holdAt, MIDDLE_OF_THE_PAPER, type FoldHold } from '../../lib/cpFoldRuntime';
import { lineContentFingerprint } from '../../lib/creaseFingerprint';
import type { Point } from '../../lib/geometry';
import type { DiagramCpRender, DiagramCpSource, DiagramHeldFace } from '../document/diagramDocument';
import type { StepCreases } from './captureCreases';

/**
 * How a capture holds a step's fold:
 *
 * - `new`: a link made now, which records its sheet's hold;
 * - `sheet`: the step brought to its sheet's hold, keeping the order it shows;
 * - `step`: the step's own, as its picture shows it.
 *
 * `held` is the step's, as its source keeps it (absent: captured before held faces).
 */
export type StepHoldRequest =
  | { readonly follow: 'new' }
  | { readonly follow: 'sheet' | 'step'; readonly held: DiagramHeldFace | undefined };

/** A link made now: it records its sheet's hold. */
export const NEW_LINK_HOLD: StepHoldRequest = Object.freeze({ follow: 'new' });

/** A capture that brings a linked step to its sheet's hold: Refresh, and every capture outside Pose. */
export function followSheetHold(source: Pick<DiagramCpSource, 'held'>): StepHoldRequest {
  return { follow: 'sheet', held: source.held };
}

/** A capture that keeps the step's own hold: the Layer order dialog's Apply, or turn, on it. */
export function keepStepHold(source: Pick<DiagramCpSource, 'held'>): StepHoldRequest {
  return { follow: 'step', held: source.held };
}

/** What a step's sheet asks its folds to hold now. */
export interface SheetHold {
  /** The sheet outline's least corner now: where a step's `at` and the sheet's spot are measured from. */
  readonly origin: Point;
  /** The sheet's picked spot, measured from `origin` (`HeldSpot.at`); null when it holds the middle. */
  readonly picked: Point | null;
}

/** The least corner of the sheet `creases` are of: where a held spot is measured from. */
export function sheetOrigin(creases: Pick<StepCreases, 'sheet'>): Point {
  const { minX, minY } = creases.sheet.bounds;
  return { x: minX, y: minY };
}

/** A sheet holding the middle of its paper, measured from its least corner. */
export function middleSheetHold(creases: Pick<StepCreases, 'sheet'>): SheetHold {
  return { origin: sheetOrigin(creases), picked: null };
}

/**
 * What the sheet `creases` are of holds now: its picked spot among
 * `entries` (the store's `oristudioCpHeldSpots`), found as Edit finds it
 * (`heldSpotOfSheet`), or the middle. Answers are kept per sheet while the
 * lines, the index and the entries stay as they are: every linked card asks.
 */
export function sheetHoldOf(
  document: OristudioCpDocumentSnapshot,
  sheets: CpSheetIndex,
  creases: Pick<StepCreases, 'sheet'>,
  entries: readonly HeldSpotEntry[]
): SheetHold {
  const origin = sheetOrigin(creases);
  // No spot picked anywhere, the usual case: nothing to look for.
  if (!entries.some((entry) => entry.kind === 'spot')) return { origin, picked: null };
  const content = lineContentFingerprint(document);
  let cached = pickedBySheet.get(entries);
  if (cached?.content !== content || cached.index !== sheets) {
    cached = { content, index: sheets, bySheet: new Map() };
    pickedBySheet.set(entries, cached);
  }
  let picked = cached.bySheet.get(creases.sheet.id);
  if (picked === undefined) {
    const at = heldSpotOfSheet(document, sheets, creases.sheet.id, entries)?.spot.at;
    picked = at ? { x: at.x, y: at.y } : null;
    cached.bySheet.set(creases.sheet.id, picked);
  }
  return { origin, picked };
}

/** Per list of spots (the store replaces it on every change): each sheet's, for the lines and index they were found in. */
const pickedBySheet = new WeakMap<
  readonly HeldSpotEntry[],
  { content: string; index: CpSheetIndex; bySheet: Map<number, Point | null> }
>();

/** The sheet's hold, as a step records it. */
export function sheetHeldFace(sheet: SheetHold): DiagramHeldFace {
  return sheet.picked ? { at: [sheet.picked.x, sheet.picked.y] } : 'middle';
}

/** Whether two recorded holds are the same: both the middle, or the same spot exactly (it is copied, never measured). */
export function sameHeldFace(a: DiagramHeldFace | undefined, b: DiagramHeldFace | undefined): boolean {
  if (a === undefined || b === undefined || a === 'middle' || b === 'middle') return a === b;
  return a.at[0] === b.at[0] && a.at[1] === b.at[1];
}

/**
 * The hold a step's picture shows: face 1 for a step captured before held
 * faces; the middle of its paper; or its spot, where its sheet is now.
 */
export function stepOwnHold(held: DiagramHeldFace | undefined, sheet: Pick<SheetHold, 'origin'>): FoldHold {
  if (held === undefined) return FACE_ONE;
  if (held === 'middle') return MIDDLE_OF_THE_PAPER;
  return holdAt({ x: sheet.origin.x + held.at[0], y: sheet.origin.y + held.at[1] });
}

/** A capture's hold, worked out ({@link stepFoldPlan}). */
export interface StepFoldPlan {
  /** What its fold holds. */
  readonly now: FoldHold;
  /** What the source of a fold records; absent for a step captured before held faces that keeps face 1. */
  readonly held: DiagramHeldFace | undefined;
  /** What the source of a picture that folds nothing records: the step's own, or its sheet's for a link made now. */
  readonly kept: DiagramHeldFace | undefined;
  /**
   * The hold the step's picture shows, when the fold moves it to another:
   * the layer order it shows is carried across (`captureHold.ts`). Null when
   * the fold holds what the picture shows, or there is no picture yet.
   */
  readonly was: FoldHold | null;
}

/** How a capture holds a step's fold, by the rules above, given what its sheet holds now. */
export function stepFoldPlan(request: StepHoldRequest, sheet: SheetHold): StepFoldPlan {
  const sheets = sheetHeldFace(sheet);
  const sheetHold = holdAt(sheet.picked ? { x: sheet.origin.x + sheet.picked.x, y: sheet.origin.y + sheet.picked.y } : null);
  switch (request.follow) {
    case 'new':
      return { now: sheetHold, held: sheets, kept: sheets, was: null };
    case 'step':
      return { now: stepOwnHold(request.held, sheet), held: request.held, kept: request.held, was: null };
    case 'sheet': {
      // Captured before held faces, on a sheet never picked: face 1, as it always folded.
      if (request.held === undefined && sheet.picked === null) {
        return { now: FACE_ONE, held: undefined, kept: undefined, was: null };
      }
      const was = sameHeldFace(request.held, sheets) ? null : stepOwnHold(request.held, sheet);
      return { now: sheetHold, held: sheets, kept: request.held, was };
    }
  }
}

/** Whether a render folds the kernel's creases, and so is held: a flat or 3D fold. */
export function foldsHeld(render: Pick<DiagramCpRender, 'mode'>): boolean {
  return render.mode === 'folded-flat' || render.mode === 'folded-3d';
}

/**
 * Whether a folded step holds what its sheet asks now: the same spot, or the
 * middle (or face 1, captured before held faces) while none is picked. False
 * makes a current link out of date; a Refresh brings it to the sheet's hold.
 */
export function heldCurrent(held: DiagramHeldFace | undefined, sheet: SheetHold): boolean {
  if (sheet.picked === null) return held === undefined || held === 'middle';
  return sameHeldFace(held, sheetHeldFace(sheet));
}
