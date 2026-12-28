/**
 * Where a flow step's number goes when its diagram sets numbers by the
 * drawing (`DiagramPageSetup.stepNumbers` `'ink'`,
 * `implementation-plans/step-number-placement.md`): a fixed gap from the top
 * left of what its picture draws (`pictureInk.ts`), however far that is
 * inside the picture's frame.
 *
 * 1. Its left edge goes to the leftmost ink in the top half of the ink's
 *    height, so a low stroke out on the left — an arrow's tail — never sets it.
 * 2. It starts {@link NUMBER_INK_GAP_MM} over the highest ink and drops until
 *    its box, grown by the gap, meets ink: its baseline stands the gap over
 *    the highest ink within the gap of its box either side. The ink at its
 *    left edge is under it, so it always stops within the ink's top half.
 *
 * The rule a saved diagram says is the rule it is drawn by, for good: a
 * different rule is a new value of the setting, never a change here.
 *
 * Pure: geometry in, a place out.
 */
import { inkLeftBetween, inkTopBetween, type PictureInk } from './pictureInk';

/**
 * How far a number stands from its drawing's ink, mm: Zach, 2026-12-08, "Lets
 * do 5", over 2, 4 and 6; 2026-12-09, 4. Changed here rather than as a new
 * value of the setting because 5 had reached only the web, that day, and no
 * release.
 */
export const NUMBER_INK_GAP_MM = 4;

/** A step number as set: its advance width, and how far its figures reach above and below its baseline, mm. */
export interface SetNumber {
  width: number;
  above: number;
  below: number;
}

/** Where a number goes by its drawing: its left edge, its baseline, and the height of the ink under it. */
export interface NumberPlace {
  x: number;
  baseline: number;
  contact: number;
}

/**
 * Where a number set as `number` goes by the drawing whose ink is `ink`, in
 * the ink's own frame: its left edge, its baseline, and the height of the ink
 * it stands over (`contact`), the gap and its figures' foot under its
 * baseline. Null where nothing is drawn, for the box's corner to place it.
 */
export function numberByInk(
  ink: PictureInk,
  number: SetNumber,
  gap: number = NUMBER_INK_GAP_MM
): NumberPlace | null {
  const bounds = ink.bounds;
  if (!bounds) return null;
  const middle = bounds.minY + (bounds.maxY - bounds.minY) / 2;
  const left = inkLeftBetween(ink, bounds.minY, middle);
  if (left === null) return null;
  const top = inkTopBetween(ink, left - gap, left + number.width + gap);
  if (top === null) return null;
  return { x: left, baseline: top - gap - number.below, contact: top };
}

/**
 * How much room a number placed at `baseline` takes over the top of the
 * picture whose top is at `pictureTop`, mm: none where it drops into the
 * picture's own room.
 */
export function numberRoomOver(baseline: number, number: SetNumber, pictureTop: number): number {
  return Math.max(0, pictureTop - (baseline - number.above));
}
