import { describe, expect, it } from 'vitest';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import {
  cpDocument,
  LEFT_LINE_IDS,
  TWO_SQUARES,
  twoSquaresIndex,
  type FixtureLine,
} from '../capture/capture.fixtures';
import {
  chooseStepCreases,
  creasesFingerprint,
  drawnLinesFingerprint,
} from '../capture/captureCreases';
import type { DiagramLinkContext } from '../capture/linkStatus';
import type { DiagramCpRender, DiagramCpSource, DiagramStep } from '../document/diagramDocument';
import { foldStepStep, stepsIn } from '../document/diagramSteps.fixtures';
import {
  BOOK,
  BOOK_CREASE,
  FLAT,
  foldedStep,
  patternStep,
  type Drawn,
} from '../foldLines/foldLines.fixtures';
import { capturedDiagram } from './patternSteps.fixtures';
import { linksToEdit, patternStepsOf, stepPapers } from './stepPapers';

const NOT_OPEN: DiagramLinkContext['cp'] = { document: null, sheets: null, heldSpots: [] };
const edit = (document = cpDocument()): DiagramLinkContext['cp'] => ({
  document,
  sheets: twoSquaresIndex(),
  heldSpots: [],
});

/** `step` linked to the left of the two squares in Edit, which is as big as its sheet. */
function linked(step: DiagramStep, render: DiagramCpRender = FLAT): DiagramStep {
  const [left] = sheetRegions(twoSquaresIndex());
  const scope = { kind: 'segment', region: regionReferenceFor(left!) } as const;
  const choice = chooseStepCreases(cpDocument(), scope, twoSquaresIndex());
  if (choice.status !== 'found') throw new Error('no sheet');
  const { pattern: _own, ...source } = step.source as DiagramCpSource;
  const drawnFingerprint = drawnLinesFingerprint(choice.creases, render);
  return {
    ...step,
    source: {
      ...source,
      scope,
      render,
      fingerprint: creasesFingerprint(choice.creases, render),
      ...(drawnFingerprint ? { drawnFingerprint } : {}),
    },
  };
}

/** `step`, its pattern changed since its picture was made. */
const changedSince = (step: DiagramStep): DiagramStep => ({
  ...step,
  source: { ...(step.source as DiagramCpSource), fingerprint: 'fp-before' },
});

describe('the papers of a diagram', () => {
  it('are of its steps that show them, each by how its picture stands against its pattern', () => {
    const kept = capturedDiagram(
      [
        foldedStep('current', 'book', BOOK),
        foldedStep('changed since', 'book', BOOK),
        foldedStep('no such pattern', 'nowhere', BOOK),
        linked(foldedStep('linked', 'book', BOOK)),
        linked(foldedStep('linked long ago', 'book', BOOK, { stored: false })),
        foldedStep('no faces', 'book', BOOK, { stored: false }),
        foldStepStep('of Fold'),
        patternStep('sheet', 'book'),
      ],
      { book: [BOOK_CREASE] }
    );
    const steps = stepsIn(kept).map((step) =>
      step.id === 'changed since' ? changedSince(step) : step
    );
    const document = { ...kept, steps };
    const told = (cp: DiagramLinkContext['cp']) =>
      Object.fromEntries([...stepPapers(document, cp).status].map(([{ id }, at]) => [id, at]));
    const own = {
      current: 'current',
      'changed since': 'stale',
      'no such pattern': 'missing',
      sheet: 'current',
    };
    expect(told(NOT_OPEN)).toEqual({ ...own, linked: 'unknown', 'linked long ago': 'unknown' });
    // An older picture, made before a step kept the faces of its paper, does not show it.
    expect(told(edit())).toEqual({ ...own, linked: 'current', 'linked long ago': 'stale' });
    const turned = TWO_SQUARES.map((line, at): FixtureLine =>
      at === 7 ? [0, 0, 100, 100, 'Blue2'] : line
    );
    expect(told(edit(cpDocument(turned)))).toMatchObject({ ...own, linked: 'stale' });

    expect(patternStepsOf(document)).toHaveLength(6);
    const linksAnyOf = (...ids: string[]) =>
      linksToEdit({ ...document, steps: steps.filter(({ id }) => ids.includes(id)) });
    expect(linksAnyOf('current', 'sheet', 'linked')).toBe(true);
    expect(linksAnyOf('current', 'sheet', 'linked long ago')).toBe(true);
    expect(linksAnyOf('current', 'sheet', 'of Fold')).toBe(false);
  });

  it('are read from the pattern the diagram keeps', () => {
    const steps = [patternStep('sheet', 'book'), foldedStep('book', 'book', BOOK)];
    const document = capturedDiagram(steps, { book: [BOOK_CREASE] });
    const { paperOf } = stepPapers(document, NOT_OPEN);
    const [sheet, book] = stepsIn(document).map((step) => paperOf(step)!.drawn);
    expect([sheet!.open, book!.open]).toEqual([true, false]);
    expect(book!.lines).toEqual(sheet!.lines);
    expect(book!.lines).toHaveLength(4 * 5);
    expect(book!.faces).toHaveLength(5 * 2);
  });

  it('are read from the sheet alone, whatever else is drawn with a pattern', () => {
    const steps = [foldedStep('book', 'book', BOOK), foldedStep('with a key', 'key', BOOK)];
    // Two lines of a key beside it, and one that ends on its edge.
    const beside: Drawn[] = [
      ['valley', [0.6, 0], [0.8, 0]],
      ['mountain', [0.6, 0.1], [0.8, 0.1]],
      ['aux', [0.5, 0.2], [0.8, 0.2]],
    ];
    const document = capturedDiagram(steps, {
      book: [BOOK_CREASE],
      key: [beside[0]!, BOOK_CREASE, ...beside.slice(1)],
    });
    const { paperOf } = stepPapers(document, NOT_OPEN);
    const [book, withKey] = stepsIn(document).map((step) => paperOf(step)!.drawn);
    expect(withKey!.lines).toEqual(book!.lines);
    expect(withKey!.kinds).toEqual(book!.kinds);
  });

  it('are read from the sheet of Edit a step is linked to, and from nothing beside it', () => {
    const step = linked(foldedStep('linked', 'any', BOOK));
    const document = capturedDiagram([step], {});
    const { drawn } = stepPapers(document, edit()).paperOf(step)!;
    expect(drawn.kinds).toHaveLength(LEFT_LINE_IDS.length);
    // Its diagonal, from corner to corner of the sheet, wherever that is on the canvas.
    const at = LEFT_LINE_IDS.indexOf(8);
    expect([...drawn.lines.subarray(4 * at, 4 * at + 4)]).toEqual([-50, -50, 50, 50]);
    expect(drawn.kinds[at]).toBe(1);
    expect(stepPapers(document, NOT_OPEN).paperOf(step)).toBeNull();
  });

  it('are not read of a step whose picture is of something else', () => {
    const steps = [foldedStep('book', 'book', BOOK), patternStep('all of it', 'book')];
    const document = capturedDiagram(steps, { book: [BOOK_CREASE] });
    const { status, paperOf } = stepPapers(document, NOT_OPEN);
    // The pattern of a model folded already is shown, not the sheet: known, and no paper.
    const [book, all] = stepsIn(document) as [DiagramStep, DiagramStep];
    expect(status.get(all)).toBe('current');
    expect(paperOf(all)).toBeNull();
    expect(paperOf(changedSince(book))).toBeNull();
    expect(paperOf(foldStepStep('of Fold'))).toBeNull();
    expect(paperOf(foldedStep('no faces', 'book', BOOK, { stored: false }))).toBeNull();
  });
});
