import type { MouseEvent } from 'react';
import type { ListPress } from '../../lib/listSelection';
import { isPrimaryModifier } from '../../lib/platform';

/**
 * How an entry of a list several can be selected in takes a press: with the
 * keys held as it lands, for `pressListEntry` (`lib/listSelection.ts`) to read.
 * A step's card and a Layers row both take theirs from here.
 */
export function listPressHandlers(onPress: (press: ListPress) => void) {
  return {
    // Shift extends the selection, not the page's text selection; the entry
    // still takes focus, as any press gives it.
    onMouseDown: (event: MouseEvent<HTMLElement>) => {
      if (!event.shiftKey) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
    },
    onClick: (event: MouseEvent<HTMLElement>) =>
      onPress({ toggle: isPrimaryModifier(event), range: event.shiftKey }),
  };
}
