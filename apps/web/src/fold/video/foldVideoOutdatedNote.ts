import type { TFunction } from 'i18next';
import { formatStepRuns, stepRuns } from '../../lib/stepNumberList';
import type { FoldVideoRange, FoldVideoStep } from './foldVideo';

/** At most this many runs of steps are named; the steps of more are counted. */
const NAMED_RUNS = 4;

/**
 * Which steps of a diagram's video stand still because their pictures are out
 * of date (of paper that neither their sequence nor their crease pattern has
 * any longer), or null when none does.
 */
export function foldVideoOutdatedNote(
  { steps, range }: { steps: readonly FoldVideoStep[]; range: FoldVideoRange },
  language: string,
  t: TFunction
): string | null {
  const played = steps.slice(range.first, range.last + 1);
  const numbered = played.flatMap(({ number, outdated }) =>
    number === null ? [] : [{ number, outdated }]
  );
  const numbers = numbered.flatMap(({ number, outdated }) => (outdated ? [number] : []));
  const count = numbers.length;
  if (count === 0) return null;
  if (stepRuns(numbers).length > NAMED_RUNS) {
    return t(
      'dialogs:foldVideo.outdatedCounted',
      '{{outdated}} of {{steps}} steps are out of date, so they stand still.',
      { outdated: count, steps: numbered.length }
    );
  }
  return t('dialogs:foldVideo.outdated', 'Steps {{steps}} are out of date, so they stand still.', {
    count,
    steps: formatStepRuns(numbers, language),
    defaultValue_one: 'Step {{steps}} is out of date, so it stands still.',
  });
}
