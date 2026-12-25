import type { TFunction } from 'i18next';
import { formatStepNumbers } from '../../lib/stepNumberList';
import type { FoldVideoRange, FoldVideoStep } from './foldVideo';

/** At most this many steps are named; more are counted. */
const NAMED_CUTS = 4;

/**
 * Which steps of a video jump to their result instead of moving, or null when
 * they all move. By the strip's numbers, so a step that has none goes unsaid.
 */
export function foldVideoCutNote(
  video: { steps: readonly FoldVideoStep[]; range: FoldVideoRange; cuts: readonly number[] },
  language: string,
  t: TFunction
): string | null {
  const { first, last } = video.range;
  const numbered = video.steps.flatMap(({ number, folds }, step) =>
    number !== null && step >= first && step <= last
      ? [{ number, folds, cut: video.cuts.includes(step) }]
      : []
  );
  const cuts = numbered.filter(({ cut }) => cut).map(({ number }) => number);
  if (cuts.length === 0) return null;
  if (cuts.length > NAMED_CUTS) {
    return t('dialogs:foldVideo.cutsCounted', '{{cuts}} of {{steps}} steps cut to their results.', {
      cuts: cuts.length,
      steps: numbered.length,
    });
  }
  // `count` stands in each call for the extractor, which finds the plural by it.
  const count = cuts.length;
  const steps = formatStepNumbers(cuts, language, t);
  const others = numbered.filter(({ cut }) => !cut);
  // Some of a diagram's steps stand still.
  if (others.length === 0 || others.some(({ folds }) => folds.length === 0)) {
    return t('dialogs:foldVideo.cutsOnly', 'Steps {{steps}} cut to their results.', {
      count,
      steps,
      defaultValue_one: 'Step {{steps}} cuts to its result.',
    });
  }
  return t(
    'dialogs:foldVideo.cuts',
    'Steps {{steps}} cut to their results; everything else moves.',
    {
      count,
      steps,
      defaultValue_one: 'Step {{steps}} cuts to its result; everything else moves.',
    }
  );
}
