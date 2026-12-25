import { describe, expect, it } from 'vitest';
import { paperFacesOf } from '../zoom/zoomImprint';
import type { ChangedCrease } from './changedCreases';
import { foldedSheet } from './foldedSheet';
import {
  BOOK,
  BOOK_CREASE,
  DOOR_CREASES,
  DOORS,
  foldedStep,
  mirrored,
  patternOf,
  patternStep,
  strip,
  type Drawn,
  type FoldedFace,
  type Pt,
} from './foldLines.fixtures';
import { defaultSpreadStep } from '../zoom/zoom.fixtures';
import { placeFoldLines, type CreasesOnPaper } from './placeFoldLines';

const crease = (letter: ChangedCrease['letter'], from: Pt, to: Pt): ChangedCrease => ({
  letter,
  from: { x: from[0], y: from[1] },
  to: { x: to[0], y: to[1] },
});

const round = (value: number) => Math.round(value * 1000) / 1000 + 0;

/** The lines drawn on a step's picture, in its units, each from its leftmost end; one only a strip shows, `bared`. */
const linesOn = (
  step: Parameters<typeof paperFacesOf>[0],
  creases: ChangedCrease[],
  onPaper: Partial<CreasesOnPaper> = {}
) =>
  placeFoldLines(paperFacesOf(step)!, creases, { unit: 100, rounding: 0, ...onPaper }).map(
    ({ letter, from, to, bared }) => {
      const ends = [from, to]
        .map(([x, y]): Pt => [round(x), round(y)])
        .sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      return `${letter} ${ends[0]} to ${ends[1]}${bared ? ' bared' : ''}`;
    }
  );
