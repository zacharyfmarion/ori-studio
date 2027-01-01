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

  const bringIn = (card: HTMLElement) => {
    const left = card.offsetLeft - (element.clientWidth - card.offsetWidth) / 2;
    // From far away it is there at once.
    const isFar = Math.abs(left - element.scrollLeft) > 2 * element.clientWidth;
    element.scrollTo({ left, behavior: isStill() || isFar ? 'auto' : 'smooth' });
  };

  return {
    element,
    /** `pictureAt` has the picture for a card that leads to a place. */
    draw(pictureAt: (place: number) => string | null) {
      cards.forEach(({ place }, k) => {
        buttons[k]!.querySelector('img')?.remove();
        const src = pictureAt(place);
        if (src) buttons[k]!.append(picture(src));
      });
    },
    show(place: number) {
      cards.forEach((card, k) => {
        const one = buttons[k]!;
        if (card.place !== place) return one.removeAttribute('aria-current');
        one.setAttribute('aria-current', 'step');
        bringIn(one);
      });
    },
  };
}
