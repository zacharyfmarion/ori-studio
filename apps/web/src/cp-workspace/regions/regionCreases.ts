/**
 * Which creases a linked region is made of (D3), chosen the one way the
 * Diagram's capture, Refresh and link status and Fold's Import CP all use:
 * from the document snapshot the capture starts from, so a link can never read
 * stale against the pattern it was just made from.
 *
 * A link finds its sheet by what it is, not where it sits
 * (implementation-plans/pattern-identity.md): the one still in its place,
 * unchanged or edited there; else a sheet of the same outline whose creases
 * are the ones it remembers, wherever it is now (`resolveMovedRegion`, among
 * the sheets of the index the selection toolbar uses). It is made of every
 * line the index puts in it. What is folded — and what
 * {@link StepCreases.fingerprint} is taken over — is the sheet's foldable
 * lines, in kernel order.
 *
 * Fingerprints are of the drawing (`rc2:`), relative, so neither a move nor
 * cutting a line into pieces is a change. A link that keeps one by an older
 * rule — the pieces (`rc1:`) or absolute (`cs1:`) — is compared by that rule
 * ({@link fingerprintLike}), and its next capture writes `rc2:`.
 *
 * Pure: no store, no kernel.
 */
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { cpLinesByIds, foldedSourceFingerprint } from '../folded/foldedFigureStaleness';
import { kernelLineOrder } from '../folded/foldRoute';
import {
  fingerprintRule,
  relativeCreaseFingerprint,
  relativePiecesFingerprint,
  resolveMovedRegion,
  type RegionFound,
} from './regionIdentity';
import { resolveRegion, type RegionReference } from './regionReference';
import { sheetRegions, type CpSheetRegion } from '../sheets/cpSheetRegions';
import { selectedFoldableCpLineIds } from '../../lib/creasePatternClipboard';
import { lineContentFingerprint } from '../../lib/creaseFingerprint';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';

/** A region of the open pattern a link names: a sheet, by its outline. */
export type RegionCreaseScope = { kind: 'segment'; region: RegionReference };

/** A sheet's two fingerprints by one rule: over the lines it folds, and over every line it draws. */
export interface CreaseFingerprints {
  readonly fingerprint: string;
  readonly drawnFingerprint: string;
}

export interface StepCreases {
  /** Every line the scope covers, aux lines included: what a crease-pattern picture draws. */
  scopedLineIds: number[];
  /** The scope's foldable lines, in kernel order: what is folded, and what {@link fingerprint} covers. */
  foldLineIds: number[];
  /** The fingerprint of the drawing (`rc2:`) over {@link foldLineIds}: what a folded picture is of. */
  fingerprint: string;
  /**
   * The fingerprint of the drawing over {@link scopedLineIds}: what a
   * crease-pattern picture draws, aux lines included, so moving one marks it
   * out of date.
   */
  drawnFingerprint: string;
  /** The same two piece by piece (`rc1:`), for a link that keeps one from before the drawing's. */
  pieces: CreaseFingerprints;
  /** The same two as absolute fingerprints (`cs1:`), for a link that keeps one from before either. */
  absolute: CreaseFingerprints;
  /** The paper the sheet covers, in pattern units: its outline. A crease-pattern picture fills it. */
  paper: Point[][];
  /** The sheet: what its thumbnail is drawn from and its simulated model built for. */
  sheet: CpSheetRegion;
  /** How the region was found: unchanged (wherever it is), in its place, or as the only one of its shape. */
  found: RegionFound;
}

/**
 * What a link remembers of its creases: the fingerprint it keeps, and whether
 * it was taken over every line drawn (a crease-pattern picture, a References
 * card) or the lines folded.
 */
export interface KnownCreases {
  fingerprint: string | null;
  drawn: boolean;
}

/**
 * A scope's creases today, or why there are none:
 * - `missing`: the sheet is gone (merged, split, no longer closed by its
 *   border, or moved and changed among others of its shape), or has no
 *   foldable crease;
 * - `unknown`: a sheet cannot be looked for yet, because the sheet index is
 *   not ready.
 */
export type StepCreaseChoice =
  { status: 'found'; creases: StepCreases } | { status: 'missing' } | { status: 'unknown' };

/**
 * The scope's creases today. `known` is what the link remembers, which lets
 * it find its sheet after a move; without it (a link being made now, to a
 * sheet just taken from this index) the sheet is found where it is.
 */
export function chooseRegionCreases(
  document: OristudioCpDocumentSnapshot,
  scope: RegionCreaseScope,
  sheets: CpSheetIndex | null,
  known: KnownCreases | null = null
): StepCreaseChoice {
  if (!sheets) return { status: 'unknown' };
  const regions = sheetRegions(sheets);
  const creasesOf = (sheet: CpSheetRegion) => sheetCreases(document, sheets, sheet);
  const resolved = known
    ? resolveMovedRegion(scope.region, regions, {
        fingerprint: known.fingerprint,
        fingerprintOf: (sheet) => {
          const creases = creasesOf(sheet);
          return creases ? fingerprintLike(creases, known) : null;
        },
      })
    : inPlace(scope, regions);
  if (!resolved) return { status: 'missing' };
  const creases = creasesOf(resolved.segment);
  if (!creases) return { status: 'missing' };
  return { status: 'found', creases: { ...creases, found: resolved.found } };
}

