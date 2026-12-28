import { describe, expect, it } from 'vitest';
import type { SheetStroke, SheetStrokeRole } from '../../cp-workspace/sheets/sheetThumbnail';
import type { PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import type { DiagramStep } from '../document/diagramDocument';
import { cpSource, cpStep } from '../document/diagramSteps.fixtures';
import { diagramVideoPatterns } from './diagramVideoPattern';

type Pair = [number, number];

const stroke = (role: SheetStrokeRole, [x1, y1]: Pair, [x2, y2]: Pair): SheetStroke => ({
  x1,
  y1,
  x2,
  y2,
  role,
});
/** The edge through `corners`, back to the first, its pieces in no order and running either way. */
const edge = (...corners: Pair[]): SheetStroke[] =>
  corners
    .map((from, k) => ({ from, to: corners[(k + 1) % corners.length]! }))
    .sort((a, b) => a.from[0] * 7 + a.from[1] - (b.from[0] * 7 + b.from[1]))
    .map(({ from, to }, k) => (k % 2 ? stroke('edge', to, from) : stroke('edge', from, to)));
const SQUARE = edge([0, 0], [100, 0], [100, 100], [0, 100]);

/** A step linked to a pattern of these lines, in a box of 100. */
const stepOf = (strokes: SheetStroke[]): DiagramStep => ({
  ...cpStep('step'),
  source: { ...cpSource(), thumbnail: { viewBox: '0 0 100 100', strokes } },
});
/** What a video draws of steps linked to each of these patterns in turn. */
const patternsOf = (...links: SheetStroke[][]) => links.map(stepOf).map(diagramVideoPatterns());
const patternOf = (...strokes: SheetStroke[]) => patternsOf(strokes)[0]!;

/** A place on the sheet as the links here say it. */
const inBox = ([x, y]: ScenePoint) => [x, y].map((at) => Math.round((at + 0.5) * 1000) / 10);
/** The paper a pattern lies on. */
const paperOf = (scene: PaperScene | null) =>
  scene?.items
    .flatMap((item) => (item.kind === 'face' ? item.rings : []))
    .map((ring) => ring.map(inBox));
/** The step's own creases: which way each goes, and where. */
const ownOf = (scene: PaperScene | null) =>
  scene?.items.flatMap((item) =>
    item.kind === 'line' && item.role.startsWith('diagram-')
      ? [[item.role.replace('diagram-', ''), ...inBox(item.a), ...inBox(item.b)].join(' ')]
      : []
  );

const ACROSS = stroke('valley', [0, 50], [100, 50]);
const DOWN = stroke('mountain', [50, 0], [50, 100]);
const flat = (crease: SheetStroke): SheetStroke => ({ ...crease, role: 'aux' });

describe('diagramVideoPatterns', () => {
  it('lays the lines on the front of the paper, the creases that lie flat too, and the step’s own over them', () => {
    const scene = patternOf(
      stroke('aux', [0, 50], [60, 50]),
      stroke('unassigned', [60, 50], [60, 100]),
      stroke('mountain', [0, 0], [60, 50]),
      stroke('valley', [60, 50], [100, 100]),
      ...edge([0, 0], [100, 0], [100, 100], [60, 100], [0, 100], [0, 50])
    )!;
    expect(
      scene.items.map((item) =>
        item.kind === 'line' ? item.role : item.kind === 'face' && item.side
      )
    ).toEqual([
      'front',
      ...['aux', 'aux', 'mountain', 'valley', 'diagram-mountain', 'diagram-valley'],
      ...Array<string>(6).fill('edge'),
    ]);
    expect(paperOf(scene)).toEqual([
      [
        [0, 0],
        [100, 0],
        [100, 100],
        [60, 100],
        [0, 100],
        [0, 50],
      ],
    ]);
    expect(scene).toMatchObject({
      bounds: { minX: -0.5, minY: -0.5, maxX: 0.5, maxY: 0.5 },
      sheet: 1,
    });
  });

  it('takes for a step’s own what the last pattern had not, or had folded the other way', () => {
    const turned = stroke('mountain', [0, 50], [30, 50]);
    const rest = stroke('valley', [30, 50], [100, 50]);
    const patterns = patternsOf(
      [...SQUARE, ACROSS],
      [...SQUARE, ACROSS, DOWN],
      [...SQUARE, turned, rest, DOWN]
    );
    expect(patterns.map(ownOf)).toEqual([
      ['valley 0 50 100 50'],
      ['mountain 50 0 50 100'],
      ['mountain 0 50 30 50'],
    ]);
  });

  it('draws a pattern as it was first while the steps go on showing it, however a link lists its lines', () => {
    const [half, other] = [
      stroke('mountain', [50, 100], [50, 40]),
      stroke('mountain', [50, 0], [50, 40]),
    ];
    const patterns = patternsOf(
      [...SQUARE, ACROSS],
      [...SQUARE, ACROSS, DOWN],
      [...SQUARE, ACROSS, DOWN],
      [half, ACROSS, other, ...SQUARE].reverse()
    );
    expect(patterns.slice(1).map(ownOf)).toEqual(Array(3).fill(['mountain 50 0 50 100']));
  });

  it('takes a crease folded and unfolded for a valley, of a step that folds nothing', () => {
    const patterns = patternsOf(
      [...SQUARE, flat(DOWN)],
      [...SQUARE, flat(DOWN), ACROSS],
      // It opens that one: nothing it made.
      [...SQUARE, flat(DOWN), flat(ACROSS)],
      [...SQUARE, DOWN, flat(ACROSS), stroke('aux', [0, 25], [100, 25])]
    );
    expect(patterns.map(ownOf)).toEqual([
      ['valley 50 0 50 100'],
      ['valley 0 50 100 50'],
      [],
      ['mountain 50 0 50 100'],
    ]);
  });

  it('starts over with a sheet of another shape, or another design', () => {
    const strip = edge([0, 0], [100, 0], [100, 50], [0, 50]);
    const design = [10, 20, 30, 40].map((x) => stroke('valley', [x, 0], [x, 100]));
    const patterns = patternsOf(
      [...SQUARE, ACROSS, ...design],
      [...SQUARE, ACROSS, DOWN],
      [...strip, stroke('mountain', [50, 0], [50, 50])]
    );
    expect(patterns.slice(1).map(ownOf)).toEqual([
      ['valley 0 50 100 50', 'mountain 50 0 50 100'],
      ['mountain 50 25 50 75'],
    ]);
  });

  it('leaves out what is no longer than two drawings of one pattern may differ', () => {
    const speck = stroke('mountain', [20, 20], [20.3, 20]);
    const patterns = patternsOf([...SQUARE, ACROSS], [...SQUARE, ACROSS, speck, DOWN]);
    expect(ownOf(patterns[1]!)).toEqual(['mountain 50 0 50 100']);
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
    const scene = patternOf(
      ...edge(...sheet),
      // A cut from a corner inwards, and one from another, with a fork.
      stroke('edge', [40, 0], [60, 30]),
      stroke('edge', [100, 100], [80, 80]),
      stroke('edge', [80, 80], [70, 80]),
      stroke('edge', [80, 80], [80, 70]),
      // A hole.
      ...edge([50, 65], [60, 65], [60, 75], [50, 75])
    );
    expect(paperOf(scene)).toEqual([sheet]);
  });

  it('is lines alone where the edges enclose nothing, and nothing without an edge: the next step goes by the one before', () => {
    expect(paperOf(patternOf(stroke('edge', [0, 0], [100, 0])))).toEqual([]);
    const [first, without, next] = patternsOf(
      [...SQUARE, ACROSS],
      [DOWN],
      [...SQUARE, ACROSS, DOWN]
    );
    expect(first).not.toBeNull();
    expect(without).toBeNull();
    expect(ownOf(next!)).toEqual(['mountain 50 0 50 100']);
  });
});
