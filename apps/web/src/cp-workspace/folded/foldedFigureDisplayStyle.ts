/**
 * Which styles a folded figure has, and the one a refold leaves it in.
 *
 * Paper draws a flat fold's layers in their order. A fold that found no order
 * has no Paper picture, and lands see-through (X-ray), as Oriedita shows it;
 * X-ray and Wireframe need no order. A 3D figure is drawn here rather than by
 * the kernel, and has them all.
 *
 * Pure.
 */
import type { TFunction } from 'i18next';
import type {
  OristudioCpFoldedFigureDisplayStyle,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import { FOLDED_FIGURE_STYLE_CHOICES, isFolded3dFigure } from './foldedFigureCapabilities';
import { foldedFigureHasLayerOrder } from './foldedFigureState';

/** Why a figure can't be drawn in `style`, as the control says it, or null when it can. */
export function foldedFigureStyleBlock(
  figure: OristudioCpFoldedFigureEntry,
  style: OristudioCpFoldedFigureDisplayStyle,
  t: TFunction
): string | null {
  if (style !== 'Paper5' || isFolded3dFigure(figure)) return null;
  if (foldedFigureHasLayerOrder(figure) !== false) return null;
  return t(
    'panels:cpProperties.folded.paperNeedsLayerOrder',
    'This fold has no layer order, so it can’t be drawn as paper'
  );
}

/**
 * The style a refolded figure is drawn in, its new fold having landed in
 * `landed`. Paper goes where the fold does, and so does the X-ray its last
 * fold left it in, so mending the creases brings Paper back. A Wireframe or
 * X-ray picked for the figure stays, and is marked as picked: on a fold that
 * lands in X-ray itself, nothing else tells the two apart at the next refold.
 */
export function refoldedDisplayStyle(
  figure: Pick<OristudioCpFoldedFigureEntry, 'displayStyle' | 'displayStylePicked' | 'snapshot'>,
  landed: OristudioCpFoldedFigureDisplayStyle
): Pick<OristudioCpFoldedFigureEntry, 'displayStyle' | 'displayStylePicked'> {
  const { displayStyle } = figure;
  const picked =
    displayStyle !== 'Paper5' &&
    // An old file may hold a style no longer offered, which nothing draws.
    FOLDED_FIGURE_STYLE_CHOICES.includes(displayStyle) &&
    (figure.displayStylePicked || displayStyle !== figure.snapshot?.display_style);
  return picked
    ? { displayStyle, displayStylePicked: true }
    : { displayStyle: landed, displayStylePicked: undefined };
}
