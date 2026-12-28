/**
 * The words of a 3D step's fold angle (`implementation-plans/fold-3d-folds.md`
 * §1 "Words", §4): every whole sentence a fold short of flat, or a fold that
 * stands set to another angle, can be, one literal `t()` call each, for
 * `stepSentence` to choose from.
 *
 * - **A new fold short of flat** is today's sentence with one whole sentence
 *   after it, from one key ("Stop at 90°."), as a partial precrease's extent
 *   is said (`stepSentence`'s `extentSentence`): each language joins the two
 *   its own way.
 * - **Unless today's sentence says where paper lands.** "Bringing the top
 *   corner onto the bottom corner", "in half", "onto itself" are false at a
 *   partial angle, so each axiom family that says so has a partial variant
 *   ("Valley fold the top corner towards the bottom corner, to 90°."), by
 *   letter and by the layers it takes, as the catalog's sentences are
 *   (`stepSentenceCatalog`). Axioms 2 and 3 bring one thing towards another,
 *   whatever it names: one family, `towards`. A free line, an existing crease
 *   and Axiom 1 say nothing of where paper goes.
 * - **A fold that stands, set to another angle**: "Fold the flap to 135°.",
 *   "Open the flap to 45°.", "Fold the flap flat.", and swung through open to
 *   its other side, "Fold the flap over to the other side, to 45°.". Set to
 *   0° it is today's unfold, which `foldSentenceStep` reads it as.
 *
 * Only names and the angle are interpolated (`{{angle}}`, "90°", the angle
 * as Edit's badges write it, `formatFoldAngle`).
 *
 * React-free; literal keys so the extractor sees them.
 */
import type { TFunction } from 'i18next';
import { formatFoldAngle } from '../lib/foldAngle';
import type { FoldDirection, FoldLayerScope } from './stepSentence';
import type { SentenceClause, SentenceLine } from './stepSentenceCatalog';

/** The axiom families whose sentence says where paper lands, each with a partial variant. */
export type PartialSentenceFamily = 'towards' | 'o4' | 'o5' | 'o6' | 'o7';

/** A fold that stands, set to another angle. */
export type StandingFoldChange = 'further' | 'open' | 'over' | 'flat';

/** An angle as a sentence names it: "90°". */
export function foldAngleText(degrees: number): string {
  return formatFoldAngle(Math.abs(degrees));
}

/** The partial variant a line's sentence needs at an angle short of flat, or null where it says nothing of a landing. */
export function partialSentenceFamily(line: SentenceLine): PartialSentenceFamily | null {
  switch (line) {
    case 'free':
    case 'crease':
    case 'o1':
      return null;
    case 'o2':
    case 'o2Half':
    case 'o3':
    case 'o3Half':
      return 'towards';
    case 'o4':
    case 'o5':
    case 'o6':
    case 'o7':
      return line;
  }
}

/** Today's sentence, and where the fold stops: "… Stop at 90°." */
export function stopAtSentence(t: TFunction, sentence: string, degrees: number): string {
  return t('panels:fold.sentence.angle.stop', '{{sentence}} Stop at {{angle}}.', {
    sentence,
    angle: foldAngleText(degrees),
  });
}

/** A fold that stands, set to another angle. */
export function standingFoldSentence(
  t: TFunction,
  change: StandingFoldChange,
  degrees: number
): string {
  const angle = foldAngleText(degrees);
  switch (change) {
    case 'further':
      return t('panels:fold.sentence.angle.further', 'Fold the flap to {{angle}}.', { angle });
    case 'open':
      return t('panels:fold.sentence.angle.open', 'Open the flap to {{angle}}.', { angle });
    case 'over':
      return t(
        'panels:fold.sentence.angle.over',
        'Fold the flap over to the other side, to {{angle}}.',
        { angle }
      );
    case 'flat':
      return t('panels:fold.sentence.angle.flat', 'Fold the flap flat.');
  }
}

/** One family's three sentences, by the layers the fold takes. */
function byScope(
  scope: FoldLayerScope,
  all: () => string,
  depth: (count: number) => string,
  flaps: (count: number) => string
): string {
  switch (scope.kind) {
    case 'all':
      return all();
    case 'depth':
      return depth(scope.layers);
    case 'flaps':
      return flaps(scope.flaps);
  }
}

