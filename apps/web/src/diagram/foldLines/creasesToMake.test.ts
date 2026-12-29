import { describe, expect, it } from 'vitest';
import { createAnnotation, type PicturePoint } from '../annotate/annotationModel';
import {
  createTurn,
  type DiagramAnnotationKind,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { foldStepStep } from '../document/diagramSteps.fixtures';
import { stepAfter, stepBefore } from '../document/neighbourSteps';
import { creasesToMake, type CreaseLine } from './creasesToMake';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  DOOR_CREASES,
  foldedStep,
  mirrored,
  patternStep,
  type Drawn,
  type FoldedFace,
  type Pt,
} from './foldLines.fixtures';
import { stepPatternOf, type SheetCrease } from './stepPattern';

const CREASES = {
  middle: ['aux', [0, -0.5], [0, 0.5]],
  across: ['aux', [-0.5, 0.2], [0.5, 0.2]],
  /** `across` as the book has it: a part on its lower layer, and one on the layer over it. */
  lower: ['aux', [-0.5, 0.2], [0, 0.2]],
  upper: ['aux', [0, 0.2], [0.5, 0.2]],
  /** Off to one side, the same way as `middle`. */
  beside: ['aux', [0.25, -0.5], [0.25, 0.5]],
  diagonal: ['aux', [-0.5, -0.5], [0.5, 0.5]],
  /** Through `middle`, one across it and one at a slant, neither ever farther from it than a hand slips. */
  tick: ['aux', [-0.002, 0], [0.002, 0]],
  slant: ['aux', [-0.005, -0.05], [0.005, 0.05]],
  /** The way `diagonal` runs, a long way off it, and shorter than a hand slips. */
  scrap: ['aux', [0.3, -0.2], [0.303, -0.197]],
  /** `lower` as a corner of the sheet folded in quarters has it. */
  corner: ['aux', [-0.5, -0.2], [0, -0.2]],
} as const satisfies Record<string, Drawn>;
type Crease = keyof typeof CREASES;

/** The way `across` is folded on the book: a valley on its lower layer, a mountain on the other. */
const OVER: Drawn[] = [
  ['valley', [-0.5, 0.2], [0, 0.2]],
  ['mountain', [0, 0.2], [0.5, 0.2]],
];
/** A line down the middle to `y`, or `off` it. */
const down = (letter: 'aux' | 'valley', y = 0.5, off = 0): Drawn => [letter, [off, -0.5], [off, y]];

const PATTERNS = {
  blank: [],
  middle: [CREASES.middle],
  across: [CREASES.across],
  both: [CREASES.middle, CREASES.across],
  pair: [CREASES.middle, CREASES.beside],
  crossed: [CREASES.middle, CREASES.tick, CREASES.slant],
  scraps: [CREASES.diagonal, CREASES.scrap],
  book: [BOOK_CREASE],
  /** The book folded the other way. */
  turned: [['mountain', [0, -0.5], [0, 0.5]]],
  creasedBook: [BOOK_CREASE, CREASES.lower, CREASES.upper],
  /** With a crease on one of its layers only, and with that folded. */
  lowerBook: [BOOK_CREASE, CREASES.lower],
  lowerFolded: [BOOK_CREASE, OVER[0]!],
  foldedBook: [BOOK_CREASE, ...OVER],
  quarter: [
    BOOK_CREASE,
    ['valley', [-0.5, 0], [0, 0]],
    ['mountain', [0, 0], [0.5, 0]],
    CREASES.corner,
  ],
  /** `middle` a hair off, as another file has it; and `book`. */
  hair: [down('aux', 0.5, 6e-4)],
  hairBook: [down('valley', 0.5, 6e-4)],
  /** Some of `middle`, and most of it. */
  some: [down('aux', -0.2)],
  most: [down('aux', 0.2)],
  /** The book's fold among others. */
  doors: [BOOK_CREASE, ...DOOR_CREASES],
  /** Another design. */
  other: [-0.4, -0.2, 0.2, 0.4].map((at): Drawn => ['valley', [-0.5, at], [0.5, at]]),
} as const satisfies Record<string, readonly Drawn[]>;
type Pattern = keyof typeof PATTERNS;

