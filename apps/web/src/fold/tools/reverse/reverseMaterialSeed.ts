import type { SheetPoint } from '../../document/foldSequenceDocument';
import type { FoldCrossSection, FoldScene } from '../../engine/foldEngineWire';
import { flapSeed, type FoldResolvedSeed, type FoldToolState } from '../foldToolState';
import { flapsHolding, pickedSheetPoint } from '../pickedFlaps';

/**
 * Axiom 2's first point names the flap. The CP picks the exact sheet point,
 * including buried paper. The folded pane picks the visible material. In
 * 3D the hit carries an interior point on the face under the pointer even
 * when several material corners snap to the same landmark.
 */
export function reverseMaterialPoint(
  tools: Pick<FoldToolState, 'tool' | 'lineMode' | 'picks' | 'swapped' | 'override'>
): SheetPoint | null {
  if (
    tools.tool !== 'inside-reverse' ||
    tools.lineMode !== 'axiom-2' ||
    tools.swapped ||
    tools.override
  )
    return null;
  return pickedSheetPoint(tools.picks[0]);
}

/**
 * Read the engine's connected flap at the exact sheet point, including a
 * vertex shared by its two sides (`flapsHolding`). Pick by sheet material,
 * never its visible image or stack depth. Store the engine's interior
 * witness, not the boundary point (which would be an ambiguous material
 * witness on replay).
 */
export function reverseMaterialSeed(
  scene: FoldScene,
  section: Pick<FoldCrossSection, 'flaps'>,
  at: SheetPoint
): FoldResolvedSeed {
  return flapSeed(flapsHolding(scene, section, at), section.flaps);
}
