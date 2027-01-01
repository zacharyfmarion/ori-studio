import { describe, expect, it } from 'vitest';
import type { ScenePoint } from '../../lib/paper/paperScene';
import {
  createTurn,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramEntry,
  type DiagramStep,
} from '../document/diagramDocument';
import { foldStepStep } from '../document/diagramSteps.fixtures';
import {
  BOOK,
  diagramOf,
  foldedStep,
  patternOf,
  patternStep,
  withLines,
  type Drawn,
} from '../foldLines/foldLines.fixtures';
import { diagramVideoPatterns } from './diagramVideoPattern';

const ACROSS: Drawn = ['valley', [-0.5, 0.1], [0.5, 0.1]];
const DOWN: Drawn = ['mountain', [0.2, -0.5], [0.2, 0.5]];
const LOW: Drawn = ['valley', [-0.5, 0.3], [0.5, 0.3]];
const flat = ([, from, to]: Drawn): Drawn => ['aux', from, to];
const other = ([letter, from, to]: Drawn): Drawn => [
  letter === 'mountain' ? 'valley' : 'mountain',
  from,
  to,
];
/** A quarter turned about the sheet's middle. */
const turned = ([letter, [x1, y1], [x2, y2]]: Drawn): Drawn => [letter, [-y1, x1], [-y2, x2]];

const DESIGN: Drawn[] = [
  ACROSS,
  DOWN,
  ['valley', [-0.5, -0.15], [0.5, -0.15]],
  ['mountain', [-0.35, -0.5], [-0.35, 0.5]],
];

const PATTERNS = {
  blank: [],
  across: [ACROSS],
  both: [ACROSS, DOWN],
  /** `both`, listed the other way round and in pieces. */
  bothInPieces: [
    ['mountain', [0.2, 0.5], [0.2, -0.1]],
    ['mountain', [0.2, -0.5], [0.2, -0.1]],
    ACROSS,
  ],
  reversed: [other(ACROSS), DOWN],
  all: [ACROSS, DOWN, LOW],
  design: DESIGN,
  designOn: [...DESIGN, LOW],
  designTurned: DESIGN.map(turned),
  designOnTurned: [...DESIGN, LOW].map(turned),
  acrossCreased: [flat(ACROSS)],
  bothCreased: [flat(ACROSS), flat(DOWN)],
  acrossThenDownCreased: [ACROSS, flat(DOWN)],
  speck: [ACROSS, DOWN, ['valley', [-0.3, -0.3], [-0.297, -0.3]]],
  /** Another design. */
  rows: [-0.4, -0.2, 0, 0.2, 0.4].map((y): Drawn => ['valley', [-0.5, y], [0.5, y]]),
} as const satisfies Record<string, readonly Drawn[]>;
type Pattern = keyof typeof PATTERNS;

/** A picture of a pattern folded, of the pattern itself, and of it on its way. */
const folded = (pattern: Pattern) => foldedStep(pattern, pattern, BOOK);
const shown = (pattern: Pattern) => patternStep(`shown ${pattern}`, pattern);
function halfway(pattern: Pattern, foldPercent = 60): DiagramStep {
  const { source, ...step } = folded(pattern);
  const render = { mode: 'simulated', foldPercent } as DiagramCpRender;
  return { ...step, source: { ...(source as DiagramCpSource), render } };
}
const turn = () => createTurn({ kind: 'turn-over', axis: 'vertical' });
const upload = (): DiagramStep => ({ ...folded('blank'), source: null });
/** A picture linked to Fold, its link keeping what the step folds to. */
function inFold(pattern: Pattern, moment: 'before' | 'after' = 'before'): DiagramStep {
  const at = (value: number) => 100 * (value + 0.5);
  const box: Drawn[] = [
    ['aux', [-0.5, -0.5], [0.5, -0.5]],
    ['aux', [0.5, -0.5], [0.5, 0.5]],
    ['aux', [0.5, 0.5], [-0.5, 0.5]],
    ['aux', [-0.5, 0.5], [-0.5, -0.5]],
  ];
  const strokes = [...box, ...PATTERNS[pattern]].map(([role, a, b], k) => ({
    x1: at(a[0]),
    y1: at(a[1]),
    x2: at(b[0]),
    y2: at(b[1]),
    role: k < 4 ? ('edge' as const) : role,
  }));
  return foldStepStep(`fold ${pattern}`, {
    moment,
    thumbnail: { viewBox: '0 0 100 100', strokes },
  });
}

const NAMED: Record<string, Drawn> = { across: ACROSS, down: DOWN, low: LOW };
/** Which crease a line is, whichever way it runs, and `turned` of a turned copy's; its ends where it is none. */
function nameOf(a: ScenePoint, b: ScenePoint): string {
  const near = ([x, y]: ScenePoint, [u, v]: readonly number[]) => Math.hypot(x - u!, y - v!) < 1e-6;
  for (const [name, drawn] of Object.entries(NAMED))
    for (const [as, [, from, to]] of [
      [name, drawn],
      [`${name} turned`, turned(drawn)],
    ] as const)
      if ((near(a, from) && near(b, to)) || (near(a, to) && near(b, from))) return as;
  return [...a, ...b].map((value) => value.toFixed(2)).join(' ');
}

