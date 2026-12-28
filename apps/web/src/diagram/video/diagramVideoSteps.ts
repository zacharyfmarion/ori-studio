/**
 * The steps of a diagram's video, in the diagram's order, and how each one's
 * paper gets to where the next picture shows it
 * (`implementation-plans/fold-video-export.md`, part 7).
 *
 * A picture linked to Fold shows one state of the sequence. Its step plays
 * every fold from there to the state the next picture shows, so the paper goes
 * from picture to picture whole. Where the next one does not come from it, the
 * step plays the folds its own picture tells of, and the next starts anew.
 *
 * A picture drawn from a crease pattern shows a state of its own, which no
 * sequence says how to fold. The step before such a one, and that step itself,
 * go on to the next picture as the engine makes out that the paper got there.
 *
 * A picture taken before its sequence or its crease pattern was changed can be
 * of paper that neither has any longer. Its step has only the picture, and
 * stands still.
 *
 * Pure: no React, no store, no engine.
 */
import { foldNodeDigest } from '../../fold/document/foldDigest';
import {
  isFoldTurnOp,
  type FoldSequenceDocument,
  type FoldStep,
  type FoldStepNode,
} from '../../fold/document/foldSequenceDocument';
import {
  foldStepTree,
  pathBetween,
  pathTo,
  type FoldStepTree,
} from '../../fold/document/foldStepTree';
import type { FoldVideoScript } from '../../fold/video/foldVideo';
import {
  FOLD_VIDEO_FOLD_MS,
  FOLD_VIDEO_TURN_MS,
  foldVideoPace,
  foldVideoRun,
} from '../../fold/video/foldVideoPace';
import {
  isLockedTurn,
  isStep,
  isTurn,
  lastFoldStepOf,
  stepNumbers,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramFoldStepSource,
  type DiagramStep,
} from '../document/diagramDocument';
import { stepPictureSource } from '../pictures/paintDiagramStep';
import { showsItsPaper, type PatternStep } from '../recognise/stepPaper';
import type { StepPapers } from '../recognise/stepPapers';

/**
 * Where the paper of a video can be: in a state of the sequence, by the step
 * that folds to it, the sheet by null; or as a picture drawn from a crease
 * pattern shows it, by the step of the diagram that has the picture.
 */
export type DiagramVideoPlace = string | null | PatternStep;

/** Whether it is where a picture drawn from a crease pattern shows it. */
export const isDrawn = (place: DiagramVideoPlace): place is PatternStep =>
  typeof place === 'object' && place !== null;

/** How a step's paper gets from one place to another. */
export interface DiagramVideoPaper {
  from: DiagramVideoPlace;
  /** Where its folds take it. */
  to: DiagramVideoPlace;
  /** The steps of the sequence on the way, but for those that only turn the model: a diagram turns it by entries of its own. */
  folds: readonly FoldStep[];
  /** Where the next picture shows it, if the sequence does not say how it gets there: the engine is to make that out. */
  then?: DiagramVideoPlace;
}

/** The states that Fold lands now, each by its fingerprint: the sheet's under null, any other under the step that folds to it. */
export type DiagramVideoStates = ReadonlyMap<string | null, string>;

/** A step of the video: one of the diagram's, or a turn between two. */
export interface DiagramVideoStep {
  entry: DiagramEntry;
  /** Its number in the diagram; null for a turn. */
  number: number | null;
  /** Null where the video has none for it, only its picture or its symbol. */
  paper: DiagramVideoPaper | null;
  /** Its picture is of paper that its sequence or its crease pattern no longer has. */
  outdated: boolean;
  /**
   * No sequence says how its paper gets to the next picture, since one of the
   * two is drawn from a crease pattern: also where nothing says how the paper
   * of either lies.
   */
  untold: boolean;
}

/**
 * The video's steps. `landed` has the sheet's state and those that
 * {@link linkedFoldSteps} fold to, but for the steps that Fold cannot fold;
 * `drawn` says how the pictures drawn from crease patterns stand against
 * those. Left out are a step with nothing to show, and a turn of a newer
 * build's, which no page draws either.
 */
export function diagramVideoSteps(
  document: DiagramDocument,
  sequence: FoldSequenceDocument | null,
  landed: DiagramVideoStates,
  drawn: StepPapers['status']
): readonly DiagramVideoStep[] {
  const tree = foldStepTree(sequence?.steps ?? []);
  const numbers = stepNumbers(document);
  const entries = document.steps.flatMap((entry): ShownEntry[] => {
    if (isTurn(entry)) return isLockedTurn(entry) ? [] : [{ entry, shown: null }];
    const link = foldLinkOf(entry, sequence);
    const shown = link ? shownPaperOf(link, tree, landed) : drawnPaperOf(entry, drawn);
    return shown || stepPictureSource(entry, document.assets) ? [{ entry, shown }] : [];
  });
  /** Where the paper is by then; undefined while there is none. */
  let left: DiagramVideoPlace | undefined;
  return entries.map(({ entry, shown }, k): DiagramVideoStep => {
    const next = entries.slice(k + 1).find((later) => isStep(later.entry));
    let paper = shown && paperOf(shown, next?.shown ?? null, tree);
    if (isTurn(entry) && left !== undefined) paper = { from: left, to: left, folds: [] };
    left = paper ? endOf(paper) : undefined;
    const outdated = !paper && isStep(entry) && isOutdated(entry, drawn);
    const untold = isUntold(entry, next?.entry);
    return { entry, number: numbers.get(entry.id) ?? null, paper, outdated, untold };
  });
}

