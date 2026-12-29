import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import type { PicturePoint } from '../annotate/annotationModel';
import {
  stepsOf,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { readDiagram } from '../document/diagramFile';
import { fixedPicture, foldStepStep, referencesStep } from '../document/diagramSteps.fixtures';
import { stepAfter } from '../document/neighbourSteps';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  DOOR_CREASES,
  DOORS,
  FLAT,
  foldedStep,
  mirrored,
  patternStep,
  strip,
  withLines,
  type Drawn,
  type Pt,
} from './foldLines.fixtures';
import { foldLinesBetween, type FoldLines } from './foldLinesBetween';

/** A second fold of the book, across it: through both its layers. */
const ACROSS: Drawn[] = [
  ['valley', [-0.5, 0], [0, 0]],
  ['mountain', [0, 0], [0.5, 0]],
];
/** A crease all across the sheet. */
const ACROSS_SHEET: Drawn = ['aux', [-0.5, 0.2], [0.5, 0.2]];
const PATTERNS = {
  blank: [],
  creased: [['aux', [0, -0.5], [0, 0.5]]],
  book: [BOOK_CREASE],
  across: [BOOK_CREASE, ...ACROSS],
  /** The book with a corner of its lower layer folded. */
  under: [BOOK_CREASE, ['valley', [-0.5, -0.2], [-0.2, -0.5]]],
  /** The book turned the other way, and with a crease too. */
  turned: [['mountain', [0, -0.5], [0, 0.5]]],
  turnedCreased: [
    ['mountain', [0, -0.5], [0, 0.5]],
    ['aux', [0, 0.2], [0.5, 0.2]],
  ],
  /** The book, two creases across its lower layer and one across the one over it. */
  creases: [BOOK_CREASE, ['aux', [-0.5, 0.2], [0.5, 0.2]], ['aux', [-0.5, 0.3], [0, 0.3]]],
  /** The book with the one across its upper layer alone. */
  upper: [BOOK_CREASE, ['aux', [0, 0.2], [0.5, 0.2]]],
  /** The sheet's sides folded in to its middle, and then the whole in half. */
  doors: DOOR_CREASES,
  halved: [...DOOR_CREASES, BOOK_CREASE],
} as const satisfies Record<string, readonly Drawn[]>;
type Pattern = keyof typeof PATTERNS;

const { assets } = diagramOf([], PATTERNS);
const round = (value: number) => Math.round(value * 1000) / 1000 + 0;
const say = (answer: FoldLines) =>
  'none' in answer
    ? answer.none
    : answer.lines.map(({ kind, from, to }) => {
        const ends = [from, to]
          .map(([x, y]) => [round(x), round(y)])
          .sort((p, q) => p[0]! - q[0]! || p[1]! - q[1]!);
        return `${kind} ${ends[0]} to ${ends[1]}`;
      });

const book = (pattern: Pattern = 'book', patch: Partial<DiagramStep> = {}): DiagramStep => ({
  ...foldedStep(`book-${pattern}`, pattern, BOOK),
  ...patch,
});
/** A next step with `pattern`, folded; its picture is never read. */
const next = (pattern: Pattern): DiagramStep => foldedStep(`next-${pattern}`, pattern, BOOK);
const between = (step: DiagramStep, then: DiagramStep | null) =>
  say(foldLinesBetween(step, then, assets));

