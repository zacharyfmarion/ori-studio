/**
 * The words the sequence chrome says a path with, beyond each step's own
 * (`fold/stepWords`, `fold/stepSentence`): the sheet's sentence, the strip's
 * badges for a step's standing, its branches, where a step committed part way
 * along the path goes, and the moves between steps. One place, so the strip,
 * the Step pane, the keys and the menus name each the same way.
 *
 * Whole sentences per case where word order differs (the sheet's shape and
 * side), as the step sentences are (plan D14). Literal `t()` keys so the
 * extractor sees them. Pure.
 */
import type { TFunction } from 'i18next';
import type { FoldPaper, FoldPaperShape, SheetPoint } from '../document/foldSequenceDocument';
import type { FoldCommitPlacement, FoldPlacementNotice } from '../insert/foldInsertPlacement';
import { foldBlockedNotice } from '../insert/foldInsertWords';
import type { FoldEntryStatus } from './foldSequencePath';

/**
 * Whether a polygon sheet is a regular one: every side the same length and
 * every corner the same distance from its middle, within a millionth of the
 * sheet. The Paper tab made only regular ones; an imported outline may be any.
 */
export function isRegularSheet(points: readonly SheetPoint[]): boolean {
  const n = points.length;
  if (n < 3) return false;
  const cx = points.reduce((sum, [x]) => sum + x, 0) / n;
  const cy = points.reduce((sum, [, y]) => sum + y, 0) / n;
  const sides = points.map(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % n]!;
    return Math.hypot(nx - x, ny - y);
  });
  const radii = points.map(([x, y]) => Math.hypot(x - cx, y - cy));
  const near = (values: number[]) => Math.max(...values) - Math.min(...values) <= 1e-6;
  return near(sides) && near(radii);
}

/** The sheet's shape in a few words, as the Paper tab shows it: "Square", "Rectangle, 1 : 1.414", "Hexagon"… */
export function sheetShapeName(t: TFunction, shape: FoldPaperShape): string {
  switch (shape.kind) {
    case 'square':
      return t('panels:fold.paper.sheetSquare', 'Square');
    case 'rectangle': {
      const [width, height] = shape.aspect;
      const ratio = Math.round((Math.max(width, height) / Math.min(width, height)) * 1000) / 1000;
      return t('panels:fold.paper.sheetRectangle', 'Rectangle, 1 : {{ratio}}', { ratio });
    }
    case 'polygon': {
      const count = shape.points.length;
      return isRegularSheet(shape.points)
        ? t('panels:fold.paper.sheetRegular', {
            count,
            defaultValue_one: 'Regular polygon, {{count}} side',
            defaultValue_other: 'Regular polygon, {{count}} sides',
          })
        : t('panels:fold.paper.sheetPolygon', {
            count,
            defaultValue_one: 'Polygon, {{count}} side',
            defaultValue_other: 'Polygon, {{count}} sides',
          });
    }
  }
}

/** "Start with a square, front side up." */
export function sheetSentence(t: TFunction, paper: FoldPaper): string {
  const back = paper.startSide === 'back';
  switch (paper.shape.kind) {
    case 'square':
      return back
        ? t('panels:fold.sequence.sheetSquareBack', 'Start with a square, back side up.')
        : t('panels:fold.sequence.sheetSquareFront', 'Start with a square, front side up.');
    case 'rectangle':
      return back
        ? t('panels:fold.sequence.sheetRectangleBack', 'Start with a rectangle, back side up.')
        : t('panels:fold.sequence.sheetRectangleFront', 'Start with a rectangle, front side up.');
    case 'polygon': {
      const count = paper.shape.points.length;
      // An imported outline need not be regular: said as the polygon it is.
      if (!isRegularSheet(paper.shape.points)) {
        return back
          ? t('panels:fold.sequence.sheetIrregularBack', {
              count,
              defaultValue_one: 'Start with a polygon of {{count}} side, back side up.',
              defaultValue_other: 'Start with a polygon of {{count}} sides, back side up.',
            })
          : t('panels:fold.sequence.sheetIrregularFront', {
              count,
              defaultValue_one: 'Start with a polygon of {{count}} side, front side up.',
              defaultValue_other: 'Start with a polygon of {{count}} sides, front side up.',
            });
      }
      return back
        ? t('panels:fold.sequence.sheetPolygonBack', {
            count,
            defaultValue_one: 'Start with a regular polygon of {{count}} side, back side up.',
            defaultValue_other: 'Start with a regular polygon of {{count}} sides, back side up.',
          })
        : t('panels:fold.sequence.sheetPolygonFront', {
            count,
            defaultValue_one: 'Start with a regular polygon of {{count}} side, front side up.',
            defaultValue_other: 'Start with a regular polygon of {{count}} sides, front side up.',
          });
    }
  }
}