const drawn = (
  faces: readonly FoldedFace[],
  creases: ChangedCrease[],
  onPaper?: Partial<CreasesOnPaper>
) => linesOn(foldedStep('step', 'p', faces), creases, onPaper);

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
    // The right half moved down a hair: one line, as near to both as it can be.
    expect(drawn(spread([0, 0.004]), fold)).toEqual(['valley 0,0.249 to 1,0.255']);
    // Moved farther, it is drawn on each.
    expect(drawn(spread([0, 0.05]), fold)).toEqual([
      'valley 0,0.25 to 0.5,0.25',
      'valley 0.5,0.3 to 1,0.3',
    ]);
  });

  it('say when they show only on the strip of a layer that spreading the one over it opens', () => {
    const [under, over] = BOOK;
    const both = [crease('valley', [-0.5, 0], [0.5, 0])];
    const placed = (spread: Pt) => drawn([under!, { ...over!, spread }], both);
    // The layer over it 0.03 to the right and 0.02 down: a tick on the strip that leaves.
    expect(placed([0.03, 0.02])).toEqual([
      'mountain 0.029,0.51 to 0.52,0.51',
      'valley 0,0.49 to 0.029,0.49 bared',
    ]);
    // With none, the one behind is not seen at all.
    expect(placed([0, 0])).toEqual(['mountain 0,0.5 to 0.5,0.5']);
  });

  it('are whole on a layer before they run on over the strip of the one behind it', () => {
    // Folded in half again, the layer in front a little below the one behind: nearly in line with a part of it alone.
    const [under, over] = BOOK;
    const again = [
      crease('valley', [-0.5, 0], [0, 0]),
      crease('mountain', [0, 0], [0.3, 0]),
      crease('mountain', [0.3, 0], [0.5, 0]),
    ];
    expect(drawn([under!, { ...over!, spread: [0.03, 0.013] }], again)).toEqual([
      'valley 0.03,0.506 to 0.523,0.506',
      'valley 0,0.494 to 0.03,0.494 bared',
    ]);
  });

  it('run on over the strip where they reach it from paper that was seen before', () => {
    // The right quarter of the sheet folded over, on what lies between 0 and 0.25.
    const faces = (spread: Pt): FoldedFace[] => [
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
        lay: ([x, y]) => [0.5 - x, y],
        side: 'back',
        spread,
      },
    ];
    const fold = [crease('mountain', [-0.5, 0], [0.25, 0])];
    // To the edge of the layer over them as it is drawn, on either side of where it lay.
    expect(drawn(faces([0.05, 0]), fold)).toEqual(['mountain 0,0.5 to 0.55,0.5']);
    expect(drawn(faces([-0.05, 0]), fold)).toEqual([
      'mountain 0,0.5 to 0.45,0.5',
      // The strip that opens on its other side.
      'mountain 0.7,0.5 to 0.75,0.5 bared',
    ]);
  });

  it('keep to the edge of the layer over them where the spread slides it across them', () => {
    // The right half of the sheet's middle folded over, its edge along x = 0; past its ends the sheet shows.
    const faces = (spread: Pt): FoldedFace[] => [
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
          [0.25, -0.2],
          [0.5, -0.2],
          [0.5, 0.2],
          [0.25, 0.2],
        ],
        lay: ([x, y]) => [0.5 - x, y],
        side: 'back',
        spread,
      },
    ];
    const along = [crease('mountain', [0, -0.5], [0, 0.5])];
    const placed = (spread: Pt) => drawn(faces(spread), along);
    // In shares of a picture 1 high, its left end the sheet's.
    expect(placed([0, 0])).toEqual(['mountain 0.5,0 to 0.5,1']);
    // Off the line it stays where it is; a hair over it, it is one line still, between the two.
    expect(placed([0.05, 0])).toEqual(['mountain 0.5,0 to 0.5,1']);
    expect(placed([-0.004, 0])).toEqual(['mountain 0.498,0 to 0.498,1']);
    // Farther, it steps out to that edge.
    expect(placed([-0.05, 0])).toEqual([
      'mountain 0.45,0.3 to 0.45,0.7',
      'mountain 0.5,0 to 0.5,0.3',
      'mountain 0.5,0.7 to 0.5,1',
    ]);
    // A fold beside that edge, not along it, is under the layer now.
    expect(drawn(faces([-0.05, 0]), [crease('mountain', [-0.02, -0.2], [-0.02, 0.2])])).toEqual([]);
  });

  it('keep to the lower edge of two layers that end along them, where it lies farther out', () => {
    // Two layers to the right of x = 0, one over the other, on the sheet that is folded there.
    const faces = (over: Pt, under: Pt): FoldedFace[] => [
      { paper: strip(-0.5, 0.25) },
      { paper: strip(0.25, 0.5), lay: ([x, y]) => [0.5 - x, y], side: 'back', spread: under },
      { paper: strip(0.5, 0.75), lay: ([x, y]) => [x - 0.5, y], spread: over },
    ];
    const along = [crease('mountain', [0, -0.5], [0, 0.5])];
    // Both slid across the line, the lower one farther: only past its edge is the sheet seen.
    expect(drawn(faces([-0.02, 0], [-0.05, 0]), along)).toEqual(['mountain 0.45,0 to 0.45,1']);
    expect(drawn(faces([-0.05, 0], [-0.02, 0]), along)).toEqual(['mountain 0.45,0 to 0.45,1']);
  });

  it('are on a crease over them that was there before, where they run under all of it', () => {
    // On the half of the book that is under the other.
    const made = [crease(null, [-0.4, 0], [-0.25, 0]), crease(null, [-0.25, 0], [-0.1, 0])];
    const under = (from: Pt, to: Pt) => drawn(BOOK, made, { had: [crease(null, from, to)] });
    expect(drawn(BOOK, made)).toEqual([]);
    expect(under([0.1, 0], [0.4, 0])).toEqual(['valley 0.1,0.5 to 0.4,0.5']);
    expect(under([0.2, 0], [0.3, 0])).toEqual(['valley 0.2,0.5 to 0.3,0.5']);
    // One that goes on past them would have a line that stops partway along it.
    expect(under([0, 0], [0.4, 0])).toEqual([]);
    // Not on one beside them, nor on one that crosses them.
    expect(under([0.1, 0.1], [0.4, 0.1])).toEqual([]);
    expect(under([0.2, -0.5], [0.2, 0.5])).toEqual([]);
  });

  describe('where two layers meet', () => {
    /** Both sides of the sheet folded in to its middle, over what `between` lays on the half behind them. */
    const doors = (spread: Pt = [0, 0], between: FoldedFace[] = []): FoldedFace[] => [
      { paper: strip(-0.25, 0.25) },
      ...between,
      ...DOORS.map((door) => ({ ...door, spread })),
    ];
    const middle = [crease('valley', [0, -0.5], [0, 0.5])];

    it('are drawn between them, as a cupboard fold folded in half', () => {
      expect(drawn(doors(), middle)).toEqual(['valley 0.25,0 to 0.25,1']);
      // Spread, where they meet now; and a tick on the strip they leave under them.
      expect(drawn(doors([-0.03, -0.02]), middle)).toEqual([
        'valley 0.245,0 to 0.245,0.961',
        'valley 0.275,0.98 to 0.275,1 bared',
      ]);
      // Spread less, the two are one line, and it stays where the layers meet.
      expect(drawn(doors([-0.005, -0.02]), middle)).toEqual(['valley 0.245,0 to 0.246,1']);
    });

    it('are hidden there by a layer that runs on under both', () => {
      const band: FoldedFace = { paper: strip(0.6, 0.8, 0.1, 0.3), lay: ([x, y]) => [x - 0.7, y] };
      expect(drawn(doors([0, 0], [band]), middle)).toEqual([
        'valley 0.25,0 to 0.25,0.6',
        'valley 0.25,0.8 to 0.25,1',
      ]);
      // One the kernel could not place, with the front's level, hides no less.
      expect(drawn(doors([0, 0], [{ ...band, level: 0 }]), middle)).toHaveLength(2);
      // Folded itself, it is the one that shows.
      const both = [...middle, crease('mountain', [0.7, 0.1], [0.7, 0.3])];
      expect(drawn(doors([0, 0], [band]), both)).toEqual([
        'valley 0.25,0 to 0.25,0.6',
        'valley 0.25,0.8 to 0.25,1',
        'mountain 0.25,0.6 to 0.25,0.8',
      ]);
      // Not placed, it is not known to be.
      expect(drawn(doors([0, 0], [{ ...band, level: 0 }]), both)).toHaveLength(2);
    });

    describe('past the paper that is folded', () => {
      /** The doors over a half that ends at y = 0.2, short of them. */
      const longDoors = (left: Partial<FoldedFace> = {}, right: Partial<FoldedFace> = {}) => [
        { paper: strip(-0.25, 0.25, -0.5, 0.2) },
        { ...DOORS[0], ...left },
        { ...DOORS[1], ...right },
      ];
      const folded = (...creases: Drawn[]) => ({ folded: foldedSheet(patternOf(creases)) });
      const inHalf = folded(...DOOR_CREASES, BOOK_CREASE);

      it('go on where the next step folds the one onto the other', () => {
        expect(drawn(longDoors(), middle)).toEqual(['valley 0.25,0 to 0.25,0.7']);
        expect(drawn(longDoors(), middle, inHalf)).toEqual(['valley 0.25,0 to 0.25,1']);
        // At either end.
        const past = [{ paper: strip(-0.25, 0.25, -0.2, 0.1) }, ...DOORS];
        expect(drawn(past, middle)).toEqual(['valley 0.25,0.3 to 0.25,0.6']);
        expect(drawn(past, middle, inHalf)).toEqual(['valley 0.25,0 to 0.25,1']);
        // As far as both go.
        const shorter = longDoors({}, { paper: strip(0.25, 0.5, -0.5, 0.35) });
        expect(drawn(shorter, middle, inHalf)).toEqual(['valley 0.25,0 to 0.25,0.85']);
        // Over a layer under them that hid the fold.
        const band: FoldedFace = {
          paper: strip(0.6, 0.8, 0.1, 0.3),
          lay: ([x, y]) => [x - 0.7, y],
        };
        expect(drawn(doors([0, 0], [band]), middle, inHalf)).toEqual(['valley 0.25,0 to 0.25,1']);
      });

      it('stop where the two do anything else', () => {
        const short = ['valley 0.25,0 to 0.25,0.7'];
        // One of them opens as the rest is folded; nothing folds between them.
        expect(drawn(longDoors(), middle, folded(DOOR_CREASES[1], BOOK_CREASE))).toEqual(short);
        expect(drawn(longDoors(), middle, folded(...DOOR_CREASES))).toEqual(short);
        // One layer runs on over the fold.
        const across: FoldedFace = {
          paper: strip(0.6, 0.8, 0.2, 0.5),
          lay: ([x, y]) => [x - 0.7, y],
        };
        expect(drawn([...longDoors(), across], middle, inHalf)).toEqual(short);
        // Past the first gap between them they may meet again: not known to be the same fold.
        const cut = longDoors({}, { paper: strip(0.25, 0.5, -0.5, 0.3) });
        const rest: FoldedFace = { ...DOORS[1], paper: strip(0.25, 0.5, 0.4, 0.5) };
        expect(drawn([...cut, rest], middle, inHalf)).toEqual(['valley 0.25,0 to 0.25,0.8']);
      });

      it('follow the one in front where the layers are spread', () => {
        // Both alike: one line, along their edges.
        const spread = { spread: [-0.03, 0] as Pt };
        expect(drawn(longDoors(spread, spread), middle, inHalf)).toEqual([
          'valley 0.25,0 to 0.25,1',
        ]);
      });

      it('keep the stretch of the sheet at that one’s edge', () => {
        const [line] = placeFoldLines(paperFacesOf(foldedStep('step', 'p', longDoors()))!, middle, {
          unit: 100,
          rounding: 0,
          ...inHalf,
        });
        expect(line!.paper.map(({ from, to }) => [from.x, from.y, to.x, to.y].map(round))).toEqual([
          [0, -0.5, 0, 0.2],
          [0.5, 0.2, 0.5, 0.5],
        ]);
      });
    });
  });

  it('are read alike off a Default spread, which keeps only the pieces of a layer that show', () => {
    // Its top face lies at the paper's −x: a fold through both at one height.
    const through = [crease('valley', [-0.98, 0.26], [0.98, 0.26])];
    const placed = (spread: boolean) =>
      placeFoldLines(paperFacesOf(defaultSpreadStep({ spread }))!, through, {
        unit: 1,
        rounding: 0,
      }).map(({ from, to, bared }) => [
        ...[from[0], to[0]].map(round).sort((a, b) => a - b),
        bared,
      ]);
    expect(placed(false)).toEqual([[0, 1, false]]);
    // On the top face from where it is drawn, and a tick on the strip the other shows beside it.
    expect(placed(true)).toEqual([
      [0.04, 1, false],
      [0, 0.04, true],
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
    expect(drawn(faces, beside, { rounding: 7e-4 })).toHaveLength(1);
  });
});
