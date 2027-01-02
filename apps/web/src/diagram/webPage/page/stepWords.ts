import { make, picture } from './element';
import styles from './stepWords.module.css';

export interface StepWordsShown {
  /** A turn of the model has a picture of it in place of a number, and there may be none. */
  number: number | string | null;
  words: string;
}

/**
 * A step's number and words. They have as much room on every step as on the one
 * with the most to say, so that nothing moves from one to the next: all of them
 * lie in one place, out of sight, and hold it open.
 */
export function stepWords(all: readonly string[]) {
  const line = (number: Node | string, words: string, kind: string) =>
    make(
      'p',
      { class: `${styles.line} ${kind}` },
      make('b', { class: styles.number }, number),
      make('span', { class: styles.sentence, dir: 'auto' }, words)
    );
  const now = line('', '', styles.now!);
  now.setAttribute('aria-live', 'polite');
  const element = make('div', { class: styles.words }, now);
  const widest = String(all.length);
  for (const words of new Set(all)) {
    const room = line(widest, words, styles.room!);
    room.setAttribute('aria-hidden', 'true');
    element.append(room);
  }
  const [number, sentence] = [...now.children] as HTMLElement[];
  const shown: StepWordsShown = { number: null, words: '' };
  return {
    element,
    /** Whoever listens hears what is put there, so that it is left alone where it is the same. */
    show(next: StepWordsShown) {
      if (next.number !== shown.number) {
        const { number: shows } = next;
        number!.replaceChildren(typeof shows === 'string' ? picture(shows) : String(shows ?? ''));
      }
      if (next.words !== shown.words) {
        sentence!.textContent = next.words;
        now.scrollTop = 0;
      }
      Object.assign(shown, next);
    },
  };
}
