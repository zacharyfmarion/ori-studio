import type { TFunction } from 'i18next';
import { isDesktopRuntime } from '../../platform/runtime';

/** Why no video can be made here: what the browser lacks. The desktop app draws with whatever its system gives it, and a browser there may do better. */
export function foldVideoLackNote(lacks: 'drawing' | 'encoding', t: TFunction): string {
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
