import { START_FIGURES } from '../../components/start/startFigures';

/**
 * What the origami folding page's pictures are, for the components that show them. The
 * pictures themselves are made by `scripts/capture-fold-page-figures.mjs`;
 * `foldPageFigures.test.ts` reads the files and fails when they and the numbers here
 * disagree.
 */

export const FOLD_PAGE_ART = '/fold-page/';

/** What a state of the sequence the hero folds is: the sheet, or the step that made it. */
export type SequenceStepKind = 'sheet' | 'precrease' | 'valley' | 'mountain' | 'outsideReverse';

export interface SequenceState {
  kind: SequenceStepKind;
  /** The longer side of the folded paper's picture, in the strip's units, rounded up. */
  extent: number;
}

/**
 * The sequence the hero folds, a swan, as two strips with one cell per state: the folded
 * paper, and its crease pattern with the step's own creases dashed. Every cell is one
 * size, and each picture is in the middle of its cell at the sheet's scale, so the paper
 * keeps its size as it folds.
 */
export const SEQUENCE_STRIP = {
  folded: `${FOLD_PAGE_ART}swan-folded.svg`,
  pattern: `${FOLD_PAGE_ART}swan-pattern.svg`,
  cellWidth: 176,
  cellHeight: 176,
  /** The sheet, then the six steps that fold it. */
  states: [
    { kind: 'sheet', extent: 176 },
    { kind: 'precrease', extent: 176 },
    { kind: 'valley', extent: 176 },
    { kind: 'valley', extent: 176 },
    { kind: 'mountain', extent: 176 },
    { kind: 'outsideReverse', extent: 143 },
    { kind: 'outsideReverse', extent: 143 },
  ],
} as const satisfies {
  folded: string;
  pattern: string;
  cellWidth: number;
  cellHeight: number;
  states: readonly SequenceState[];
};

/**
 * A fold with a tool of its own, by its picture's file: the fold as a diagram step, then
 * the paper it leaves.
 */
export const NAMED_FOLD_IDS = [
  'inside-reverse',
  'outside-reverse',
  'squash',
  'petal',
  'rabbit-ear',
  'crimp',
  'swivel',
  'collapse',
] as const;

export type NamedFoldId = (typeof NAMED_FOLD_IDS)[number];

/** Something done to a whole sequence, by its picture's file: the paper before it and after. */
export const SEQUENCE_PICTURE_IDS = ['repeat', 'unfold', 'import'] as const;

export type FoldPairId = NamedFoldId | (typeof SEQUENCE_PICTURE_IDS)[number];

/** The size every such picture is drawn at: two papers side by side, an arrow between them. */
export const FOLD_PAIR_SIZE = { width: 420, height: 190 } as const;

export function foldPairSrc(name: FoldPairId): string {
  return `${FOLD_PAGE_ART}${name}.svg`;
}

const TREE_CARD_ID = 'christmas-tree-card';

/**
 * The Christmas Tree Card, a published model the page shows with its designer's leave: the
 * Fold workspace on the last step of its sequence, and the first page of its diagram. The
 * start screen shows it too, and knows whose it is.
 */
export const TREE_CARD = {
  id: TREE_CARD_ID,
  model: 'Christmas Tree Card',
  designer: START_FIGURES[TREE_CARD_ID].designer.name,
  /** Where its designer offers the diagram. */
  url: START_FIGURES[TREE_CARD_ID].diagram.href,
  /** The window's file under `landing/`, as `LandingFigure` names one. */
  window: 'fold-page-tree-card',
  page: {
    src: `${FOLD_PAGE_ART}tree-card-diagram-page.webp`,
    width: 840,
    height: 1188,
  },
} as const;