const stepOf = ({ steps }: DiagramDocument, id: string) =>
  steps.find((each) => each.id === id) as DiagramStep;
const between = (document: DiagramDocument, id: string) => ({
  before: stepBefore(document, id),
  step: stepOf(document, id),
  after: stepAfter(document, id),
});

/** The names of the lines of a step that are so. */
function namesOf(document: DiagramDocument, id: string, is: (crease: SheetCrease) => boolean) {
  const { creases } = stepPatternOf(stepOf(document, id).source, document.assets)!;
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  return creases.filter(is).map(({ from, to }) => {
    const named = Object.entries(CREASES).find(
      ([, [, a, b]]) =>
        near(from.x, a[0]) && near(from.y, a[1]) && near(to.x, b[0]) && near(to.y, b[1])
    );
    return named![0] as Crease;
  });
}

/** The creases a step of `steps` is to make, or those by a line `of` one kind; null where it says nothing of any. */
function toMake(steps: readonly DiagramEntry[], id = 'step', of?: CreaseLine): Crease[] | null {
  const document = diagramOf(steps, PATTERNS);
  const lineOf = creasesToMake(between(document, id), document.assets);
  const isToMake = (crease: SheetCrease) => {
    const line = crease.role === 'flat' ? lineOf!(crease) : null;
    return of === undefined ? line !== null : line === of;
  };
  return lineOf && namesOf(document, id, isToMake);
}

/** A mark in a picture's units, whose longer side is one: of a whole sheet, its shares from its corner. */
const mark = (
  from: PicturePoint,
  to: PicturePoint,
  patch: Partial<KnownDiagramAnnotation> = {},
  kind: DiagramAnnotationKind = 'valley-line'
): KnownDiagramAnnotation => ({
  ...createAnnotation(kind, from, to, { width: 1, height: 1 }, () => `${kind} ${from} ${to}`),
  ...patch,
});
const MIDDLE = mark([0.5, 0], [0.5, 1]);
const ACROSS = mark([0, 0.7], [1, 0.7]);
/** Along `across` on the book. */
const BOTH_LAYERS = mark([0, 0.7], [0.5, 0.7]);

const marked = (step: DiagramStep, ...annotations: KnownDiagramAnnotation[]): DiagramStep => ({
  ...step,
  annotations,
});
const sheet = (id: string, pattern: Pattern, ...marks: KnownDiagramAnnotation[]) =>
  marked(patternStep(id, pattern), ...marks);
const book = (
  id: string,
  pattern: Pattern,
  marks: KnownDiagramAnnotation[] = [],
  faces: readonly FoldedFace[] = BOOK
) => marked(foldedStep(id, pattern, faces), ...marks);

/** A step that nobody can tell the paper of by its picture. */
function in3d({ source, ...step }: DiagramStep): DiagramStep {
  const camera = {} as Extract<DiagramCpRender, { mode: 'folded-3d' }>['camera'];
  const render: DiagramCpRender = { mode: 'folded-3d', camera, side: 'front' };
  return { ...step, source: { ...(source as DiagramCpSource), render } };
}

