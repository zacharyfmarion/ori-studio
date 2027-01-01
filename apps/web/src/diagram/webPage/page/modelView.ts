import type { DiagramPlayer } from '../../player/diagramPlayer';
import { button, icon, make, mark } from './element';
import { followHands } from './modelGestures';
import styles from './modelView.module.css';
import type { PageWords } from './pageWords';

const BACK = 'M5 12a7 7 0 1 0 2.3-5.2M5 4v4.5h4.5';
const OVER = ['M12 3v18', 'M8.5 6.5L3 18h5.5z', 'M15.5 6.5L21 18h-5.5z'];

/** The model on its canvas, which hands turn, with the buttons that are about how it is seen. */
export function modelView(
  canvas: HTMLCanvasElement,
  player: DiagramPlayer,
  words: PageWords,
  {
    hasTurned,
    onTurn,
  }: {
    /** Whether the reader knows already that it can be turned. */
    hasTurned: boolean;
    onTurn: () => void;
  }
) {
  canvas.classList.add(styles.canvas!);
  const flat = make('img', { class: styles.flat, alt: '' });
  const reset = button(
    { class: styles.reset, 'aria-label': words.resetView, title: words.resetView },
    () => player.resetView(),
    icon(BACK),
    make('span', {}, words.resetView)
  );
  const over = button(
    { class: styles.over, 'aria-label': words.otherSide, title: words.otherSide },
    () => player.turnOver(),
    icon(...OVER),
    make('span', {}, words.otherSide)
  );
  const hint = make('p', { class: styles.hint }, words.dragToTurn);
  const element = make(
    'div',
    { class: styles.model },
    canvas,
    flat,
    make('div', { class: styles.corner }, reset, over),
    hint
  );

  let hasHint = !hasTurned;
  followHands(canvas, player, () => {
    if (!hasHint) return;
    hasHint = false;
    hint.hidden = true;
    onTurn();
  });

  return {
    element,
    /** `picture` is what shows where nothing can be drawn. */
    show({ label, picture, isCover }: { label: string; picture: string | null; isCover: boolean }) {
      const { isDrawn, canTurn } = player;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', label);
      canvas.hidden = !isDrawn;
      mark(canvas, 'fixed', !canTurn);
      flat.hidden = isDrawn || !picture;
      flat.alt = label;
      if (!isDrawn && picture) flat.src = picture;
      over.hidden = isCover || !canTurn;
      hint.hidden = isCover || !canTurn || !hasHint;
      mark(element, 'cover', isCover);
    },
    follow() {
      reset.hidden = player.isAuthorsView;
    },
    /** Something lies over a part of it. */
    setCrowded: (isCrowded: boolean) => mark(element, 'crowded', isCrowded),
  };
}
