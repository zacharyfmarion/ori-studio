import { button, icon, make } from './element';
import styles from './pageHeader.module.css';
import type { PageWords } from './pageWords';

const SLIDERS = 'M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4';

/** The title, which leads back to the cover, where the reader is, and what opens the view's options. */
export function pageHeader(
  title: string,
  words: Pick<PageWords, 'view'>,
  { onTitle, onView }: { onTitle: () => void; onView: () => void }
) {
  const place = make('p', { class: styles.place });
  const view = button({ class: styles.view }, onView, icon(SLIDERS), words.view);
  return {
    element: make(
      'header',
      { class: styles.header },
      button({ class: styles.title, dir: 'auto' }, onTitle, title),
      place,
      view
    ),
    view,
    /** Null on the cover, where there is nothing to choose of the view. */
    show(where: string | null) {
      place.textContent = where ?? '';
      view.hidden = where === null;
    },
  };
}
