/**
 * Where along a line on a 3D state's paper the eye sees it: what a plane's
 * landmark lines keep (`foldSeenLandmarks`) and what Repeat's axes draw
 * (`fold/repeat/repeatCanvasPlaced.ts`). Whether a point of paper is seen is
 * a question of the frame on screen (`FoldPlacedMap.visibleOn`), asked point
 * by point, so a line is sampled and each change between two samples
 * narrowed down by halving: an edge is placed to within a sixteenth of a gap.
 *
 * Sampled evenly alone, a stretch covered by less than a sample's gap can be
 * missed. A caller that knows where what covers the line can change — where
 * the outline of other paper, as drawn, crosses it — names those places
 * (`breaks`): every stretch between two of them is sampled, so no paper in
 * front is missed however narrow, and an edge narrowed down to one of them
 * is placed there exactly. Repeat's axes do, since an axis drawn across a
 * narrow flap in front lands on paper it is not on.
 *
 * Pure: no React, no store, no engine.
 */

/** Samples along each stretch, before the changes between them are narrowed down. */
export const FOLD_SEEN_SAMPLES = 8;
/** How many halvings narrow down where a line passes behind other paper. */
export const FOLD_SEEN_HALVINGS = 4;
/** Two places along a stretch this near, as a share of it, are one. */
const ONE_PLACE = 1e-9;

/**
 * Where `[from, to]` is sampled: {@link FOLD_SEEN_SAMPLES} equal steps and
 * each of `inside` (sorted, strictly inside it), with a sample between every
 * two neighbours once there are any, so each stretch between two breaks
 * holds one.
 */
function samplesOver(from: number, to: number, inside: readonly number[]): number[] {
  const even = Array.from(
    { length: FOLD_SEEN_SAMPLES + 1 },
    (_, k) => from + ((to - from) * k) / FOLD_SEEN_SAMPLES
  );
  if (inside.length === 0) return even;
  const near = Math.abs(to - from) * ONE_PLACE;
  const ts: number[] = [];
  for (const t of [...even, ...inside].sort((a, b) => a - b)) {
    const last = ts.at(-1);
    if (last !== undefined && t - last <= near) continue;
    if (last !== undefined) ts.push((last + t) / 2);
    ts.push(t);
  }
  return ts;
}

/**
 * The runs of the stretch `[from, to]` where `seen` holds, as parameters along
 * it, in order: `seen` sampled at {@link FOLD_SEEN_SAMPLES} equal steps, and
 * between every two `breaks` (see the module notes), each change narrowed
 * down by {@link FOLD_SEEN_HALVINGS} halvings, to the break it holds if any.
 */
export function foldSeenRuns(
  seen: (t: number) => boolean,
  from: number,
  to: number,
  breaks: readonly number[] = []
): [number, number][] {
  const runs: [number, number][] = [];
  const inside = breaks.filter((t) => t > from && t < to).sort((a, b) => a - b);
  const ts = samplesOver(from, to, inside);
  const shown = ts.map(seen);
  // Where it changes between two samples, halve the gap toward the change: a break the change is narrowed down
  // to is where it is, since what covers the line changes only at one.
  const edge = (a: number, b: number, aShown: boolean): number => {
    let lo = a;
    let hi = b;
    for (let k = 0; k < FOLD_SEEN_HALVINGS; k += 1) {
      const mid = (lo + hi) / 2;
      if (seen(mid) === aShown) lo = mid;
      else hi = mid;
    }
    return inside.find((t) => t >= lo && t <= hi) ?? (lo + hi) / 2;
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