describe('the fold lines between two steps', () => {
  it('are the folds the next step makes, where they are seen', () => {
    expect(between(patternStep('sheet', 'blank'), next('book'))).toEqual([
      'valley-line 0.5,0 to 0.5,1',
    ]);
    // On a crease the sheet has already.
    expect(between(patternStep('sheet', 'creased'), next('book'))).toEqual([
      'valley-line 0.5,0 to 0.5,1',
    ]);
    // The layer over the other shows its back: a valley there is a mountain on the paper.
    expect(between(book(), next('across'))).toEqual(['valley-line 0,0.5 to 0.5,0.5']);
  });

  it('are the creases it adds, as valleys, when it folds nothing', () => {
    expect(between(patternStep('sheet', 'blank'), next('creased'))).toEqual([
      'valley-line 0.5,0 to 0.5,1',
    ]);
    // One of the three is on the layer that is seen.
    expect(between(book(), next('creases'))).toEqual(['valley-line 0,0.7 to 0.5,0.7']);
  });

  it('are on a crease the step has, where one it adds is hidden under it', () => {
    expect(between(book('upper'), next('creases'))).toEqual(['valley-line 0,0.7 to 0.5,0.7']);
    // A fold there is not one of the layer over it.
    expect(between(book('upper'), next('under'))).toBe('hidden');
  });

  it('go on past the paper it folds along flaps that turn with it, however it is shown', () => {
    // The half behind the doors ends short of them.
    const doors = foldedStep('doors', 'doors', [
      { paper: strip(-0.25, 0.25, -0.5, 0.2) },
      ...DOORS,
    ]);
    const whole = ['valley-line 0.25,0 to 0.25,1'];
    expect(between(doors, next('halved'))).toEqual(whole);
    const { source } = next('halved') as { source: DiagramCpSource };
    const camera = {} as Extract<DiagramCpRender, { mode: 'folded-3d' }>['camera'];
    const in3d: DiagramCpRender = { mode: 'folded-3d', camera, side: 'front' };
    expect(
      between(doors, { ...next('halved'), source: { ...source, render: in3d }, picture: null })
    ).toEqual(whole);
  });

  it('are none when all it folds is hidden, though a crease it adds shows', () => {
    const both = diagramOf([], {
      ...PATTERNS,
      both: [...PATTERNS.under, ['aux', [0, 0.2], [0.5, 0.2]]],
    }).assets;
    const then = foldedStep('then', 'both', BOOK);
    expect(say(foldLinesBetween(book(), then, both))).toBe('hidden');
  });

  it('are none when it only turns a fold over, or unfolds', () => {
    expect(between(book(), next('turned'))).toBe('no-new-fold');
    expect(between(book(), next('turnedCreased'))).toBe('no-new-fold');
    expect(between(book('across'), next('book'))).toBe('no-new-fold');
    expect(between(book(), next('book'))).toBe('no-new-fold');
  });

  it('leave a next step shown as its crease pattern to draw its own folds', () => {
    const sheet = patternStep('sheet', 'blank');
    expect(between(sheet, patternStep('then', 'book'))).toBe('next-shows-folds');
    // The creases it adds are drawn, folds or not.
    const then = patternStep('then', 'creases');
    expect(between(sheet, then)).toEqual([
      'valley-line 0,0.7 to 1,0.7',
      'valley-line 0,0.8 to 0.5,0.8',
    ]);
    expect(between(sheet, patternStep('then', 'blank'))).toBe('no-new-fold');
    // One its import has not folded yet shows its pattern for want of a picture.
    expect(between(sheet, { ...patternStep('then', 'book'), importStatus: 'pending' })).toEqual([
      'valley-line 0.5,0 to 0.5,1',
    ]);
  });

  it('leave a crease that the next step tells to make itself to that step', () => {
    const [middle] = PATTERNS.creased;
    const sheet = patternStep('sheet', 'blank');
    const { assets } = diagramOf([], {
      ...PATTERNS,
      two: [middle, ACROSS_SHEET],
      upperAndUnder: [...PATTERNS.upper, ['aux', [-0.5, 0.3], [0, 0.3]]],
    });
    const from = (step: DiagramStep, then: DiagramStep, beyond: DiagramStep | null = null) =>
      say(foldLinesBetween(step, then, assets, beyond));
    const told = withLines(patternStep('then', 'creased'), middle);
    expect(from(sheet, told)).toBe('next-shows-folds');
    // One by one: the other of two is drawn, as is one that is not there to be told of.
    expect(from(sheet, withLines(patternStep('then', 'two'), middle))).toEqual([
      'valley-line 0,0.7 to 1,0.7',
    ]);
    expect(from(sheet, withLines(patternStep('then', 'creased'), ACROSS_SHEET))).toEqual([
      'valley-line 0.5,0 to 0.5,1',
    ]);
    // On a layer of a fold, as it is seen there.
    const over = withLines(next('upper'), ['aux', [-0.5, 0.2], [0, 0.2]]);
    expect(from(book(), next('upper'))).toEqual(['valley-line 0,0.7 to 0.5,0.7']);
    expect(from(book(), over)).toBe('next-shows-folds');
    // And with another crease on the layer under it, where this picture does not show that.
    const both = withLines(foldedStep('then', 'upperAndUnder', BOOK), [
      'aux',
      [-0.5, 0.2],
      [0, 0.2],
    ]);
    expect(from(book(), both)).toBe('hidden');
    // With a line along it on both, it is the first's.
    expect(from(withLines(sheet, middle), told)).toEqual(['valley-line 0.5,0 to 0.5,1']);
    // The one after that has it folded: that is what its line shows, on a crease made before it.
    expect(from(sheet, told, book())).toEqual(['valley-line 0.5,0 to 0.5,1']);
    expect(from(sheet, told, patternStep('beyond', 'creased'))).toBe('next-shows-folds');
  });

  it('say why the step can have none', () => {
    const then = next('across');
    const shown = (render: DiagramCpRender): DiagramStep =>
      book('book', { source: { ...(book().source as DiagramCpSource), render } });
    const camera = {} as Extract<DiagramCpRender, { mode: 'folded-3d' }>['camera'];
    expect(between(shown({ mode: 'folded-3d', camera, side: 'front' }), then)).toBe('not-flat');
    const view = {} as Extract<DiagramCpRender, { mode: 'simulated' }>['view'];
    expect(between(shown({ mode: 'simulated', foldPercent: 50, view }), then)).toBe('not-flat');
    expect(
      between(
        shown({
          ...FLAT,
          spread: { kind: 'connected', version: 1, amount: 0.1, reveal: [1, 0] },
          presentation: { kind: 'perspective' } as never,
        }),
        then
      )
    ).toBe('not-flat');
    expect(between(book('book', { picture: fixedPicture() }), then)).toBe('no-paper');
    expect(between(foldedStep('old', 'book', BOOK, { stored: false }), then)).toBe('needs-refresh');
    expect(between(patternStep('pattern', 'book'), then)).toBe('shows-folds');
    expect(between(book(), null)).toBe('no-next');
  });

  it('say why the next step gives none', () => {
    expect(between(book(), referencesStep('card'))).toBe('nothing-to-compare');
    expect(between(book(), foldStepStep('card'))).toBe('nothing-to-compare');
    expect(between(book(), { ...next('across'), unknown: { any: 1 } } as DiagramStep)).toBe(
      'nothing-to-compare'
    );
    const other = diagramOf([], {
      rows: [-0.3, -0.1, 0.1, 0.3].map((y): Drawn => ['valley', [-0.5, y], [0.5, y]]),
      column: [BOOK_CREASE],
    }).assets;
    const rows = foldedStep('rows', 'rows', [{ paper: BOOK[0]!.paper }]);
    expect(say(foldLinesBetween(rows, foldedStep('column', 'column', BOOK), other))).toBe(
      'another-design'
    );
  });

  it('are none when they are more than a step holds', () => {
    const many = Array.from({ length: 600 }, (_, k): Drawn => {
      const y = -0.49 + (0.98 * k) / 600;
      return [k % 2 ? 'valley' : 'mountain', [-0.5, y], [0.5, y]];
    });
    const crowded = diagramOf([], { blank: [], many }).assets;
    const step = patternStep('sheet', 'blank');
    expect(say(foldLinesBetween(step, foldedStep('many', 'many', BOOK), crowded))).toBe('too-many');
  });

  it('are cut at an enlarged step’s frame, in its window’s units, and dropped outside it', () => {
    const frame = (centre: Pt): DiagramStep => ({
      ...patternStep('sheet', 'blank'),
      zoom: { frame: { centre, radius: 0.25 } } as DiagramStep['zoom'],
    });
    const answer = foldLinesBetween(frame([0.5, 0.5]), next('book'), assets);
    const [line] = 'lines' in answer ? answer.lines : [];
    // Through the middle of a window the frame fills, running past its rim as any line there does.
    const ends = [line!.from, line!.to].sort((p, q) => p[1] - q[1]);
    expect(ends[0]![0]).toBeCloseTo(0.5, 6);
    expect(ends[0]![1]).toBeCloseTo(-0.04, 6);
    expect(ends[1]![1]).toBeCloseTo(1.04, 6);
    expect(between(frame([0.2, 0.5]), next('book'))).toBe('hidden');
  });

  it('leave out one too short to read on the strip of a layer that spreading opens', () => {
    const [under, over] = BOOK;
    const spread = (by: Pt) => foldedStep('spread', 'book', [under!, { ...over!, spread: by }]);
    // The fold goes through both layers: a tick on the 3% the lower one shows, a line on 30%.
    expect(between(spread([0.03, 0.02]), next('across'))).toHaveLength(1);
    expect(between(spread([0.3, 0.02]), next('across'))).toHaveLength(2);
    // Made on the lower layer alone, it is hidden, as it is with no spread.
    expect(between(spread([0.03, 0.02]), next('under'))).toBe('hidden');
    expect(between(spread([0, 0]), next('under'))).toBe('hidden');
  });

  it('are the same for a sheet seen from the back, its letters swapped', () => {
    const back = foldedStep('back', 'creased', [
      { paper: BOOK[0]!.paper, lay: mirrored, side: 'back' },
      { paper: BOOK[1]!.paper, lay: mirrored, side: 'back' },
    ]);
    expect(between(back, next('book'))).toEqual(['mountain-line 0.5,0 to 0.5,1']);
  });
});

