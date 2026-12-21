/**
 * The overlay over the Diagram's steps view (its grid of steps, or its pages):
 * an empty box the Diagram panel keeps over them, for a surface in another
 * pane to render into. The pattern picker's large preview is centred there,
 * because that is where the room is.
 */
export const DIAGRAM_STEPS_OVERLAY_ATTRIBUTE = 'data-diagram-steps-overlay';

/** The overlay, or null when no Diagram panel is mounted. */
export function diagramStepsOverlay(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[${DIAGRAM_STEPS_OVERLAY_ATTRIBUTE}]`);
}
