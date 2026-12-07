import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import i18n from '../i18n';
import { SUPPORTED_LOCALE_CODES } from '../i18n/locales';
import {
  foldStepSentence,
  type FoldLayerScope,
  type FoldSentenceLine,
  type FoldSentenceReference,
  type FoldSentenceStep,
} from './stepSentence';
import {
  partialFoldSentence,
  partialSentenceFamily,
  type PartialSentenceFamily,
} from './stepSentenceAngle';
import type { SentenceClause, SentenceLine } from './stepSentenceCatalog';

// The app's own i18next on the inline English defaults, as the other sentence tests read them.
const t = i18n.t.bind(i18n);

const ALL: FoldLayerScope = { kind: 'all' };
const corner = (at: 'sw' | 'se' | 'nw' | 'ne'): FoldSentenceReference => ({
  kind: 'corner',
  corner: at,
});

const fold = (
  line: FoldSentenceLine,
  angle: Extract<FoldSentenceStep, { op: 'fold' }>['angle'],
  direction: 'valley' | 'mountain' = 'valley',
  scope: FoldLayerScope = ALL
): FoldSentenceStep => ({
  op: 'fold',
  direction,
  line,
  scope,
  ...(angle ? { angle } : {}),
});

describe('a 3D step’s sentence (plan §4)', () => {
  it('says a new fold short of flat as today’s sentence and where it stops, when it names no landing', () => {
    expect(foldStepSentence(t, fold({ via: 'free' }, { change: 'partial', degrees: 90 }))).toBe(
      'Valley fold along the line drawn, through all layers. Stop at 90°.'
    );
    expect(
      foldStepSentence(t, fold({ via: 'crease' }, { change: 'partial', degrees: 45 }, 'mountain'))
    ).toBe('Mountain fold along the existing crease, through all layers. Stop at 45°.');
    // Axiom 1 says the line, not where paper goes.
    const o1: FoldSentenceLine = { via: 'axiom', axiom: 1, inputs: [corner('sw'), corner('ne')] };
    expect(foldStepSentence(t, fold(o1, { change: 'partial', degrees: 135 }))).toBe(
      'Valley fold along the line joining the bottom-left corner and the top-right corner, through all layers. Stop at 135°.'
    );
  });

  it('gives a sentence that says where paper lands its partial variant, never "onto" or "in half"', () => {
    const half: FoldSentenceLine = {
      via: 'axiom',
      axiom: 2,
      inputs: [corner('sw'), corner('ne')],
      moving: [1],
      inHalf: true,
    };
    expect(foldStepSentence(t, fold(half, { change: 'partial', degrees: 90 }))).toBe(
      'Valley fold the top-right corner towards the bottom-left corner, to 90°.'
    );
    // Folded flat, the same step is today's.
    expect(foldStepSentence(t, fold(half, undefined))).toBe(
      'Valley fold in half, bringing the top-right corner onto the bottom-left corner, through all layers.'
    );
    expect(foldStepSentence(t, fold(half, { change: 'none', degrees: 180 }))).toBe(
      'Valley fold in half, bringing the top-right corner onto the bottom-left corner, through all layers.'
    );
    // The layers it takes, counted from the bottom for a mountain fold.
    expect(
      foldStepSentence(
        t,
        fold({ ...half, inHalf: false }, { change: 'partial', degrees: 60.5 }, 'mountain', {
          kind: 'depth',
          layers: 2,
        })
      )
    ).toBe(
      'Mountain fold the top-right corner towards the bottom-left corner, folding only the bottom 2 layers, to 60.5°.'
    );
  });

  it('says a fold that stands, set to another angle, in words of its own', () => {
    const crease: FoldSentenceLine = { via: 'crease' };
    expect(foldStepSentence(t, fold(crease, { change: 'further', degrees: 135 }))).toBe(
      'Fold the flap to 135°.'
    );
    expect(foldStepSentence(t, fold(crease, { change: 'open', degrees: 45 }))).toBe(
      'Open the flap to 45°.'
    );
    expect(foldStepSentence(t, fold(crease, { change: 'flat', degrees: 180 }))).toBe(
      'Fold the flap flat.'
    );
    expect(foldStepSentence(t, fold(crease, { change: 'over', degrees: 45 }, 'mountain'))).toBe(
      'Fold the flap over to the other side, to 45°.'
    );
  });
});

/** One `t()` call as the catalog made it. */
interface Call {
  key: string;
  defaults: Record<string, string>;
  values: Record<string, unknown>;
}

function recorder(): { t: TFunction; last: () => Call } {
  let call: Call | null = null;
  const record = ((key: string, second?: unknown, third?: unknown) => {
    const options = (typeof second === 'object' && second !== null ? second : third) as
      Record<string, unknown> | undefined;
    const defaults: Record<string, string> = {};
    const values: Record<string, unknown> = {};
    if (typeof second === 'string') defaults.default = second;
    for (const [name, value] of Object.entries(options ?? {})) {
      if (name.startsWith('defaultValue_'))
        defaults[name.slice('defaultValue_'.length)] = String(value);
      else values[name] = value;
    }
    call = { key, defaults, values };
    return key;
  }) as unknown as TFunction;
  return {
    t: record,
    last: () => {
      if (!call) throw new Error('t was not called');
      return call;
    },
  };
}

