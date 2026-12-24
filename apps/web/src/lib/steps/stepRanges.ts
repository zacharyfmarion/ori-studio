/**
 * What a selection of steps and turns is called, in a few words, where
 * several are acted on together (`implementation-plans/diagram-batch-step-actions.md`):
 * the Step pane's title over a selection. Literal `t()` calls, so the
 * extractor sees each key.
 */
import type { TFunction } from 'i18next';
import { stepRunText, stepRuns } from '../stepNumberList';

/** More runs than this, and the steps are counted rather than listed. */
export const LISTED_STEP_RUNS = 3;

/** "1 step", or "12 steps". */
export function formatStepCount(count: number, t: TFunction): string {
  return t('panels:diagram.batch.stepCount', {
    count,
    defaultValue_one: '{{count}} step',
    defaultValue_other: '{{count}} steps',
  });
}

/**
 * "Step 7", "Steps 6–8, 10", or "12 steps" past three runs, by the selected
 * steps' numbers; " · 1 turn" or " · 2 turns" after it with turns selected,
 * which have no number, and "2 turns" for turns alone. Empty for nothing.
 *
 * One step's name and several steps' are two strings, not a plural: a
 * language whose "one" also counts 21 (Russian) would call 21 steps a step.
 */
export function formatStepRanges(numbers: readonly number[], turns: number, t: TFunction): string {
  const runs = stepRuns(numbers);
  const count = runs.reduce((total, [from, to]) => total + to - from + 1, 0);
  const steps =
    count === 0
      ? ''
      : runs.length > LISTED_STEP_RUNS
        ? formatStepCount(count, t)
        : count === 1
          ? t('panels:diagram.batch.step', 'Step {{number}}', { number: runs[0]![0] })
          : t('panels:diagram.batch.steps', 'Steps {{ranges}}', {
              ranges: runs.map(stepRunText).join(', '),
            });
  const turnWords =
    turns > 0
      ? t('panels:diagram.batch.turnCount', {
          count: turns,
          defaultValue_one: '{{count}} turn',
          defaultValue_other: '{{count}} turns',
        })
      : '';
  if (steps === '' || turnWords === '') return steps || turnWords;
  return t('panels:diagram.batch.stepsAndTurns', '{{steps}} · {{turns}}', {
    steps,
    turns: turnWords,
  });
}