/** The flat sheet's badge, where a step has its operation's. */
export function sheetBadge(t: TFunction): string {
  return t('panels:fold.sequence.badgeSheet', 'Sheet');
}

/**
 * A step's standing in a word, in place of its operation's badge, for the
 * standings a card's frame shows: broken, changed. Null where the operation's
 * badge stands — an ok step, one still folding, one under a broken step (its
 * own inputs may be fine), and a locked one, whose operation's badge already
 * says it is a newer build's.
 */
export function statusBadge(t: TFunction, status: FoldEntryStatus): string | null {
  switch (status) {
    case 'broken':
      return t('panels:fold.sequence.badgeBroken', 'Broken');
    case 'changed':
      return t('panels:fold.sequence.badgeChanged', 'Changed');
    default:
      return null;
  }
}

/** The step a tool is folding, on its card: landed, or blocked — refused, or not possible here. */
export function pendingBadge(t: TFunction, blocked: boolean): string {
  return blocked
    ? t('panels:fold.sequence.badgeBlocked', 'Blocked')
    : t('panels:fold.sequence.badgePreview', 'Preview');
}

/** The word ahead of the pending step's sentence: what it will be once committed (`foldCommitPlacement`). */
export function pendingTag(t: TFunction, placement: FoldCommitPlacement | null): string {
  return placement === 'insert'
    ? t('panels:fold.sequence.tagInsert', 'Insert')
    : t('panels:fold.sequence.tagNext', 'Next');
}

/** The Step pane's notice of a step being folded that goes in before the next step. */
type FoldInsertNotice = Extract<FoldPlacementNotice, { kind: 'insert' }>;

/**
 * What the Step pane says where the step on screen is not the path's tip
 * (`foldPlacementNotice`; `implementation-plans/fold-insert-step.md`, D8):
 * where the step in hand goes in, named as the folder knows it (this
 * crease, these creases, this fold, this step, this turn); with no step
 * being folded, that a step made here goes in before the next one; or why
 * nothing can be made here. The steps an insert folds again are counted as
 * the refold counts them (`refolds`, turns and other branches included), so
 * the pane and the commit's "Refolding 3 of 19" say one number. Where only
 * turns follow, which have no number, no step after it is named; a turn
 * put in takes no number, and goes in before the next step.
 */
export function foldPlacementSentence(t: TFunction, notice: FoldPlacementNotice): string {
  const { at, total } = notice;
  switch (notice.kind) {
    case 'insert':
      return insertSentence(t, notice);
    case 'next':
      return at === 0
        ? t(
            'panels:fold.step.nextSheet',
            'You are at the flat sheet: a step made here goes in before the next one, and the steps after it fold again on top of it.'
          )
        : t(
            'panels:fold.step.nextStep',
            'You are at step {{at}} of {{total}}: a step made here goes in before the next one, and the steps after it fold again on top of it.',
            { at, total }
          );
    case 'blocked':
      // The tool window's sentence: the pane and the window say one thing.
      return foldBlockedNotice(t, notice.reason).text;
  }
}

/** Where the step being folded goes in, named by what it is. */
function insertSentence(t: TFunction, notice: FoldInsertNotice): string {
  if (!notice.numbered) return turnInsertSentence(t, notice);
  switch (notice.subject) {
    case 'crease':
      return creaseInsertSentence(t, notice);
    case 'creases':
      return repeatInsertSentence(t, notice);
    case 'fold':
      return foldInsertSentence(t, notice);
    case 'step':
      return otherInsertSentence(t, notice);
  }
}

