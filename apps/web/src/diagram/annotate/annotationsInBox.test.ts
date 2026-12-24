import { describe, expect, it } from 'vitest';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import type { PictureBox } from '../zoom/zoomModel';
import { drawnDistance, ringsAmong, type HitSizes } from './annotationHit';
import { annotationsInBox } from './annotationsInBox';
import type { PicturePoint } from './annotationModel';
import { EVERY_KIND, markOfKind } from './everyKind.fixtures';

/** As the canvas measures a press on a step about 900 px across. */
const SIZES: HitSizes = {
  tolerance: 0.009,
  glyph: 0.05,
  label: 0.05,
  ink: 0.0066,
  calloutPen: 0.0025,
  px: 1 / 900,
};

/** Numbers that repeat run to run, in [0, 1). */
function repeatable(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

const touches = (mark: KnownDiagramAnnotation, box: PictureBox) =>
  annotationsInBox([mark], box, SIZES).length === 1;

const away = (mark: KnownDiagramAnnotation, point: PicturePoint) =>
  drawnDistance(mark, point, SIZES, ringsAmong([mark]));

/** `box` less a margin of `by` on every side. */
const inset = ({ x, y, width, height }: PictureBox, by: number): PictureBox => ({
  x: x + by,
  y: y + by,
  width: width - 2 * by,
  height: height - 2 * by,
});

/** How near `mark` comes to a point of `box`, over a grid of them `step` apart. */
function nearestInBox(mark: KnownDiagramAnnotation, box: PictureBox, step: number): number {
  const across = Math.max(1, Math.ceil(box.width / step));
  const down = Math.max(1, Math.ceil(box.height / step));
  let nearest = Infinity;
  for (let i = 0; i <= across; i += 1)
    for (let j = 0; j <= down; j += 1)
      nearest = Math.min(
        nearest,
        away(mark, [box.x + (box.width * i) / across, box.y + (box.height * j) / down])
      );
  return nearest;
}

describe('annotationsInBox', () => {
  it.each(EVERY_KIND.map((mark) => [mark.kind, mark] as const))(
    'tells a box that touches a %s from one that does not, wherever it is dragged',
    (_kind, mark) => {
      const random = repeatable(7);
      const step = 0.004;
      let [touched, missed] = [0, 0];
      for (let run = 0; run < 160; run += 1) {
        const box = {
          x: 0.25 + random() * 0.4,
          y: 0.15 + random() * 0.4,
          width: 0.01 + random() * 0.12,
          height: 0.01 + random() * 0.12,
        };
        const nearest = nearestInBox(mark, box, step);
        // Sure of it where a point of the grid is on the mark, or none is within a cell of it.
        const on = SIZES.px / 4;
        if (nearestInBox(mark, inset(box, on), step) <= on) {
          expect(touches(mark, box), JSON.stringify(box)).toBe(true);
          touched += 1;
        } else if (nearest > step) {
          expect(touches(mark, box), JSON.stringify(box)).toBe(false);
          missed += 1;
        }
      }
      expect(touched).toBeGreaterThan(5);
      expect(missed).toBeGreaterThan(5);
    }
  );

  it.each(EVERY_KIND.map((mark) => [mark.kind, mark] as const))(
    'measures how far a point is from a %s truly: moved a little, it is no further than the move',
    (_kind, mark) => {
      const random = repeatable(11);
      for (let run = 0; run < 400; run += 1) {
        const from: PicturePoint = [0.2 + random() * 0.6, 0.1 + random() * 0.6];
        const to: PicturePoint = [
          from[0] + (random() - 0.5) * 0.04,
          from[1] + (random() - 0.5) * 0.04,
        ];
        const moved = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const change = Math.abs(away(mark, from) - away(mark, to));
        expect(change, JSON.stringify([from, to])).toBeLessThanOrEqual(moved + 1e-3);
      }
    }
  );

  it('takes a circle and an enlarge area by their rim, a shade and a hollow arrow by their inside too', () => {
    const inside = (x: number, y: number): PictureBox => ({ x, y, width: 0.012, height: 0.012 });
    const circle = markOfKind('circle');
    expect(touches(circle, inside(circle.from[0], circle.from[1]))).toBe(false);
    expect(touches(circle, inside(circle.from[0] + 0.055, circle.from[1]))).toBe(true);
    const area = markOfKind('zoom');
    expect(touches(area, inside(area.from[0], area.from[1]))).toBe(false);
    expect(touches(markOfKind('shade'), inside(0.46, 0.37))).toBe(true);
    // A box round a whole mark touches it, whatever it is.
    const round = { x: 0.1, y: 0, width: 0.8, height: 0.75 };
    expect(annotationsInBox(EVERY_KIND, round, SIZES)).toEqual(EVERY_KIND.map(({ id }) => id));
  });

  it('takes a line a thin box crosses, dragged straight across or down', () => {
    const line = markOfKind('valley-line');
    expect(touches(line, { x: 0.48, y: 0.2, width: 0, height: 0.4 })).toBe(true);
    expect(touches(line, { x: 0.3, y: 0.34, width: 0.4, height: 0 })).toBe(true);
    expect(touches(line, { x: 0.3, y: 0.42, width: 0.4, height: 0 })).toBe(false);
  });

  it('leaves out what the canvas does not draw', () => {
    const round = { x: 0, y: 0, width: 1, height: 0.75 };
    const xray = markOfKind('x-ray');
    expect(annotationsInBox([xray], round, SIZES)).toEqual(['x-ray']);
    expect(annotationsInBox([xray], round, SIZES, { xRays: false })).toEqual([]);
    const hidden = { ...markOfKind('angle-mark'), hidden: true as const };
    expect(annotationsInBox([hidden], round, SIZES)).toEqual([]);
    expect(annotationsInBox([{ id: 'newer', unknown: { kind: 'sparkle' } }], round, SIZES)).toEqual(
      []
    );
  });
});
