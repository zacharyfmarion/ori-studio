/**
 * The face each sheet's folds hold still, as the user picked it
 * (`implementation-plans/hold-still-face.md`, D7 and build decisions 3–6): a
 * spot on the paper, kept per sheet, never a face number, which renumbers
 * after any crease edit. A sheet with no spot holds the middle of the paper
 * being folded, which the kernel resolves itself (`starting_face_at` with no
 * spot), so only a picked spot is ever kept.
 *
 * **Keyed to its sheet as a Diagram link is** (`regions/regionCreases.ts`,
 * `implementation-plans/pattern-identity.md`): the sheet's rim where it was
 * keyed, and a relative fingerprint of its fold lines (`rc2:`, the drawing
 * they make; `rc1:` from before it, read by its own rule). A sheet
 * edited in place keeps its spot; one moved unchanged takes it along; one
 * moved and changed is not guessed at, and folds from the middle until the
 * spot is picked again. The spot itself is measured from the sheet outline's
 * least corner (its box's least x and least y, as `relativeCreaseFingerprint`
 * measures lines), so it moves with the sheet.
 *
 * **Re-anchored** at a pick ({@link withHeldSpot} keys the entry to the sheet
 * as it is), at a fold that found its sheet moved or edited
 * ({@link reanchoredHeldSpot}), and at save ({@link reanchoredHeldSpots}), so
 * a sheet edited and then moved is found again whenever a fold or a save came
 * between.
 *
 * Pure: no store, no kernel. The sheet index is the caller's.
 */
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { sameJson } from '../../lib/documentFile';
import type { Point } from '../../lib/geometry';
import { chooseRegionCreases, creasesMatch, type StepCreases } from '../regions/regionCreases';
import type { RegionFound } from '../regions/regionIdentity';
import {
  boundariesMatch,
  regionReferenceFor,
  type RegionReference,
} from '../regions/regionReference';

/** A sheet's held spot, as the project file keeps it (`heldFacesFile.ts`). */
export interface HeldSpot {
  /** The sheet, as a Diagram link remembers one: its rim where it was keyed. */
  region: RegionReference;
  /** The relative fingerprint of the sheet's fold lines when keyed (`rc2:`; `rc1:` from before): what finds it after a move. */
  fingerprint: string;
  /** The spot, from the sheet outline's least corner, in pattern units. */
  at: Point;
}

/**
 * What a session holds: this build's spots, and a newer build's entries,
 * carried as they came and written back unchanged, never resolved.
 */
export type HeldSpotEntry =
  | { readonly kind: 'spot'; readonly spot: HeldSpot }
  | { readonly kind: 'newer'; readonly saved: Readonly<Record<string, unknown>> };

/** No spot picked on any sheet: every fold holds the middle of its paper. */
export const NO_HELD_SPOTS: readonly HeldSpotEntry[] = Object.freeze([]);

/** A sheet's held spot, found on the sheet as it is now. */
export interface HeldSpotOfSheet {
  /** The entry's place in the list. */
  index: number;
  spot: HeldSpot;
  /** How its sheet was found: unchanged (wherever it is), or edited in its place. */
  found: RegionFound;
  /** The spot on the sheet as it is now, in crease-pattern coordinates. */
  point: Point;
  /** The sheet's creases now. */
  creases: StepCreases;
}

/** The spot at `point` (crease-pattern coordinates) on the sheet `creases` are of, keyed to it as it is now. */
export function heldSpotFor(
  creases: Pick<StepCreases, 'sheet' | 'fingerprint'>,
  point: Point
): HeldSpot {
  const { minX, minY } = creases.sheet.bounds;
  return {
    region: regionReferenceFor(creases.sheet),
    fingerprint: creases.fingerprint,
    at: { x: point.x - minX, y: point.y - minY },
  };
}

/** The sheet `spot` is on today, by the rules a Diagram link is found by; null when it is not found. */
function sheetOfHeldSpot(
  document: OristudioCpDocumentSnapshot,
  index: CpSheetIndex,
  spot: HeldSpot
): StepCreases | null {
  const choice = chooseRegionCreases(document, { kind: 'segment', region: spot.region }, index, {
    fingerprint: spot.fingerprint,
    drawn: false,
  });
  return choice.status === 'found' ? choice.creases : null;
}

/** How far a spot's rim lies from its sheet's now: between their outlines' least corners. */
function rimDistance(spot: HeldSpot, creases: StepCreases): number {
  const { minX, minY } = creases.sheet.bounds;
  return Math.hypot(spot.region.bounds.minX - minX, spot.region.bounds.minY - minY);
}

/**
 * The spot sheet `sheet` (its position in `index`) holds, or null for the
 * middle. Of several entries that find it, the one keyed at its rim where it
 * is wins (an edited sheet beside an identical copy keeps its own), then the
 * moved one keyed nearest.
 */
