import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SETUP, type DiagramPageSetup } from '../document/diagramDocument';
import { STEP_NUMBER_CHOICES, stepNumberChoicePatch } from '../pages/stepNumberDisplay';
import { pickedStepFileNumber, stepFileNumber, stepFileNumberChoices } from './stepFileNumber';

/** A flow page whose numbers print as `choice`, its rule for one standing apart `By drawing` until it says otherwise. */
const flow = (choice: (typeof STEP_NUMBER_CHOICES)[number]): DiagramPageSetup => ({
  ...DEFAULT_PAGE_SETUP,
  layout: 'flow',
  stepNumbers: 'ink',
  ...stepNumberChoicePatch(choice, 'flow'),
});

describe('how a step file prints its number', () => {
  it('offers the pages’ choices, but none before a text it does not print', () => {
    expect(stepFileNumberChoices(true)).toEqual(['box', 'ink', 'caption', 'hidden']);
    expect(stepFileNumberChoices(false)).toEqual(['box', 'ink', 'hidden']);
  });

  it('is the pages’ way until the export says one, on either layout', () => {
    for (const choice of STEP_NUMBER_CHOICES) {
      expect(stepFileNumber({ number: null, text: true }, flow(choice))).toBe(choice);
      expect(stepFileNumber({ number: choice, text: true }, flow('hidden'))).toBe(choice);
    }
    // A grid prints its numbers at the corner, whatever rule the flow keeps; its files may still go by the drawing.
    const grid: DiagramPageSetup = { ...flow('ink'), layout: 'grid' };
    expect(stepFileNumber({ number: null, text: true }, grid)).toBe('box');
    expect(stepFileNumber({ number: 'ink', text: true }, grid)).toBe('ink');
  });

  it('stands apart by the pages’ rule where it would go before a text left out, and is always one offered', () => {
    expect(stepFileNumber({ number: 'caption', text: false }, flow('hidden'))).toBe('ink');
    expect(stepFileNumber({ number: null, text: false }, flow('caption'))).toBe('ink');
    const grid: DiagramPageSetup = { ...flow('caption'), layout: 'grid' };
    expect(stepFileNumber({ number: null, text: false }, grid)).toBe('box');
    for (const text of [true, false])
      for (const number of [null, ...STEP_NUMBER_CHOICES])
        for (const shown of STEP_NUMBER_CHOICES)
          expect(stepFileNumberChoices(text)).toContain(
            stepFileNumber({ number, text }, flow(shown))
          );
  });

  it('remembers a choice only where it is not the pages’, so its files follow the next diagram’s', () => {
    expect(pickedStepFileNumber('hidden', flow('ink'))).toBe('hidden');
    expect(pickedStepFileNumber('ink', flow('ink'))).toBeNull();
    // Picked for files with no text while the pages print numbers before theirs: a choice of its own.
    expect(pickedStepFileNumber('ink', flow('caption'))).toBe('ink');
  });
});