describe('the creases a step is to make', () => {
  it('are the new ones along its author’s mountain and valley lines', () => {
    const last = sheet('last', 'blank');
    expect(toMake([last, sheet('step', 'middle', MIDDLE)])).toEqual(['middle']);
    const mountain = mark([0.5, 0], [0.5, 1], {}, 'mountain-line');
    expect(toMake([last, sheet('step', 'middle', mountain)])).toEqual(['middle']);
    // The first step's are its own too: nothing comes before it.
    expect(toMake([sheet('step', 'middle', MIDDLE)])).toEqual(['middle']);
    // Drawn by hand, a hair off it.
    const byHand = mark([0.503, 0.01], [0.498, 0.98]);
    expect(toMake([last, sheet('step', 'middle', byHand)])).toEqual(['middle']);
  });

  it('are told one by one', () => {
    const last = sheet('last', 'blank');
    expect(toMake([last, sheet('step', 'pair', MIDDLE)])).toEqual(['middle']);
    expect(toMake([last, sheet('step', 'both', MIDDLE)])).toEqual(['middle']);
    expect(toMake([last, sheet('step', 'both', MIDDLE, ACROSS)])).toEqual(['middle', 'across']);
    // Those that cross a line are not along it, however short they are, nor one far off it.
    expect(toMake([last, sheet('step', 'crossed', MIDDLE)])).toEqual(['middle']);
    const diagonal = mark([0, 0], [1, 1]);
    expect(toMake([last, sheet('step', 'scraps', diagonal)])).toEqual(['diagonal']);
  });

  it('are folded as their line says, and toward the viewer where two say otherwise', () => {
    const last = sheet('last', 'blank');
    const mountain = mark([0.5, 0], [0.5, 1], {}, 'mountain-line');
    const ways = (...marks: KnownDiagramAnnotation[]) =>
      (['valley', 'mountain'] as const).map((of) =>
        toMake([last, sheet('step', 'both', ...marks)], 'step', of)
      );
    expect(ways(MIDDLE)).toEqual([['middle'], []]);
    expect(ways(mountain)).toEqual([[], ['middle']]);
    expect(ways(mountain, ACROSS)).toEqual([['across'], ['middle']]);
    // Half of it is drawn as each.
    const half = mark([0.5, 0.5], [0.5, 1], {}, 'mountain-line');
    expect(ways(mark([0.5, 0], [0.5, 0.5]), half)).toEqual([['middle'], []]);
  });

  it('are not told by any other line', () => {
    const last = sheet('last', 'blank');
    const says = (patch: Partial<KnownDiagramAnnotation>, kind?: DiagramAnnotationKind) =>
      toMake([last, sheet('step', 'middle', mark([0.5, 0], [0.5, 1], patch, kind))]);
    expect(toMake([last, sheet('step', 'middle')])).toBeNull();
    expect(says({}, 'solid-line')).toBeNull();
    expect(says({ hidden: true })).toBeNull();
    // One the app drew, by the patterns; its author's once they change it.
    expect(says({ imported: 'untouched' })).toBeNull();
    expect(says({ imported: 'edited' })).toEqual(['middle']);
  });

  it('are not those the paper had before', () => {
    const step = sheet('step', 'middle', MIDDLE);
    expect(toMake([sheet('last', 'middle'), step])).toEqual([]);
    // Folded there, or drawn a hair off, or most of it.
    expect(toMake([book('last', 'book'), step])).toEqual([]);
    expect(toMake([sheet('last', 'hair'), step])).toEqual([]);
    expect(toMake([sheet('last', 'most'), step])).toEqual([]);
    expect(toMake([sheet('last', 'some'), step])).toEqual(['middle']);
  });

  it('are not those the step before tells to make', () => {
    const step = sheet('step', 'middle', MIDDLE);
    expect(toMake([sheet('last', 'blank', MIDDLE), step])).toEqual([]);
    // The first of two makes one of them, the second the other.
    const second = sheet('step', 'both', MIDDLE, ACROSS);
    expect(toMake([sheet('last', 'blank', MIDDLE), second])).toEqual(['across']);
    // With a turn between the two.
    const turn = createTurn({ kind: 'turn-over', axis: 'vertical' }, () => 'turn');
    expect(toMake([sheet('last', 'blank', MIDDLE), turn, step])).toEqual([]);
  });

  it('are those on another layer, where the step before has the crease its line makes', () => {
    const behind = book('step', 'creasedBook', [BOTH_LAYERS]);
    expect(toMake([book('last', 'lowerBook', [BOTH_LAYERS]), behind])).toEqual(['upper']);
    // Without that it creases both, as it does the one behind where it runs along an edge.
    expect(toMake([book('last', 'book', [BOTH_LAYERS]), behind])).toEqual([]);
    expect(toMake([book('last', 'lowerFolded', [BOTH_LAYERS]), behind])).toEqual([]);
  });

  it('are all along its lines where the paper before is not known', () => {
    const step = sheet('step', 'middle', MIDDLE);
    expect(toMake([foldStepStep('card'), step])).toEqual(['middle']);
    const locked: DiagramStep = { ...sheet('last', 'middle'), unknown: { later: true } };
    expect(toMake([locked, step])).toEqual(['middle']);
    // Another design's says nothing of this paper, whatever is drawn on it.
    expect(toMake([sheet('last', 'other', MIDDLE), step])).toEqual(['middle']);
  });

  it('are on every layer a line lies over', () => {
    const step = book('step', 'creasedBook', [BOTH_LAYERS]);
    expect(toMake([book('last', 'book'), step])).toEqual(['lower', 'upper']);
  });

  it('are found under a layer that is spread, where the line is drawn on it', () => {
    const [under, top] = BOOK;
    const spread: FoldedFace[] = [under!, { ...top!, spread: [0.1, 0.05] }];
    // The picture runs from -0.5 to 0.1 across, and from -0.5 to 0.55 down.
    const at = (x: number, y: number): PicturePoint => [(x + 0.5) / 1.05, (y + 0.5) / 1.05];
    const step = (y: number) =>
      book('step', 'creasedBook', [mark(at(-0.4, y), at(0.1, y))], spread);
    expect(toMake([book('last', 'book'), step(0.25)])).toEqual(['lower', 'upper']);
    // Where the crease would be, were nothing spread.
    expect(toMake([book('last', 'book'), step(0.2)])).toEqual([]);
  });

  it('are found on a sheet seen from behind', () => {
    const last = sheet('last', 'blank');
    const line = mark([0.25, 0], [0.25, 1]);
    const pattern = patternStep('step', 'pair', { render: { side: 'back', flipCreases: true } });
    expect(toMake([last, marked(pattern, line)])).toEqual(['beside']);
    const behind: FoldedFace[] = BOOK.map(({ paper }) => ({ paper, lay: mirrored, side: 'back' }));
    expect(toMake([last, book('step', 'pair', [line], behind)])).toEqual(['beside']);
  });

  it('are found where a part of the crease is hidden, but not where a line runs on over a bit of it', () => {
    const last = sheet('last', 'blank');
    const part = (to: number) => toMake([last, sheet('step', 'middle', mark([0.5, 0], [0.5, to]))]);
    expect(part(0.4)).toEqual(['middle']);
    expect(part(0.1)).toEqual([]);
  });

  it('are as near a line on the picture of a small model as on that of the sheet', () => {
    const flip = ([x, y]: Pt): Pt => [x, -y];
    const corner: Pt[] = [
      [-0.5, -0.5],
      [0, -0.5],
      [0, 0],
      [-0.5, 0],
    ];
    const quarters: FoldedFace[] = [
      { paper: corner },
      { paper: corner.map(mirrored), lay: mirrored, side: 'back' },
      { paper: corner.map(flip), lay: flip, side: 'back' },
      { paper: corner.map(flip).map(mirrored), lay: (at) => mirrored(flip(at)) },
    ];
    /** A line `off` the crease, as a share of the sheet. The picture is half as wide as that. */
    const off = (by: number) => {
      const y = (0.3 + by) / 0.5;
      return toMake([
        sheet('last', 'blank'),
        book('step', 'quarter', [mark([0, y], [1, y])], quarters),
      ]);
    };
    expect(off(0.003)).toEqual(['corner']);
    expect(off(0.005)).toEqual([]);
  });

  it('are cut off by an enlarged step’s frame, not ended', () => {
    const last = sheet('last', 'blank');
    /** A step that shows a tenth of the sheet each way round `centre`, its marks in that window's units. */
    const enlarged = (centre: Pt, line: KnownDiagramAnnotation): DiagramStep => ({
      ...sheet('step', 'pair', line),
      zoom: { frame: { centre, radius: 0.1 } } as DiagramStep['zoom'],
    });
    expect(toMake([last, enlarged([0.5, 0.5], MIDDLE)])).toEqual(['middle']);
    expect(toMake([last, enlarged([0.75, 0.3], MIDDLE)])).toEqual(['beside']);
    // One that ends well inside the frame says how far it goes.
    const short = mark([0.5, 0.2], [0.5, 0.8]);
    expect(toMake([last, enlarged([0.5, 0.5], short)])).toEqual([]);
    // It goes on where it ends a hair inside, and is as near a crease as it looks.
    const hairInside = mark([0.5, 0.01], [0.5, 0.99]);
    expect(toMake([last, enlarged([0.5, 0.5], hairInside)])).toEqual(['middle']);
    expect(toMake([last, enlarged([0.5, 0.5], mark([0.52, 0], [0.52, 1]))])).toEqual([]);
    // One far outside it is not drawn at all.
    expect(toMake([last, enlarged([0.75, 0.5], mark([2.3, 0], [2.3, 1]))])).toBeNull();
  });

  it('are not known where the picture does not show how the paper lies', () => {
    const last = sheet('last', 'blank', MIDDLE);
    const step = sheet('step', 'middle', MIDDLE);
    expect(toMake([last, in3d(step)])).toBeNull();
    // One before it that does not, tells nothing.
    expect(toMake([last, step])).toEqual([]);
    expect(toMake([in3d(last), step])).toEqual(['middle']);
  });
});

