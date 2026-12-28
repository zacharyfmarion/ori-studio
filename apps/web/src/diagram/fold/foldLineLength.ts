/**
 * How long a fold line must be to read as a mountain or a valley fold, and
 * not as a lone dash.
 *
 * Pure, and light: the document's own edits ask it too.
 */
import { BUILT_IN_PAPER_PRESETS } from '../../lib/paper/paperPresets';
import { PT_PER_MM } from '../../lib/paper/paperSvg';
import { mmInPictureUnits, SMALLEST_PRINTED_PICTURE } from '../annotate/canvasInk';

export type LineKind = 'valley-line' | 'mountain-line';

/** How many whole cycles of its dash a fold line shows, at least. */
export const LINE_CYCLES = 2;

/** A pen's dash period, in pt: as `centredDashOffset` repeats it. */
function periodPt(pen: { width: number; dash: readonly number[] | null }): number {
  const runs = pen.dash ?? [];
  const sum = runs.reduce((total, run) => total + run, 0);
  return (runs.length % 2 === 1 ? 2 * sum : sum) * pen.width;
}

/**
 * The shortest a line of `kind` shows {@link LINE_CYCLES} whole cycles of its
 * dash at `print` of the 50 mm frame — the smallest print unless another is
 * asked for — in picture units: in the widest of the built-in styles' pens
 * for it (the Default's 0.825 pt; the Diagram's 0.75 pt needs a tenth less).
 */
export function leastLineLength(kind: LineKind, print = SMALLEST_PRINTED_PICTURE): number {
  const pt = Math.max(
    ...BUILT_IN_PAPER_PRESETS.map(({ style }) =>
      periodPt(kind === 'valley-line' ? style.valleyDiagramCreases : style.mountainDiagramCreases)
    )
  );
  return mmInPictureUnits((LINE_CYCLES * pt) / PT_PER_MM) / print;
}
