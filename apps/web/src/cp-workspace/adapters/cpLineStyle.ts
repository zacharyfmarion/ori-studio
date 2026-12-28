/**
 * Bind the ported Oriedita line-style rules (`lib/oristudioCpLineStyle`) to the
 * theme and the GPU scene: the rules say *which* ink a crease takes, this says
 * what that ink is in the current theme.
 */
import { cpLineStyleColorKind, type OristudioCpLineStyle } from '../../lib/creasePatternViewport';
import {
  cpLineDrawLayer,
  cpLineStyleDashSlot,
  cpLineStyleInk,
} from '../../lib/oristudioCpLineStyle';
import { readCssVarColor } from '../renderer/cssColor';
import type { Rgba } from '../renderer/types';
import { resolveCpLineColor } from './cpLineColor';

/** How one crease is painted: its resolved stroke colour and dash slot. */
export interface CpLineAppearance {
  color: Rgba;
  dashSlot: number;
  /**
   * The layer it is painted in, back to front (`cpLineDrawLayer`). Absent puts
   * every line in one layer, painted in document order.
   */
  layer?: number;
  /** Its stroke width over the pattern's line width; absent is 1. */
  widthMul?: number;
  /**
   * Not painted at all, unless selected: the selection draws over it as it
   * draws over anything else, so a hidden line that is picked still shows.
   */
  hidden?: boolean;
}

/** How Edit draws its aux lines: their width over Line width, and whether at all. */
export interface CpAuxLineView {
  widthMul: number;
  visible: boolean;
}

/**
 * What a surface that draws Edit's own look adds to the line style: Oriedita's
 * paint layers, and Edit's aux lines as the View pane sets them.
 *
 * Opt-in, because painting by layer puts a line's stroke somewhere other than
 * its own index — a surface that reads the strokes back by line (the
 * References view recolours them by id) keeps document order by leaving it out.
 */
export interface CpEditLineLook {
  aux: CpAuxLineView;
}

/** Ori Studio's black crease ink — the theme token `Black0` creases paint with. */
const INK_COLOR_VAR = '--fold-border';
const INK_FALLBACK: Rgba = [0.067, 0.078, 0.09, 1];
/** The theme's stand-in for Oriedita `GREY_10`: its ink, washed toward the canvas. */
const GREY_COLOR_VAR = '--fold-monochrome-valley';
const GREY_FALLBACK: Rgba = [0.635, 0.635, 0.635, 1];

/**
 * Build the per-crease appearance resolver for a line style, reading the ink and
 * grey off `styleRoot` (any element inheriting the theme) so the WebGL colours
 * stay tied to the same tokens the rest of the surface paints with.
 *
 * With `editLook`, every appearance carries Oriedita's paint layer, and an aux
 * line's carries the look's width and visibility.
 */
export function createCpLineAppearanceResolver(
  style: OristudioCpLineStyle,
  mode: 'mvf' | 'agrh',
  styleRoot: Element,
  editLook?: CpEditLineLook
): (color: string) => CpLineAppearance {
  const ink = readCssVarColor(styleRoot, INK_COLOR_VAR, INK_FALLBACK);
  const grey = readCssVarColor(styleRoot, GREY_COLOR_VAR, GREY_FALLBACK);
  const inkFor = (color: string): Rgba => {
    switch (cpLineStyleInk(style, color)) {
      case 'black':
        return ink;
      case 'grey':
        return grey;
      case 'own':
        return resolveCpLineColor(color, mode, styleRoot);
    }
  };
  return (color) => {
    const appearance: CpLineAppearance = {
      color: inkFor(color),
      dashSlot: cpLineStyleDashSlot(style, color),
    };
    if (!editLook) return appearance;
    appearance.layer = cpLineDrawLayer(color);
    if (cpLineStyleColorKind(color) === 'aux') {
      appearance.widthMul = editLook.aux.widthMul;
      appearance.hidden = !editLook.aux.visible;
    }
    return appearance;
  };
}
