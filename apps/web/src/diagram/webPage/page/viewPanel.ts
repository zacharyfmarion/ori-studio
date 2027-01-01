import { easeInOutSine } from '../../../lib/foldMotion/foldPlayback';
import { PlayerClock } from '../../player/playerClock';
import { button, icon, make, mark, measure } from './element';
import type { PageWords } from './pageWords';
import styles from './viewPanel.module.css';

const CROSS = 'M6 6l12 12M18 6L6 18';
/** Narrower than this it is a drawer; its styles say the same. */
const NARROW = '(max-width: 1000px)';
const SLIDE_MS = 240;

/**
 * What can be chosen of the view: a column beside the page where there is room
 * for it, out from the start, and a drawer over the page where there is not.
 */
export function viewPanel(
  words: Pick<PageWords, 'view' | 'close'>,
  sections: readonly (HTMLElement | null)[],
  {
    opener,
    isStill,
    onChange,
  }: {
    /** The button that shows and hides it. */
    opener: HTMLButtonElement;
    isStill: () => boolean;
    /** It is shown or hidden, or a drawer has moved. */
    onChange: () => void;
  }
) {
  const narrow = window.matchMedia(NARROW);
  const isWanted = { beside: true, drawer: false };
  const mode = () => (narrow.matches ? 'drawer' : 'beside');
  const sliding = new PlayerClock(() => undefined).track();
  /** How far the drawer is in, from 0 to 1. */
  let slid = 0;
  let isUsed = false;
  let isOpen = false;

  const close = () => want(false);
  const panel = make(
    'aside',
    { class: styles.panel, 'aria-label': words.view, tabindex: -1, inert: true },
    make(
      'div',
      { class: styles.head },
      make('h2', {}, words.view),
      button({ class: styles.close, 'aria-label': words.close }, close, icon(CROSS))
    ),
    ...sections
  );
  const shade = make('div', { class: styles.shade });
  shade.addEventListener('click', close);
  const element = make('div', { class: styles.side }, shade, panel);

  const slideTo = (share: number) => {
    slid = share;
    measure(element, { slid });
    mark(element, 'out', isOpen || slid > 0);
    onChange();
  };
  const place = () => {
    isOpen = isUsed && isWanted[mode()];
    mark(element, 'open', isOpen);
    mark(element, 'out', isOpen || slid > 0);
    opener.setAttribute('aria-expanded', String(isOpen));
    panel.inert = !isOpen;
    sliding.stop();
    const [from, goal] = [slid, isOpen && narrow.matches ? 1 : 0];
    if (from === goal || !narrow.matches || isStill()) return slideTo(goal);
    void sliding.run(SLIDE_MS, (share) => slideTo(from + (goal - from) * easeInOutSine(share)));
    onChange();
  };
  const want = (isOut: boolean) => {
    isWanted[mode()] = isOut;
    place();
    if (narrow.matches) (isOut ? panel : opener).focus({ preventScroll: true });
  };
  narrow.addEventListener('change', place);

  return {
    element,
    get isOpen() {
      return isOpen;
    },
    /** How much of the page a drawer lies over, from its right, in CSS pixels. */
    get over() {
      return narrow.matches ? panel.offsetWidth * slid : 0;
    },
    /** Nothing can be chosen on the cover. */
    setUsed(next: boolean) {
      if (next === isUsed) return;
      isUsed = next;
      place();
    },
    toggle: () => want(!isOpen),
    /** False where there is no drawer to close. */
    closeDrawer(): boolean {
      if (!isOpen || !narrow.matches) return false;
      close();
      return true;
    },
  };
}
