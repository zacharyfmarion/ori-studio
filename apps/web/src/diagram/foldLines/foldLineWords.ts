/**
 * What is said of the fold lines on a step: how many it has and the step they
 * are from, or why there are none. Beside its switch in the Step pane, and
 * when Add Fold Lines draws nothing. And beside the diagram's own switch, how
 * many of its steps have them on.
 */
import type { TFunction } from 'i18next';
import { stepNumber, type DiagramDocument, type DiagramStep } from '../document/diagramDocument';
import { foldLineStatus, type WhyNoFoldLines } from './foldLineStatus';
import type { AllFoldLines } from './foldLineSwitches';

export interface FoldLineNote {
  text: string;
  /** A count is a quiet fact; why there are none is there to be read (`FieldRow.noteKind`). */
  kind: 'status' | 'reason';
}

/** What is said of `step`'s fold lines, switched on. */
export function foldLineNote(
  document: DiagramDocument,
  step: DiagramStep,
  t: TFunction
): FoldLineNote {
  const { lines, removed, why, from } = foldLineStatus(document, step);
  const number = (from && stepNumber(document, from.id)) ?? 0;
  if (why !== null) return { text: whyNone(why, number, t), kind: 'reason' };
  const text =
    removed > 0
      ? t('panels:diagram.foldLines.linesSomeRemoved', {
          count: lines,
          number,
          removed,
          defaultValue_one: '{{count}} line from step {{number}}, {{removed}} removed',
          defaultValue_other: '{{count}} lines from step {{number}}, {{removed}} removed',
        })
      : t('panels:diagram.foldLines.lines', {
          count: lines,
          number,
          defaultValue_one: '{{count}} line from step {{number}}',
          defaultValue_other: '{{count}} lines from step {{number}}',
        });
  return { text, kind: 'status' };
}

/** What is said beside the diagram's own switch: which steps differ from the rest, if any. */
export function allFoldLinesNote({ checked, on, of }: AllFoldLines, t: TFunction): string {
  if (on > 0 && on < of)
    return t('panels:diagram.foldLines.someSteps', {
      count: of,
      on,
      defaultValue_one: 'On for {{on}} of {{count}} step',
      defaultValue_other: 'On for {{on}} of {{count}} steps',
    });
  if (checked !== 'mixed') return '';
  return on === 0
    ? t('panels:diagram.foldLines.newStepsOnly', 'New steps only')
    : t('panels:diagram.foldLines.notNewSteps', 'Off for new steps');
}

function whyNone(why: WhyNoFoldLines, number: number, t: TFunction): string {
  switch (why) {
    case 'no-next':
      return t('panels:diagram.foldLines.noNext', 'Drawn once a step follows');
    case 'no-new-fold':
      return t('panels:diagram.foldLines.noNewFold', 'Step {{number}} makes no new fold', {
        number,
      });
    case 'hidden':
      return t(
        'panels:diagram.foldLines.hidden',
        'The folds to step {{number}} are hidden in this picture',
        { number }
      );
    case 'next-shows-folds':
      return t('panels:diagram.foldLines.nextShowsFolds', 'Step {{number}} shows its own folds', {
        number,
      });
    case 'shows-folds':
      return t('panels:diagram.foldLines.showsFolds', 'This picture shows its own folds');
    case 'nothing-to-compare':
      return t(
        'panels:diagram.foldLines.nothingToCompare',
        'Step {{number}} has no crease pattern to compare',
        { number }
      );
    case 'another-design':
      return t(
        'panels:diagram.foldLines.anotherDesign',
        'Step {{number}} is a different crease pattern',
        { number }
      );
    case 'needs-refresh':
      return t('panels:diagram.foldLines.needsRefresh', 'Refresh this picture to draw them');
    case 'not-flat':
      return t('panels:diagram.foldLines.notFlat', 'Only flat pictures can have them');
    case 'no-paper':
      return t('panels:diagram.foldLines.noPaper', 'This picture can’t have them');
    case 'too-many':
      return t('panels:diagram.foldLines.tooMany', 'Too many to draw');
    case 'own':
      return t('panels:diagram.foldLines.own', 'You drew these folds yourself');
    case 'removed':
      return t('panels:diagram.foldLines.removed', 'You removed the lines from step {{number}}', {
        number,
      });
  }
}