/** Next to each of `entries`: the folds and creases of the pattern, and those that are the step's own. */
function patternsOf(entries: readonly DiagramEntry[]) {
  const { steps, assets } = diagramOf(entries, PATTERNS);
  const next = diagramVideoPatterns(steps, assets);
  return steps.map((entry) => {
    const scene = next(entry);
    const linesIn = (pens: readonly string[]) =>
      scene!.items.flatMap((item) =>
        item.kind === 'line' && pens.includes(item.role)
          ? [`${item.role.replace('diagram-', '')} ${nameOf(item.a, item.b)}`]
          : []
      );
    return (
      scene && {
        pattern: linesIn(['mountain', 'valley', 'aux']).sort(),
        own: linesIn(['diagram-mountain', 'diagram-valley']),
      }
    );
  });
}
const ownIn = (...entries: DiagramEntry[]) => patternsOf(entries).map((next) => next?.own ?? null);

describe('the crease patterns next to steps drawn from crease patterns', () => {
  it('are what each folds to, with the folds it makes as its own, and at rest next to the last', () => {
    expect(patternsOf([folded('blank'), folded('across'), folded('both')])).toEqual([
      { pattern: ['valley across'], own: ['valley across'] },
      { pattern: ['mountain down', 'valley across'], own: ['mountain down'] },
      { pattern: ['mountain down', 'valley across'], own: [] },
    ]);
  });

  it('have a fold that is turned the other way as the step’s own, but not a speck', () => {
    expect(ownIn(folded('both'), folded('reversed'))).toEqual([['mountain across'], []]);
    expect(ownIn(folded('across'), folded('speck'))).toEqual([['mountain down'], []]);
  });

  it('are at rest next to a turn of the model, and as the step before it came to', () => {
    const [step, over, next] = patternsOf([folded('across'), turn(), folded('both')]);
    expect(step!.own).toEqual(['mountain down']);
    expect(over).toEqual({ pattern: step!.pattern, own: [] });
    expect(next!.own).toEqual([]);
    expect(ownIn(turn(), folded('across'), folded('both'))[0]).toBeNull();
  });

  it('have the creases a step makes as its own where it folds nothing', () => {
    expect(patternsOf([folded('across'), folded('acrossThenDownCreased')])[0]).toEqual({
      pattern: ['aux down', 'valley across'],
      own: ['valley down'],
    });
    // One opened again is not made.
    expect(ownIn(folded('across'), folded('acrossCreased'), folded('both'))).toEqual([
      [],
      ['valley across', 'mountain down'],
      [],
    ]);
  });

  it('leave a crease to the step whose author’s line tells to make it, though its picture has it already', () => {
    const makes = (pattern: Pattern, ...creases: Drawn[]) => withLines(shown(pattern), ...creases);
    expect(
      ownIn(
        makes('acrossCreased', ACROSS),
        makes('bothCreased', ['valley', DOWN[1], DOWN[2]]),
        folded('bothCreased')
      )
    ).toEqual([['valley across'], ['valley down'], []]);
  });

  it('give the folds drawn on a crease pattern to the step that shows it, and not to the one before', () => {
    expect(patternsOf([folded('across'), shown('all'), folded('all')])).toEqual([
      { pattern: ['valley across'], own: [] },
      {
        pattern: ['mountain down', 'valley across', 'valley low'],
        own: ['mountain down', 'valley low'],
      },
      { pattern: ['mountain down', 'valley across', 'valley low'], own: [] },
    ]);
    // What else the next picture has folded, it folds as well.
    expect(ownIn(shown('across'), folded('both'))[0]).toEqual(['valley across', 'mountain down']);
    // Only the creases it has are made before it.
    expect(patternsOf([folded('across'), shown('acrossThenDownCreased')])[0]).toEqual({
      pattern: ['aux down', 'valley across'],
      own: ['valley down'],
    });
  });

  it('fold nothing again where a sheet is laid open between two pictures of it folded', () => {
    const shows = (before: Pattern, after: Pattern) =>
      ownIn(folded('rows'), folded(before), shown('bothCreased'), folded(after), folded('all'))[2];
    expect(shows('both', 'both')).toEqual([]);
    expect(shows('both', 'all')).toEqual(['valley low']);
    // It was not folded so: then all of it is now.
    expect(shows('blank', 'both')).toEqual(['valley across', 'mountain down']);
  });

  it('go on as they were next to a model posed halfway', () => {
    const patterns = patternsOf([
      folded('across'),
      halfway('both'),
      halfway('bothInPieces'),
      folded('both'),
    ]);
    expect(patterns.map((next) => next!.own)).toEqual([
      ['mountain down'],
      ['mountain down'],
      ['mountain down'],
      [],
    ]);
    // One posed as far as it goes has nothing left to fold, nor is one of another design the last step's.
    expect(ownIn(folded('across'), halfway('both', 100), folded('both'))[1]).toEqual([]);
    expect(ownIn(folded('blank'), folded('rows'), halfway('both'), folded('both'))[2]).toEqual([]);
  });

  it('are laid as the step has its own where its author went on with a turned copy', () => {
    const [step, next] = patternsOf([folded('design'), folded('designOnTurned')]);
    expect(step!.own).toEqual(['valley low']);
    expect(step!.pattern).toContain('mountain down');
    expect(next!.pattern).toContain('mountain down turned');
    expect(ownIn(folded('designTurned'), folded('designOn'))[0]).toEqual(['valley low turned']);
    expect(ownIn(folded('designTurned'), shown('designOn'))[1]).toEqual(['valley low']);
  });

  it('are at rest where the next picture is of another design, or has no pattern', () => {
    const steps = [folded('rows'), folded('both'), upload(), folded('across'), folded('both')];
    expect(ownIn(...steps)).toEqual([[], [], null, ['mountain down'], []]);
    // None of them tells what it folds, which does not make them one pattern.
    expect(ownIn(folded('across'), upload(), folded('both'), upload())).toEqual([
      [],
      null,
      [],
      null,
    ]);
  });

  it('go on past a picture with no pattern from the last that has one', () => {
    expect(ownIn(shown('across'), upload(), shown('both'), upload(), shown('all'))).toEqual([
      ['valley across'],
      null,
      ['mountain down'],
      null,
      ['valley low'],
    ]);
    const halves = [folded('across'), upload(), halfway('both'), upload(), halfway('both')];
    expect(ownIn(...halves, folded('both'))).toEqual([
      [],
      null,
      ['mountain down'],
      null,
      ['mountain down'],
      [],
    ]);
  });

  it('have only what is on the sheet, and not a key that is drawn beside it', () => {
    const key: Drawn = ['valley', [0.7, -0.2], [0.9, -0.2]];
    const { steps, assets } = diagramOf([folded('across'), folded('keyed')], {
      ...PATTERNS,
      keyed: [ACROSS, DOWN, key],
    });
    const next = diagramVideoPatterns(steps, assets);
    for (const entry of steps) {
      const ends = next(entry)!.items.flatMap((item) =>
        item.kind === 'line' ? [item.a, item.b] : []
      );
      expect(Math.max(...ends.map(([x]) => x))).toBe(0.5);
    }
  });

  it('are those the links keep where the steps’ own are gone from the file', () => {
    const left = (pattern: Pattern): DiagramStep => {
      const { source, ...step } = folded(pattern);
      const { thumbnail } = inFold(pattern).source as Pick<DiagramCpSource, 'thumbnail'>;
      return { ...step, source: { ...(source as DiagramCpSource), pattern: 'gone', thumbnail } };
    };
    expect(patternsOf([left('across'), left('both')])).toEqual([
      { pattern: ['mountain down', 'valley across'], own: ['mountain down'] },
      { pattern: ['mountain down', 'valley across'], own: [] },
    ]);
  });

  it('are all the steps’ own where they show one pattern all through, turns and all', () => {
    const all = ['valley across', 'mountain down'];
    expect(ownIn(folded('both'), turn(), halfway('both'), folded('both'))).toEqual([
      all,
      all,
      all,
      all,
    ]);
    expect(ownIn(folded('bothCreased'))).toEqual([['valley across', 'valley down']]);
  });
});

