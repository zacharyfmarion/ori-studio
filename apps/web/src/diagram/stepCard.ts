/**
 * A step's card in the steps grid, for focus to go to; null in the Pages view,
 * or with the card scrolled out of the grid. The id is compared, not put in a
 * selector: one read from a file can hold any character.
 */
export function stepCard(stepId: string): HTMLElement | null {
  const cards = document.querySelectorAll<HTMLElement>('[role="option"][data-step-id]');
  return [...cards].find((card) => card.dataset.stepId === stepId) ?? null;
}

/** The view of the step open in detail, for focus to go to; null with none open. */
export function stepDetail(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-step-detail]');
}
