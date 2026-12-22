import { beforeAll, describe, expect, it } from 'vitest';
import {
  createDiagram,
  DEFAULT_PAGE_SETUP,
  insertSteps,
  PAGE_SETTINGS,
  setPageSetup,
  type DiagramDocument,
  type DiagramPageLayout,
  type DiagramStepNumberDisplay,
} from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import { setStepPlace } from '../document/stepPlace';
import { FIXTURE_FONTS, fixtureSubsetter } from '../fonts/diagramFonts.fixtures';
import type { FontSubsetter } from '../fonts/fontSubset';
import type { LayoutCell } from './diagramPageLayout';
import { layoutDiagram, preparedPages } from './diagramPages';
import { estimateTextSetter } from './estimateTextSetter';
import { PACKER_VERSION } from './flowArrangement';
import { fontTextSetter } from './fontTextSetter';
import { cellHasPart, partAt, partBox } from './pagePlacement';
import {
  captionRunIn,
  numbersByInk,
  numbersStandApart,
  stepNumberChoice,
  stepNumberChoicePatch,
  stepNumberChoices,
} from './stepNumberDisplay';
import { STEP_TEXT_SIZE_MM } from './stepType';

/**
 * How a diagram shows its step numbers (`implementation-plans/step-number-display.md`):
 * apart, in bold before each caption — "102: Change the viewing angle." — or
 * hidden, on either layout.
 */

const setter = estimateTextSetter;
const TEXT = 'Fold the corner up.';

let subsetter: FontSubsetter;
beforeAll(async () => {
  subsetter = await fixtureSubsetter();
});

/** Six steps, the third with no instruction, on one page of either layout, its numbers shown as `display`. */
function diagram(layout: DiagramPageLayout, display: DiagramStepNumberDisplay): DiagramDocument {
  const steps = Array.from({ length: 6 }, (_, index) => ({
    ...cpStep(`s${index}`),
    text: index === 2 ? '' : TEXT,
  }));
  return setPageSetup(
    insertSteps(createDiagram({ title: 'Crane', newId: () => 'diagram-1' }), steps, 0),
    {
      layout,
      stepsPerPage: 6,
      columns: 3,
      rows: 2,
      stepNumberDisplay: display,
      titleBlock: PAGE_SETTINGS.titleBlock.legacy,
    }
  );
}

const cellsOf = (document: DiagramDocument) =>
  layoutDiagram(document, setter).pages.flatMap((page) => page.cells);

/** Each run of a cell's caption, its text and the weight it carries. */
const runsOf = (cell: LayoutCell) =>
  cell.text.lines.map((line) => line.runs.map(({ text, weight }) => [text, weight]));

describe('the Step numbers choice', () => {
  it('reads two page settings as one choice, a grid’s numbers apart always at the corner', () => {
    const flow = { ...DEFAULT_PAGE_SETUP, layout: 'flow' as const };
    expect(DEFAULT_PAGE_SETUP.stepNumberDisplay).toBe('apart');
    expect(stepNumberChoices('flow')).toEqual(['box', 'ink', 'caption', 'hidden']);
    expect(stepNumberChoices('grid')).toEqual(['box', 'caption', 'hidden']);
    expect(stepNumberChoice({ ...flow, stepNumbers: 'ink' })).toBe('ink');
    expect(stepNumberChoice({ ...flow, stepNumbers: 'box' })).toBe('box');
    expect(stepNumberChoice({ ...flow, layout: 'grid', stepNumbers: 'ink' })).toBe('box');
    expect(stepNumberChoice({ ...flow, stepNumberDisplay: 'caption' })).toBe('caption');
    expect(stepNumberChoice({ ...flow, layout: 'grid', stepNumberDisplay: 'hidden' })).toBe(
      'hidden'
    );
    // Only a number apart, on a flow page whose rule says so, goes by the drawing.
    expect(numbersByInk({ ...flow, stepNumbers: 'ink' })).toBe(true);
    expect(numbersByInk({ ...flow, stepNumbers: 'ink', stepNumberDisplay: 'caption' })).toBe(false);
    expect(numbersByInk({ ...flow, layout: 'grid', stepNumbers: 'ink' })).toBe(false);
    expect(numbersStandApart({ stepNumberDisplay: 'hidden' })).toBe(false);
  });

  it('sets a flow rule with a number apart, and leaves the rule as it is for any other choice or on a grid', () => {
    expect(stepNumberChoicePatch('box', 'flow')).toEqual({
      stepNumberDisplay: 'apart',
      stepNumbers: 'box',
    });
    expect(stepNumberChoicePatch('ink', 'flow')).toEqual({
      stepNumberDisplay: 'apart',
      stepNumbers: 'ink',
    });
    expect(stepNumberChoicePatch('box', 'grid')).toEqual({ stepNumberDisplay: 'apart' });
    expect(stepNumberChoicePatch('caption', 'flow')).toEqual({ stepNumberDisplay: 'caption' });
    expect(stepNumberChoicePatch('hidden', 'grid')).toEqual({ stepNumberDisplay: 'hidden' });
  });

  it('runs a number into its caption with a colon, or alone where there is no caption, only when numbers go there', () => {
    expect(captionRunIn({ stepNumberDisplay: 'caption' }, 102, 'Change the viewing angle.')).toBe(
      '102:'
    );
    expect(captionRunIn({ stepNumberDisplay: 'caption' }, 7, '  ')).toBe('7');
    expect(captionRunIn({ stepNumberDisplay: 'apart' }, 7, TEXT)).toBeUndefined();
    expect(captionRunIn({ stepNumberDisplay: 'hidden' }, 7, TEXT)).toBeUndefined();
  });
});

