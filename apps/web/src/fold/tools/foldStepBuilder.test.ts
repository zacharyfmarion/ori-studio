import { describe, expect, it } from 'vitest';
import { bookScene, flatSquareLandmarks, flatSquareScene } from '../canvas/foldCanvas.fixtures';
import { lineThrough } from '../canvas/foldCanvasGeometry';
import {
  foldPickIndex,
  resolveFoldPick,
  type FoldPick,
  type FoldPickIndex,
} from '../canvas/foldPicking';
import type { FoldPaperSide, SheetPoint } from '../document/foldSequenceDocument';
import {
  buildFoldStep,
  freeLineAsDrawn,
  frontRelativeLetter,
  locate,
  type FoldStepBuild,
} from './foldStepBuilder';

const RADII = { point: 0.03, line: 0.03 };
const FREE = { snap: 'free', edges: false, free: false } as const;

/** A free line clicked from `p` to `q` on the crease-pattern pane, built. */
function drawnOnCreasePattern(index: FoldPickIndex, p: SheetPoint, q: SheetPoint): FoldStepBuild {
  const first = resolveFoldPick(index, 'crease-pattern', { x: p[0], y: p[1] }, RADII, FREE);
  const second = resolveFoldPick(index, 'crease-pattern', { x: q[0], y: q[1] }, RADII, FREE);
  if (!first || !second) throw new Error('off the sheet');
  return buildFoldStep(
    {
      kind: 'valley',
      lineMode: 'free',
      picks: [first, second],
      candidate: null,
      swapped: false,
      seed: { scope: 'all' },
      precreaseDirection: 'valley',
    },
    index
  );
}

describe('a free line drawn on the crease pattern', () => {
  it('is the line drawn on the flat sheet', () => {
    const index = foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []);
    const built = drawnOnCreasePattern(index, [0.25, 0.1], [0.75, 0.9]);
    if (built.status !== 'built') throw new Error(built.status);
    expect(built.acrossLayers).toBeUndefined();
  });

  it('says so when it crosses layers the folded form puts apart', () => {
    // The book: the right half lies folded over the left. A diagonal across
    // both halves is not one fold line: the fold runs through where its ends
    // lie folded, a vertical line.
    const index = foldPickIndex(bookScene(), null, []);
    const built = drawnOnCreasePattern(index, [0.25, 0.1], [0.75, 0.9]);
    if (built.status !== 'built') throw new Error(built.status);
    expect(built.acrossLayers).toBe(true);
  });

  it('is the line drawn on one face, or across faces the folded form keeps in line', () => {
    const scene = bookScene();
    const index = foldPickIndex(scene, null, []);
    // On the left half alone.
    const oneFace = drawnOnCreasePattern(index, [0.1, 0.2], [0.4, 0.7]);
    if (oneFace.status !== 'built') throw new Error(oneFace.status);
    expect(oneFace.acrossLayers).toBeUndefined();
    // Square across the bend: each half lands on the same horizontal line.
    const across = lineThrough({ x: 0.1, y: 0.2 }, { x: 0.25, y: 0.2 });
    if (!across) throw new Error('no line');
    expect(freeLineAsDrawn(scene, across, [0.1, 0.2], [0.75, 0.2])).toBe(true);
  });

  it('builds a precrease through chosen layers when layers or a depth are picked, and the carried one otherwise', () => {
    const index = foldPickIndex(bookScene(), null, []);
    const first = resolveFoldPick(index, 'folded', { x: 0.25, y: -0.1 }, RADII, FREE);
    const second = resolveFoldPick(index, 'folded', { x: 0.25, y: 1.1 }, RADII, FREE);
    if (!first || !second) throw new Error('no picks');
    const precrease = (seed: Parameters<typeof buildFoldStep>[0]['seed']) => {
      const built = buildFoldStep(
        {
          kind: 'precrease',
          lineMode: 'free',
          picks: [first, second],
          candidate: null,
          swapped: false,
          seed,
          precreaseDirection: 'valley',
        },
        index
      );
      if (built.status !== 'built' || built.op.kind !== 'precrease') throw new Error(built.status);
      return built.op;
    };
    const layers = precrease({ scope: 'layers', layers: [{ faces: [1], witness: [0.6, 0.5] }] });
    expect(layers.layers).toBe('chosen');
    // Each layer by its row's witness, as a flaps seed reads it.
    expect(layers.seed).toEqual({ scope: 'flaps', at: [[0.6, 0.5]] });
    const depth = precrease({
      scope: 'depth',
      at: [0.6, 0.5],
      scene: { x: 0.4, y: 0.5 },
      choice: 1,
    });
    expect(depth.layers).toBe('chosen');
    expect(depth.seed).toEqual({ scope: 'depth', at: [0.6, 0.5], layers: 1 });
    // The default top flap, resolved to its flap, and every layer: as a precrease always was.
    const top = precrease({ scope: 'flaps', flaps: [{ faces: [1], witness: [0.6, 0.5] }] });
    expect('layers' in top).toBe(false);
    expect('layers' in precrease({ scope: 'all' })).toBe(false);
  });

  it('keeps its clicks on the sheet beside the line, which is stored by its ends on the paper', () => {
    const index = foldPickIndex(bookScene(), null, []);
    const clicked = (pane: 'crease-pattern' | 'folded', x: number, y: number) => {
      const pick = resolveFoldPick(index, pane, { x, y }, RADII, FREE);
      if (!pick) throw new Error('no pick');
      return pick;
    };
    const located = (picks: FoldPick[]) => {
      const line = locate(
        { lineMode: 'free', picks, candidate: null, swapped: false, seed: { scope: 'all' } },
        index
      );
      if (!line || 'status' in line) throw new Error('not located');
      return line;
    };
    const drawn = located([
      clicked('crease-pattern', 0.1, 0.2),
      clicked('crease-pattern', 0.4, 0.7),
    ]);
    expect(drawn.picked).toEqual([
      [0.1, 0.2],
      [0.4, 0.7],
    ]);
    expect(drawn.line).not.toEqual({
      via: 'free',
      through: [
        [0.1, 0.2],
        [0.4, 0.7],
      ],
    });
    // Clicked off the paper, on the folded pane: no sheet point to keep.
    expect(located([clicked('folded', 0.25, -0.1), clicked('folded', 0.25, 1.1)]).picked).toBe(
      undefined
    );
  });

  it('is not judged for a line drawn on the folded form', () => {
    const index = foldPickIndex(bookScene(), null, []);
    const first = resolveFoldPick(index, 'folded', { x: 0.25, y: -0.1 }, RADII, FREE);
    const second = resolveFoldPick(index, 'folded', { x: 0.25, y: 1.1 }, RADII, FREE);
    if (!first || !second) throw new Error('no picks');
    const built = buildFoldStep(
      {
        kind: 'valley',
        lineMode: 'free',
        picks: [first, second],
        candidate: null,
        swapped: false,
        seed: { scope: 'all' },
        precreaseDirection: 'valley',
      },
      index
    );
    if (built.status !== 'built') throw new Error(built.status);
    expect(built.acrossLayers).toBeUndefined();
  });
});

