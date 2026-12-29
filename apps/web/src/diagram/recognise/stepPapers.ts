/**
 * The paper of a diagram's steps that are drawn from crease patterns: which of
 * them show how it lies, and how it does.
 *
 * Pure.
 */
import {
  stepPatternStatus,
  type DiagramLinkContext,
  type DiagramLinkStatus,
} from '../capture/linkStatus';
import { lacksPaperFaces } from '../capture/stepPaperFaces';
import {
  isEditLink,
  isStep,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import { stepAfter, stepBefore } from '../document/neighbourSteps';
import { creasesToMake } from '../foldLines/creasesToMake';
import { showsOpenSheet } from './openSheet';
import { stepLinesOf, type StepPatterns } from './stepLines';
import { showsItsPaper, stepPaperOf, type PatternStep, type StepPaper } from './stepPaper';

export interface StepPapers {
  /**
   * The steps that show their paper, each with how its picture stands against
   * its pattern: only a current one can be read. One whose older picture has
   * yet to be given the faces of its paper is not current, whatever its link.
   */
  status: ReadonlyMap<DiagramStep, DiagramLinkStatus>;
  /** A step's paper; null where nothing shows it, or it does not read. */
  paperOf: (step: DiagramStep) => StepPaper | null;
}

/** The steps of a diagram that show their paper, or would if their pictures were made now. */
export const patternStepsOf = ({ steps }: DiagramDocument): PatternStep[] =>
  steps.filter(
    (entry) => isStep(entry) && (showsItsPaper(entry) || lacksPaperFaces(entry))
  ) as PatternStep[];

/** Whether some of those are linked to Edit's pattern, so that it takes that to read them. */
export const linksToEdit = (document: DiagramDocument): boolean =>
  patternStepsOf(document).some(({ source }) => isEditLink(source));

/** `cp` is Edit's pattern, of which only a diagram that {@link linksToEdit} asks. */
export function stepPapers(document: DiagramDocument, cp: DiagramLinkContext['cp']): StepPapers {
  const patterns: StepPatterns = { cp, assets: document.assets };
  const statusOf = (step: PatternStep): DiagramLinkStatus => {
    const status = stepPatternStatus(step.source, patterns);
    return status === 'current' && lacksPaperFaces(step) ? 'stale' : status;
  };
  /** Whether a step shows all the creases of a model that is folded already, which is no state of its paper. */
  const showsWholePattern = (step: DiagramStep) =>
    showsItsPaper(step) &&
    step.source.render.mode === 'crease-pattern' &&
    !showsOpenSheet(document, step);
  const nearest = (step: DiagramStep, beside: typeof stepBefore) => {
    let at = beside(document, step.id);
    while (at && showsWholePattern(at)) at = beside(document, at.id);
    return at;
  };
  return {
    status: new Map(patternStepsOf(document).map((step) => [step, statusOf(step)])),
    paperOf: (step) => {
      if (!showsItsPaper(step) || showsWholePattern(step)) return null;
      const lines = stepLinesOf(step.source, patterns);
      const [before, after] = [nearest(step, stepBefore), nearest(step, stepAfter)];
      return (
        lines && stepPaperOf(step, lines, creasesToMake({ before, step, after }, document.assets))
      );
    },
  };
}