describe('a caption with a run-in', () => {
  it('starts with it in bold, a space before the text, broken with the text as one paragraph', () => {
    const wide = setter.paragraph(TEXT, 200, STEP_TEXT_SIZE_MM, 9, 400, 'collapse', '12:');
    expect(wide.lines).toHaveLength(1);
    expect(wide.lines[0]!.text).toBe(`12: ${TEXT}`);
    expect(wide.lines[0]!.runs.map(({ text, weight }) => [text, weight])).toEqual([
      ['12:', 700],
      [` ${TEXT}`, undefined],
    ]);
    // The text starts where the run-in ends.
    expect(wide.lines[0]!.runs[1]!.xMm).toBeCloseTo(wide.lines[0]!.runs[0]!.widthMm, 9);
    // Narrow, it breaks where the same words would, the run-in on the first line.
    for (const width of [12, 20, 30]) {
      const led = setter.paragraph(TEXT, width, STEP_TEXT_SIZE_MM, 9, 400, 'collapse', '12:');
      const plain = setter.paragraph(`12: ${TEXT}`, width, STEP_TEXT_SIZE_MM, 9);
      expect(led.lines.map((line) => line.text)).toEqual(plain.lines.map((line) => line.text));
      expect(led.lines[0]!.runs[0]).toMatchObject({ text: '12:', weight: 700 });
      for (const line of led.lines.slice(1))
        expect(line.runs.every((run) => run.weight === undefined)).toBe(true);
    }
    // Cut to its lines, as any caption is.
    const cut = setter.paragraph(TEXT, 12, STEP_TEXT_SIZE_MM, 1, 400, 'collapse', '12:');
    expect(cut.lines).toHaveLength(1);
    expect(cut.lines[0]!.ellipsis).toBe(true);
  });

  it('is the number alone where there is no text, and a caption with none sets as it always did', () => {
    const alone = setter.paragraph('', 200, STEP_TEXT_SIZE_MM, 9, 400, 'collapse', '12');
    expect(alone.lines.map((line) => line.runs.map(({ text, weight }) => [text, weight]))).toEqual([
      [['12', 700]],
    ]);
    const plain = setter.paragraph(TEXT, 200, STEP_TEXT_SIZE_MM, 9);
    expect(plain.lines[0]!.runs.some((run) => 'weight' in run)).toBe(false);
  });

  it('is set in the bold face by the fonts, its text in the regular one', () => {
    const document = diagram('grid', 'caption');
    const fonts = fontTextSetter(
      (key, weight) => FIXTURE_FONTS.font(key, weight)?.metrics ?? null,
      document.hanStyle
    );
    const [line] = fonts.paragraph(TEXT, 200, STEP_TEXT_SIZE_MM, 9, 400, 'collapse', '12:').lines;
    expect(line!.runs.map(({ font, text, weight }) => [font, text, weight])).toEqual([
      ['latin-700', '12:', 700],
      ['latin-400', ` ${TEXT}`, undefined],
    ]);
    expect(line!.runs[0]!.widthMm).toBeCloseTo(
      fonts.line('12:', STEP_TEXT_SIZE_MM, 700).widthMm,
      9
    );
    // Bold is wider than regular: measured in its own face.
    expect(line!.runs[0]!.widthMm).toBeGreaterThan(
      fonts.line('12:', STEP_TEXT_SIZE_MM, 400).widthMm
    );
  });
});

