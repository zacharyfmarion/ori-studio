/**
 * Whether a linked step still shows its pattern (D2, D3). Derived, never
 * stored: a diagram whose pattern changed while it was closed must reopen
 * saying so, which a status written at save would hide.
 *
 * - `current`: the creases the scope chooses today are the ones captured —
 *   every line drawn, for a crease pattern; the lines folded, for a fold,
 *   and every line its sheet holds when the link kept them, since a folded
 *   picture draws the sheet's aux lines too (`drawnLinesMatch`) — and a fold
 *   holds still the face its sheet asks for (`stepHold.ts`).
 * - `stale`: they changed, or the sheet's held spot was picked or reset
 *   since; Refresh captures them again.
 * - `missing`: there is nothing to choose — the region is gone, or has no
 *   foldable crease; Relink picks another.
 * - `unknown`: there is no pattern to ask (none is open), or a sheet cannot
 *   be looked for until the sheet index is ready.
 *
 * A step that owns its pattern is told against that alone
 * ({@link ownedPatternStatus}), whatever is open in Edit.
 *
 * Pure.
 */
import type { HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import type { CpSheetRegion } from '../../cp-workspace/sheets/cpSheetRegions';
import { documentHasAuxLines } from '../../cp-workspace/sheets/simulationLines';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { lineContentFingerprint } from '../../lib/creaseFingerprint';
import { fingerprintRule } from '../../cp-workspace/regions/regionIdentity';
import { cpDocumentOf } from '../document/cpDocumentAsset';
import {
  isCpDocumentAsset,
  isEditLink,
  isLockedStep,
  isPosedSource,
  ownsPattern,
  type DiagramAsset,
  type DiagramCpScope,
  type DiagramCpSource,
  type DiagramFoldStepSource,
  type DiagramOwnedCpSource,
  type DiagramReferencesSource,
  type DiagramStep,
  type DiagramStyle,
} from '../document/diagramDocument';
import type { FoldLinkContext } from '../fold/foldStepLink';
import { lightingChanged } from '../pictures/lighting';
import {
  chooseStepCreases,
  creasesMatch,
  drawnLinesMatch,
  knownCreasesOf,
  type KnownCreases,
  type StepCreaseChoice,
  type StepCreases,
} from './captureCreases';
import { foldsHeld, heldCurrent, sheetHoldOf } from './stepHold';

export type DiagramLinkStatus = 'current' | 'stale' | 'missing' | 'unknown';

/**
 * A source that points back at what it was made from: a linked pattern, or a
 * step sent from References — both regions of Edit's crease pattern — or a
 * step of a Fold sequence (`diagram/fold/foldStepLink.ts`).
 */
export type DiagramLinkedSource = DiagramCpSource | DiagramReferencesSource | DiagramFoldStepSource;

/** A step's link to what it was made from, when it has one this build can follow. */
export function linkedSourceOf(step: DiagramStep): DiagramLinkedSource | null {
  if (isLockedStep(step)) return null;
  const { source } = step;
  return source?.kind === 'cp' || source?.kind === 'references-step' || source?.kind === 'fold-step'
    ? source
    : null;
}

/** The links of Edit's crease pattern, which `linkStatus` tells: a linked pattern, or a References step. */
export type DiagramPatternLinkedSource = Exclude<DiagramLinkedSource, DiagramFoldStepSource>;

/**
 * Everything a link is told against: Edit's pattern and its sheet index, the
 * diagram's own patterns, and the Fold sequences and their replay.
 */
export interface DiagramLinkContext {
  readonly cp: {
    readonly document: OristudioCpDocumentSnapshot | null;
    readonly sheets: CpSheetIndex | null;
    /** Every sheet's picked spot (`oristudioCpHeldSpots`): what a folded step's held face is told against. */
    readonly heldSpots: readonly HeldSpotEntry[];
  };
  /** The diagram's assets: what a step that owns its pattern is told against. */
  readonly assets: Readonly<Record<string, DiagramAsset>>;
  readonly fold: FoldLinkContext;
}

/**
 * How a picture of a step's own pattern stands against the pattern the file
 * keeps: by the fingerprints kept with it, so nothing is folded and Edit is
 * never asked. `missing` when the file has no such pattern, or one that does
 * not read.
 */
export function ownedPatternStatus(
  source: Pick<DiagramOwnedCpSource, 'pattern' | 'fingerprint' | 'drawnFingerprint' | 'render'>,
  assets: Readonly<Record<string, DiagramAsset>>
): DiagramLinkStatus {
  const asset = assets[source.pattern];
  if (!isCpDocumentAsset(asset) || cpDocumentOf(asset) === null) return 'missing';
  const { drawn } = knownCreasesOf({ fingerprint: source.fingerprint, render: source.render });
  return samePrint(source.fingerprint, drawn ? asset.drawnFingerprint : asset.fingerprint) &&
    samePrint(source.drawnFingerprint, asset.drawnFingerprint)
    ? 'current'
    : 'stale';
}

/** How a step's picture stands against its crease pattern: Edit's, or the one the diagram keeps for it. */
export function stepPatternStatus(
  source: DiagramCpSource,
  { cp, assets }: Pick<DiagramLinkContext, 'cp' | 'assets'>
): DiagramLinkStatus {
  return ownsPattern(source)
    ? ownedPatternStatus(source, assets)
    : linkStatus(source, cp.document, cp.sheets, cp.heldSpots);
}

/** Whether two fingerprints say the same; one kept by another rule, or none kept, cannot say they differ. */
function samePrint(kept: string | undefined, now: string): boolean {
  return kept === undefined || fingerprintRule(kept) !== fingerprintRule(now) || kept === now;
}

/**
 * How a link stands. A References step's sheet is a region like any other,
 * fingerprinted on every line in it when it was sent (D6): its picture never
 * follows the pattern, so all its status can say is whether the sheet changed.
 */
/**
 * A folded step (flat, 3D or simulated) linked before its link kept the lines
 * its sheet draws (`drawnFingerprint`), on a pattern that holds aux lines: an
 * aux edit since then cannot be told from its link, which reads by its folds
 * alone. Refresh is offered on it all the same, and its capture writes the
 * field; its status, its chip and Refresh all are unchanged.
 */
export function drawnLinesUntracked(
  step: DiagramStep,
  document: OristudioCpDocumentSnapshot | null
): boolean {
  const source = step.source;
  if (!document || step.unknown || !isEditLink(source) || source.drawnFingerprint !== undefined)
    return false;
  const { mode } = source.render;
  return mode !== 'crease-pattern' && mode !== 'defox' && documentHasAuxLines(document);
}

/** Saved external views and partially simulated steps can only be replaced in Pose. */
export function needsPose(step: DiagramStep): boolean {
  return (
    step.source?.kind === 'cp' &&
    (step.source.render.mode === 'defox' ||
      (step.source.render.mode === 'simulated' && step.source.render.foldPercent > 0))
  );
}

/**
 * What bringing a step up to date takes, when its pattern, linked or its own,
 * changed or its picture was lit by another style: a capture, which Refresh
 * all makes (`refresh`), or Pose, for a step folded part way in the simulator
 * (`pose`). Null for a step that is up to date, has no pattern, or whose link
 * cannot be checked. The one rule for Refresh all and the count it is offered
 * by.
 */
export function refreshKind(
  step: DiagramStep,
  status: DiagramLinkStatus | undefined,
  style: DiagramStyle
): 'refresh' | 'pose' | null {
  // A posed capture follows what it was captured from; a References card never does (D6).
  if (step.unknown || !isPosedSource(step.source)) return null;
  const behind = status === 'stale' || (status === 'current' && lightingChanged(step, style));
  if (!behind) return null;
  return needsPose(step) ? 'pose' : 'refresh';
}

/**
 * A step's sheet is found by what it is, not where it sits
 * (`chooseStepCreases`): moved, it is still current; changed in place,
 * stale; moved and changed, missing — it cannot be told from a deleted one.
 * A folded step's sheet is found by its folds, so one whose aux lines
 * changed, moved or not, is stale. So is a flat or 3D fold held by another
 * face than its sheet asks for now, among `heldSpots` (`heldCurrent`): a
 * step captured before held faces, once its sheet's spot is picked.
 */
export function linkStatus(
  source: LinkedPatternSource,
  document: OristudioCpDocumentSnapshot | null,
  sheets: CpSheetIndex | null,
  heldSpots: readonly HeldSpotEntry[]
): DiagramLinkStatus {
  const creases = linkedCreases(source, document, sheets, heldSpots);
  return typeof creases === 'string' ? creases : 'current';
}

/** As much of a source as says how its link to Edit's pattern stands. */
type LinkedPatternSource =
  | (Pick<DiagramCpSource, 'scope' | 'fingerprint' | 'render'> &
      Partial<Pick<DiagramCpSource, 'drawnFingerprint' | 'held'>> & { kind?: 'cp' })
  | DiagramReferencesSource;

/** The creases of the sheet a step is linked to, while its link is `current`; else how it stands ({@link linkStatus}). */
export function linkedCreases(
  source: LinkedPatternSource,
  document: OristudioCpDocumentSnapshot | null,
  sheets: CpSheetIndex | null,
  heldSpots: readonly HeldSpotEntry[]
): StepCreases | Exclude<DiagramLinkStatus, 'current'> {
  if (!document) return 'unknown';
  const scope = source.kind === 'references-step' ? sheetScope(source) : source.scope;
  const creases = rememberedCreases(scope, knownCreasesOf(source), document, sheets);
  if (typeof creases === 'string') return creases;
  if (!drawnLinesMatch(creases, source)) return 'stale';
  // A References card is a snapshot of its sheet (D6), and only a fold holds a face.
  if (source.kind === 'references-step' || !foldsHeld(source.render) || !sheets) return creases;
  return heldCurrent(source.held, sheetHoldOf(document, sheets, creases, heldSpots))
    ? creases
    : 'stale';
}

/**
 * {@link linkStatus} from a scope and what the step remembers of its creases
 * alone, as Simulated Pose has them: not the face a fold holds, and not the
 * aux lines a fold's picture draws beside them — unless they are part of the
 * model the step was posed on. So for a Simulated step, `stale` here says the
 * mesh it was posed on changed since: its folds, or, with `meshedLines`, any
 * line of its sheet.
 *
 * `meshedLines` is the fingerprint of every line the sheet held when the step
 * was captured (its link's `drawnFingerprint`), given when the pattern's aux
 * lines are built into the simulated paper as facets: an aux line moved then
 * moves the mesh's facets too. Undefined otherwise, or for a link saved before
 * it kept them, which can only be read by its folds.
 */
export function stepLinkStatus(
  scope: DiagramCpScope,
  known: KnownCreases,
  document: OristudioCpDocumentSnapshot | null,
  sheets: CpSheetIndex | null,
  meshedLines?: string
): DiagramLinkStatus {
  if (!document) return 'unknown';
  const creases = rememberedCreases(scope, known, document, sheets);
  if (typeof creases === 'string') return creases;
  if (
    meshedLines !== undefined &&
    !creasesMatch(creases, { fingerprint: meshedLines, drawn: true })
  )
    return 'stale';
  return 'current';
}

/** The creases a step's sheet holds now, when they are the ones it remembers; else how its link stands. */
function rememberedCreases(
  scope: DiagramCpScope,
  known: KnownCreases,
  document: OristudioCpDocumentSnapshot,
  sheets: CpSheetIndex | null
): StepCreases | Exclude<DiagramLinkStatus, 'current'> {
  const choice = cachedChoice(document, scope, sheets, known);
  if (choice.status !== 'found') return choice.status;
  // Sent while its sheet matched no region: there were no creases to keep,
  // so nothing to say it changed from.
  if (known.fingerprint === null) return 'unknown';
  return creasesMatch(choice.creases, known) ? choice.creases : 'stale';
}

/**
 * The sheet a step's link names, as the pattern stands now — found as its
 * status finds it, by what it is rather than where it sits — or null: gone,
 * or not to be looked for yet. What the pattern picker marks, Simulated Pose
 * folds, and Open in Edit and Open in References go to.
 */
export function stepSheet(
  scope: DiagramCpScope,
  known: KnownCreases,
  document: OristudioCpDocumentSnapshot | null,
  sheets: CpSheetIndex | null
): CpSheetRegion | null {
  if (!document || !sheets) return null;
  const choice = cachedChoice(document, scope, sheets, known);
  return choice.status === 'found' ? choice.creases.sheet : null;
}

/** {@link stepSheet} for a linked step's or a References step's source. */
export function sourceSheet(
  source: DiagramCpSource | DiagramReferencesSource,
  document: OristudioCpDocumentSnapshot | null,
  sheets: CpSheetIndex | null
): CpSheetRegion | null {
  const scope = source.kind === 'references-step' ? sheetScope(source) : source.scope;
  return stepSheet(scope, knownCreasesOf(source), document, sheets);
}

/** A References step's sheet as a scope: one object per source, so the choice cache keeps it. */
export function sheetScope(source: DiagramReferencesSource): DiagramCpScope {
  let scope = sheetScopes.get(source);
  if (!scope) {
    scope = { kind: 'segment', region: source.region };
    sheetScopes.set(source, scope);
  }
  return scope;
}

const sheetScopes = new WeakMap<DiagramReferencesSource, DiagramCpScope>();

/**
 * Choices for the lines as they are and the index they were found in, then by
 * scope object, then by what the step remembers: a card asks on every render,
 * and choosing is a walk over the sheets and a digest. Keyed by the lines'
 * content rather than the snapshot, which every kernel command replaces — a
 * selection too — while the choice reads nothing a selection changes. A scope
 * is replaced per capture, never edited, so its identity is the question; the
 * remembered fingerprint is a string, since a Refresh can keep the scope and
 * change it. One slot: one crease pattern is open at a time.
 */
let choices: {
  content: string;
  index: CpSheetIndex;
  byScope: WeakMap<DiagramCpScope, Map<string, StepCreaseChoice>>;
} | null = null;

function cachedChoice(
  document: OristudioCpDocumentSnapshot,
  scope: DiagramCpScope,
  sheets: CpSheetIndex | null,
  known: KnownCreases
): StepCreaseChoice {
  // Nothing to look in yet: a constant answer, not worth a slot.
  if (!sheets) return chooseStepCreases(document, scope, null, known);
  const content = lineContentFingerprint(document);
  if (choices?.content !== content || choices.index !== sheets) {
    choices = { content, index: sheets, byScope: new WeakMap() };
  }
  const { byScope } = choices;
  let byKnown = byScope.get(scope);
  if (!byKnown) {
    byKnown = new Map();
    byScope.set(scope, byKnown);
  }
  const knownKey = `${known.drawn ? 'drawn' : 'fold'}|${known.fingerprint ?? ''}`;
  let choice = byKnown.get(knownKey);
  if (!choice) {
    choice = chooseStepCreases(document, scope, sheets, known);
    byKnown.set(knownKey, choice);
  }
  return choice;
}