/** A fold short of flat whose sentence would say where paper lands: its partial variant. */
export function partialFoldSentence(
  t: TFunction,
  direction: FoldDirection,
  family: PartialSentenceFamily,
  names: SentenceClause['names'],
  scope: FoldLayerScope,
  degrees: number
): string {
  const angle = foldAngleText(degrees);
  return direction === 'valley'
    ? valleyPartial(t, family, names, scope, angle)
    : mountainPartial(t, family, names, scope, angle);
}

function valleyPartial(
  t: TFunction,
  family: PartialSentenceFamily,
  names: SentenceClause['names'],
  scope: FoldLayerScope,
  angle: string
): string {
  const { a, b, c, d, self } = names;
  switch (family) {
    case 'towards':
      return byScope(
        scope,
        () =>
          t(
            'panels:fold.sentence.valleyPartial.towards.all',
            'Valley fold {{a}} towards {{b}}, to {{angle}}.',
            { a, b, angle }
          ),
        (count) =>
          t('panels:fold.sentence.valleyPartial.towards.depth', {
            a,
            b,
            angle,
            count,
            defaultValue_one:
              'Valley fold {{a}} towards {{b}}, folding only the top layer, to {{angle}}.',
            defaultValue_other:
              'Valley fold {{a}} towards {{b}}, folding only the top {{count}} layers, to {{angle}}.',
          }),
        (count) =>
          t('panels:fold.sentence.valleyPartial.towards.flaps', {
            a,
            b,
            angle,
            count,
            defaultValue_one:
              'Valley fold {{a}} towards {{b}}, folding only the flap shown, to {{angle}}.',
            defaultValue_other:
              'Valley fold {{a}} towards {{b}}, folding only the {{count}} flaps shown, to {{angle}}.',
          })
      );
    case 'o4':
      return byScope(
        scope,
        () =>
          t(
            'panels:fold.sentence.valleyPartial.o4.all',
            'Valley fold square to {{b}}, pivoting on {{a}}, to {{angle}}.',
            { a, b, angle }
          ),
        (count) =>
          t('panels:fold.sentence.valleyPartial.o4.depth', {
            a,
            b,
            angle,
            count,
            defaultValue_one:
              'Valley fold square to {{b}}, pivoting on {{a}}, folding only the top layer, to {{angle}}.',
            defaultValue_other:
              'Valley fold square to {{b}}, pivoting on {{a}}, folding only the top {{count}} layers, to {{angle}}.',
          }),
        (count) =>
          t('panels:fold.sentence.valleyPartial.o4.flaps', {
            a,
            b,
            angle,
            count,
            defaultValue_one:
              'Valley fold square to {{b}}, pivoting on {{a}}, folding only the flap shown, to {{angle}}.',
            defaultValue_other:
              'Valley fold square to {{b}}, pivoting on {{a}}, folding only the {{count}} flaps shown, to {{angle}}.',
          })
      );
    case 'o5':
      return byScope(
        scope,
        () =>
          t(
            'panels:fold.sentence.valleyPartial.o5.all',
            'Valley fold, pivoting on {{a}}, turning {{b}} towards {{c}}, to {{angle}}.',
            { a, b, c, angle }
          ),
        (count) =>
          t('panels:fold.sentence.valleyPartial.o5.depth', {
            a,
            b,
            c,
            angle,
            count,
            defaultValue_one:
              'Valley fold, pivoting on {{a}}, turning {{b}} towards {{c}}, folding only the top layer, to {{angle}}.',
            defaultValue_other:
              'Valley fold, pivoting on {{a}}, turning {{b}} towards {{c}}, folding only the top {{count}} layers, to {{angle}}.',
          }),
        (count) =>
          t('panels:fold.sentence.valleyPartial.o5.flaps', {
            a,
            b,
            c,
            angle,
            count,
            defaultValue_one:
              'Valley fold, pivoting on {{a}}, turning {{b}} towards {{c}}, folding only the flap shown, to {{angle}}.',
            defaultValue_other:
              'Valley fold, pivoting on {{a}}, turning {{b}} towards {{c}}, folding only the {{count}} flaps shown, to {{angle}}.',
          })
      );
    case 'o6':
      return byScope(
        scope,
        () =>
          t(
            'panels:fold.sentence.valleyPartial.o6.all',
            'Valley fold {{a}} towards {{b}} and {{c}} towards {{d}}, to {{angle}}.',
            { a, b, c, d, angle }
          ),
        (count) =>
          t('panels:fold.sentence.valleyPartial.o6.depth', {
            a,
            b,
            c,
            d,
            angle,
            count,
            defaultValue_one:
              'Valley fold {{a}} towards {{b}} and {{c}} towards {{d}}, folding only the top layer, to {{angle}}.',
            defaultValue_other:
              'Valley fold {{a}} towards {{b}} and {{c}} towards {{d}}, folding only the top {{count}} layers, to {{angle}}.',
          }),
        (count) =>
          t('panels:fold.sentence.valleyPartial.o6.flaps', {
            a,
            b,
            c,
            d,
            angle,
            count,
            defaultValue_one:
              'Valley fold {{a}} towards {{b}} and {{c}} towards {{d}}, folding only the flap shown, to {{angle}}.',
            defaultValue_other:
              'Valley fold {{a}} towards {{b}} and {{c}} towards {{d}}, folding only the {{count}} flaps shown, to {{angle}}.',
          })
      );
    case 'o7':
      return byScope(
        scope,
        () =>
          t(
            'panels:fold.sentence.valleyPartial.o7.all',
            'Valley fold {{a}} towards {{b}}, square to {{self}}, to {{angle}}.',
            { a, b, self, angle }
          ),
        (count) =>
          t('panels:fold.sentence.valleyPartial.o7.depth', {
            a,
            b,
            self,
            angle,
            count,
            defaultValue_one:
              'Valley fold {{a}} towards {{b}}, square to {{self}}, folding only the top layer, to {{angle}}.',
            defaultValue_other:
              'Valley fold {{a}} towards {{b}}, square to {{self}}, folding only the top {{count}} layers, to {{angle}}.',
          }),
        (count) =>
          t('panels:fold.sentence.valleyPartial.o7.flaps', {
            a,
            b,
            self,
            angle,
            count,
            defaultValue_one:
              'Valley fold {{a}} towards {{b}}, square to {{self}}, folding only the flap shown, to {{angle}}.',
            defaultValue_other:
              'Valley fold {{a}} towards {{b}}, square to {{self}}, folding only the {{count}} flaps shown, to {{angle}}.',
          })
      );
  }
}

