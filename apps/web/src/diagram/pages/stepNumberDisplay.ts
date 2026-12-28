/**
 * How a diagram shows its step numbers (`implementation-plans/step-number-display.md`):
 * two page settings read as one choice. `stepNumberDisplay` says whether a
 * number stands apart, runs into its caption or is hidden; `stepNumbers` says
 * where a number standing apart goes on a flow page, and is kept while the
 * numbers are shown otherwise, so a number a hand moved keeps the spot its
 * offset is measured from.
 *
 * Pure.
 */
import type {
  DiagramPageLayout,
  DiagramPageSetup,
  DiagramStepNumberDisplay,
  DiagramStepNumberPlace,
  DiagramStepNumbersSetup,
} from '../document/diagramDocument';

type NumberSetup = Pick<DiagramPageSetup, 'layout' | 'stepNumbers' | 'stepNumberDisplay'>;

/** The Page pane's Step numbers choices: where a number standing apart goes, or how else it is shown. */
export type DiagramStepNumberChoice =
  DiagramStepNumberPlace | Exclude<DiagramStepNumberDisplay, 'apart'>;
/** Every choice, in the order its row offers them: a flow page's, and a step file's (`export/stepFileNumber.ts`). */
export const STEP_NUMBER_CHOICES: readonly DiagramStepNumberChoice[] = [
  'box',
  'ink',
  'caption',
  'hidden',
];

/** A step's number stands apart from its caption: at a corner, or by its drawing. */
export function numbersStandApart(setup: Pick<DiagramPageSetup, 'stepNumberDisplay'>): boolean {
  return setup.stepNumberDisplay === 'apart';
}

/** Each number stands apart by its drawing's ink (`stepNumberPlace.ts`): on a flow page whose rule says so. */
export function numbersByInk(setup: NumberSetup): boolean {
  return setup.layout === 'flow' && numbersStandApart(setup) && setup.stepNumbers === 'ink';
}

/**
 * The run-in a step's caption starts with, set in bold (`TextSetter.paragraph`):
 * its number, and a colon before any text — "102: Change the viewing angle." —
 * or the number alone where there is none. None unless the numbers go before
 * their captions.
 */
export function captionRunIn(
  setup: Pick<DiagramPageSetup, 'stepNumberDisplay'>,
  number: number,
  text: string
): string | undefined {
  if (setup.stepNumberDisplay !== 'caption') return undefined;
  return text.trim() === '' ? String(number) : `${number}:`;
}

/** The choices a layout offers: a grid's numbers apart are always at its cell's corner. */
export function stepNumberChoices(layout: DiagramPageLayout): readonly DiagramStepNumberChoice[] {
  return layout === 'flow'
    ? STEP_NUMBER_CHOICES
    : STEP_NUMBER_CHOICES.filter((choice) => choice !== 'ink');
}

/** The choice a page setup shows: a grid's numbers apart at its corner, whatever the flow's rule. */
export function stepNumberChoice(setup: NumberSetup): DiagramStepNumberChoice {
  if (!numbersStandApart(setup)) return setup.stepNumberDisplay as DiagramStepNumberChoice;
  return setup.layout === 'flow' ? setup.stepNumbers : 'box';
}

/**
 * The page settings a choice sets on `setup`'s layout: a number apart by a
 * flow rule sets that rule; on a grid, a number apart leaves the flow's rule
 * as it is; any other choice sets how the numbers are shown alone.
 */
export function stepNumberChoicePatch(
  choice: DiagramStepNumberChoice,
  layout: DiagramPageLayout
): DiagramStepNumbersSetup {
  if (choice === 'caption' || choice === 'hidden') return { stepNumberDisplay: choice };
  return layout === 'flow'
    ? { stepNumberDisplay: 'apart', stepNumbers: choice }
    : { stepNumberDisplay: 'apart' };
}