describe('the crease patterns of steps linked to Fold, which keep what they fold to', () => {
  it('have as the step’s own what the last pattern had not', () => {
    expect(patternsOf([inFold('across'), turn(), inFold('both')])).toEqual([
      { pattern: ['valley across'], own: ['valley across'] },
      { pattern: ['valley across'], own: [] },
      { pattern: ['mountain down', 'valley across'], own: ['mountain down'] },
    ]);
  });

  it('go on past a picture with no pattern from the last that has one', () => {
    expect(ownIn(inFold('across'), upload(), inFold('both'), inFold('all'))).toEqual([
      ['valley across'],
      null,
      ['mountain down'],
      ['valley low'],
    ]);
  });

  it('are drawn as they were first for as long as the steps go on showing one', () => {
    expect(ownIn(inFold('across'), inFold('both'), inFold('bothInPieces', 'after'))).toEqual([
      ['valley across'],
      ['mountain down'],
      ['mountain down'],
    ]);
  });

  it('go on from a crease pattern, which takes none of their folds for its own', () => {
    expect(ownIn(folded('across'), inFold('both'), folded('all'))).toEqual([
      [],
      ['mountain down'],
      [],
    ]);
    // One that shows them made is as good as any other picture.
    expect(ownIn(folded('across'), inFold('both', 'after'))[0]).toEqual(['mountain down']);
  });

  it('are at rest until their paper is known, which then says what was folded', () => {
    const { steps, assets } = diagramOf([folded('across'), inFold('all')], PATTERNS);
    const next = diagramVideoPatterns(steps, assets);
    const own = (to?: Pattern) =>
      next(steps[0]!, to && patternOf(PATTERNS[to]))!.items.flatMap((item) =>
        item.kind === 'line' && item.role.startsWith('diagram-') ? [nameOf(item.a, item.b)] : []
      );
    expect(own()).toEqual([]);
    expect(own('both')).toEqual(['down']);
  });
});
