/**
 * A picture with a line for every crease says at length, of each, what it is
 * drawn in. Of those that follow one another in the same pen it is said once
 * here, which halves the picture. Each is drawn on its own as before: as one
 * path they would be thinner still, but a browser loses some of the thin lines
 * of a long path where the picture is small.
 *
 * Pure.
 */

const ENDS = ['x1', 'y1', 'x2', 'y2'].map((name) => `${name}="[^"]*"`).join(' ');
/** All that the app's own painter says of a line (`lib/paper/paperSvg.ts`), and no more: what else a line says of itself may be of no use to a group. */
const PEN =
  '(?: stroke="[^"]*" stroke-width="[^"]*" stroke-linecap="[^"]*"(?: stroke-dasharray="[^"]*" stroke-dashoffset="[^"]*")?)';
const RUN = new RegExp(`<line ${ENDS}(${PEN})/>(?:\\s*<line ${ENDS}\\1/>)+`, 'g');
const LINE = /x1="([^"]*)" y1="([^"]*)" x2="([^"]*)" y2="([^"]*)"/g;

export const withPensShared = (svg: string): string =>
  svg.replace(RUN, (run: string, pen: string) => {
    const lines = [...run.matchAll(LINE)].map(
      ([, x1, y1, x2, y2]) => `<path d="M${x1},${y1}L${x2},${y2}"/>`
    );
    return `<g fill="none"${pen}>${lines.join('')}</g>`;
  });