/** Where a precrease goes in (`foldPlacementSentence`): its crease. */
function creaseInsertSentence(
  t: TFunction,
  { at, next, total, later, refolds: count }: FoldInsertNotice
): string {
  const sheet = at === 0;
  if (later.length === 0) {
    return sheet
      ? t(
          'panels:fold.step.insertSheetLast',
          'You are at the flat sheet: this crease goes in as step 1.'
        )
      : t(
          'panels:fold.step.insertStepLast',
          'You are at step {{at}} of {{total}}: this crease goes in as step {{next}}.',
          { at, total, next }
        );
  }
  return sheet
    ? t('panels:fold.step.insertSheet', {
        count,
        defaultValue_one:
          'You are at the flat sheet: this crease goes in as step 1, and the step after it folds again on top of it.',
        defaultValue_other:
          'You are at the flat sheet: this crease goes in as step 1, and the {{count}} steps after it fold again on top of it.',
      })
    : t('panels:fold.step.insertStep', {
        at,
        total,
        next,
        count,
        defaultValue_one:
          'You are at step {{at}} of {{total}}: this crease goes in as step {{next}}, and the step after it folds again on top of it.',
        defaultValue_other:
          'You are at step {{at}} of {{total}}: this crease goes in as step {{next}}, and the {{count}} steps after it fold again on top of it.',
      });
}

/** Where a fold of any family goes in (`foldPlacementSentence`): this fold. */
function foldInsertSentence(
  t: TFunction,
  { at, next, total, later, refolds: count }: FoldInsertNotice
): string {
  const sheet = at === 0;
  if (later.length === 0) {
    return sheet
      ? t(
          'panels:fold.step.insertFoldSheetLast',
          'You are at the flat sheet: this fold goes in as step 1.'
        )
      : t(
          'panels:fold.step.insertFoldStepLast',
          'You are at step {{at}} of {{total}}: this fold goes in as step {{next}}.',
          { at, total, next }
        );
  }
  return sheet
    ? t('panels:fold.step.insertFoldSheet', {
        count,
        defaultValue_one:
          'You are at the flat sheet: this fold goes in as step 1, and the step after it folds again on top of it.',
        defaultValue_other:
          'You are at the flat sheet: this fold goes in as step 1, and the {{count}} steps after it fold again on top of it.',
      })
    : t('panels:fold.step.insertFoldStep', {
        at,
        total,
        next,
        count,
        defaultValue_one:
          'You are at step {{at}} of {{total}}: this fold goes in as step {{next}}, and the step after it folds again on top of it.',
        defaultValue_other:
          'You are at step {{at}} of {{total}}: this fold goes in as step {{next}}, and the {{count}} steps after it fold again on top of it.',
      });
}

/** Where any other numbered step goes in (`foldPlacementSentence`): this step. */
function otherInsertSentence(
  t: TFunction,
  { at, next, total, later, refolds: count }: FoldInsertNotice
): string {
  const sheet = at === 0;
  if (later.length === 0) {
    return sheet
      ? t(
          'panels:fold.step.insertOtherSheetLast',
          'You are at the flat sheet: this step goes in as step 1.'
        )
      : t(
          'panels:fold.step.insertOtherStepLast',
          'You are at step {{at}} of {{total}}: this step goes in as step {{next}}.',
          { at, total, next }
        );
  }
  return sheet
    ? t('panels:fold.step.insertOtherSheet', {
        count,
        defaultValue_one:
          'You are at the flat sheet: this step goes in as step 1, and the step after it folds again on top of it.',
        defaultValue_other:
          'You are at the flat sheet: this step goes in as step 1, and the {{count}} steps after it fold again on top of it.',
      })
    : t('panels:fold.step.insertOtherStep', {
        at,
        total,
        next,
        count,
        defaultValue_one:
          'You are at step {{at}} of {{total}}: this step goes in as step {{next}}, and the step after it folds again on top of it.',
        defaultValue_other:
          'You are at step {{at}} of {{total}}: this step goes in as step {{next}}, and the {{count}} steps after it fold again on top of it.',
      });
}

