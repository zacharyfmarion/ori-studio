import { describe, expect, it } from 'vitest';
import { paperFacesOf } from '../zoom/zoomImprint';
import type { ChangedCrease } from './changedCreases';
import {
  BOOK,
  foldedStep,
  mirrored,
  patternStep,
  type FoldedFace,
  type Pt,
} from './foldLines.fixtures';
import { placeFoldLines } from './placeFoldLines';

const crease = (letter: ChangedCrease['letter'], from: Pt, to: Pt): ChangedCrease => ({
  letter,
  from: { x: from[0], y: from[1] },
  to: { x: to[0], y: to[1] },
});

const round = (value: number) => Math.round(value * 1000) / 1000 + 0;

/** The lines drawn on a step's picture, in its units, each from its leftmost end. */
const linesOn = (
  step: Parameters<typeof paperFacesOf>[0],
  creases: ChangedCrease[],
  rounding = 0
) =>
  placeFoldLines(paperFacesOf(step)!, creases, { unit: 100, rounding }).map(
    ({ letter, from, to }) => {
      const ends = [from, to]
        .map(([x, y]): Pt => [round(x), round(y)])
        .sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      return `${letter} ${ends[0]} to ${ends[1]}`;
    }
  );
const drawn = (faces: readonly FoldedFace[], creases: ChangedCrease[], rounding = 0) =>
  linesOn(foldedStep('step', 'p', faces), creases, rounding);

/** A sheet not folded, cut into four faces by creases that lie flat. */
const QUARTERS: FoldedFace[] = [
  [-0.5, -0.5],
  [0, -0.5],
  [-0.5, 0],
  [0, 0],
].map(([x, y]) => ({
  paper: [
    [x!, y!],
    [x! + 0.5, y!],
    [x! + 0.5, y! + 0.5],
    [x!, y! + 0.5],
  ],
}));

