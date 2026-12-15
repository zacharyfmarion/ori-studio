import { describe, expect, it } from 'vitest';
import { face, sceneOf } from '../../lib/paper/paperScene.fixtures';
import {
  createDiagram,
  insertSteps,
  setPageSetup,
  stepsOf,
  type DiagramDocument,
  type DiagramScenePicture,
  type DiagramStepNumberPlace,
} from '../document/diagramDocument';
import { storedSceneJson } from '../document/diagramFile';
import { cpStep } from '../document/diagramSteps.fixtures';
import { setStepNumberRule, setStepPlace } from '../document/stepPlace';
import type { LayoutCell } from './diagramPageLayout';
import { layoutDiagram } from './diagramPages';
import { estimateTextSetter } from './estimateTextSetter';
import { ARRANGED_SLACK_MM, PACKER_VERSION } from './flowArrangement';
import { adoptPageArrangements } from './pageArrangements';
import { pageLayoutFixtures } from './pageLayouts.fixtures';
import { cellPicture } from './pagePictures';
import { inkLeftBetween, inkTopBetween, pictureInk } from './pictureInk';
import { STEP_NUMBER_SIZE_MM } from './stepType';
import { keptNumberOffsets } from './stepNumberSwitch';
import { NUMBER_INK_GAP_MM } from './stepNumberPlace';

/**
 * Step numbers by the drawing (`implementation-plans/step-number-placement.md`)
 * on whole pages: each flow number stands the gap from what its page draws of
 * its step, its box packed to hold it, a grid page as it always was, and a
 * switch of rule that leaves a number moved by hand where it was.
 */

const G = NUMBER_INK_GAP_MM;
const setter = estimateTextSetter;

/** A rising slope: the paper's left end low, its right end high, so a number by the drawing drops in at the left. */
const SLOPE: DiagramScenePicture = {
  kind: 'scene',
  sceneJson: storedSceneJson(
    sceneOf([
      face([
        [
          [0, 100],
          [100, 0],
          [100, 100],
        ],
      ]),
    ])
  )!,
  paperScale: 100,
  styleKey: null,
  key: 'scene-slope',
};

/** Nine steps, a flow page each six, every third a rising slope, numbers placed by `rule`. */
function flowDiagram(rule: DiagramStepNumberPlace): DiagramDocument {
  const steps = Array.from({ length: 9 }, (_, index) => ({
    ...cpStep(`s${index}`, undefined, index % 3 === 1 ? SLOPE : undefined),
    text: 'Fold the corner up.',
  }));
  return setPageSetup(
    insertSteps(createDiagram({ title: 'Crane', newId: () => 'diagram-1' }), steps, 0),
    { layout: 'flow', stepsPerPage: 6, stepNumbers: rule }
  );
}

/** Numbers standing apart, placed by `rule`: a choice of the Step numbers dropdown's. */
const apartBy = (rule: DiagramStepNumberPlace) => ({
  stepNumberDisplay: 'apart' as const,
  stepNumbers: rule,
});

/** The diagram as the store holds it once the Pages view has laid it out: its flow pages' packing adopted. */
const adopted = (document: DiagramDocument) =>
  adoptPageArrangements(document, layoutDiagram(document, setter).packed ?? {});

const cellsOf = (document: DiagramDocument) =>
  layoutDiagram(document, setter).pages.flatMap((page) => page.cells);

/** What a cell's page draws of its step's picture, its ink in page mm. */
function inkOf(document: DiagramDocument, cell: LayoutCell) {
  const step = stepsOf(document).find((each) => each.id === cell.stepId)!;
  const picture = cellPicture(step, document.assets, document.style, cell, 'test-', {
    hanStyle: document.hanStyle,
    runs: (text, face) => [{ face, text }],
  });
  return picture ? pictureInk(picture.markup) : null;
}

/** A number's figures as set: its width and how far they reach over and under its baseline. */
function setNumber(number: number) {
  const line = setter.line(String(number), STEP_NUMBER_SIZE_MM, 700);
  return { width: line.widthMm, ...setter.ink(line, STEP_NUMBER_SIZE_MM) };
}

