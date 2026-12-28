/**
 * Whether the start screen is dressed for the holidays on `date`: from 1 December to
 * New Year's Day, by the reader's own calendar. The decorations are up then, and the
 * holiday models are on show (`startFigures.ts`).
 *
 * A rule rather than a switch somebody flips, because the desktop app ships the same
 * screen and an old build has to take its own decorations down.
 *
 * Free of React and of the DOM: the prerendered page's body script asks it too
 * (`seo/staticPaintBody.ts`), and the two have to agree.
 */
export function isFestiveSeason(date: Date): boolean {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() === 1);
}