describe('a line along which the next step has folded', () => {
  const step = sheet('step', 'middle', MIDDLE);
  const folded = book('next', 'book');
  /** A step on the book that tells of a crease, and the next one folded there. */
  const over = book('step', 'creasedBook', [BOTH_LAYERS]);
  const foldedOver = book('next', 'foldedBook');

  it('shows the fold of a crease from the step before, if that only makes creases', () => {
    expect(toMake([sheet('last', 'blank'), step, folded])).toEqual([]);
    expect(toMake([sheet('last', 'blank'), step, book('next', 'hairBook')])).toEqual([]);
    expect(toMake([book('last', 'book'), over, foldedOver])).toEqual([]);
    // With one the app drew on it, which tells what the patterns do.
    const drawn = { ...MIDDLE, imported: 'untouched' as const };
    expect(toMake([sheet('last', 'blank', drawn), step, folded])).toEqual([]);
    // With another crease made there, whether or not its author drew that one.
    const both = sheet('step', 'both', MIDDLE);
    expect(toMake([sheet('last', 'blank'), both, folded])).toEqual([]);
    expect(toMake([sheet('last', 'blank', ACROSS), both, folded])).toEqual([]);
  });

  it('makes its own crease if the step before does something else', () => {
    // It folds the paper, or folds it the other way, or opens it again.
    expect(toMake([sheet('last', 'blank'), over, foldedOver])).toEqual(['lower', 'upper']);
    expect(toMake([book('last', 'turned'), over, foldedOver])).toEqual(['lower', 'upper']);
    const opened = sheet('step', 'both', ACROSS);
    expect(toMake([book('last', 'book'), opened, foldedOver])).toEqual(['across']);
    // What it does is not known, or there is none.
    expect(toMake([foldStepStep('card'), step, folded])).toEqual(['middle']);
    expect(toMake([step, folded])).toEqual(['middle']);
  });

  it('makes its own crease if the step before tells of others', () => {
    expect(toMake([sheet('last', 'blank', ACROSS), step, folded])).toEqual(['middle']);
    // Or tells of something, there being no telling of what.
    expect(toMake([in3d(sheet('last', 'blank', ACROSS)), step, folded])).toEqual(['middle']);
    expect(toMake([in3d(sheet('last', 'blank')), step, folded])).toEqual([]);
  });

  it('makes its own crease if the next step has not folded there after all', () => {
    const flat = book('next', 'creasedBook');
    expect(toMake([book('last', 'book'), over, flat])).toEqual(['lower', 'upper']);
    // It only draws the fold, on the open sheet.
    expect(toMake([sheet('last', 'blank'), step, sheet('next', 'book')])).toEqual(['middle']);
  });
});

it('is worked out again once a step’s marks change', () => {
  const [last, step] = [sheet('last', 'blank'), sheet('step', 'middle', MIDDLE)];
  expect(toMake([last, step])).toEqual(['middle']);
  expect(toMake([last, { ...step, annotations: [ACROSS] }])).toEqual([]);
  expect(toMake([{ ...last, annotations: [MIDDLE] }, step])).toEqual([]);
});
