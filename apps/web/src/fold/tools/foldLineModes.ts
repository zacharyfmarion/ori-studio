/**
 * How Fold locates a fold's line — an axiom, a line drawn freely, or a crease
 * already there — and what each is called: the line modes, apart from the
 * tools that use them, so another surface that locates a line the same way
 * (the Diagram's Line tool, implementation-plans/annotate-axiom-line-mode.md)
 * says it in the same words without loading Fold's tools.
 *
 * React-free and store-free.
 */
import type { TFunction } from 'i18next';
import { axiomPhrase, type FoldAxiom } from '../../lib/foldSentences/axiomPhrases';

/** How a fold's line is located: an axiom, a line drawn freely, or a crease already there (D3 "existing crease"). */
export type FoldLineModeId =
  | 'axiom-1'
  | 'axiom-2'
  | 'axiom-3'
  | 'axiom-4'
  | 'axiom-5'
  | 'axiom-6'
  | 'axiom-7'
  | 'free'
  | 'crease';

/** The line modes in the order every surface lists them (plan D14). */
export const FOLD_LINE_MODES: readonly FoldLineModeId[] = [
  'axiom-1',
  'axiom-2',
  'axiom-3',
  'axiom-4',
  'axiom-5',
  'axiom-6',
  'axiom-7',
  'free',
  'crease',
];

export function isFoldLineMode(value: string): value is FoldLineModeId {
  return (FOLD_LINE_MODES as readonly string[]).includes(value);
}

/** The axiom a line mode is, or null for a free line and an existing crease. */
export function lineModeAxiom(mode: FoldLineModeId): FoldAxiom | null {
  switch (mode) {
    case 'axiom-1':
      return 1;
    case 'axiom-2':
      return 2;
    case 'axiom-3':
      return 3;
    case 'axiom-4':
      return 4;
    case 'axiom-5':
      return 5;
    case 'axiom-6':
      return 6;
    case 'axiom-7':
      return 7;
    case 'free':
    case 'crease':
      return null;
  }
}

export function lineModeLabel(t: TFunction, mode: FoldLineModeId): string {
  const axiom = lineModeAxiom(mode);
  if (axiom !== null) {
    return t('tools:fold.line.axiom', 'Axiom {{number}}: {{phrase}}', {
      number: axiom,
      phrase: axiomPhrase(t, axiom),
    });
  }
  return mode === 'free'
    ? t('tools:fold.line.free', 'Free line')
    : t('tools:fold.line.crease', 'Existing crease');
}

/** What a line mode locates, in a line: the rail's tooltip and the phone sheet's row. */
export function lineModeDescription(t: TFunction, mode: FoldLineModeId): string {
  switch (mode) {
    case 'axiom-1':
      return t('tools:fold.line.axiom1Help', 'The line through two points.');
    case 'axiom-2':
      return t('tools:fold.line.axiom2Help', 'The line that folds one point onto another.');
    case 'axiom-3':
      return t(
        'tools:fold.line.axiom3Help',
        'The line that folds one edge or crease onto another.'
      );
    case 'axiom-4':
      return t(
        'tools:fold.line.axiom4Help',
        'The line through a point, perpendicular to an edge or crease.'
      );
    case 'axiom-5':
      return t(
        'tools:fold.line.axiom5Help',
        'The line through a pivot that folds a point onto an edge or crease.'
      );
    case 'axiom-6':
      return t(
        'tools:fold.line.axiom6Help',
        'The line that folds two points onto two edges or creases at once.'
      );
    case 'axiom-7':
      return t(
        'tools:fold.line.axiom7Help',
        'The line that folds a point onto an edge or crease, perpendicular to another.'
      );
    case 'free':
      return t('tools:fold.line.freeHelp', 'A line drawn anywhere, with no reference.');
    case 'crease':
      return t(
        'tools:fold.line.creaseHelp',
        'A crease or folded edge already there: refold a precrease, or unfold a flap.'
      );
  }
}
