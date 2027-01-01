/**
 * The steps' small pictures, with the paper in the reader's color. The file has
 * each of them once, in the ordinary page that is there for where no script runs.
 */
import type { Hex } from '../../../lib/paper/paperStyle';
import { withPaperColor, type PaperSide } from '../../player/paperFills';
import { svgDataUrl } from '../../player/stagePictures';

const SVG_URL = 'data:image/svg+xml;charset=utf-8,';

/** `urls` are as they were drawn, with the `side` of their paper in `drawn`. */
export function stepPictures(
  urls: readonly (string | null)[],
  { side, drawn }: { side: PaperSide; drawn: Hex }
): (step: number, color: Hex) => string | null {
  return (step, color) => {
    const url = urls[step] ?? null;
    // A photo keeps its own colors.
    if (!url?.startsWith(SVG_URL) || color === drawn) return url;
    return svgDataUrl(withPaperColor(decodeURIComponent(url.slice(SVG_URL.length)), side, color));
  };
}
