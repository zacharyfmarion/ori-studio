/**
 * Lines behind a flap with an end snapped onto a point of a real diagram:
 * the example crane's flat folds, as their stored scenes keep them. A snapped
 * end lies on the rim of the face it goes into, and often just outside it —
 * the point may be a crease's end, or the corner of a face in another layer,
 * each stored to the scene's rounding — and is dotted all the same.
 * Squares say what the rule is (`behindFlaps.test.ts`); this says it holds
 * from every point a line can snap to on the crane's folds, into each face
 * that point is on the rim of.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { stepsOf } from '../document/diagramDocument';
import { readDiagram } from '../document/diagramFile';
import { markGeometry } from '../zoom/stepView';
import type { PicturePoint } from './annotationModel';
import { facesAt, facesOverEnd, hiddenStretches } from './behindFlaps';
import type { PictureCover } from './pictureGeometry';

const CRANE = readFileSync(resolve(__dirname, '../../../public/examples/Crane.osf'), 'utf8');

/** How long each line is, in picture units. */
const LENGTH = 0.05;

/** How far along a line it is first seen to have gone in under a face: past any rounding. */
const IN = 0.003;

/** How near a face's rim a point is to be on it, in picture units: a spread's step between layers and more. */
const RIM = 1e-3;

const middle = ({ ring }: PictureCover): PicturePoint => [
  ring.reduce((sum, [x]) => sum + x, 0) / ring.length,
  ring.reduce((sum, [, y]) => sum + y, 0) / ring.length,
];

/** Whether `at` lies within {@link RIM} of one of the face's sides. */
function onRim({ ring }: PictureCover, [x, y]: PicturePoint): boolean {
  return ring.some(([ax, ay], index) => {
    const [bx, by] = ring[(index + 1) % ring.length]!;
    const length2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t =
      length2 > 0
        ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length2))
        : 0;
    return Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay))) <= RIM;
  });
}

describe('a line snapped onto a point of the example crane’s folds', () => {
  it('is dotted from that end, behind the flap it goes in under', () => {
    const project = parseNativeProjectFile(CRANE);
    const diagram = project.workspace.diagrams?.[0];
    const document = diagram ? readDiagram(diagram)?.document : undefined;
    if (!document) throw new Error('the example has no diagram');
    let lines = 0;
    const plain: string[] = [];
    for (const [index, step] of stepsOf(document).entries()) {
      const { points, layers } = markGeometry(step, document.assets, document.style);
      if (!layers) continue;
      for (const { at } of points) {
        // From the point into each face it is on the rim of, toward the face's middle.
        for (const cover of layers.covers.filter((face) => onRim(face, at))) {
          const [mx, my] = middle(cover);
          const far = Math.hypot(mx - at[0], my - at[1]);
          if (!(far > 2 * IN)) continue;
          const way: PicturePoint = [(mx - at[0]) / far, (my - at[1]) / far];
          const to: PicturePoint = [at[0] + way[0] * LENGTH, at[1] + way[1] * LENGTH];
          // Only a line that does go in under the faces over its end.
          const over = facesOverEnd(layers, at, to, 1);
          const inside: PicturePoint = [at[0] + way[0] * IN, at[1] + way[1] * IN];
          if (!facesAt(layers, inside).some((face) => over.includes(face))) continue;
          lines += 1;
          if (hiddenStretches([at, to], { from: 1 }, layers).length === 0)
            plain.push(`step ${index + 1}, from ${at.join(', ')}`);
        }
      }
    }
    // The crane's flat folds offer over two thousand such lines.
    expect(lines).toBeGreaterThan(1000);
    expect(plain.length, plain.slice(0, 5).join('\n')).toBe(0);
  }, 30_000);
});