export function heldSpotOfSheet(
  document: OristudioCpDocumentSnapshot,
  index: CpSheetIndex,
  sheet: number,
  entries: readonly HeldSpotEntry[]
): HeldSpotOfSheet | null {
  let best: { found: HeldSpotOfSheet; inPlace: boolean; distance: number } | null = null;
  for (const [at, entry] of entries.entries()) {
    if (entry.kind !== 'spot') continue;
    const creases = sheetOfHeldSpot(document, index, entry.spot);
    if (!creases || creases.sheet.id !== sheet) continue;
    const inPlace = boundariesMatch(entry.spot.region.boundary, creases.sheet.boundary);
    const distance = rimDistance(entry.spot, creases);
    if (best && (best.inPlace || (!inPlace && best.distance <= distance))) continue;
    const { minX, minY } = creases.sheet.bounds;
    best = {
      inPlace,
      distance,
      found: {
        index: at,
        spot: entry.spot,
        found: creases.found,
        point: { x: minX + entry.spot.at.x, y: minY + entry.spot.at.y },
        creases,
      },
    };
  }
  return best?.found ?? null;
}

/** The point a fold of sheet `sheet` holds: its picked spot, or null for the middle of the paper. */
export function heldPointOfSheet(
  document: OristudioCpDocumentSnapshot,
  index: CpSheetIndex,
  sheet: number,
  entries: readonly HeldSpotEntry[]
): Point | null {
  return heldSpotOfSheet(document, index, sheet, entries)?.point ?? null;
}

/**
 * `entries` with no spot on sheet `sheet`: every entry that finds it now goes,
 * and its folds hold the middle again. The very list when none did.
 */
export function withoutHeldSpot(
  document: OristudioCpDocumentSnapshot,
  index: CpSheetIndex,
  entries: readonly HeldSpotEntry[],
  sheet: number
): readonly HeldSpotEntry[] {
  const kept = entries.filter(
    (entry) =>
      entry.kind !== 'spot' || sheetOfHeldSpot(document, index, entry.spot)?.sheet.id !== sheet
  );
  return kept.length === entries.length ? entries : kept;
}

/** `entries` with `spot` as sheet `sheet`'s, in place of any it held; the very list when it holds that spot already. */
export function withHeldSpot(
  document: OristudioCpDocumentSnapshot,
  index: CpSheetIndex,
  entries: readonly HeldSpotEntry[],
  sheet: number,
  spot: HeldSpot
): readonly HeldSpotEntry[] {
  if (sameJson(heldSpotOfSheet(document, index, sheet, entries)?.spot, spot)) return entries;
  return [...withoutHeldSpot(document, index, entries, sheet), { kind: 'spot', spot }];
}

/**
 * `spot` keyed again to the sheet `creases` found it on, as that sheet is now;
 * the same spot when nothing moved. A fingerprint by an older rule (`rc1:`)
 * is kept while the sheet's fold lines still match it, as a pose keeps a
 * link's, so opening a project and saving it rewrites no spot.
 */
function reanchored(spot: HeldSpot, creases: StepCreases): HeldSpot {
  const kept = creasesMatch(creases, { fingerprint: spot.fingerprint, drawn: false });
  const now: HeldSpot = {
    region: regionReferenceFor(creases.sheet),
    fingerprint: kept ? spot.fingerprint : creases.fingerprint,
    at: spot.at,
  };
  return sameJson(now, spot) ? spot : now;
}

/**
 * `entries` with sheet `sheet`'s spot keyed again to the sheet as it is now,
 * for a fold that found it moved or edited; the very list when it holds
 * none, or holds it keyed so already.
 */
export function reanchoredHeldSpot(
  document: OristudioCpDocumentSnapshot,
  index: CpSheetIndex,
  entries: readonly HeldSpotEntry[],
  sheet: number
): readonly HeldSpotEntry[] {
  const held = heldSpotOfSheet(document, index, sheet, entries);
  if (!held) return entries;
  const spot = reanchored(held.spot, held.creases);
  if (spot === held.spot) return entries;
  return entries.map((entry, at) => (at === held.index ? { kind: 'spot', spot } : entry));
}

/**
 * Every spot keyed again to its sheet as it is now, for the save: one whose
 * sheet is not found today, and a newer build's, as they came. The very list
 * when nothing moved.
 */
export function reanchoredHeldSpots(
  document: OristudioCpDocumentSnapshot,
  index: CpSheetIndex,
  entries: readonly HeldSpotEntry[]
): readonly HeldSpotEntry[] {
  let changed = false;
  const next = entries.map((entry): HeldSpotEntry => {
    if (entry.kind !== 'spot') return entry;
    const creases = sheetOfHeldSpot(document, index, entry.spot);
    if (!creases) return entry;
    const spot = reanchored(entry.spot, creases);
    if (spot === entry.spot) return entry;
    changed = true;
    return { kind: 'spot', spot };
  });
  return changed ? next : entries;
}
