/**
 * The Hold still pin is pressed only where it is drawn
 * (`implementation-plans/hold-still-face.md`, P2). The panes draw it on the
 * crease pattern pane's bar, and a full-screen dialog's panes have no bars
 * (one pane at a time, D6): there it has no button and no tip, and a press
 * nobody can see would take the next face picked. So while the layout draws
 * no pin, a pressed one is let go (`hold_armed` off, a view toggle, no undo
 * step): a host that asked for it pressed as the dialog opens (the
 * Diagram's Pick) finds it let go once the session opens, and a window
 * narrowed while it is pressed lets it go. Widened again, it stays let go
 * until it is pressed. It follows the layout alone, never where focus is.
 */
import { useLayoutEffect } from 'react';
import type { LayerOrderDialogBinding } from './useLayerOrderDialog';

/** Let go of the pin whenever `drawn` is false: the layout has no bar to draw it on. */
export function useLayerOrderPinDrawn(
  dialog: Pick<LayerOrderDialogBinding, 'hold' | 'dispatch'>,
  drawn: boolean
): void {
  const armed = dialog.hold?.armed === true;
  const { dispatch } = dialog;
  // Before paint, so a full-screen dialog never shows a frame of the pick's marks.
  useLayoutEffect(() => {
    if (armed && !drawn) dispatch({ type: 'hold_armed', on: false });
  }, [armed, drawn, dispatch]);
}