describe('step numbers by the drawing, on the pages', () => {
  it('stand the gap over the ink their page draws, left on its leftmost ink in its top half', () => {
    const document = adopted(flowDiagram('ink'));
    const cells = cellsOf(document);
    expect(cells).toHaveLength(9);
    for (const cell of cells) {
      const ink = inkOf(document, cell)!;
      const bounds = ink.bounds!;
      const number = setNumber(cell.number);
      // To a hundredth of a mm: the page writes its drawing's lengths rounded, wherever on the page it stands.
      const left = inkLeftBetween(ink, bounds.minY, (bounds.minY + bounds.maxY) / 2)!;
      expect(Math.abs(cell.numberAt!.x - left), cell.stepId).toBeLessThan(0.01);
      const under = inkTopBetween(ink, cell.numberAt!.x - G, cell.numberAt!.x + number.width + G)!;
      expect(Math.abs(under - (cell.numberAt!.y + number.below) - G), cell.stepId).toBeLessThan(
        0.01
      );
    }
    // A slope's number drops into the room its paper leaves at the left; a square's stands over the square.
    const square = cells.find((cell) => cell.stepId === 's0')!;
    const slope = cells.find((cell) => cell.stepId === 's1')!;
    expect(square.numberAt!.y).toBeLessThan(square.drawMm.y);
    expect(slope.numberAt!.y).toBeGreaterThan(slope.drawMm.y);
  });

  it('are packed into their boxes, each box keeping the room over its picture it packed, since pack-8', () => {
    const document = adopted(flowDiagram('ink'));
    for (const arrangement of Object.values(document.pageArrangements!)) {
      expect(arrangement.packer).toBe(PACKER_VERSION);
      expect(Number(PACKER_VERSION.replace('pack-', ''))).toBeGreaterThanOrEqual(8);
      for (const step of Object.values(arrangement.steps)) {
        expect(step.numberRoom).toBeGreaterThanOrEqual(0);
      }
    }
    for (const cell of cellsOf(document)) {
      const number = setNumber(cell.number);
      const box = cell.cellMm;
      expect(cell.numberAt!.y - number.above, cell.stepId).toBeGreaterThanOrEqual(
        box.y - ARRANGED_SLACK_MM
      );
      expect(cell.numberAt!.x, cell.stepId).toBeGreaterThanOrEqual(box.x - ARRANGED_SLACK_MM);
      expect(cell.numberAt!.x + number.width, cell.stepId).toBeLessThanOrEqual(
        box.x + box.w + ARRANGED_SLACK_MM
      );
      // The picture stands where the room its box kept puts it.
      const room =
        document.pageArrangements![
          Object.keys(document.pageArrangements!).find(
            (first) => document.pageArrangements![first]!.steps[cell.stepId]
          )!
        ]!.steps[cell.stepId]!.numberRoom!;
      expect(cell.drawMm.y - box.y, cell.stepId).toBeCloseTo(room, 1);
    }
  });

  it('leave a diagram with its numbers at the corner packed and drawn as before: no room kept, each at its box’s corner', () => {
    const document = adopted(flowDiagram('box'));
    for (const arrangement of Object.values(document.pageArrangements!)) {
      for (const step of Object.values(arrangement.steps)) expect(step.numberRoom).toBeUndefined();
    }
    for (const cell of cellsOf(document)) {
      expect(cell.numberAt!.x).toBe(cell.cellMm.x);
      expect(cell.drawMm.y - cell.cellMm.y).toBeCloseTo(5, 9);
    }
  });

  it('leave a grid page as it always was: every number at its cell’s corner, under either rule', () => {
    for (const { name, document } of pageLayoutFixtures().filter(
      (fixture) => fixture.document.page.layout === 'grid'
    )) {
      const corner = layoutDiagram(setPageSetup(document, { stepNumbers: 'box' }), setter);
      const byInk = layoutDiagram(setPageSetup(document, { stepNumbers: 'ink' }), setter);
      expect(byInk.pages, name).toEqual(corner.pages);
    }
  });

  it('go with a picture a hand moved, and a number moved by hand keeps its own offset from there', () => {
    const document = adopted(flowDiagram('ink'));
    const home = cellsOf(document).find((cell) => cell.stepId === 's1')!;
    const moved = setStepPlace(document, 's1', { picture: [6, -3] });
    const cell = cellsOf(moved).find((each) => each.stepId === 's1')!;
    expect(cell.numberAt!.x).toBeCloseTo(home.numberAt!.x + 6, 6);
    expect(cell.numberAt!.y).toBeCloseTo(home.numberAt!.y - 3, 6);
    expect(cell.homeParts!.number!.x).toBeCloseTo(home.homeParts!.number!.x + 6, 6);
    const both = setStepPlace(moved, 's1', { number: [2, 1] });
    const placed = cellsOf(both).find((each) => each.stepId === 's1')!;
    expect(placed.numberAt!.x).toBeCloseTo(home.numberAt!.x + 8, 6);
    expect(placed.numberAt!.y).toBeCloseTo(home.numberAt!.y - 2, 6);
  });
});

