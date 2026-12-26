import type { TFunction } from 'i18next';
import type { FoldHandOffBlock } from './foldLandedPath';

/** Why a hand-off did not happen, in a sentence. */
export function foldHandOffBlockedWords(t: TFunction, why: FoldHandOffBlock): string {
  switch (why) {
    case 'path-broken':
      return t(
        'toasts:foldIo.pathBroken',
        'A step of this sequence no longer folds, so the steps cannot be sent or exported.'
      );
    case 'unavailable':
      return t(
        'toasts:foldIo.unavailable',
        'The fold engine stopped before it finished. Try again.'
      );
    case 'no-step':
      return t('toasts:foldIo.noStep', 'There is no step to export yet.');
    case 'sheet-on-screen':
      return t('toasts:foldIo.sheetOnScreen', 'Go to a step to export it.');
    case 'too-large':
      return t('toasts:foldIo.tooLarge', 'This sequence is too large to export as one FOLD file.');
  }
}
