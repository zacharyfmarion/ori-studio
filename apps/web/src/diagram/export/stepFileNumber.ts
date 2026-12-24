/**
 * How step files print each step's number: the choices the pages have
 * (`pages/stepNumberDisplay.ts`), made for the files. Until the export is told
 * otherwise its files print them as the diagram's pages do; what it is told is
 * remembered for the next export, whatever that diagram's pages do.
 *
 * Pure.
 */
import type { DiagramPageSetup } from '../document/diagramDocument';
import {
  STEP_NUMBER_CHOICES,
  stepNumberChoice,
  type DiagramStepNumberChoice,
} from '../pages/stepNumberDisplay';
import type { StepFileOptions } from './stepFileGeometry';

type PageNumbers = Pick<DiagramPageSetup, 'layout' | 'stepNumbers' | 'stepNumberDisplay'>;

/** The choices a file offers: before its text only where it prints its text. */
export function stepFileNumberChoices(text: boolean): readonly DiagramStepNumberChoice[] {
  return text ? STEP_NUMBER_CHOICES : STEP_NUMBER_CHOICES.filter((choice) => choice !== 'caption');
}

/**
 * How a file prints its number: as the export says, or as the pages do while
 * it says nothing. A file that leaves its text out has none for a number to go
 * before: the number stands apart, where the pages' own rule puts one.
 */
export function stepFileNumber(
  { number, text }: Pick<StepFileOptions, 'number' | 'text'>,
  page: PageNumbers
): DiagramStepNumberChoice {
  const choice = number ?? stepNumberChoice(page);
  return choice === 'caption' && !text
    ? stepNumberChoice({ ...page, stepNumberDisplay: 'apart' })
    : choice;
}

/**
 * What the export remembers of a choice made in its dialog: nothing where it
 * is what the pages do, so its files follow the next diagram's pages as well.
 */
export function pickedStepFileNumber(
  choice: DiagramStepNumberChoice,
  page: PageNumbers
): DiagramStepNumberChoice | null {
  return choice === stepNumberChoice(page) ? null : choice;
}