describe('a fold picked on a 3D state (D4)', () => {
  /** Two clicks on the flat sheet, the first stamped as a 3D state's pick would be. */
  function picked(seen: FoldPaperSide | null) {
    const index = foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []);
    const first = resolveFoldPick(index, 'crease-pattern', { x: 0.25, y: 0.1 }, RADII, FREE)!;
    const second = resolveFoldPick(index, 'crease-pattern', { x: 0.75, y: 0.9 }, RADII, FREE)!;
    const placed = seen ? { placed: { plane: 2, on: [0.3, 0.2] as SheetPoint, seen } } : {};
    return { index, picks: [{ ...first, ...placed }, second] };
  }
  const build = (kind: 'valley' | 'mountain' | 'precrease', seen: FoldPaperSide | null) => {
    const { index, picks } = picked(seen);
    const built = buildFoldStep(
      {
        kind,
        lineMode: 'free',
        picks,
        candidate: null,
        swapped: false,
        seed: { scope: 'all' },
        precreaseDirection: 'valley',
      },
      index
    );
    if (built.status !== 'built') throw new Error(built.status);
    return built.op;
  };

  it('stores the first pick’s face as `on`, and the letter read on its front: as seen from the front, swapped from the back', () => {
    expect(build('valley', 'front')).toMatchObject({ kind: 'valley', on: [0.3, 0.2] });
    expect(build('valley', 'back')).toMatchObject({ kind: 'mountain', on: [0.3, 0.2] });
    expect(build('mountain', 'back')).toMatchObject({ kind: 'valley', on: [0.3, 0.2] });
    expect(build('precrease', 'back')).toMatchObject({
      kind: 'precrease',
      direction: 'mountain',
      on: [0.3, 0.2],
    });
  });

  it('keeps a flat state’s step as it was: no `on`, the letter as seen', () => {
    const op = build('valley', null);
    expect(op.kind).toBe('valley');
    expect('on' in op).toBe(false);
    expect(frontRelativeLetter('valley', 'front')).toBe('valley');
    expect(frontRelativeLetter('mountain', 'back')).toBe('valley');
  });

  it('never stores a precrease through chosen layers: only flat paper chooses layers, so a 3D pick is carried', () => {
    const precrease = (
      seen: FoldPaperSide | null,
      seed: Parameters<typeof buildFoldStep>[0]['seed']
    ) => {
      const { index, picks } = picked(seen);
      const built = buildFoldStep(
        {
          kind: 'precrease',
          lineMode: 'free',
          picks,
          candidate: null,
          swapped: false,
          seed,
          precreaseDirection: 'valley',
        },
        index
      );
      if (built.status !== 'built' || built.op.kind !== 'precrease') throw new Error(built.status);
      return built.op;
    };
    const depth = { scope: 'depth', at: [0.6, 0.5], scene: { x: 0.6, y: 0.5 }, choice: 1 } as const;
    const layers = {
      scope: 'layers',
      layers: [{ faces: [0], witness: [0.6, 0.5] as SheetPoint }],
    } as const;
    // On a 3D state: the plane's carried depth, and the picked layer read as its flap.
    expect(precrease('front', depth)).toMatchObject({
      on: [0.3, 0.2],
      seed: { scope: 'depth', at: [0.6, 0.5], layers: 1 },
    });
    expect('layers' in precrease('front', depth)).toBe(false);
    expect('layers' in precrease('back', layers)).toBe(false);
    // On flat paper the same picks choose layers.
    expect(precrease(null, depth).layers).toBe('chosen');
    expect(precrease(null, layers).layers).toBe('chosen');
  });
});