// The one pattern every partial variant follows in English: the verb, what moves towards what, the layers, the angle.
const VERBS = { valley: 'Valley fold', mountain: 'Mountain fold' } as const;
const SIDES = { valley: 'top', mountain: 'bottom' } as const;
const FAMILIES: Record<
  PartialSentenceFamily,
  { clause: string; names: readonly (keyof SentenceClause['names'])[] }
> = {
  towards: { clause: ' {{a}} towards {{b}}', names: ['a', 'b'] },
  o4: { clause: ' square to {{b}}, pivoting on {{a}}', names: ['a', 'b'] },
  o5: { clause: ', pivoting on {{a}}, turning {{b}} towards {{c}}', names: ['a', 'b', 'c'] },
  o6: { clause: ' {{a}} towards {{b}} and {{c}} towards {{d}}', names: ['a', 'b', 'c', 'd'] },
  o7: { clause: ' {{a}} towards {{b}}, square to {{self}}', names: ['a', 'b', 'self'] },
};
const NAMES: SentenceClause['names'] = { a: 'A', b: 'B', c: 'C', d: 'D', self: 'S' };

describe('the partial variants', () => {
  it('holds every letter × family × layer scope to one key and one pattern', () => {
    const keys = new Set<string>();
    for (const direction of ['valley', 'mountain'] as const) {
      for (const family of Object.keys(FAMILIES) as PartialSentenceFamily[]) {
        const { clause, names } = FAMILIES[family];
        const base = `${VERBS[direction]}${clause}`;
        const expectedNames = {
          ...Object.fromEntries(names.map((name) => [name, NAMES[name]])),
          angle: '90°',
        };
        const context = `${direction}.${family}`;
        const { t: record, last } = recorder();
        const sentence = (scope: FoldLayerScope) =>
          partialFoldSentence(record, direction, family, NAMES, scope, 90);

        sentence({ kind: 'all' });
        expect(last(), context).toEqual({
          key: `panels:fold.sentence.${direction}Partial.${family}.all`,
          defaults: { default: `${base}, to {{angle}}.` },
          values: expectedNames,
        });
        sentence({ kind: 'depth', layers: 3 });
        expect(last(), context).toEqual({
          key: `panels:fold.sentence.${direction}Partial.${family}.depth`,
          defaults: {
            one: `${base}, folding only the ${SIDES[direction]} layer, to {{angle}}.`,
            other: `${base}, folding only the ${SIDES[direction]} {{count}} layers, to {{angle}}.`,
          },
          values: { ...expectedNames, count: 3 },
        });
        sentence({ kind: 'flaps', flaps: 2 });
        expect(last(), context).toEqual({
          key: `panels:fold.sentence.${direction}Partial.${family}.flaps`,
          defaults: {
            one: `${base}, folding only the flap shown, to {{angle}}.`,
            other: `${base}, folding only the {{count}} flaps shown, to {{angle}}.`,
          },
          values: { ...expectedNames, count: 2 },
        });
        for (const scope of ['all', 'depth', 'flaps']) keys.add(`${context}.${scope}`);
      }
    }
    expect(keys.size).toBe(2 * 5 * 3);
  });

  it('is asked only of the lines whose sentence says where paper lands', () => {
    const lines: Record<SentenceLine, PartialSentenceFamily | null> = {
      free: null,
      crease: null,
      o1: null,
      o2: 'towards',
      o2Half: 'towards',
      o3: 'towards',
      o3Half: 'towards',
      o4: 'o4',
      o5: 'o5',
      o6: 'o6',
      o7: 'o7',
    };
    for (const [line, family] of Object.entries(lines))
      expect(partialSentenceFamily(line as SentenceLine), line).toBe(family);
  });

  // Each locale's "onto itself", as its flat Axiom 4 and 7 sentences say it: the landing a fold short of flat never makes.
  const ONTO_ITSELF: Record<string, string> = {
    en: 'onto itself',
    de: 'auf sich selbst',
    fr: 'sa propre ligne',
    es: 'su propia línea',
    'pt-BR': 'sua própria linha',
    ru: 'на себя',
    ja: '自身に重',
    'zh-CN': '与自身重合',
    ko: '자기 자신 위로',
  };
  const catalog = (locale: string) =>
    JSON.parse(
      readFileSync(resolve(process.cwd(), `public/locales/${locale}/panels.json`), 'utf8')
    ) as {
      fold: { sentence: Record<string, Record<string, Record<string, string>>> };
    };

  it('says Axioms 4 and 7 square to their line in every locale, never folding it onto itself', () => {
    expect(Object.keys(ONTO_ITSELF).sort()).toEqual([...SUPPORTED_LOCALE_CODES].sort());
    for (const locale of SUPPORTED_LOCALE_CODES) {
      const { sentence } = catalog(locale).fold;
      const phrase = ONTO_ITSELF[locale]!;
      for (const direction of ['valley', 'mountain'] as const) {
        // The flat sentence says it, which is why the partial one must not.
        expect(sentence[direction]!.o4!.all, `${locale} ${direction}.o4`).toContain(phrase);
        for (const family of ['o4', 'o7']) {
          for (const [form, words] of Object.entries(sentence[`${direction}Partial`]![family]!)) {
            expect(words, `${locale} ${direction}Partial.${family}.${form}`).not.toContain(phrase);
          }
        }
      }
    }
  });
});
