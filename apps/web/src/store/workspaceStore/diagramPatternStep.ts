/**
 * A drawn pattern landing in the diagram: the pattern, the step that owns it
 * and the step's picture, as one undo step. Edit's store is never read.
 */
import {
  anchorTakesCard,
  insertionIndex,
  insertSteps,
  isLockedStep,
  ownsPattern,
  setLinkedPicture,
  stepById,
  type CapturedLink,
  type DiagramCpDocumentAsset,
  type DiagramDocument,
  type DiagramOwnedCpSource,
  type DiagramPullAnchor,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import {
  landSeededFrame,
  seedNewSteps,
  type LandedFirstFrame,
  type SeededStep,
} from '../../diagram/zoom/zoomFrames';
import type { DiagramCaptureStore, DiagramCommit } from './diagramCapture';
import { diagramAddAnchor } from './diagramState';
import { trackSeeded, trackSeededSteps } from './diagramZoom';
import type { WorkspaceState } from './types';

/** Where a drawn pattern lands: at the end, after an entry, into an empty step, or back into the step it came from. */
export type DiagramPatternPlace =
  | Exclude<DiagramPullAnchor, { kind: 'replace' }>
  | { readonly kind: 'step'; readonly stepId: string };

/** A place, in the diagram it was read in. */
export interface DiagramPatternTarget {
  readonly loadId: number;
  readonly place: DiagramPatternPlace;
}

/** Where a pattern drawn now lands: in `place`, or by Add step's rule (`diagramAddAnchor`). */
export function diagramPatternTarget(
  state: Pick<
    WorkspaceState,
    'diagram' | 'diagramLoadId' | 'diagramSelectedStepId' | 'diagramSelectedStepIds'
  >,
  place?: DiagramPatternPlace
): DiagramPatternTarget {
  const { stepId, fills } = diagramAddAnchor(state);
  const added = (): DiagramPatternPlace => {
    if (stepId === null) return { kind: 'end' };
    const fill = { kind: 'fill', stepId } as const;
    return fills && anchorTakesCard(state.diagram, fill) ? fill : { kind: 'after', stepId };
  };
  return { loadId: state.diagramLoadId, place: place ?? added() };
}

/** A diagram with the step a pattern lands in in its place, before it has its picture. */
export interface PlacedPatternStep {
  document: DiagramDocument;
  stepId: string;
  /** The step is a new one. */
  added: boolean;
  /** The new step, when it continues an enlarged run. */
  seeded: readonly SeededStep[];
}

/**
 * `step` in its place, or the step already there. An empty step that was
 * filled meanwhile, or is gone, has the new one after it, or at the end; null
 * when the step the pattern came from is gone, or holds a pattern no more.
 */
export function placePatternStep(
  document: DiagramDocument,
  place: DiagramPatternPlace,
  step: DiagramStep
): PlacedPatternStep | null {
  if (place.kind === 'step') {
    return stillOwnsPattern(document, place.stepId)
      ? { document, stepId: place.stepId, added: false, seeded: [] }
      : null;
  }
  if (place.kind === 'fill' && anchorTakesCard(document, place))
    return { document, stepId: place.stepId, added: false, seeded: [] };
  const at = insertionIndex(document, place.kind === 'end' ? null : place.stepId);
  const inserted = insertSteps(document, [step], at);
  // Enlarged after an enlarged step, as Add step makes one.
  const seeding = seedNewSteps(inserted, [step.id], inserted.assets);
  return {
    document: seeding.document,
    stepId: step.id,
    added: true,
    seeded: seeding.seeded,
  };
}

/** Whether a pattern taken from the step can go back into it. */
function stillOwnsPattern(document: DiagramDocument | null, stepId: string): boolean {
  const step = document && stepById(document, stepId);
  return !!step && !isLockedStep(step) && ownsPattern(step.source);
}

/** Why nothing can land: another diagram is open, this one can't be changed, or is being imported into, or the step is gone. */
export type PatternLandingRefusal = 'replaced' | 'read-only' | 'busy' | 'gone';

export function patternLandingRefusal(
  state: Pick<
    WorkspaceState,
    'diagram' | 'diagramLoadId' | 'diagramReadOnly' | 'diagramImportBusy'
  >,
  { loadId, place }: DiagramPatternTarget
): PatternLandingRefusal | null {
  if (state.diagramLoadId !== loadId) return 'replaced';
  if (state.diagramReadOnly) return 'read-only';
  if (state.diagramImportBusy) return 'busy';
  return place.kind === 'step' && !stillOwnsPattern(state.diagram, place.stepId) ? 'gone' : null;
}

/** A drawn pattern with its picture taken. */
export interface PatternLanding extends CapturedLink {
  /** The step a new one is made as. */
  step: DiagramStep;
  source: DiagramOwnedCpSource;
  pattern: DiagramCpDocumentAsset;
}

export type PatternLandingOutcome =
  | { status: 'landed'; stepId: string; added: boolean }
  | { status: 'unchanged' }
  | { status: PatternLandingRefusal };

/** Land a pattern as one undo step, or say why it did not. */
export function landPatternStep(
  store: DiagramCaptureStore,
  commit: DiagramCommit,
  target: DiagramPatternTarget,
  { step, ...link }: PatternLanding
): PatternLandingOutcome {
  // A commit answers a diagram that can't be changed as it does one that didn't.
  const refusal = patternLandingRefusal(store.get(), target);
  if (refusal) return { status: refusal };
  let placed = null as PlacedPatternStep | null;
  let landed = null as LandedFirstFrame | null;
  const next = commit(target.place.kind === 'step' ? 'Edit pattern' : 'Draw pattern', (diagram) => {
    placed = placePatternStep(diagram, target.place, step);
    if (!placed) return diagram;
    const pictured = setLinkedPicture(placed.document, placed.stepId, link);
    landed = landSeededFrame(placed.document, pictured, placed.stepId);
    return landed.document;
  });
  if (!next || !placed || !landed) return { status: 'unchanged' };
  trackSeededSteps(placed.document, placed.seeded);
  trackSeeded(next, placed.stepId, landed);
  return { status: 'landed', stepId: placed.stepId, added: placed.added };
}
