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
 * - **A face held for one step** (P3–P5): the Hold still pin in the step's
 *   Layer order dialog records a spot for that step alone (`pick`, an own
 *   hold, {@link isOwnHeld}); its sheet's spot, Edit's figures and the
 *   sheet's other steps never change. Every capture that follows the sheet
 *   keeps it, and it is never out of date for a hold, whatever the sheet
 *   picks; a new link drops it, since its spot is the old sheet's. The
 *   step's Held face row puts it back on its sheet's
 *   ({@link rejoinSheetHold}).
 * - **Pose** and the step's Layer order dialog fold from the step's own hold
 *   ({@link stepOwnHold}), so what they show is its picture; Refresh is what
 *   moves it.
 * - **Only a fold is held.** A crease-pattern or simulated picture is not of
 *   a fold of the kernel's — a simulated one takes at most the layer order of
 *   one, from the step's own hold: its capture keeps the step's hold as it
 *   was (the pose it remembers for its folded picture is relative to it), and
 *   its link never goes out of date for a hold.
 *
 * Pure: no store, no kernel.
 */
import { heldSpotOfSheet, type HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { FACE_ONE, holdAt, type FoldHold } from '../../lib/cpFoldRuntime';
import { lineContentFingerprint } from '../../lib/creaseFingerprint';
import type { Point } from '../../lib/geometry';
import type {
  DiagramCpRender,
  DiagramCpSource,
  DiagramHeldFace,
} from '../document/diagramDocument';
import type { StepCreases } from './captureCreases';

/**
 * How a capture holds a step's fold:
 *
 * - `new`: a link made now, which records its sheet's hold;
 * - `sheet`: the step brought to its sheet's hold, keeping the order it shows
 *   — or, for a step holding a face of its own, kept on it;
 * - `step`: the step's own, as its picture shows it;
 * - `pick`: a face picked for the step alone, under `spot` (the crease
 *   pattern's coordinates): the dialog's Apply after its pin moved, whose
 *   applied order carries the step's order across itself.
 *
 * `held` is the step's, as its source keeps it (absent: captured before held faces).
 */
export type StepHoldRequest =
  | { readonly follow: 'new' }
  | { readonly follow: 'sheet' | 'step'; readonly held: DiagramHeldFace | undefined }
  | { readonly follow: 'pick'; readonly spot: Point };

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

/**
 * A capture that puts a step holding a face of its own back on its sheet's:
 * the Held face row's Reset. Its spot is read as one that follows the sheet,
 * so the plan moves the step to the sheet's face, carrying the order it
 * shows from its own (`was`), as a Refresh moves one whose sheet picked
 * another.
 */
export function rejoinSheetHold(source: Pick<DiagramCpSource, 'held'>): StepHoldRequest {
  return { follow: 'sheet', held: withoutOwn(source.held) };
}

/** Whether a step holds a face picked for it alone (`own`), which never follows its sheet's. */
export function isOwnHeld(
  held: DiagramHeldFace | undefined
): held is { readonly at: readonly [number, number]; readonly own: true } {
  return held !== undefined && held !== 'middle' && held.own === true;
}

/** `held` read as following its sheet: an own spot as a plain one, anything else as it is. */
export function withoutOwn(held: DiagramHeldFace | undefined): DiagramHeldFace | undefined {
  return isOwnHeld(held) ? { at: held.at } : held;
}

/** `held` as the step's own: a spot its sheet picked as one picked for the step alone, anything else as it is. */
export function asOwn(held: DiagramHeldFace | undefined): DiagramHeldFace | undefined {
  return held === undefined || held === 'middle' ? held : { at: held.at, own: true };
}

/**
 * The spot a step's fold is held by, in the crease pattern's coordinates:
 * its `at` from where its sheet's least corner is now, its own or its
 * sheet's alike. Null for the middle of the paper, or a step captured before
 * held faces (face 1), which no spot holds.
 */
export function heldSpotOf(held: DiagramHeldFace | undefined, origin: Point): Point | null {
  return held === undefined || held === 'middle'
    ? null
    : { x: origin.x + held.at[0], y: origin.y + held.at[1] };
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

/**
 * Whether two recorded holds are the same: both the middle, or the same spot
 * exactly (it is copied, never measured), both the step's own or neither.
 */
export function sameHeldFace(
  a: DiagramHeldFace | undefined,
  b: DiagramHeldFace | undefined
): boolean {
  if (a === undefined || b === undefined || a === 'middle' || b === 'middle') return a === b;
  return a.at[0] === b.at[0] && a.at[1] === b.at[1] && isOwnHeld(a) === isOwnHeld(b);
}

/**
 * The hold a step's picture shows: face 1 for a step captured before held
 * faces; the middle of its paper; or its spot, its own or its sheet's, where
 * its sheet is now.
 */
export function stepOwnHold(
  held: DiagramHeldFace | undefined,
  sheet: Pick<SheetHold, 'origin'>
): FoldHold {
  return held === undefined ? FACE_ONE : holdAt(heldSpotOf(held, sheet.origin));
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
   * the fold holds what the picture shows, there is no picture yet, or the
   * dialog's applied order carries it across itself (`pick`).
   */
  readonly was: FoldHold | null;
}

/** How a capture holds a step's fold, by the rules above, given what its sheet holds now. */
export function stepFoldPlan(request: StepHoldRequest, sheet: SheetHold): StepFoldPlan {
  const sheets = sheetHeldFace(sheet);
  const sheetHold = holdAt(
    sheet.picked ? { x: sheet.origin.x + sheet.picked.x, y: sheet.origin.y + sheet.picked.y } : null
  );
  switch (request.follow) {
    case 'new':
      // A spot picked for a step alone is its old sheet's: a new link starts on its sheet's hold.
      return { now: sheetHold, held: sheets, kept: sheets, was: null };
    case 'pick': {
      // Measured from the sheet's least corner, as every `at`; the applied order carries the step's across.
      const { spot } = request;
      const own: DiagramHeldFace = {
        at: [spot.x - sheet.origin.x, spot.y - sheet.origin.y],
        own: true,
      };
      return { now: holdAt(spot), held: own, kept: own, was: null };
    }
    case 'step':
      return {
        now: stepOwnHold(request.held, sheet),
        held: request.held,
        kept: request.held,
        was: null,
      };
    case 'sheet': {
      // A face held for the step alone stays, whatever its sheet holds: as its own.
      if (isOwnHeld(request.held)) {
        return {
          now: stepOwnHold(request.held, sheet),
          held: request.held,
          kept: request.held,
          was: null,
        };
      }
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
 * middle (or face 1, captured before held faces) while none is picked; and a
 * face held for the step alone, always, since it never follows its sheet.
 * False makes a current link out of date; a Refresh brings it to the sheet's
 * hold.
 */
export function heldCurrent(held: DiagramHeldFace | undefined, sheet: SheetHold): boolean {
  if (isOwnHeld(held)) return true;
  if (sheet.picked === null) return held === undefined || held === 'middle';
  return sameHeldFace(held, sheetHeldFace(sheet));
}
