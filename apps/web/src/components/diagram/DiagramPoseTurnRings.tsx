import { useSyncExternalStore } from 'react';
import type { PoseTurnSource } from '../../diagram/capture/usePoseTurn';
import { TURN_NONE } from '../../paper3d/turn/turnGimbal';
import type { TurnRingFocusStore } from '../../paper3d/turn/useTurnRings';
import { useThemeStore } from '../../store/themeStore';
import { TurnRingsOver, TurnRingsUnder } from '../paper/TurnRings';

/**
 * Turn Model's rings on Pose's live views (`implementation-plans/pose-floor-rotation.md`,
 * sections 5 and 6, L19): the shared rings (`TurnRings`), fed by the view's
 * turn (`usePoseTurn`). The far halves are laid on the stage under the
 * canvas, over the floor; the near halves and the pill go through the
 * viewport's overlay slot, under the view cube. Both wear the stage's inks
 * (`ground="stage"`), as the floor wears its look: the stage is white
 * whatever the theme, where a dark theme's own ring colours all but vanish.
 */
interface DiagramPoseTurnRingsProps {
  source: PoseTurnSource;
  /** The ring under the pointer or in hand (`useTurnRings`). */
  focus: TurnRingFocusStore;
}

/** The ink key: the rings' colours are read from the theme again when it changes. */
const useInkKey = () => useThemeStore((state) => state.currentTheme.name);

/** The far halves, under the paper and over the floor. */
export function DiagramPoseTurnRingsUnder({ source, focus }: DiagramPoseTurnRingsProps) {
  return (
    <TurnRingsUnder binding={source.binding} focus={focus} inkKey={useInkKey()} ground="stage" />
  );
}

/**
 * The near halves and the pill, its angle the turn the view shows. Only this
 * reads the turn, so a ring dragged renders the near half and the pill,
 * never the view, as Fold's `FoldTurnRingsOver` does for its pending turn.
 */
export function DiagramPoseTurnRingsOver({ source, focus }: DiagramPoseTurnRingsProps) {
  const turn = useSyncExternalStore(source.subscribe, source.turn);
  return (
    <TurnRingsOver
      binding={source.binding}
      focus={focus}
      inkKey={useInkKey()}
      ground="stage"
      turn={turn ?? TURN_NONE}
    />
  );
}