describe('an answer', () => {
  const [step, next] = [foldedStep('book', 'book', BOOK), foldedStep('across', 'across', BOOK)];
  const answer = foldLinesBetween(step, next, assets);

  it('is worked out once, whatever else of the two steps changes', () => {
    const landed = { ...step, text: 'Fold', source: { ...step.source! } };
    const turned = {
      ...next,
      source: { ...next.source!, render: { ...FLAT, rotationDeg: 90 } } as DiagramStep['source'],
      picture: { ...next.picture! },
    };
    expect(foldLinesBetween(landed, turned, assets)).toBe(answer);
  });

  it('is worked out again once a line changes that tells of a crease, or what it is read by', () => {
    const [middle] = PATTERNS.creased;
    const sheet = patternStep('sheet', 'blank');
    const [line] = withLines(sheet, middle).annotations as KnownDiagramAnnotation[];
    const arrow: KnownDiagramAnnotation = { ...line!, id: 'arrow', kind: 'valley-arrow' };
    const with_ = (...annotations: KnownDiagramAnnotation[]) => ({
      ...patternStep('then', 'creased'),
      annotations,
    });
    const then = with_(line!);
    const beyond = patternStep('beyond', 'creased');
    type Steps = [step: DiagramStep, next: DiagramStep, beyond: DiagramStep];
    const linesOf = ([step, next, beyond]: Steps) => foldLinesBetween(step, next, assets, beyond);
    const isKeptFor = (steps: Steps) => {
      const answer = linesOf([sheet, then, beyond]);
      return linesOf(steps) === answer;
    };
    const same: Steps[] = [
      [sheet, { ...then, annotations: [line!, arrow] }, beyond],
      [sheet, { ...then, text: 'Fold and unfold' }, { ...beyond }],
      [{ ...sheet, annotations: [arrow] }, then, beyond],
    ];
    expect(same.map(isKeptFor)).toEqual([true, true, true]);
    const source = then.source as DiagramCpSource;
    const frame = { centre: [0.5, 0.5], radius: 0.1 };
    const changed: Steps[] = [
      [sheet, { ...then, annotations: [{ ...line! }] }, beyond],
      [sheet, { ...then, picture: { ...then.picture! } }, beyond],
      [sheet, { ...then, source: { ...source, render: { ...source.render } } }, beyond],
      [sheet, { ...then, zoom: { frame } as DiagramStep['zoom'] }, beyond],
      [sheet, then, patternStep('beyond', 'book')],
      [{ ...sheet, annotations: [line!] }, then, beyond],
    ];
    expect(changed.map(isKeptFor)).toEqual(changed.map(() => false));
    // Folded after that, shown as the same crease pattern, which only draws the fold, and not known.
    const folded = book();
    const render = { mode: 'crease-pattern', rotationDeg: 0 } as const;
    const shown = { ...folded, source: { ...(folded.source as DiagramCpSource), render } };
    const locked: DiagramStep = { ...folded, unknown: { later: true } };
    const nextDraws = 'next-shows-folds';
    const said = [folded, shown, folded, locked].map((beyond) =>
      say(linesOf([sheet, then, beyond]))
    );
    const lineOfOurs = ['valley-line 0.5,0 to 0.5,1'];
    expect(said).toEqual([lineOfOurs, nextDraws, lineOfOurs, nextDraws]);
  });

  it('is worked out again once a picture or a pattern it is read from changes', () => {
    for (const changed of [
      foldLinesBetween({ ...step, picture: { ...step.picture! } }, next, assets),
      foldLinesBetween(step, foldedStep('across', 'under', BOOK), assets),
      foldLinesBetween(step, next, { ...assets, across: { ...assets.across! } }),
      foldLinesBetween(step, null, assets),
    ])
      expect(changed).not.toBe(answer);
  });
});