/** Where a turn goes in (`foldPlacementSentence`): it takes no number, so before the next step. */
function turnInsertSentence(t: TFunction, { at, total, refolds: count }: FoldInsertNotice): string {
  return at === 0
    ? t('panels:fold.step.insertTurnSheet', {
        count,
        defaultValue_one:
          'You are at the flat sheet: this turn goes in before the next step, and the step after it folds again.',
        defaultValue_other:
          'You are at the flat sheet: this turn goes in before the next step, and the {{count}} steps after it fold again.',
      })
    : t('panels:fold.step.insertTurnStep', {
        at,
        total,
        count,
        defaultValue_one:
          'You are at step {{at}} of {{total}}: this turn goes in before the next step, and the step after it folds again.',
        defaultValue_other:
          'You are at step {{at}} of {{total}}: this turn goes in before the next step, and the {{count}} steps after it fold again.',
      });
}

/** Where a Repeat of precreases goes in (`foldPlacementSentence`): its creases, as one step. */
function repeatInsertSentence(
  t: TFunction,
  { at, next, total, later, refolds: count }: FoldInsertNotice
): string {
  const sheet = at === 0;
  if (later.length === 0) {
    return sheet
      ? t(
          'panels:fold.step.insertRepeatSheetLast',
          'You are at the flat sheet: these creases go in as step 1.'
        )
      : t(
          'panels:fold.step.insertRepeatStepLast',
          'You are at step {{at}} of {{total}}: these creases go in as step {{next}}.',
          { at, total, next }
        );
  }
  return sheet
    ? t('panels:fold.step.insertRepeatSheet', {
        count,
        defaultValue_one:
          'You are at the flat sheet: these creases go in as step 1, and the step after it folds again on top of them.',
        defaultValue_other:
          'You are at the flat sheet: these creases go in as step 1, and the {{count}} steps after it fold again on top of them.',
      })
    : t('panels:fold.step.insertRepeatStep', {
        at,
        total,
        next,
        count,
        defaultValue_one:
          'You are at step {{at}} of {{total}}: these creases go in as step {{next}}, and the step after it folds again on top of them.',
        defaultValue_other:
          'You are at step {{at}} of {{total}}: these creases go in as step {{next}}, and the {{count}} steps after it fold again on top of them.',
      });
}

/** "Branch 2 of 3", or "2 / 3" where room is short. */
export function branchReadout(t: TFunction, index: number, count: number, short: boolean): string {
  return short
    ? t('panels:fold.sequence.branchShort', '{{n}} / {{total}}', { n: index + 1, total: count })
    : t('panels:fold.sequence.branch', 'Branch {{n}} of {{total}}', { n: index + 1, total: count });
}

/** What stands for a step's sentence where there is none to show. */
export function stepPlaceholder(t: TFunction): string {
  return t('panels:fold.sequence.placeholder', 'Fold the sheet to make step 1.');
}

/** The strip's accessible name. */
export function stripLabel(t: TFunction): string {
  return t('panels:fold.sequence.stripLabel', 'Steps');
}

/** The branches row's accessible name. */
export function branchesLabel(t: TFunction): string {
  return t('panels:fold.sequence.branchesLabel', 'Branches at this step');
}

/** The moves between steps, as the chevrons, the menu and the keys name them. */
export function moveLabel(
  t: TFunction,
  move: 'previous' | 'next' | 'previousBranch' | 'nextBranch'
): string {
  switch (move) {
    case 'previous':
      return t('panels:fold.sequence.previousStep', 'Previous step');
    case 'next':
      return t('panels:fold.sequence.nextStep', 'Next step');
    case 'previousBranch':
      return t('panels:fold.sequence.previousBranch', 'Previous branch');
    case 'nextBranch':
      return t('panels:fold.sequence.nextBranch', 'Next branch');
  }
}

/** How many steps fold, for the header: "3 steps". */
export function stepCountLabel(t: TFunction, count: number): string {
  return t('panels:fold.sequence.stepCount', {
    count,
    defaultValue_one: '{{count}} step',
    defaultValue_other: '{{count}} steps',
  });
}

/** What the strip says under its caption while the replay is under way, or after it stopped short. */
export function replayNote(
  t: TFunction,
  progress: { replaying: boolean; activeSettled: number; activeTotal: number },
  failed: boolean
): string {
  if (failed) return t('panels:fold.sequence.replayFailed', 'The steps could not all be folded.');
  if (!progress.replaying || progress.activeSettled >= progress.activeTotal) return '';
  return t('panels:fold.sequence.replaying', 'Folding the steps… {{done}} of {{total}}', {
    done: progress.activeSettled,
    total: progress.activeTotal,
  });
}