/** Where a step's paper is once the engine has made out all of its way. */
const endOf = ({ to, then = to }: DiagramVideoPaper) => then;

/** Of a step without paper: whether it would have some, had what its picture was made from not changed. */
function isOutdated(step: DiagramStep, drawn: StepPapers['status']): boolean {
  const status = drawn.get(step);
  return step.source?.kind === 'fold-step' || status === 'stale' || status === 'missing';
}

function isUntold(entry: DiagramEntry, next: DiagramEntry | undefined): boolean {
  if (isTurn(entry) || !next || isTurn(next)) return false;
  const kinds = [entry, next].map(({ source }) => source?.kind);
  // No other picture shows paper.
  return kinds.includes('cp') && kinds.every((kind) => kind === 'cp' || kind === 'fold-step');
}

/** What is known of the video before the engine has worked out how its paper moves. */
export function diagramVideoScript(
  { page }: DiagramDocument,
  steps: readonly DiagramVideoStep[]
): FoldVideoScript {
  return {
    steps: steps.map(({ entry, number, paper, outdated }) => ({
      number,
      folds: !paper ? [] : isTurn(entry) ? [FOLD_VIDEO_TURN_MS] : lengthsOf(paper),
      ...(outdated && { outdated }),
    })),
    ...(page.stepNumberDisplay === 'hidden' && { hidesNumbers: true }),
  };
}

/** What the engine has yet to make out is taken for one plain fold, as most steps are. */
function lengthsOf({ folds, then }: DiagramVideoPaper): readonly number[] {
  const lengths = folds.map(({ op }) => foldVideoPace(op));
  if (then !== undefined) lengths.push([FOLD_VIDEO_FOLD_MS]);
  return foldVideoRun(lengths.map((each) => ({ legs: [], folds: each }))).folds;
}

/** The steps of the sequence that the diagram's pictures are linked to, and those they fold from. */
export function linkedFoldSteps(
  document: DiagramDocument,
  sequence: FoldSequenceDocument | null
): readonly string[] {
  const steps = document.steps.flatMap((entry) => {
    const link = foldLinkOf(entry, sequence);
    return link ? [link.node.parent, link.node.id, lastFoldStepOf(link.source)] : [];
  });
  return [...new Set(steps)].filter((id) => id !== null);
}

/** A picture's link to the sequence, and the step of the sequence it names. */
interface FoldLink {
  sequence: FoldSequenceDocument;
  source: DiagramFoldStepSource;
  node: FoldStepNode;
}

/** Null for a step with no link to the sequence, and for one whose step is gone from it. */
function foldLinkOf(entry: DiagramEntry, sequence: FoldSequenceDocument | null): FoldLink | null {
  const source = isTurn(entry) ? null : entry.source;
  if (!sequence || source?.kind !== 'fold-step' || source.sequence !== sequence.id) return null;
  const node = foldStepTree(sequence.steps).byId.get(source.step);
  return node ? { sequence, source, node } : null;
}

/** The paper a picture shows. */
interface ShownPaper {
  at: DiagramVideoPlace;
  /** The steps the picture tells to fold: one, or a run of them. None where it shows what a step has folded, and where one of them has changed since or does not fold. */
  tells: readonly FoldStepNode[];
}

interface ShownEntry {
  entry: DiagramEntry;
  /** Null where nothing has it. */
  shown: ShownPaper | null;
}

/** The paper of a picture drawn from a crease pattern, while that is still the one it was drawn from. */
const drawnPaperOf = (step: DiagramStep, drawn: StepPapers['status']): ShownPaper | null =>
  showsItsPaper(step) && drawn.get(step) === 'current' ? { at: step, tells: [] } : null;

function shownPaperOf(
  { sequence, source, node }: FoldLink,
  tree: FoldStepTree,
  landed: DiagramVideoStates
): ShownPaper | null {
  const before = source.moment === 'before';
  const at = before ? node.parent : node.id;
  if (landed.get(at) !== source.state) return null;
  const last = lastFoldStepOf(source);
  const folds = before && landed.has(last) && foldNodeDigest(sequence, last) === source.path;
  return { at, tells: (folds && pathBetween(tree, node.id, last)) || [] };
}

function paperOf(
  { at, tells }: ShownPaper,
  next: ShownPaper | null,
  tree: FoldStepTree
): DiagramVideoPaper {
  const goal = next?.at;
  const isInSequence = goal !== undefined && !isDrawn(at) && !isDrawn(goal);
  const steps = (isInSequence ? stepsBetween(tree, at, goal) : null) ?? tells;
  return {
    from: at,
    to: steps.at(-1)?.id ?? at,
    folds: steps.flatMap((step) => (step.op && !isFoldTurnOp(step.op) ? [step] : [])),
    ...(goal !== undefined && !isInSequence && { then: goal }),
  };
}

/** The steps that fold one state to another; null where it does not come from it. */
function stepsBetween(
  tree: FoldStepTree,
  from: string | null,
  to: string | null
): readonly FoldStepNode[] | null {
  if (to === null) return from === null ? [] : null;
  if (from === null) return pathTo(tree, to);
  return pathBetween(tree, from, to)?.slice(1) ?? null;
}
