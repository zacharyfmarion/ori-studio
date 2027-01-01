import { describe, expect, it } from 'vitest';
import type { PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import type { CreaseRole, SheetCrease, StepPattern } from '../foldLines/stepPattern';
import { stepPatternScene } from './diagramVideoPatternScene';

type Pair = [number, number];

const crease = (role: CreaseRole, [x1, y1]: Pair, [x2, y2]: Pair): SheetCrease => ({
  from: { x: x1, y: y1 },
  to: { x: x2, y: y2 },
  role,
});
/** The edge through `corners`, back to the first, its pieces in no order and running either way. */
const edge = (...corners: Pair[]): SheetCrease[] =>
  corners
    .map((from, k) => ({ from, to: corners[(k + 1) % corners.length]! }))
    .sort((a, b) => a.from[0] * 7 + a.from[1] - (b.from[0] * 7 + b.from[1]))
    .map(({ from, to }, k) => (k % 2 ? crease('edge', to, from) : crease('edge', from, to)));
const pattern = (...creases: SheetCrease[]): StepPattern => ({
  creases,
  width: 1,
  height: 0.8,
  unit: 1,
  rounding: 0,
});

/** The paper a pattern lies on. */
const paperOf = (scene: PaperScene): readonly (readonly ScenePoint[])[] =>
  scene.items.flatMap((item) => (item.kind === 'face' ? item.rings : []));

describe('stepPatternScene', () => {
  it('lays the lines on the front of the paper, the creases that lie flat too, and the step’s own over them', () => {
    const corners: Pair[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [6, 10],
      [0, 10],
      [0, 5],
    ];
    const scene = stepPatternScene(
      pattern(
        crease('valley', [6, 5], [10, 10]),
        crease('flat', [0, 5], [6, 5]),
        crease('mountain', [0, 0], [6, 5]),
        ...edge(...corners)
      ),
      [
        { from: { x: 0, y: 5 }, to: { x: 6, y: 5 }, letter: null },
        { from: { x: 0, y: 0 }, to: { x: 6, y: 5 }, letter: 'mountain' },
      ]
    );
    expect(
      scene.items.map((item) =>
        item.kind === 'line' ? item.role : item.kind === 'face' && item.side
      )
    ).toEqual([
      'front',
      ...['aux', 'mountain', 'valley'],
      // One it left flat is a valley, folded and unfolded.
      ...['diagram-valley', 'diagram-mountain'],
      ...Array<string>(6).fill('edge'),
    ]);
    expect(paperOf(scene)).toEqual([corners]);
    expect(scene).toMatchObject({
      bounds: { minX: -0.5, minY: -0.4, maxX: 0.5, maxY: 0.4 },
      sheet: 1,
    });
  });

  it('follows a sheet of any shape round its outside, past cuts and holes', () => {
    const sheet: Pair[] = [
      [40, 0],
      [100, 0],
      [100, 100],
      [0, 100],
      [0, 60],
      [40, 60],
    ];
    const scene = stepPatternScene(
      pattern(
        ...edge(...sheet),
        // A cut from a corner inwards, and one from another, with a fork.
        crease('edge', [40, 0], [60, 30]),
        crease('edge', [100, 100], [80, 80]),
        crease('edge', [80, 80], [70, 80]),
        crease('edge', [80, 80], [80, 70]),
        // A hole.
        ...edge([50, 65], [60, 65], [60, 75], [50, 75])
      ),
      []
    );
    expect(paperOf(scene)).toEqual([sheet]);
  });

  it('joins edges whose ends miss each other by a hair', () => {
    const scene = stepPatternScene(
      pattern(
        crease('edge', [0, 0], [1, 0]),
        crease('edge', [1 + 1e-14, 0], [1, 1]),
        crease('edge', [1, 1 - 4e-4], [0, 1]),
        crease('edge', [3e-4, 1], [0, -1e-14])
      ),
      []
    );
    expect(paperOf(scene)).toHaveLength(1);
    expect(paperOf(scene)[0]).toHaveLength(4);
  });

  it('is lines alone where the edges enclose nothing', () => {
    expect(paperOf(stepPatternScene(pattern(crease('edge', [0, 0], [10, 0])), []))).toEqual([]);
  });
});
