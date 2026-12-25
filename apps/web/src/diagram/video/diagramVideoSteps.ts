/**
 * The steps of a diagram's video, in the diagram's order, and which folds of
 * the sequence Fold shows each one plays
 * (`implementation-plans/fold-video-export.md`, part 7).
 *
 * A picture linked to Fold shows one state of the sequence. Its step plays
 * every fold from there to the state the next picture shows, so the paper goes
 * from picture to picture whole. Where the next one does not come from it, the
 * step plays the folds its own picture tells of, and the next starts anew.
 *
 * Pure: no React, no store, no engine.
 */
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
import { FOLD_VIDEO_TURN_MS, foldVideoPace, foldVideoRun } from '../../fold/video/foldVideoPace';
import {
  isLockedTurn,
  isStep,
  isTurn,
  lastFoldStepOf,
  stepNumbers,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramFoldStepSource,
} from '../document/diagramDocument';
import { stepPictureSource } from '../pictures/paintDiagramStep';

/** A step's paper, from one state of the sequence to another: each by the step that folds to it, the sheet by null. */
export interface DiagramVideoPaper {
  from: string | null;
  to: string | null;
  /** The steps on the way, but for those that only turn the model: a diagram turns it by entries of its own. */
  folds: readonly FoldStep[];
}

/** A step of the video: one of the diagram's, or a turn between two. */
export interface DiagramVideoStep {
  entry: DiagramEntry;
  /** Its number in the diagram; null for a turn. */
  number: number | null;
  /** Null where the video has none for it, only its picture or its symbol. */
  paper: DiagramVideoPaper | null;
  /** It does not start with the paper the step before it left. Never said of the first. */
  apart: boolean;
}

/**
 * The video's steps. `folded` has those of {@link linkedFoldSteps} that Fold
 * can fold. Left out are a step with nothing to show, and a turn of a newer
 * build's, which no page draws either.
 */
export function diagramVideoSteps(
  document: DiagramDocument,
  sequence: FoldSequenceDocument | null,
  folded: ReadonlySet<string>
): readonly DiagramVideoStep[] {
  const tree = foldStepTree(sequence?.steps ?? []);
  const numbers = stepNumbers(document);
  const entries = document.steps.flatMap((entry): ShownEntry[] => {
    if (isTurn(entry)) return isLockedTurn(entry) ? [] : [{ entry, shown: null }];
    const link = foldLinkOf(entry, sequence);
    const shown = link && shownPaperOf(link, tree, folded);
    return shown || stepPictureSource(entry, document.assets) ? [{ entry, shown }] : [];
  });
  /** The state the paper has come to; undefined while there is none. */
  let left: string | null | undefined;
  return entries.map(({ entry, shown }, k): DiagramVideoStep => {
    const next = entries.slice(k + 1).find((later) => isStep(later.entry));
    let paper = shown && paperOf(shown, next?.shown ?? null, tree);
    if (isTurn(entry) && left !== undefined) paper = { from: left, to: left, folds: [] };
    const apart = k > 0 && (!paper || paper.from !== left);
    left = paper?.to;
    return { entry, number: numbers.get(entry.id) ?? null, paper, apart };
  });
}

/** What is known of the video before the engine has worked out how its paper moves. */
export function diagramVideoScript(steps: readonly DiagramVideoStep[]): FoldVideoScript {
  return {
    steps: steps.map(({ entry, number, paper, apart }) => ({
      number,
      folds: paper && isTurn(entry) ? [FOLD_VIDEO_TURN_MS] : lengthsOf(paper?.folds ?? []),
      ...(apart && { apart }),
    })),
  };
}

const lengthsOf = (folds: readonly FoldStep[]) =>
  foldVideoRun(folds.map(({ op }) => ({ legs: [], folds: foldVideoPace(op) }))).folds;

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
  source: DiagramFoldStepSource;
  node: FoldStepNode;
}

/** Null for a step with no link to the sequence, and for one whose step is gone from it. */
function foldLinkOf(entry: DiagramEntry, sequence: FoldSequenceDocument | null): FoldLink | null {
  const source = isTurn(entry) ? null : entry.source;
  if (!sequence || source?.kind !== 'fold-step' || source.sequence !== sequence.id) return null;
  const node = foldStepTree(sequence.steps).byId.get(source.step);
  return node ? { source, node } : null;
}

/** The paper a picture shows. */
interface ShownPaper {
  /** The state it is in. */
  state: string | null;
  /** The steps the picture tells to fold: one, or a run of them. None where it shows what a step has folded, and where one of them does not fold. */
  tells: readonly FoldStepNode[];
}

interface ShownEntry {
  entry: DiagramEntry;
  /** Null where there is none, or none that can be folded. */
  shown: ShownPaper | null;
}

function shownPaperOf(
  { source, node }: FoldLink,
  tree: FoldStepTree,
  folded: ReadonlySet<string>
): ShownPaper | null {
  const before = source.moment === 'before';
  const state = before ? node.parent : node.id;
  if (state !== null && !folded.has(state)) return null;
  const last = lastFoldStepOf(source);
  const tells = before && folded.has(last) ? pathBetween(tree, node.id, last) : null;
  return { state, tells: tells ?? [] };
}

function paperOf(
  { state, tells }: ShownPaper,
  next: ShownPaper | null,
  tree: FoldStepTree
): DiagramVideoPaper {
  const steps = (next && stepsBetween(tree, state, next.state)) ?? tells;
  return {
    from: state,
    to: steps.at(-1)?.id ?? state,
    folds: steps.flatMap((step) => (step.op && !isFoldTurnOp(step.op) ? [step] : [])),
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