describe('switching where a diagram’s numbers go', () => {
  it.each([
    ['box', 'ink'],
    ['ink', 'box'],
  ] as const)(
    'from %s to %s keeps every page, each number moved by hand where it was, the others at the new spot',
    (from, to) => {
      const held = adopted(flowDiagram(from));
      // s1's number moved by hand, its picture too; s4's number alone.
      let document = setStepPlace(held, 's1', { number: [3, -2], picture: [4, 1] });
      document = setStepPlace(document, 's4', { number: [-1.5, 2.5] });
      const before = new Map(cellsOf(document).map((cell) => [cell.stepId, cell]));
      const offsets = keptNumberOffsets(document, apartBy(to), setter);
      expect([...offsets.keys()].sort()).toEqual(['s1', 's4']);
      const switched = setStepNumberRule(document, apartBy(to), offsets);
      expect(switched.page.stepNumbers).toBe(to);
      // Every page keeps its layout.
      expect(switched.pageArrangements).toBe(document.pageArrangements);
      const after = layoutDiagram(switched, setter);
      expect(after.packed).toBeUndefined();
      for (const cell of after.pages.flatMap((page) => page.cells)) {
        const was = before.get(cell.stepId)!;
        expect(cell.cellMm, cell.stepId).toEqual(was.cellMm);
        if (cell.stepId === 's1' || cell.stepId === 's4') {
          // To the tenth of a mm an offset is kept to.
          expect(Math.abs(cell.numberAt!.x - was.numberAt!.x), cell.stepId).toBeLessThanOrEqual(
            0.05
          );
          expect(Math.abs(cell.numberAt!.y - was.numberAt!.y), cell.stepId).toBeLessThanOrEqual(
            0.05
          );
        }
      }
      // A number never moved takes the new rule's spot: at the corner, or by the drawing.
      const s0 = after.pages.flatMap((page) => page.cells).find((cell) => cell.stepId === 's0')!;
      if (to === 'box') expect(s0.numberAt!.x).toBe(s0.cellMm.x);
      else expect(s0.numberAt!.x).not.toBe(s0.cellMm.x);
    }
  );

  it('keeps every page, and each number a hand moved, through numbers before their captions or hidden and back', () => {
    let held = adopted(flowDiagram('ink'));
    held = setStepPlace(held, 's1', { number: [3, -2] });
    const before = new Map(cellsOf(held).map((cell) => [cell.stepId, cell.numberAt]));
    for (const display of ['caption', 'hidden'] as const) {
      // Shown otherwise, the rule stays and no offset changes: nothing to lay out.
      expect(keptNumberOffsets(held, { stepNumberDisplay: display }, setter).size).toBe(0);
      const shown = setStepNumberRule(held, { stepNumberDisplay: display }, new Map());
      expect(shown.page).toMatchObject({ stepNumberDisplay: display, stepNumbers: 'ink' });
      expect(shown.pageArrangements).toBe(held.pageArrangements);
      expect(shown.steps).toBe(held.steps);
      expect(cellsOf(shown).every((cell) => cell.numberAt === null)).toBe(true);
      // Back to the rule they kept: each number where it was.
      const back = setStepNumberRule(
        shown,
        apartBy('ink'),
        keptNumberOffsets(shown, apartBy('ink'), setter)
      );
      expect(back.page).toEqual(held.page);
      for (const cell of cellsOf(back))
        expect(cell.numberAt, cell.stepId).toEqual(before.get(cell.stepId));
      // To the other rule: the offsets a switch from numbers apart gives.
      expect(keptNumberOffsets(shown, apartBy('box'), setter)).toEqual(
        keptNumberOffsets(held, apartBy('box'), setter)
      );
    }
  });

  it('changes nothing for a diagram already placing its numbers so, and needs no layout with no number moved', () => {
    const document = adopted(flowDiagram('ink'));
    expect(setStepNumberRule(document, apartBy('ink'), new Map())).toBe(document);
    expect(keptNumberOffsets(document, apartBy('box'), setter).size).toBe(0);
  });
});