describe('numbers before their captions, on the pages', () => {
  it('starts every caption with its number on a flow page, packed with no room over any picture for one', () => {
    const document = diagram('flow', 'caption');
    const { pages, packed } = layoutDiagram(document, setter);
    const cells = pages.flatMap((page) => page.cells);
    expect(cells).toHaveLength(6);
    for (const cell of cells) {
      expect(cell.numberAt, cell.stepId).toBeNull();
      expect(cellHasPart(cell, 'number')).toBe(false);
      expect(cellHasPart(cell, 'text')).toBe(true);
      const runIn = cell.stepId === 's2' ? '3' : `${cell.number}:`;
      expect(cell.text.runIn).toBe(runIn);
      expect(cell.text.lines[0]!.runs[0]).toMatchObject({ text: runIn, weight: 700 });
      // The picture stands at the top of its box.
      expect(cell.drawMm.y - cell.cellMm.y, cell.stepId).toBeCloseTo(0, 6);
    }
    for (const arrangement of Object.values(packed!)) {
      expect(arrangement.packer).toBe(PACKER_VERSION);
      for (const step of Object.values(arrangement.steps)) expect(step.numberRoom).toBe(0);
    }
  });

  it('leaves a grid page’s cells and pictures where they were, every caption starting with its number', () => {
    const apart = cellsOf(diagram('grid', 'apart'));
    const caption = cellsOf(diagram('grid', 'caption'));
    caption.forEach((cell, index) => {
      const was = apart[index]!;
      expect(cell.cellMm).toEqual(was.cellMm);
      expect(cell.drawMm).toEqual(was.drawMm);
      expect(cell.text.firstBaseline).toBe(was.text.firstBaseline);
      expect(cell.numberAt).toBeNull();
      expect(runsOf(cell)[0]![0]).toEqual([cell.text.runIn, 700]);
    });
    expect(apart.every((cell) => cell.numberAt !== null && cell.text.runIn === undefined)).toBe(
      true
    );
  });

  it('draws the run-in in bold in the caption, and no number apart', () => {
    const pages = preparedPages(diagram('grid', 'caption'), FIXTURE_FONTS, subsetter);
    expect(pages.compose(0, { only: { stepId: 's0', part: 'number' } }).svg).not.toContain('<text');
    const caption = pages.compose(0, { only: { stepId: 's0', part: 'text' } }).svg;
    expect(caption).toMatch(/<tspan[^>]*font-weight="700"[^>]*>1:<\/tspan>/);
    expect(caption).toMatch(/<tspan[^>]*>  ?Fold the corner up\.<\/tspan>/);
  });
});

describe('hidden numbers, on the pages', () => {
  it('prints no number on either layout, each caption as it was, a flow page packed with no room for one', () => {
    for (const layout of ['grid', 'flow'] as const) {
      const document = diagram(layout, 'hidden');
      const { pages, packed } = layoutDiagram(document, setter);
      for (const cell of pages.flatMap((page) => page.cells)) {
        expect(cell.numberAt).toBeNull();
        expect(cell.text.runIn).toBeUndefined();
        expect(cell.text.lines.flatMap((line) => line.runs).some((run) => 'weight' in run)).toBe(
          false
        );
        // A step with no instruction has nothing under its picture.
        expect(cellHasPart(cell, 'text')).toBe(cell.stepId !== 's2');
      }
      if (layout === 'flow')
        for (const arrangement of Object.values(packed!))
          for (const step of Object.values(arrangement.steps)) expect(step.numberRoom).toBe(0);
    }
    // A grid's cells as they were.
    const apart = cellsOf(diagram('grid', 'apart'));
    cellsOf(diagram('grid', 'hidden')).forEach((cell, index) => {
      expect(cell.drawMm).toEqual(apart[index]!.drawMm);
      expect(cell.text.lines).toEqual(apart[index]!.text.lines);
    });
  });

  it('offers no number to pick or move, keeping an offset a hand gave one for when numbers stand apart again', () => {
    const moved = setStepPlace(diagram('grid', 'hidden'), 's1', { number: [3, 2], text: [1, 1] });
    const cell = cellsOf(moved).find((each) => each.stepId === 's1')!;
    expect(cell.placed).toBeDefined();
    expect(cell.numberMm).toBeUndefined();
    expect(cell.homeParts!.number).toBeUndefined();
    // Where the number stood, a press picks the step's frame or another part, never a number.
    const apart = cellsOf(setPageSetup(moved, { stepNumberDisplay: 'apart' })).find(
      (each) => each.stepId === 's1'
    )!;
    const number = partBox(apart, 'number');
    expect(partAt(cell, number.x + number.w / 2, number.y + number.h / 2)).not.toBe('number');
    // The frame holds the picture and the caption alone.
    const frame = partBox(cell, 'frame');
    const picture = partBox(cell, 'picture');
    expect(frame.y).toBeCloseTo(Math.min(picture.y, partBox(cell, 'text').y), 9);
    // Standing apart again, the number is where the hand put it.
    expect(apart.numberAt!.x).toBeCloseTo(apart.homeParts!.number!.x + 3, 6);
  });
});
