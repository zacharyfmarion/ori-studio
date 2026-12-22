/**
 * Whether the start screen's holiday decorations are up on `date`: from 1 December to
 * 6 January, by the reader's own calendar.
 *
 * A rule rather than a switch somebody flips, because the desktop app ships the same
 * screen and an old build has to take its own decorations down.
 *
 * Free of React and of the DOM: the prerendered page's body script asks it too
 * (`seo/staticPaintBody.ts`), and the two have to agree.
 */
export function isFestiveSeason(date: Date): boolean {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() <= 6);
}
