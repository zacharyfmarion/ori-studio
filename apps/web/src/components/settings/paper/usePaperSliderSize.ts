import { useIsCoarsePointerSurface } from '../../../platform/pointerSurface';
import { useModalFullScreen } from '../../ui/ModalFrame';

/** How large the paper's sliders are: as tall as a finger needs on a phone and on a tablet. */
export function usePaperSliderSize(): 'md' | 'lg' {
  const phone = useModalFullScreen('window');
  const touch = useIsCoarsePointerSurface();
  return phone || touch ? 'lg' : 'md';
}
