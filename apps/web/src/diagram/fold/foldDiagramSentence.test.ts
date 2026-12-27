import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import {
  foldStepSentence,
  type FoldSentenceLine,
  type FoldSentenceStep,
} from '../../fold/stepSentence';
import {
  foldDiagramMergedSentence,
  foldDiagramSentence,
  withoutLines,
} from './foldDiagramSentence';

const t = i18n.t.bind(i18n);

const all = { kind: 'all' } as const;
/** Lines found every way a step finds one, each naming points and lines by letter in Fold's strip. */
const LINES: FoldSentenceLine[] = [
  { via: 'free' },
  { via: 'crease' },
  { via: 'axiom', axiom: 1, inputs: [{ kind: 'point' }, { kind: 'point' }] },
  { via: 'axiom', axiom: 2, inputs: [{ kind: 'point' }, { kind: 'point' }], moving: [0] },
  { via: 'axiom', axiom: 3, inputs: [{ kind: 'line' }, { kind: 'line' }], moving: [1] },
  { via: 'axiom', axiom: 5, inputs: [{ kind: 'point' }, { kind: 'point' }, { kind: 'line' }] },
  { via: 'axiom', axiom: 7, inputs: [{ kind: 'point' }, { kind: 'line' }, { kind: 'line' }] },
];

/** Every kind of step, as its instruction in the Diagram reads, for each line it can be found by. */
const CASES: [FoldSentenceStep, string][] = [
  ...LINES.flatMap((line): [FoldSentenceStep, string][] => [
    [{ op: 'fold', direction: 'valley', line, scope: all }, 'Valley fold.'],
    [
      { op: 'fold', direction: 'mountain', line, scope: { kind: 'depth', layers: 2 } },
      'Mountain fold.',
    ],
    [{ op: 'precrease', direction: 'valley', line, scope: all }, 'Fold and unfold.'],
    [{ op: 'precrease', direction: 'mountain', line, scope: all }, 'Mountain fold and unfold.'],
    [
      {
        op: 'precrease',
        direction: 'valley',
        line,
        scope: all,
        extent: { kind: 'segment', from: { kind: 'point' }, to: { kind: 'point' } },
      },
      'Fold and unfold.',
    ],
    [
      {
        op: 'precrease',
        direction: 'valley',
        line,
        scope: all,
        extent: { kind: 'pinch', at: { kind: 'point' } },
      },
      'Make a pinch.',
    ],
    [{ op: 'reverse', kind: 'inside', line, scope: all }, 'Inside reverse fold.'],
    [{ op: 'reverse', kind: 'outside', line, scope: all }, 'Outside reverse fold.'],
    [{ op: 'crimp', crimp: 'inside', line, second: 'free', scope: all }, 'Inside crimp.'],
    [{ op: 'crimp', crimp: 'outside', line, second: 'crease', scope: all }, 'Outside crimp.'],
    [{ op: 'pleat', line, second: line, scope: all }, 'Pleat.'],
    [{ op: 'tuck', direction: 'valley', line }, 'Valley fold and tuck in.'],
    [{ op: 'tuck', direction: 'mountain', line }, 'Mountain fold and tuck in.'],
    [
      { op: 'fold', direction: 'valley', line, scope: all, inserted: true },
      'Valley fold and tuck in.',
    ],
    [{ op: 'sink', kind: 'open', line }, 'Open sink.'],
    [{ op: 'sink', kind: 'closed', line }, 'Closed sink.'],
    [{ op: 'sink', kind: 'unsink', line }, 'Unsink.'],
  ]),
  [{ op: 'unfold', direction: 'valley', scope: all }, 'Unfold.'],
  [{ op: 'vertex', fold: 'squash', direction: 'valley' }, 'Squash fold.'],
  [{ op: 'vertex', fold: 'squash', direction: 'mountain' }, 'Squash fold behind.'],
  [{ op: 'vertex', fold: 'petal', direction: 'valley', form: { hinge: 'points' } }, 'Petal fold.'],
  [
    { op: 'vertex', fold: 'petal', direction: 'mountain', form: { hinge: 'crease' } },
    'Petal fold behind.',
  ],
  [{ op: 'vertex', fold: 'rabbit-ear', direction: 'valley' }, 'Rabbit-ear fold.'],
  [{ op: 'vertex', fold: 'rabbit-ear', direction: 'mountain' }, 'Rabbit-ear fold behind.'],
  [
    {
      op: 'vertex',
      fold: 'swivel',
      direction: 'valley',
      form: { swivel: 'edge', target: 'crease', ridge: 'foot' },
    },
    'Swivel fold.',
  ],
  [
    { op: 'vertex', fold: 'swivel', direction: 'mountain', form: { swivel: 'rays' } },
    'Swivel fold behind.',
  ],
  [
    {
      op: 'vertex',
      fold: 'swivel',
      direction: 'valley',
      form: { swivel: 'fold', target: 'free', inside: true },
    },
    'Inside swivel fold.',
  ],
  [
    {
      op: 'vertex',
      fold: 'swivel',
      direction: 'mountain',
      form: { swivel: 'fold', target: 'crease', inside: true },
    },
    'Inside swivel fold behind.',
  ],
  // By its valley and mountain, on the layer that faces the viewer: never behind.
  [
    { op: 'vertex', fold: 'swivel', direction: 'valley', form: { swivel: 'valley-mountain' } },
    'Swivel fold.',
  ],
  [
    {
      op: 'vertex',
      fold: 'swivel',
      direction: 'valley',
      form: { swivel: 'valley-mountain', inside: true },
    },
    'Inside swivel fold.',
  ],
  [{ op: 'repeat', count: 1 }, 'Repeat on the other side.'],
  [{ op: 'repeat', count: 3 }, 'Repeat the last 3 steps on the other side.'],
  // Its mirror reversed the layers: the steps were folded on the back.
  [{ op: 'repeat', count: 1, behind: true }, 'Repeat behind.'],
  [{ op: 'repeat', count: 3, behind: true }, 'Repeat the last 3 steps behind.'],
  // Its range ends before the step it is added after: no "last" steps of the Diagram's.
  [{ op: 'repeat', count: 3, earlier: { first: 1, last: 3 } }, 'Repeat on the other side.'],
  [
    { op: 'repeat', count: 3, behind: true, earlier: { first: null, last: null } },
    'Repeat behind.',
  ],
  [{ op: 'unfold-to', sheet: true }, 'Unfold completely.'],
  [{ op: 'unfold-to', sheet: false, number: 4 }, 'Unfold to step 4.'],
  [{ op: 'unfold-to', sheet: false }, 'Unfold.'],
  [{ op: 'cp-jump' }, 'Collapse.'],
  [{ op: 'cp-jump', collapse: true }, 'Collapse.'],
  [{ op: 'collapse' }, 'Collapse.'],
  // One that folds nothing: it only opens folds, or only adds crease marks.
  [{ op: 'collapse', does: 'unfolds' }, 'Unfold.'],
  [{ op: 'collapse', does: 'marks' }, 'Fold and unfold.'],
];

