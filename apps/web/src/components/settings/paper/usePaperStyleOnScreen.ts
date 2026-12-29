import { useSyncExternalStore } from 'react';
import type { PaperStyle } from '../../../lib/paper/paperStyle';
import type { LivePaperStyles } from './paperStyleHistory';

/**
 * Something of the style on screen, as of now: at every move of a drag that changes it. Whatever asks
 * is drawn again when `of` gives another value, so it takes no more of the style than it draws.
 */
export function usePaperStyleOnScreen<Value>(
  live: LivePaperStyles,
  of: (style: PaperStyle) => Value
): Value {
  return useSyncExternalStore(live.subscribe, () => of(live.styles().paperStyle.display));
}
