/**
 * The Diagram's steps view — its grid of steps, or its pages — marked so a
 * surface in another pane can place itself over it: the pattern picker's
 * large preview, which is centred there because that is where the room is.
 */
export const DIAGRAM_STEPS_VIEW_ATTRIBUTE = 'data-diagram-steps-view';

/** The steps view on screen, or null when the Diagram is not showing one. */
export function diagramStepsView(): HTMLElement | null {
  const view = document.querySelector<HTMLElement>(`[${DIAGRAM_STEPS_VIEW_ATTRIBUTE}]`);
  if (!view) return null;
  const { width, height } = view.getBoundingClientRect();
  return width > 0 && height > 0 ? view : null;
}
