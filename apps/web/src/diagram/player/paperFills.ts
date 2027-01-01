/**
 * The paper in a recorded picture, marked so that a reader can have it in
 * another color: each face that is filled with the paper's own color says which
 * side of it that is, and how lit. Told by their color alone, gray lines and
 * white sides would pass for gray paper.
 *
 * Pure.
 */
import { shadeColor } from '@treemaker/origami-simulator';
import type { Hex, PaperStyle } from '../../lib/paper/paperStyle';
import { hexToUnitRgb, unitRgbToHex } from '../../lib/paper/paperStyleResolve';
import { wcagContrast } from '../../themes/paperBack';

export type PaperColors = PaperStyle['paper'];
export type PaperSide = keyof PaperColors;

/** The side a reader can have in another color: the one with the color, where the other is white. */
export const coloredSide = ({ front, back }: PaperColors): PaperSide =>
  wcagContrast(front, '#ffffff') > wcagContrast(back, '#ffffff') ? 'front' : 'back';

/**
 * Paper in colors that nothing else of a diagram is drawn in, for a picture to
 * find its faces by. Not the brightest, as a lit face is brighter than its paper.
 */
export const FINDING_COLORS: PaperColors = { front: '#c800c8', back: '#00c8c8' };
const FINDING_LIGHT = 200;

const FILLED = /<[a-z]+ [^>]*?fill="(#[0-9a-f]{6})"[^>]*>/gi;
const MARKED = /<([a-z]+) data-paper="(front|back) (\d+)"([^>]*)>/gi;

/** Which side of paper in the finding colors a fill is, and how lit in percent. */
function faceOf(fill: string): { side: PaperSide; light: number } | null {
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(fill.slice(k, k + 2), 16)) as [
    number,
    number,
    number,
  ];
  const light = Math.round((100 * b) / FINDING_LIGHT);
  if (b < 8) return null;
  if (g === 0 && r === b) return { side: 'front', light };
  return r === 0 && g === b ? { side: 'back', light } : null;
}

/** `svg` with its paper marked; `found` is the same picture with its paper in the finding colors. */
export function withPaperMarked(svg: string, found: string): string {
  const faces = [...found.matchAll(FILLED)].map(([, fill]) => faceOf(fill!.toLowerCase()));
  // Another picture altogether: it keeps its color rather than have something else take a new one.
  if ([...svg.matchAll(FILLED)].length !== faces.length) return svg;
  let k = -1;
  return svg.replace(FILLED, (tag) => {
    const face = faces[(k += 1)];
    return face ? tag.replace(' ', ` data-paper="${face.side} ${face.light}" `) : tag;
  });
}

/** A marked picture with one side of its paper in another color, its outline that closes the seams too. */
export function withPaperColor(svg: string, side: PaperSide, color: Hex): string {
  const paper = hexToUnitRgb(color);
  return svg.replace(MARKED, (tag, _name, of: string, light: string) => {
    if (of !== side) return tag;
    const fill = /fill="(#[0-9a-f]{6})"/i.exec(tag)![1]!;
    const lit = unitRgbToHex(shadeColor(paper, Number(light) / 100));
    return tag.replaceAll(`"${fill}"`, `"${lit}"`);
  });
}
