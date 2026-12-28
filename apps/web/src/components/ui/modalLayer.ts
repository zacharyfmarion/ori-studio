import { createContext, useContext } from 'react';

/**
 * The layer of the modal frame around a component: undefined outside one, and
 * null inside one whose layer is not in the document yet.
 */
export const ModalLayerContext = createContext<HTMLElement | null | undefined>(undefined);

/**
 * Where a part that floats over a screen renders: the layer of the modal frame
 * it is in (`ModalFrame`), or the page. On the page it would be under a dialog
 * and outside its focus. Null for a moment as a frame opens: render nothing.
 */
export function useFloatingLayer(): HTMLElement | null {
  const layer = useContext(ModalLayerContext);
  if (layer !== undefined) return layer;
  return typeof document === 'undefined' ? null : document.body;
}
