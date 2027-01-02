import { button, make, picture } from './element';
import styles from './stepStrip.module.css';

export interface StripCard {
  /** What it leads to. */
  place: number;
  kind: 'cover' | 'step' | 'turn';
  label: string;
  number: number | null;
}

/** The steps as small pictures in a row that is pushed along, the one that shows framed. */
export function stepStrip(
  cards: readonly StripCard[],
  label: string,
  { isStill, onPick }: { isStill: () => boolean; onPick: (place: number) => void }
) {
  const buttons = cards.map(({ place, kind, label: name, number }) =>
    button(
      { class: styles.card, 'data-kind': kind, 'aria-label': name, title: name },
      () => onPick(place),
      number !== null && make('span', { class: styles.number }, String(number))
    )
  );
  const list = make('ol', { class: styles.cards }, ...buttons.map((one) => make('li', {}, one)));
  const element = make('nav', { class: styles.strip, 'aria-label': label }, list);
  // A mouse's wheel only goes up and down.
  element.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      element.scrollLeft += event.deltaY;
    },
    { passive: false }
  );

  let current: HTMLElement | null = null;
  const bringIn = (card: HTMLElement, glides: boolean) => {
    const left = card.offsetLeft - (element.clientWidth - card.offsetWidth) / 2;
    // From far away it is there at once.
    const isNear = Math.abs(left - element.scrollLeft) <= 2 * element.clientWidth;
    element.scrollTo({ left, behavior: glides && isNear && !isStill() ? 'smooth' : 'auto' });
  };
  // The one that shows stays in the middle of a strip that becomes wider or narrower.
  new ResizeObserver(() => current && bringIn(current, false)).observe(element);

  return {
    element,
    /** `pictureAt` has the picture for a card that leads to a place. A card that has one already shows it until the new one is there. */
    draw(pictureAt: (place: number) => string | null) {
      cards.forEach(({ place }, k) => {
        const src = pictureAt(place);
        const shown = buttons[k]!.querySelector('img');
        if (src && shown) shown.src = src;
        else if (src) buttons[k]!.append(picture(src, 'lazy'));
      });
    },
    show(place: number) {
      cards.forEach((card, k) => {
        const one = buttons[k]!;
        if (card.place !== place) return one.removeAttribute('aria-current');
        one.setAttribute('aria-current', 'step');
        current = one;
        bringIn(one, true);
      });
    },
  };
}
