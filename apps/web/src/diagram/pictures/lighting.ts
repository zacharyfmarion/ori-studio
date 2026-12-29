/**
 * Whether a captured picture is still drawn as the diagram's style draws (D5),
 * in the step's own light when it has one (`stepDiagramStyle`).
 *
 * - A 3D or simulated capture bakes its light into every face's shade, so it
 *   shows the light of the style it was captured under: a change of the
 *   diagram's light needs it captured again, not re-inked, and so does one of
 *   its widest pen in 3D, whose scene is built with it. Each kind records its
 *   own key — the folded figure's, or the simulator's, whose policies differ —
 *   and is compared with its own.
 * - A capture too detailed to keep as vector is kept as a bitmap in the pens
 *   of its day: any change of the drawn style needs it captured again.
 *
 * Pure.
 */
import { folded3dSceneStyleKey } from '../../paper3d/folded3dScene';
import { simulatorLightKey, simulatorSceneStyleKey } from '../../simulator/simulatorExportTarget';
import {
  isLockedStep,
  posedRenderOf,
  type DiagramStep,
  type DiagramStyle,
} from '../document/diagramDocument';
import { diagramPaperStyle, diagramStyleKey } from './diagramPaperStyle';
import { stepDiagramStyle } from './stepDiagramStyle';

const keys = new WeakMap<DiagramStyle, { folded3d: string; simulated: string }>();

/** The light key a 3D or a simulated capture under `style` carries. */
function lightKey(style: DiagramStyle, simulated: boolean): string {
  let key = keys.get(style);
  if (key === undefined) {
    const drawn = diagramPaperStyle(style);
    key = {
      folded3d: folded3dSceneStyleKey(drawn),
      simulated: simulatorLightKey(simulatorSceneStyleKey(drawn)),
    };
    keys.set(style, key);
  }
  return simulated ? key.simulated : key.folded3d;
}

/**
 * What of the style the step is drawn in — the diagram's, in the step's own
 * light when it has one — a captured picture no longer shows: its `light` (a
 * 3D scene), its whole `style` (a bitmap), or null when it shows it all.
 */
export function capturedStyleChange(
  step: DiagramStep,
  style: DiagramStyle
): 'light' | 'style' | null {
  // A newer build's step is never captured again here, so there is no Refresh to ask for.
  if (isLockedStep(step)) return null;
  const picture = step.picture;
  const drawn = stepDiagramStyle(style, step);
  if (picture?.kind === 'scene') {
    if (picture.styleKey === null) return null;
    const simulated = posedRenderOf(step.source)?.mode === 'simulated';
    const shown = simulated ? simulatorLightKey(picture.styleKey) : picture.styleKey;
    return shown !== lightKey(drawn, simulated) ? 'light' : null;
  }
  if (picture?.kind === 'asset' && picture.styleKey !== undefined) {
    return picture.styleKey !== diagramStyleKey(drawn) ? 'style' : null;
  }
  return null;
}

/** A capture the diagram's style has changed under: Refresh draws it again. */
export function lightingChanged(step: DiagramStep, style: DiagramStyle): boolean {
  return capturedStyleChange(step, style) !== null;
}
