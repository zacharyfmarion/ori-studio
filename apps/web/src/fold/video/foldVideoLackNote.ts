import type { TFunction } from 'i18next';
import { isDesktopRuntime } from '../../platform/runtime';

/**
 * Why a video cannot be made here: what the browser lacks, or that it makes
 * none of that size. The desktop app draws with whatever its system gives it,
 * and a browser there may do better.
 */
export function foldVideoLackNote(lacks: 'drawing' | 'encoding' | 'size', t: TFunction): string {
  if (lacks === 'size') {
    return t('dialogs:foldVideo.sizeRefused', 'This device can’t make a video of this size.');
  }
  if (isDesktopRuntime()) {
    return t(
      'dialogs:foldVideo.notOnDesktop',
      'The desktop app can’t make videos on this computer: try Ori Studio in Chrome or Firefox.'
    );
  }
  return lacks === 'drawing'
    ? t(
        'dialogs:foldVideo.undrawable',
        'This browser can’t draw the model in 3D, so there is no video to export.'
      )
    : t(
        'dialogs:foldVideo.unrecordable',
        'This browser can’t make MP4 videos: try a current one, or the desktop app.'
      );
}
