import type { OrbitInputPolicy, OrbitPress } from '../../../paper3d/orbit/useOrbitCamera';
import { CP_SURFACE_CLICK_SLOP_CSS } from '../../../cp-workspace/surface/cpSurfaceInput';

/**
 * Which presses turn the folded pane's 3D model (`implementation-plans/fold-3d-folds.md`,
 * D9): a primary press with no modifier, which turns once it travels past the
 * pane's click slop (4 px) and is a click, which picks, when it does not; a
 * finger alike. ⌘ or Ctrl with the press, the middle button and the right
 * one stay the pane's: ⌘-drag and middle-drag pan, as Edit's canvas does,
 * and the right button is the context menu. No double-click reset: a double
 * click is two picks.
 */
export function foldOrbitPress(press: OrbitPress): 'orbit' | null {
  if (press.button !== 0) return null;
  if (press.metaKey || press.ctrlKey) return null;
  return 'orbit';
}

export const FOLD_ORBIT_INPUT: OrbitInputPolicy = {
  press: foldOrbitPress,
  slopPx: CP_SURFACE_CLICK_SLOP_CSS,
};
