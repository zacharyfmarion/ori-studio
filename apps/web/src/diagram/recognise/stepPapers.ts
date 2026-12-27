/**
 * The paper of a diagram's steps that are drawn from crease patterns: which of
 * them show how it lies, and how it does.
 *
 * Pure.
 */
import type { DiagramLinkContext, DiagramLinkStatus } from '../capture/linkStatus';
import {
  isEditLink,
  isStep,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import { showsOpenSheet } from './openSheet';
import { stepLinesOf, stepPatternStatus, type StepPatterns } from './stepLines';
import { showsItsPaper, stepPaperOf, type PatternStep, type StepPaper } from './stepPaper';

export interface StepPapers {
  /** The steps that show their paper, each with how its picture stands against its pattern: only a current one can be read. */
  status: ReadonlyMap<DiagramStep, DiagramLinkStatus>;
  /** A step's paper; null where nothing shows it, or it does not read. */
  paperOf: (step: DiagramStep) => StepPaper | null;
}

/** The steps of a diagram that show their paper. */
export const patternStepsOf = ({ steps }: DiagramDocument): PatternStep[] =>
  steps.filter((entry) => isStep(entry) && showsItsPaper(entry)) as PatternStep[];

/** Whether some of those are linked to Edit's pattern, so that it takes that to read them. */
export const linksToEdit = (document: DiagramDocument): boolean =>
  patternStepsOf(document).some(({ source }) => isEditLink(source));

/** `cp` is Edit's pattern, of which only a diagram that {@link linksToEdit} asks. */
export function stepPapers(document: DiagramDocument, cp: DiagramLinkContext['cp']): StepPapers {
  const patterns: StepPatterns = { cp, assets: document.assets };
  return {
    status: new Map(
      patternStepsOf(document).map((step) => [step, stepPatternStatus(step.source, patterns)])
    ),
    paperOf: (step) => {
      if (!showsItsPaper(step)) return null;
      const isPattern = step.source.render.mode === 'crease-pattern';
      if (isPattern && !showsOpenSheet(document, step)) return null;
      const lines = stepLinesOf(step.source, patterns);
      return lines && stepPaperOf(step, lines);
    },
  };
}