function mountainPartial(
  t: TFunction,
  family: PartialSentenceFamily,
  names: SentenceClause['names'],
  scope: FoldLayerScope,
  angle: string
): string {
  const { a, b, c, d, self } = names;
  switch (family) {
    case 'towards':
      return byScope(
        scope,
        () =>
          t(
            'panels:fold.sentence.mountainPartial.towards.all',
            'Mountain fold {{a}} towards {{b}}, to {{angle}}.',
            { a, b, angle }
          ),
        (count) =>
          t('panels:fold.sentence.mountainPartial.towards.depth', {
            a,
            b,
            angle,
            count,
            defaultValue_one:
              'Mountain fold {{a}} towards {{b}}, folding only the bottom layer, to {{angle}}.',
            defaultValue_other:
              'Mountain fold {{a}} towards {{b}}, folding only the bottom {{count}} layers, to {{angle}}.',
          }),
        (count) =>
          t('panels:fold.sentence.mountainPartial.towards.flaps', {
            a,
            b,
            angle,
            count,
            defaultValue_one:
              'Mountain fold {{a}} towards {{b}}, folding only the flap shown, to {{angle}}.',
            defaultValue_other:
              'Mountain fold {{a}} towards {{b}}, folding only the {{count}} flaps shown, to {{angle}}.',
          })
      );
    case 'o4':
      return byScope(
        scope,
        () =>
          t(
            'panels:fold.sentence.mountainPartial.o4.all',
            'Mountain fold square to {{b}}, pivoting on {{a}}, to {{angle}}.',
            { a, b, angle }
          ),
        (count) =>
          t('panels:fold.sentence.mountainPartial.o4.depth', {
            a,
            b,
            angle,
            count,
            defaultValue_one:
              'Mountain fold square to {{b}}, pivoting on {{a}}, folding only the bottom layer, to {{angle}}.',
            defaultValue_other:
              'Mountain fold square to {{b}}, pivoting on {{a}}, folding only the bottom {{count}} layers, to {{angle}}.',
          }),
        (count) =>
          t('panels:fold.sentence.mountainPartial.o4.flaps', {
            a,
            b,
            angle,
            count,
            defaultValue_one:
              'Mountain fold square to {{b}}, pivoting on {{a}}, folding only the flap shown, to {{angle}}.',
            defaultValue_other:
              'Mountain fold square to {{b}}, pivoting on {{a}}, folding only the {{count}} flaps shown, to {{angle}}.',
          })
      );
    case 'o5':
      return byScope(
        scope,
        () =>
          t(
            'panels:fold.sentence.mountainPartial.o5.all',
            'Mountain fold, pivoting on {{a}}, turning {{b}} towards {{c}}, to {{angle}}.',
            { a, b, c, angle }
          ),
        (count) =>
          t('panels:fold.sentence.mountainPartial.o5.depth', {
            a,
            b,
            c,
            angle,
            count,
            defaultValue_one:
              'Mountain fold, pivoting on {{a}}, turning {{b}} towards {{c}}, folding only the bottom layer, to {{angle}}.',
            defaultValue_other:
              'Mountain fold, pivoting on {{a}}, turning {{b}} towards {{c}}, folding only the bottom {{count}} layers, to {{angle}}.',
          }),
        (count) =>
          t('panels:fold.sentence.mountainPartial.o5.flaps', {
            a,
            b,
            c,
            angle,
            count,
            defaultValue_one:
              'Mountain fold, pivoting on {{a}}, turning {{b}} towards {{c}}, folding only the flap shown, to {{angle}}.',
            defaultValue_other:
              'Mountain fold, pivoting on {{a}}, turning {{b}} towards {{c}}, folding only the {{count}} flaps shown, to {{angle}}.',
          })
      );
    case 'o6':
      return byScope(
        scope,
        () =>
          t(
            'panels:fold.sentence.mountainPartial.o6.all',
            'Mountain fold {{a}} towards {{b}} and {{c}} towards {{d}}, to {{angle}}.',
            { a, b, c, d, angle }
          ),
        (count) =>
          t('panels:fold.sentence.mountainPartial.o6.depth', {
            a,
            b,
            c,
            d,
            angle,
            count,
            defaultValue_one:
              'Mountain fold {{a}} towards {{b}} and {{c}} towards {{d}}, folding only the bottom layer, to {{angle}}.',
            defaultValue_other:
              'Mountain fold {{a}} towards {{b}} and {{c}} towards {{d}}, folding only the bottom {{count}} layers, to {{angle}}.',
          }),
        (count) =>
          t('panels:fold.sentence.mountainPartial.o6.flaps', {
            a,
            b,
            c,
            d,
            angle,
            count,
            defaultValue_one:
              'Mountain fold {{a}} towards {{b}} and {{c}} towards {{d}}, folding only the flap shown, to {{angle}}.',
            defaultValue_other:
              'Mountain fold {{a}} towards {{b}} and {{c}} towards {{d}}, folding only the {{count}} flaps shown, to {{angle}}.',
          })
      );
    case 'o7':
      return byScope(
        scope,
        () =>
          t(
            'panels:fold.sentence.mountainPartial.o7.all',
            'Mountain fold {{a}} towards {{b}}, square to {{self}}, to {{angle}}.',
            { a, b, self, angle }
          ),
        (count) =>
          t('panels:fold.sentence.mountainPartial.o7.depth', {
            a,
            b,
            self,
            angle,
            count,
            defaultValue_one:
              'Mountain fold {{a}} towards {{b}}, square to {{self}}, folding only the bottom layer, to {{angle}}.',
            defaultValue_other:
              'Mountain fold {{a}} towards {{b}}, square to {{self}}, folding only the bottom {{count}} layers, to {{angle}}.',
          }),
        (count) =>
          t('panels:fold.sentence.mountainPartial.o7.flaps', {
            a,
            b,
            self,
            angle,
            count,
            defaultValue_one:
              'Mountain fold {{a}} towards {{b}}, square to {{self}}, folding only the flap shown, to {{angle}}.',
            defaultValue_other:
              'Mountain fold {{a}} towards {{b}}, square to {{self}}, folding only the {{count}} flaps shown, to {{angle}}.',
          })
      );
  }
}
