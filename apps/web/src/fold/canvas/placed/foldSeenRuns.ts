/**
 * Where along a line on a 3D state's paper the eye sees it: what a plane's
 * landmark lines keep (`foldSeenLandmarks`) and what Repeat's axes draw
 * (`fold/repeat/repeatCanvasPlaced.ts`). Whether a point of paper is seen is
 * a question of the frame on screen (`FoldPlacedMap.visibleOn`), asked point
 * by point, so a line is sampled and each change between two samples
 * narrowed down by halving: a stretch covered by less than a sample's gap
 * can be missed, and an edge is placed to within a sixteenth of a gap.
 *
 * Pure: no React, no store, no engine.
 */

/** Samples along each stretch, before the changes between them are narrowed down. */
export const FOLD_SEEN_SAMPLES = 8;
/** How many halvings narrow down where a line passes behind other paper. */
export const FOLD_SEEN_HALVINGS = 4;

/**
 * The runs of the stretch `[from, to]` where `seen` holds, as parameters along
 * it, in order: `seen` sampled at {@link FOLD_SEEN_SAMPLES} equal steps, each
 * change narrowed down by {@link FOLD_SEEN_HALVINGS} halvings.
 */
export function foldSeenRuns(seen: (t: number) => boolean, from: number, to: number): [number, number][] {
  const runs: [number, number][] = [];
  const ts = Array.from({ length: FOLD_SEEN_SAMPLES + 1 }, (_, k) => from + ((to - from) * k) / FOLD_SEEN_SAMPLES);
  const shown = ts.map(seen);
  // Where it changes between two samples, halve the gap toward the change.
  const edge = (a: number, b: number, aShown: boolean): number => {
    let lo = a;
    let hi = b;
    for (let k = 0; k < FOLD_SEEN_HALVINGS; k += 1) {
      const mid = (lo + hi) / 2;
      if (seen(mid) === aShown) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  let start: number | null = shown[0] ? from : null;
  for (let k = 1; k < ts.length; k += 1) {
    if (shown[k] === shown[k - 1]) continue;
    const at = edge(ts[k - 1]!, ts[k]!, shown[k - 1]!);
    if (shown[k]) start = at;
    else if (start !== null) {
      runs.push([start, at]);
      start = null;
    }
  }
  if (start !== null) runs.push([start, to]);
  return runs;
}
