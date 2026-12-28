/**
 * The style a step is drawn in (`implementation-plans/diagram-step-light.md`,
 * D5): the diagram's, with the step's own light on it when it has one.
 * Everything that captures a step, or asks what its picture was captured in,
 * reads the style through here, so a change of the diagram's light marks only
 * the steps that follow it.
 *
 * A step without a light of its own is drawn in the diagram's style object
 * itself, and a lit one in one object per style and light, so every cache
 * kept by style object (`diagramStyleKey`, the light keys) keeps working.
 *
 * Pure.
 */
import { documentPaperStyleOf } from '../../lib/paper/documentPaperStyle';
import { lightStrength, type PaperLight } from '../../lib/paper/paperStyle';
import type { DiagramStep, DiagramStyle } from '../document/diagramDocument';

/** The lit styles made of each diagram style, by light: a diagram's style is replaced, never edited. */
const litStyles = new WeakMap<DiagramStyle, Map<string, DiagramStyle>>();

/** More lights than a diagram's steps keep at once: past it, the old ones are let go. */
const MAX_LIGHTS_PER_STYLE = 64;

/** The style `step` is drawn in: `style`, or `style` in the step's own light. */
export function stepDiagramStyle(
  style: DiagramStyle,
  step: Pick<DiagramStep, 'light'>
): DiagramStyle {
  return step.light ? diagramStyleInLight(style, step.light) : style;
}

/** `style` with `light` in place of its own: the same object for the same style and light. */
export function diagramStyleInLight(style: DiagramStyle, light: PaperLight): DiagramStyle {
  let byLight = litStyles.get(style);
  if (!byLight) {
    byLight = new Map();
    litStyles.set(style, byLight);
  }
  const key = JSON.stringify([light.enabled, light.azimuth, light.elevation, lightStrength(light)]);
  let lit = byLight.get(key);
  if (!lit) {
    if (byLight.size >= MAX_LIGHTS_PER_STYLE) byLight.clear();
    lit = { style: { ...documentPaperStyleOf(style), light } };
    byLight.set(key, lit);
  }
  return lit;
}