describe('creases on a step’s picture', () => {
  it('lie where the paper is, a fold on the side seen lettered as it is seen', () => {
    // On the half that lies face up under the other: hidden. On the one over it, its back up: the other letter.
    expect(drawn(BOOK, [crease('valley', [-0.5, 0], [0.5, 0])])).toEqual([
      'mountain 0,0.5 to 0.5,0.5',
    ]);
    // The same fold with its front up.
    const turned = [...BOOK].reverse();
    expect(drawn(turned, [crease('valley', [-0.5, 0], [0.5, 0])])).toEqual([
      'valley 0,0.5 to 0.5,0.5',
    ]);
  });

  it('are valleys from either side when they are folded and unfolded', () => {
    expect(drawn(BOOK, [crease(null, [0, 0], [0.5, 0])])).toEqual(['valley 0,0.5 to 0.5,0.5']);
    expect(drawn([...BOOK].reverse(), [crease(null, [-0.5, 0], [0, 0])])).toEqual([
      'valley 0,0.5 to 0.5,0.5',
    ]);
  });

  it('are nowhere the layers over them hide', () => {
    expect(drawn(BOOK, [crease('valley', [-0.5, 0], [0, 0])])).toEqual([]);
  });

  it('show for the stretch no layer covers', () => {
    // The right quarter of the sheet folded over: it covers what lies between 0 and 0.25.
    const over = ([x, y]: Pt): Pt => [0.5 - x, y];
    const faces: FoldedFace[] = [
      {
        paper: [
          [-0.5, -0.5],
          [0.25, -0.5],
          [0.25, 0.5],
          [-0.5, 0.5],
        ],
      },
      {
        paper: [
          [0.25, -0.5],
          [0.5, -0.5],
          [0.5, 0.5],
          [0.25, 0.5],
        ],
        lay: over,
        side: 'back',
      },
    ];
    expect(drawn(faces, [crease('mountain', [-0.5, 0], [0.25, 0])])).toEqual([
      'mountain 0,0.5 to 0.5,0.5',
    ]);
    // Right along the edge of the layer over it, the paper shows beside it.
    expect(drawn(faces, [crease('mountain', [0, -0.5], [0, 0.5])])).toEqual([
      'mountain 0.5,0 to 0.5,1',
    ]);
  });

  it('are one line where the next pattern or the paper’s other creases cut them up', () => {
    const pieces = [
      crease('valley', [-0.5, -0.25], [-0.2, -0.25]),
      crease('valley', [0.3, -0.25], [0, -0.25]),
      crease('valley', [-0.2, -0.25], [0, -0.25]),
      crease('valley', [0.3, -0.25], [0.5, -0.25]),
    ];
    expect(drawn(QUARTERS, pieces)).toEqual(['valley 0,0.25 to 1,0.25']);
    // One along the side two faces share is theirs both, and drawn once.
    expect(drawn(QUARTERS, [crease('mountain', [0, -0.5], [0, 0.5])])).toEqual([
      'mountain 0.5,0 to 0.5,1',
    ]);
  });

  it('stay two lines where the letter changes or paper lies between them', () => {
    expect(
      drawn(QUARTERS, [
        crease('valley', [-0.5, 0.1], [0.1, 0.1]),
        crease('mountain', [0.1, 0.1], [0.5, 0.1]),
      ])
    ).toEqual(['valley 0,0.6 to 0.6,0.6', 'mountain 0.6,0.6 to 1,0.6']);
    expect(
      drawn(QUARTERS, [
        crease('valley', [-0.5, 0.1], [-0.1, 0.1]),
        crease('valley', [0.2, 0.1], [0.5, 0.1]),
      ])
    ).toEqual(['valley 0,0.6 to 0.4,0.6', 'valley 0.7,0.6 to 1,0.6']);
  });

  it('come once where two layers end at one edge, one folded each way', () => {
    // Both halves of the book end at x = 0 before the right one goes over: the longer line stays.
    const halves: FoldedFace[] = [
      { paper: BOOK[0]!.paper },
      { paper: BOOK[1]!.paper, lay: ([x, y]) => [x, y] },
    ];
    expect(
      drawn(halves, [
        crease('valley', [0, -0.5], [0, 0.5]),
        crease('mountain', [0, -0.2], [0, 0.2]),
      ])
    ).toEqual(['valley 0.5,0 to 0.5,1']);
  });

  it('follow a layer that is spread, one straight line as long as its pieces leave it by little', () => {
    const spread = (by: Pt): FoldedFace[] => [QUARTERS[0]!, { ...QUARTERS[1]!, spread: by }];
    const fold = [crease('valley', [-0.5, -0.25], [0.5, -0.25])];
    // The right half moved down a hair: the line runs from one end to the other.
    expect(drawn(spread([0, 0.004]), fold)).toEqual(['valley 0,0.25 to 1,0.254']);
    // Moved farther, it is drawn on each.
    expect(drawn(spread([0, 0.05]), fold)).toEqual([
      'valley 0,0.25 to 0.5,0.25',
      'valley 0.5,0.3 to 1,0.3',
    ]);
  });

  it('lie on a crease pattern where they are on the sheet, turned over with it', () => {
    const fold = [crease('valley', [-0.5, 0], [0, 0.5])];
    expect(linesOn(patternStep('step', 'p'), fold)).toEqual(['valley 0,0.5 to 0.5,1']);
    // Its back's color alone turns nothing.
    expect(linesOn(patternStep('step', 'p', { render: { side: 'back' } }), fold)).toEqual([
      'valley 0,0.5 to 0.5,1',
    ]);
    expect(
      linesOn(patternStep('step', 'p', { render: { side: 'back', flipCreases: true } }), fold)
    ).toEqual(['mountain 0.5,1 to 1,0.5']);
  });

  it('keep the stretch of the sheet they are drawn for', () => {
    const faces = paperFacesOf(foldedStep('step', 'p', BOOK))!;
    const [line] = placeFoldLines(faces, [crease('valley', [-0.5, 0], [0.5, 0])], {
      unit: 100,
      rounding: 0,
    });
    expect(line!.paper.map(({ from, to }) => [from.x, from.y, to.x, to.y].map(round))).toEqual([
      [0, 0, 0.5, 0],
    ]);
  });

  it('are found though they lie a rounded drawing’s hair past the layer’s edge', () => {
    const faces: FoldedFace[] = [
      {
        paper: [
          [-0.5, -0.5],
          [0.25, -0.5],
          [0.25, 0.5],
          [-0.5, 0.5],
        ],
      },
      {
        paper: [
          [0.25, -0.5],
          [0.5, -0.5],
          [0.5, 0.5],
          [0.25, 0.5],
        ],
        lay: (p) => {
          const [x, y] = mirrored(p);
          return [x + 0.5, y];
        },
        side: 'back',
      },
    ];
    const beside = [crease('mountain', [0.0006, -0.5], [0.0006, 0.5])];
    expect(drawn(faces, beside)).toEqual([]);
    expect(drawn(faces, beside, 7e-4)).toHaveLength(1);
  });
});
