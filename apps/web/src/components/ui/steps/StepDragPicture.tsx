import type { ReactNode, Ref } from 'react';
import { createPortal } from 'react-dom';
import styles from './StepDragPicture.module.css';

/** What a card is drawn with under the pointer: its header's words, and its well. */
export interface StepDragFace {
  /** The header's lead: a step's number, or a turn's name, as its card says it. */
  title: ReactNode;
  /** The well shows the paper it prints on, white in either theme (`StepCard`'s `paper`). */
  paper: boolean;
  /** The well: the card's picture or glyph, drawn again from its entry. */
  well: ReactNode;
}

/**
 * The picture a drag of cards in a Steps grid carries under the pointer
 * (`useStepsGridDrag`): the card pressed, small — its header and its well —
 * drawn from its entry rather than copied from the screen, so a card the grid
 * unmounts as it scrolls takes nothing with it. Dragging several, it is a
 * stack — the edges of a card behind it for two, of two for more, as a Fold
 * pull card for a merged run is (`--card-stack-*`) — with how many on it.
 *
 * Portaled to the page and placed at the pointer by whoever moves it (`ref`):
 * fixed, under nothing the pointer does, and hidden from assistive tech, the
 * dimmed cards and the line in the grid saying the same.
 */
export function StepDragPicture({
  face,
  count,
  ref,
}: {
  face: StepDragFace;
  /** How many entries are dragged. */
  count: number;
  ref?: Ref<HTMLDivElement>;
}) {
  return createPortal(
    <div
      ref={ref}
      className={styles.picture}
      data-drag-picture=""
      data-stack={count > 2 ? '2' : count > 1 ? '1' : undefined}
      aria-hidden="true"
    >
      <div className={styles.header}>{face.title}</div>
      <div className={styles.well} data-paper={face.paper || undefined}>
        {face.well}
      </div>
      {count > 1 && (
        <span className={styles.count} data-drag-count="">
          {count}
        </span>
      )}
    </div>,
    document.body
  );
}
