/**
 * The measures every capture shares, so a crease pattern, the flat model it
 * folds into and its 3D form come out at one scale, and are stored alike.
 *
 * Pure.
 */
import { foldedFigureUserPerModelUnit } from '../../cp-workspace/adapters/cpFoldedToScene';
import { IDENTITY_FOLDED_PLACEMENT } from '../../engine/oristudioCpTypes';
import type { PaperItem, PaperScene, SceneBounds, ScenePoint } from '../../lib/paper/paperScene';
import { isAuxLine, wholeCreases, withCreasesStated } from '../../lib/paper/wholeCreases';

export { turnClockwise } from '../../lib/geometry';

/**
 * Scene px per pattern unit: the size Edit draws a pattern and its folded
 * figure at 100%, which is also the space a 3D figure's scene is built in. One
 * scale for every capture is what makes a step's paper scale (D10) mean the
 * same thing on each.
 */
export const CAPTURE_PX_PER_UNIT = Number(
  // Rounded: the affine it is read off leaves float noise, and it is written into every step.
  foldedFigureUserPerModelUnit({ placement: IDENTITY_FOLDED_PLACEMENT }).toPrecision(12)
);

/** The extent of every item; zeros when there are none. */
export function sceneBoundsOf(items: readonly PaperItem[]): SceneBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const take = ([x, y]: ScenePoint) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const item of items) {
    if (item.kind === 'face') item.rings.forEach((ring) => ring.forEach(take));
    else if (item.kind === 'line') {
      take(item.a);
      take(item.b);
    } else {
      take([item.bounds.minX, item.bounds.minY]);
      take([item.bounds.maxX, item.bounds.maxY]);
    }
  }
  return minX === Infinity ? { minX: 0, minY: 0, maxX: 0, maxY: 0 } : { minX, minY, maxX, maxY };
}

/**
 * The step a stored scene's coordinates are rounded to on a sheet `sheet` px
 * across: 0.01 scene px on a sheet of 400 px or more, and finer on a smaller
 * one, so no sheet loses its shape to it.
 */
export function storedSceneStep(sheet: number): number {
  return Math.min(0.01, Math.max(sheet, 1e-9) / 40_000);
}

/** `value` to a multiple of `step` ({@link storedSceneStep}), without the division's own noise, and never -0. */
export function roundedTo(value: number, step: number): number {
  return Number((Math.round(value / step) * step).toPrecision(12)) + 0;
}

/**
 * A scene as a step keeps it (D2): nothing hidden — a page never shows a buried
 * face — no markup, and every coordinate to a fixed step
 * ({@link storedSceneStep}), so the stored string carries no float noise. What
 * that would have a painter misread of the aux creases is stated
 * (`withCreasesStated`).
 */
export function storableScene(scene: PaperScene): PaperScene {
  const step = storedSceneStep(scene.sheet);
  const point = ([x, y]: ScenePoint): ScenePoint => [roundedTo(x, step), roundedTo(y, step)];
  const rounded = <Line extends { a: ScenePoint; b: ScenePoint }>(line: Line): Line => ({
    ...line,
    a: point(line.a),
    b: point(line.b),
  });
  const items: PaperItem[] = [];
  for (const item of scene.items) {
    if (item.hidden || item.kind === 'markup') continue;
    if (item.kind === 'face') {
      items.push({ ...item, rings: item.rings.map((ring) => ring.map(point)) });
    } else {
      const { whole, run: _run, ...line } = item;
      items.push({ ...rounded(line), ...(whole ? { whole: rounded(whole) } : {}) });
    }
  }
  const stored = { bounds: sceneBoundsOf(items), sheet: scene.sheet, items };
  const lines = scene.items.filter(isAuxLine);
  // With every line kept, none knowing more than they say together, they say it all.
  if (!lines.some(({ hidden, run }) => hidden || run)) return stored;
  const creases = wholeCreases(lines, scene.sheet).filter((_, k) => !lines[k]!.hidden);
  return withCreasesStated(stored, creases, rounded);
}