/**
 * Sheet `sheet` of `sheets`' creases, as a link made to it now would choose
 * them (`chooseRegionCreases`): taken from the index itself, so nothing is
 * looked for. Null for a sheet the index lacks, or one with no foldable crease.
 */
export function creasesOfSheet(
  document: OristudioCpDocumentSnapshot,
  sheets: CpSheetIndex,
  sheet: number
): StepCreases | null {
  const region = sheetRegions(sheets)[sheet];
  const creases = region ? sheetCreases(document, sheets, region) : null;
  return creases ? { ...creases, found: 'in-place' } : null;
}

function inPlace(scope: RegionCreaseScope, regions: readonly CpSheetRegion[]) {
  const segment = resolveRegion(scope.region, regions);
  return segment ? { segment, found: 'in-place' as const } : null;
}

/**
 * The fingerprint of `creases` that a link's is compared with: over the lines
 * it was taken over, by the rule it was taken with (`fingerprintRule`). With
 * none kept, the drawing's, as a capture now would keep.
 */
export function fingerprintLike(creases: Omit<StepCreases, 'found'>, known: KnownCreases): string {
  const rule = known.fingerprint === null ? 'drawing' : fingerprintRule(known.fingerprint);
  const fingerprints =
    rule === 'drawing' ? creases : rule === 'pieces' ? creases.pieces : creases.absolute;
  return known.drawn ? fingerprints.drawnFingerprint : fingerprints.fingerprint;
}

/** Whether the creases chosen today are the ones a link remembers, by the rule its fingerprint was taken with. */
export function creasesMatch(creases: StepCreases, known: KnownCreases): boolean {
  return known.fingerprint !== null && fingerprintLike(creases, known) === known.fingerprint;
}

/**
 * A sheet's creases in this document, or null when it has none to fold:
 * worked out once per sheet while the lines stay as they are, since finding a
 * moved sheet asks it of every sheet of the same shape, and every linked card
 * asks for its own.
 */
function sheetCreases(
  document: OristudioCpDocumentSnapshot,
  index: CpSheetIndex,
  sheet: CpSheetRegion
): Omit<StepCreases, 'found'> | null {
  // Keyed by the lines' content, not the snapshot: a selection replaces the
  // snapshot and changes nothing a fingerprint reads, and recomputing every
  // card's fingerprints on each one cost the diagram seconds on a large canvas.
  const content = lineContentFingerprint(document);
  if (sheetCache?.content !== content || sheetCache.index !== index) {
    sheetCache = { content, index, bySheet: new Map() };
  }
  const cached = sheetCache.bySheet.get(sheet.id);
  if (cached !== undefined) return cached;
  const scopedLineIds = [...sheet.lineIds];
  const foldLineIds = kernelLineOrder(
    selectedFoldableCpLineIds(document, { ...emptyOristudioCpSelection(), lines: scopedLineIds })
  );
  const creases =
    foldLineIds.length === 0
      ? null
      : (() => {
          const folded = cpLinesByIds(document, foldLineIds);
          const drawn = cpLinesByIds(document, scopedLineIds);
          return {
            scopedLineIds,
            foldLineIds,
            fingerprint: relativeCreaseFingerprint(folded),
            drawnFingerprint: relativeCreaseFingerprint(drawn),
            pieces: fingerprintsWhenAsked(relativePiecesFingerprint, folded, drawn),
            absolute: fingerprintsWhenAsked(foldedSourceFingerprint, folded, drawn),
            paper: sheet.boundary,
            sheet,
          };
        })();
  sheetCache.bySheet.set(sheet.id, creases);
  return creases;
}

/**
 * Fingerprints by an older rule, each taken the first time it is asked for:
 * only a link that keeps one by that rule asks, and most keep the drawing's.
 */
function fingerprintsWhenAsked(
  rule: (lines: readonly OristudioCpLineSegment[]) => string,
  folded: readonly OristudioCpLineSegment[],
  drawn: readonly OristudioCpLineSegment[]
): CreaseFingerprints {
  let fingerprint: string | undefined;
  let drawnFingerprint: string | undefined;
  return {
    get fingerprint() {
      return (fingerprint ??= rule(folded));
    },
    get drawnFingerprint() {
      return (drawnFingerprint ??= rule(drawn));
    },
  };
}

/** One slot: one crease pattern is open, and superseded lines are not asked about again. */
let sheetCache: {
  content: string;
  index: CpSheetIndex;
  bySheet: Map<number, Omit<StepCreases, 'found'> | null>;
} | null = null;
