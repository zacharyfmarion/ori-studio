import { button, icon, make } from './element';
import type { PageWords } from './pageWords';
import styles from './stepButtons.module.css';

const LEFT = 'M15 5l-7 7 7 7';
const RIGHT = 'M9 5l7 7-7 7';

/** On to the next step and back to the one before. */
export function stepButtons(
  words: Pick<PageWords, 'previous'>,
  { onPrevious, onNext }: { onPrevious: () => void; onNext: () => void }
) {
  const says = make('span');
  return {
    previous: button({ class: styles.previous }, onPrevious, icon(LEFT), words.previous),
    next: button({ class: styles.next }, onNext, says, icon(RIGHT)),
    /** What is next. */
    show(text: string) {
      says.textContent = text;
    },
  };
}