describe('a Fold step’s instruction in the Diagram', () => {
  it.each(CASES)('says %j as %s', (step, sentence) => {
    expect(foldDiagramSentence(t, step)).toBe(sentence);
  });

  it('names no letter, where Fold’s strip names the references it draws on its canvas', () => {
    const letters = /\b[A-Z]\b/;
    for (const [step] of CASES) expect(foldDiagramSentence(t, step)).not.toMatch(letters);
    // The strip's own words still name them: this is the Diagram's variant, not a change to the strip.
    const lettered = CASES.filter(([step]) => letters.test(foldStepSentence(t, step)));
    expect(lettered.length).toBeGreaterThan(10);
  });

  it.each(['valley', 'mountain'] as const)(
    'names the two indicated lines of a %s Axiom 6 fold',
    (direction) => {
      const line = {
        via: 'axiom',
        axiom: 6,
        inputs: [{ kind: 'point' }, { kind: 'line' }, { kind: 'point' }, { kind: 'line' }],
        moving: [0, 2],
      } as const;
      const fold = { op: 'fold', direction, line, scope: all } as const;
      const precrease = { ...fold, op: 'precrease' } as const;
      const verb = direction === 'valley' ? 'Valley' : 'Mountain';
      const words = `${verb} fold the points onto the two indicated lines.`;
      expect(foldDiagramSentence(t, fold)).toBe(words);
      expect(foldDiagramSentence(t, precrease)).toBe(`${words} Unfold.`);
      expect(foldDiagramMergedSentence(t, [precrease])).toBe(
        `${words} Unfold. Repeat on the other side.`
      );
      expect(foldDiagramMergedSentence(t, [precrease], 4)).toBe(
        `${words} Unfold. Do this in all 4 places.`
      );
      expect(foldDiagramSentence(t, { ...fold, line: { ...line, moving: [1, 3] } })).toBe(
        `${verb} fold.`
      );
      // Beside a picture that shows no such lines, as a video's.
      expect(foldDiagramSentence(t, withoutLines(fold))).toBe(`${verb} fold.`);
      expect(foldDiagramSentence(t, withoutLines(precrease))).toBe(
        direction === 'valley' ? 'Fold and unfold.' : 'Mountain fold and unfold.'
      );
    }
  );

  it('says a merged precrease and its mirror once, on both sides', () => {
    const line: FoldSentenceLine = {
      via: 'axiom',
      axiom: 3,
      inputs: [{ kind: 'line' }, { kind: 'line' }],
    };
    const valley: FoldSentenceStep = { op: 'precrease', direction: 'valley', line, scope: all };
    const mountain: FoldSentenceStep = { ...valley, direction: 'mountain' };
    const pinch: FoldSentenceStep = { ...valley, extent: { kind: 'pinch', at: { kind: 'point' } } };
    expect(foldDiagramMergedSentence(t, [valley])).toBe('Fold and unfold on both sides.');
    expect(foldDiagramMergedSentence(t, [valley, valley])).toBe('Fold and unfold on both sides.');
    expect(foldDiagramMergedSentence(t, [mountain])).toBe(
      'Mountain fold and unfold on both sides.'
    );
    expect(foldDiagramMergedSentence(t, [pinch])).toBe('Make a pinch on both sides.');
    expect(foldDiagramMergedSentence(t, [valley, pinch])).toBe(
      'Fold and unfold on both sides. Make a pinch on both sides.'
    );
    expect(foldDiagramMergedSentence(t, [valley, pinch])).not.toMatch(/\b[A-Z]\b/);
    // Folds that mirror each other are said the same way.
    expect(
      foldDiagramMergedSentence(t, [{ op: 'fold', direction: 'valley', line, scope: all }])
    ).toBe('Valley fold on both sides.');
    expect(
      foldDiagramMergedSentence(t, [{ op: 'fold', direction: 'mountain', line, scope: all }])
    ).toBe('Mountain fold on both sides.');
  });

  it('says a step drawn in three places or more for every one of them', () => {
    const line: FoldSentenceLine = {
      via: 'axiom',
      axiom: 3,
      inputs: [{ kind: 'line' }, { kind: 'line' }],
    };
    const valley: FoldSentenceStep = { op: 'precrease', direction: 'valley', line, scope: all };
    const pinch: FoldSentenceStep = { ...valley, extent: { kind: 'pinch', at: { kind: 'point' } } };
    const fold = { op: 'fold', direction: 'valley', line, scope: all } as const;
    expect(foldDiagramMergedSentence(t, [fold], 4)).toBe('Valley fold in all 4 places.');
    expect(foldDiagramMergedSentence(t, [{ ...fold, direction: 'mountain' }], 3)).toBe(
      'Mountain fold in all 3 places.'
    );
    expect(foldDiagramMergedSentence(t, [valley], 8)).toBe('Fold and unfold in all 8 places.');
    expect(foldDiagramMergedSentence(t, [pinch], 3)).toBe('Make a pinch in all 3 places.');
    // Two places are both sides.
    expect(foldDiagramMergedSentence(t, [fold], 2)).toBe('Valley fold on both sides.');
  });

  it('says any other move in its own words, then where it is done again', () => {
    const reverse = { op: 'reverse', kind: 'inside' } as unknown as Parameters<
      typeof foldDiagramSentence
    >[1];
    expect(foldDiagramMergedSentence(t, [reverse])).toBe(
      'Inside reverse fold. Do this on both sides.'
    );
    expect(foldDiagramMergedSentence(t, [reverse], 4)).toBe(
      'Inside reverse fold. Do this in all 4 places.'
    );
  });
});