describe('the Crane example', () => {
  const text = readFileSync(resolve(__dirname, '../../../public/examples/Crane.osf'), 'utf8');
  const document = readDiagram(parseNativeProjectFile(text).workspace.diagrams![0])!.document;
  const steps = stepsOf(document);
  const answer = (number: number) =>
    foldLinesBetween(
      steps[number - 1]!,
      stepAfter(document, steps[number - 1]!.id),
      document.assets
    );
  const isLine = ({ kind }: { kind: string }) => kind === 'mountain-line' || kind === 'valley-line';

  /** The author's lines, each with the nearest of ours of its letter, and how far its farther end lies from it. */
  const offHand = (number: number) => {
    const found = answer(number);
    const lines = 'lines' in found ? found.lines : [];
    const hand = (steps[number - 1]!.annotations as KnownDiagramAnnotation[]).filter(isLine);
    const off = (p: PicturePoint, q: PicturePoint) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    return {
      drawn: lines.length,
      hand: hand.length,
      farthest: Math.max(
        ...hand.map(({ kind, from, to }) =>
          Math.min(
            ...lines
              .filter((line) => line.kind === kind)
              .map((line) =>
                Math.min(
                  Math.max(off(line.from, from), off(line.to, to)),
                  Math.max(off(line.from, to), off(line.to, from))
                )
              )
          )
        )
      ),
    };
  };

  it('gets the lines its author drew on steps 8 and 20', () => {
    const collapse = offHand(8);
    expect(collapse).toMatchObject({ drawn: 4, hand: 4 });
    expect(collapse.farthest).toBeLessThan(0.005);
    const fold = offHand(20);
    expect(fold).toMatchObject({ drawn: 1, hand: 1 });
    expect(fold.farthest).toBeLessThan(0.02);
  });

  it('gets none on step 3, before the step that shows its crease pattern', () => {
    expect(answer(3)).toEqual({ none: 'next-shows-folds' });
  });
});
