import { useLayoutEffect, useState, type RefObject } from 'react';
import { observeResizeDeferred } from '../../ui/observeResizeDeferred';

/** The ends of a row that scrolls sideways which it goes on past. */
export type OverflowEnds = 'start' | 'end' | 'both';

function overflowEnds(row: HTMLElement): OverflowEnds | undefined {
  // Where the row has a bar to scroll it with, the bar says so.
  if (row.offsetHeight > row.clientHeight) return undefined;
  // At its end it can be parts of a px short of it.
  const start = row.scrollLeft >= 1;
  const end = row.scrollWidth - row.clientWidth - row.scrollLeft >= 1;
  if (start && end) return 'both';
  return start ? 'start' : end ? 'end' : undefined;
}

/** Which ends a row goes on past with nothing to show for it, as it is now. `count` is what is in it. */
export function useOverflowEnds(
  row: RefObject<HTMLElement | null>,
  count: number
): OverflowEnds | undefined {
  const [ends, setEnds] = useState<OverflowEnds>();
  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return;
    const look = () => setEnds(overflowEnds(element));
    look();
    element.addEventListener('scroll', look, { passive: true });
    const stop =
      typeof ResizeObserver === 'undefined' ? () => {} : observeResizeDeferred(element, look);
    return () => {
      element.removeEventListener('scroll', look);
      stop();
    };
  }, [count, row]);
  return ends;
}