describe('a 3D step’s instruction (plan §4)', () => {
  it('says how far a fold short of flat goes, never where it would land', () => {
    for (const line of LINES) {
      expect(
        foldDiagramSentence(t, {
          op: 'fold',
          direction: 'valley',
          line,
          scope: all,
          angle: { change: 'partial', degrees: 90 },
        })
      ).toBe('Valley fold to 90°.');
      expect(
        foldDiagramSentence(t, {
          op: 'fold',
          direction: 'mountain',
          line,
          scope: all,
          angle: { change: 'partial', degrees: 90 },
        })
      ).toBe('Mountain fold to 90°.');
    }
    // Points onto two lines is a landing too.
    const onto: FoldSentenceLine = {
      via: 'axiom',
      axiom: 6,
      inputs: [{ kind: 'point' }, { kind: 'line' }, { kind: 'point' }, { kind: 'line' }],
    };
    expect(
      foldDiagramSentence(t, {
        op: 'fold',
        direction: 'valley',
        line: onto,
        scope: all,
        angle: { change: 'partial', degrees: 45 },
      })
    ).toBe('Valley fold to 45°.');
    // Folded flat on 3D paper: today's words.
    expect(
      foldDiagramSentence(t, {
        op: 'fold',
        direction: 'valley',
        line: { via: 'free' },
        scope: all,
        angle: { change: 'none', degrees: 180 },
      })
    ).toBe('Valley fold.');
  });

  it('says a fold that stands, set to another angle, in Fold’s words, which name nothing a picture letters', () => {
    const crease: FoldSentenceLine = { via: 'crease' };
    expect(
      foldDiagramSentence(t, {
        op: 'fold',
        direction: 'valley',
        line: crease,
        scope: all,
        angle: { change: 'open', degrees: 45 },
      })
    ).toBe('Open the flap to 45°.');
    expect(
      foldDiagramSentence(t, {
        op: 'fold',
        direction: 'valley',
        line: crease,
        scope: all,
        angle: { change: 'flat', degrees: 180 },
      })
    ).toBe('Fold the flap flat.');
  });

  it('keeps the angle when the step is said for several places', () => {
    const raised = {
      op: 'fold',
      direction: 'valley',
      line: { via: 'free' },
      scope: all,
      angle: { change: 'partial', degrees: 90 },
    } as const;
    expect(foldDiagramMergedSentence(t, [raised])).toBe(
      'Valley fold to 90°. Do this on both sides.'
    );
    expect(foldDiagramMergedSentence(t, [raised], 4)).toBe(
      'Valley fold to 90°. Do this in all 4 places.'
    );
  });
});
