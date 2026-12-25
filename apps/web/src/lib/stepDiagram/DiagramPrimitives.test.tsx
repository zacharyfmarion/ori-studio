import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createDiagramRenderContext, diagramShapes } from './DiagramPrimitives';
import { createDiagramProjector, foldArrowArc, type DiagramCubic } from './stepDiagramGeometry';
import type { PaperCover, StepDiagramPrimitive, WhiteArrowUnder } from './stepDiagramModel';

const UNIT = { width: 1, height: 1 };
const PROJECT = createDiagramProjector(UNIT, 400);

/** A card's marks as a document: each drawn on the paper and off it, the paper's edge between. */
function drawn(primitives: readonly StepDiagramPrimitive[]): Document {
  const context = createDiagramRenderContext(primitives, UNIT, PROJECT);
  const markup = renderToStaticMarkup(
    <svg xmlns="http://www.w3.org/2000/svg">{diagramShapes(primitives, context)}</svg>
  );
  return new DOMParser().parseFromString(markup, 'image/svg+xml');
}

/** A ring of four corners, in sheet units. */
const box = (x0: number, y0: number, x1: number, y1: number): PaperCover[number] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** An arc across the sheet's middle, and a straight path along it, each with its tail on the left. */
const OUT = foldArrowArc([0.2, 0.5], [0.8, 0.5], [0.5, 0])!;
const STRAIGHT: DiagramCubic[] = [
  [
    [0.2, 0.5],
    [0.4, 0.5],
    [0.6, 0.5],
    [0.8, 0.5],
  ],
];
/**
 * A face over the right of the sheet, where the tip is, and one over the
 * left, where the tail is: each edge about where the arrow goes under it.
 */
const OVER_TIP: PaperCover = [box(0.55, -1, 2, 2)];
const OVER_TAIL: PaperCover = [box(-1, -1, 0.35, 2)];

type Under = Pick<
  Extract<StepDiagramPrimitive, { kind: 'one-way-arrow' }>,
  'hidden' | 'headDotted' | 'leftOut' | 'goesUnder'
>;
/** A stretch of an arrow under some paper, its ink a `lap` over the line that ends in. */
const under = (start: number, end: number, cover: PaperCover, lap = 0) =>
  ({ hidden: [[start, end]], goesUnder: [{ cover, edge: 0, lap }] }) satisfies Under;

/**
 * A fold arrow's primitive, drawn on an arc or along a path; the end its head
 * is on, and the stretch under a flap there and the paper over it.
 */
interface ArrowCase {
  name: string;
  arrow: (under: Under) => StepDiagramPrimitive;
  headEnd: Under;
  otherEnd: Under;
}

const ARROWS: ArrowCase[] = [
  ...(['valley', 'mountain'] as const).flatMap((fold): ArrowCase[] => [
    {
      name: `a ${fold} arc arrow`,
      arrow: (under: Under): StepDiagramPrimitive => ({
        kind: 'one-way-arrow',
        out: OUT,
        fold,
        ...under,
      }),
      headEnd: under(0.6, 1, OVER_TIP),
      otherEnd: under(0, 0.3, OVER_TAIL),
    },
    {
      name: `a ${fold} path arrow`,
      arrow: (under: Under): StepDiagramPrimitive => ({
        kind: 'path-arrow',
        path: STRAIGHT,
        fold,
        ...under,
      }),
      headEnd: under(0.6, 1, OVER_TIP),
      otherEnd: under(0, 0.3, OVER_TAIL),
    },
  ]),
  {
    name: 'a fold-and-unfold arc arrow',
    arrow: (under) => ({ kind: 'fold-arrow', out: OUT, ...under }),
    headEnd: under(0, 0.25, OVER_TAIL),
    otherEnd: under(0.7, 1, OVER_TIP),
  },
  {
    name: 'a fold-and-unfold path arrow',
    arrow: (under) => ({ kind: 'path-arrow', path: STRAIGHT, fold: 'fold-unfold', ...under }),
    headEnd: under(0, 0.25, OVER_TAIL),
    otherEnd: under(0.7, 1, OVER_TIP),
  },
];

/** What is painted: every path but a clip's. */
const painted = (document: Document) =>
  [...document.querySelectorAll('path')].filter((path) => !path.closest('clipPath'));

/** Whether a path is an arrow's head: filled, its back a curve, or a mountain's outline, mitred. */
const isHead = (path: Element) => {
  const d = path.getAttribute('d')!;
  return d.includes('Q') || (d.endsWith('Z') && path.getAttribute('stroke-linejoin') === 'miter');
};

/** The head of an arrow; none where it is in dots. */
const headOf = (document: Document) => painted(document).find(isHead) ?? null;

/** What an arrow at its Depths is drawn with but its head, on the paper and off it: how many outlines are filled at once. */
const outlines = (document: Document) =>
  painted(document)
    .filter((path) => path.matches('.step-diagram__arrowhead') && !isHead(path))
    .map((path) => path.getAttribute('d')!.split('Z').length - 1);

/** The clips a tucked head is drawn through, not the paper's. */
const tuckClips = (document: Document) =>
  document.querySelectorAll('clipPath[id^="step-diagram-tuck-"]');

/** The loops of a clip's outline. */
const loopsOf = (clip: Element) =>
  clip
    .querySelector('path')!
    .getAttribute('d')!
    .split('Z')
    .slice(0, -1)
    .map((loop) =>
      [...loop.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => ({
        x: Number(x),
        y: Number(y),
      }))
    );

/** What is drawn in dashes: a mark's stretches behind a flap, saved before it had a Depth. */
const dashed = (document: Document) => document.querySelectorAll('[stroke-dasharray]');

describe('a fold arrow whose stretches under the paper are left out (Behind: Hidden)', () => {
  it.each(ARROWS)(
    '$name is drawn only in front, its head tucked under the paper over that end',
    ({ name, arrow, headEnd }) => {
      const front = headOf(drawn([arrow({})]))!.getAttribute('d');
      const left = drawn([arrow({ ...headEnd, leftOut: true })]);
      // On the paper and off it, a stroke, or a fold-and-unfold arrow's two.
      const strokes = name.includes('unfold') ? 2 : 1;
      expect(outlines(left)).toEqual([strokes, strokes]);
      expect(dashed(left)).toHaveLength(0);
      // Its clip written once, what the face leaves open of the box round the head, for both of its drawings.
      const clips = tuckClips(left);
      expect(clips).toHaveLength(1);
      const id = clips[0]!.getAttribute('id')!;
      expect(id).toMatch(/^step-diagram-tuck-/);
      expect(clips[0]!.querySelector('path')!.getAttribute('clip-rule')).toBe('evenodd');
      const heads = painted(left).filter(isHead);
      expect(heads).toHaveLength(2);
      for (const head of heads) {
        expect(head.closest(`g[clip-path="url(#${id})"]`)).not.toBeNull();
        // Laid back from where it was drawn in front.
        expect(head.getAttribute('d')).not.toBe(front);
      }
    }
  );

  it.each(ARROWS)(
    '$name keeps its head as it was when its end is in front',
    ({ arrow, otherEnd }) => {
      const front = headOf(drawn([arrow({})]))!.getAttribute('d');
      const left = drawn([arrow({ ...otherEnd, leftOut: true })]);
      expect(tuckClips(left)).toHaveLength(0);
      expect(headOf(left)!.getAttribute('d')).toBe(front);
    }
  );

  it.each(ARROWS)('$name draws nothing when none of it is in front', ({ arrow }) => {
    expect(painted(drawn([arrow({})])).length).toBeGreaterThan(0);
    const left = drawn([arrow({ ...under(0, 1, OVER_TIP), leftOut: true })]);
    expect(painted(left)).toHaveLength(0);
  });

  it('clips the head by one outline, of what no face over it covers', () => {
    // The flap over the tip in two faces, one's edge short of the other's, and one far off.
    const cover = [box(0.55, -1, 2, 0.55), box(0.52, 0.5, 2, 2), box(0.9, 0.9, 0.95, 0.95)];
    const left = drawn([
      { kind: 'one-way-arrow', out: OUT, fold: 'valley', ...under(0.6, 1, cover), leftOut: true },
    ]);
    const clips = tuckClips(left);
    expect(clips).toHaveLength(1);
    const [outline, ...more] = loopsOf(clips[0]!);
    expect(more).toEqual([]);
    // Down the one edge, and in to the other.
    const steps = [
      [0.55, 0.5],
      [0.52, 0.5],
    ] as const;
    for (const step of steps) {
      const { x, y } = PROJECT(step);
      expect(outline!.some((at) => Math.hypot(at.x - x, at.y - y) < 1e-3)).toBe(true);
    }
    expect(outline).toHaveLength(6);
  });

  it('clips it by no more under a deep pile of flaps', () => {
    const pile = Array.from({ length: 1000 }, (_, i) => box(0.55 + i / 1e4, -1, 2, 2));
    const [one, all] = [OVER_TIP, pile].map((cover) => {
      const left = drawn([
        { kind: 'one-way-arrow', out: OUT, fold: 'valley', ...under(0.6, 1, cover), leftOut: true },
      ]);
      return left.documentElement.innerHTML;
    });
    expect(all).toBe(one);
  });
});

/** What is filled with the paper's face. */
const inside = (document: Document) =>
  document.querySelectorAll<SVGPathElement>('path.step-diagram__sheet');

/** How far across a drawing the paper over its right starts, that clips a path in it: where what it leaves open ends. */
const paperFrom = (path: Element) => {
  const [, id] = path
    .closest('g[clip-path]')!
    .getAttribute('clip-path')!
    .match(/#(.+)\)/)!;
  const loops = loopsOf(path.ownerDocument.querySelector(`clipPath[id="${id}"]`)!);
  return Math.max(...loops.flat().map(({ x }) => x));
};

describe('a white or solid arrow under the paper', () => {
  type WhiteArrow = Extract<StepDiagramPrimitive, { kind: 'white-arrow' }>;
  const FILLS = ['white', 'black'] as const;
  const arrow = (fill: WhiteArrow['fill'], under?: WhiteArrow['under']): StepDiagramPrimitive => ({
    kind: 'white-arrow',
    path: STRAIGHT,
    width: 'regular',
    tail: 'square',
    fill,
    ...(under ? { under } : {}),
  });
  /** Under some paper that can hide all of it, its tip from so far along it. */
  const underPaper = (tip: number, cover = OVER_TIP, lap = 0): WhiteArrowUnder => ({
    papers: [{ cover, edge: 0, lap, part: [0, 1] }],
    tip,
  });
  const TIP = underPaper(0.35 / 0.6);
  const clipped = (path: Element) => path.closest('g[clip-path*="step-diagram-tuck-"]') !== null;

  it.each(FILLS)(
    'has the %s arrow’s fill and outline only where the paper is not over it',
    (fill) => {
      const front = painted(drawn([arrow(fill)]));
      const document = drawn([arrow(fill, TIP)]);
      const [solid, dots] = [true, false].map((is) =>
        painted(document).filter((path) => clipped(path) === is)
      );
      // Every path it is drawn with in front, as it was but for the clip.
      expect(solid!.map((path) => path.outerHTML)).toEqual(front.map((path) => path.outerHTML));
      // Round the rest of it dots, with nothing inside: on the paper and off it.
      expect(dots).toHaveLength(2);
      for (const path of dots!) {
        expect(path.getAttribute('class')).toBe('step-diagram__arrowhead');
        expect(path.getAttribute('d')!.split('Z').length - 1).toBeGreaterThan(10);
      }
    }
  );

  it.each(FILLS)('leaves the rest of the %s arrow out when it is hidden', (fill) => {
    const document = drawn([arrow(fill, { ...TIP, leftOut: true })]);
    expect(painted(document).length).toBeGreaterThan(0);
    expect(painted(document).every(clipped)).toBe(true);
    const whole = drawn([arrow(fill, { ...underPaper(0), leftOut: true })]);
    expect(painted(whole)).toHaveLength(0);
  });

  it('is clipped by one path, however many faces are over it, which a PDF keeps as a clip', () => {
    const cover = [...OVER_TIP, box(0.5, 0.3, 0.7, 0.45), box(0.6, 0.3, 0.7, 0.7)];
    const document = drawn([arrow('white', underPaper(0.5, cover))]);
    const clips = [...tuckClips(document)];
    expect(clips).toHaveLength(1);
    const [clip] = clips;
    expect(clip!.children).toHaveLength(1);
    expect(clip!.children[0]!.getAttribute('clip-rule')).toBe('evenodd');
    expect(clip!.hasAttribute('clip-path')).toBe(false);
    // Its fill in it, and its outline, on the paper and off it.
    expect(document.querySelectorAll(`g[clip-path="url(#${clip!.id})"]`)).toHaveLength(4);
  });

  it.each(FILLS)('has the %s arrow in dots alone where the paper is over all of it', (fill) => {
    const document = drawn([arrow(fill, underPaper(0.35 / 0.6, [box(-1, -1, 2, 2)]))]);
    expect(tuckClips(document)).toHaveLength(0);
    // Its dots, on the paper and off it.
    expect(painted(document)).toHaveLength(2);
    expect(outlines(document).every((dots) => dots > 10)).toBe(true);
  });

  it('has its ink go a lap over the line of the paper it is one in colour with, and never the white in it', () => {
    const lapped = underPaper(0.35 / 0.6, OVER_TIP, 0.01);
    const front = drawn([arrow('white', lapped)]);
    expect(tuckClips(front)).toHaveLength(2);
    const [face, outline] = [inside(front)[0]!, inside(front)[0]!.parentElement!];
    const ink = outline.parentElement!.querySelector('path[stroke-linejoin="miter"]')!;
    const flush = paperFrom(inside(drawn([arrow('white', TIP)]))[0]!);
    expect(paperFrom(face)).toBeCloseTo(flush, 6);
    expect(paperFrom(ink) - flush).toBeGreaterThan(0);
    // A solid one is ink all through.
    const solid = drawn([arrow('black', lapped)]);
    expect(tuckClips(solid)).toHaveLength(1);
    expect(paperFrom(painted(solid)[0]!)).toBeCloseTo(paperFrom(ink), 6);
  });

  it.each(FILLS)(
    'has the %s arrow that curls back over the paper in two parts, the one in front through no clip',
    (fill) => {
      // Off the paper to its left and back, its tip alone under it.
      const corners = [
        [0.8, 0.2],
        [0.2, 0.2],
        [0.2, 0.8],
        [0.8, 0.8],
      ] as const;
      const papers = [{ cover: OVER_TIP, edge: 0, part: [0.5, 1] as const }];
      const curled = {
        ...arrow(fill, { papers, tip: 0.86 }),
        path: corners.slice(1).map((b, i): DiagramCubic => [corners[i]!, corners[i]!, b, b]),
      } as WhiteArrow;
      // On the paper, and off it.
      const drawings = [...drawn([curled]).querySelectorAll('g.step-diagram__arrow')];
      expect(drawings).toHaveLength(2);
      for (const drawing of drawings) {
        const paths = [...drawing.querySelectorAll('path')];
        const isLine = (path: Element) => path.getAttribute('stroke-linejoin') === 'miter';
        const lines = paths.filter(isLine);
        const fills = paths.filter((path) => !isLine(path)).slice(0, -1);
        const isClosed = (path: Element) => path.getAttribute('d')!.endsWith('Z');
        expect(lines.map(clipped)).toEqual([false, true]);
        expect(fills.map(clipped)).toEqual([false, true]);
        // No line across it where it is cut.
        expect(lines.map(isClosed)).toEqual([false, false]);
        expect(fills.map(isClosed)).toEqual([true, true]);
        // The white in one part is not over the line round the other.
        if (fill === 'white') expect(paths.slice(0, 2)).toEqual(fills);
        // Its dots last, through no clip.
        expect(clipped(paths.at(-1)!)).toBe(false);
      }
    }
  );
});

describe('a mountain fold’s head', () => {
  const MOUNTAINS = ARROWS.filter(({ name }) => name.startsWith('a mountain'));

  it.each(MOUNTAINS)(
    '$name is hollow on the paper, whose face is inside its outline',
    ({ arrow, headEnd, otherEnd }) => {
      for (const behind of [{}, otherEnd, { ...headEnd, leftOut: true } as const]) {
        const document = drawn([arrow(behind)]);
        // Off the paper it is only its outline, whose ink there may be the paper's white.
        const [face, ...others] = inside(document);
        expect(others).toEqual([]);
        expect(face!.closest('.step-diagram__ground')).toBeNull();
        // Its outline is drawn next, over it.
        const paths = painted(document);
        const outline = paths[paths.indexOf(face!) + 1]!;
        expect(isHead(outline)).toBe(true);
        expect(face!.getAttribute('d')).toBe(outline.getAttribute('d'));
      }
    }
  );

  it.each(MOUNTAINS)(
    '$name has the white in it stop at the line of the paper, over which its ink goes a lap',
    ({ arrow }) => {
      const document = drawn([arrow({ ...under(0.6, 1, OVER_TIP, 0.01), leftOut: true })]);
      const [flush, over] = [inside(document)[0]!, headOf(document)!].map(paperFrom);
      expect(tuckClips(document)).toHaveLength(2);
      expect(over! - flush!).toBeGreaterThan(0);
    }
  );

  it.each(MOUNTAINS)(
    '$name shows the paper over it where it is under there',
    ({ arrow, headEnd }) => {
      const document = drawn([arrow({ hidden: headEnd.hidden })]);
      expect(headOf(document)).not.toBeNull();
      expect(inside(document)).toHaveLength(0);
    }
  );
});

describe('a fold arrow whose head is under the paper with it', () => {
  it.each(ARROWS)('$name has its head in dots, and nothing inside it', ({ arrow, headEnd }) => {
    const dotted = drawn([arrow({ ...headEnd, headDotted: true })]);
    expect(headOf(dotted)).toBeNull();
    expect(inside(dotted)).toHaveLength(0);
    // On the paper and off it: its strokes in front, and a dot after another.
    const [on, off] = outlines(dotted);
    expect(on).toBeGreaterThan(5);
    expect(off).toBe(on);
  });

  /** Arrows so short that their heads are capped well under full size, and what a head of theirs is drawn as. */
  const SHORT_OUT = foldArrowArc([0.46, 0.5], [0.54, 0.5], [0.5, 0])!;
  const SHORT_PATH: DiagramCubic[] = [
    [
      [0.46, 0.5],
      [0.48, 0.5],
      [0.52, 0.5],
      [0.54, 0.5],
    ],
  ];
  it.each([
    ['a valley arc arrow', { kind: 'one-way-arrow', out: SHORT_OUT, fold: 'valley' }],
    ['a mountain arc arrow', { kind: 'one-way-arrow', out: SHORT_OUT, fold: 'mountain' }],
    ['a valley path arrow', { kind: 'path-arrow', path: SHORT_PATH, fold: 'valley' }],
    ['a mountain path arrow', { kind: 'path-arrow', path: SHORT_PATH, fold: 'mountain' }],
    ['a fold-and-unfold arc arrow', { kind: 'fold-arrow', out: SHORT_OUT }],
    ['a fold-and-unfold path arrow', { kind: 'path-arrow', path: SHORT_PATH, fold: 'fold-unfold' }],
    [
      'a pleat arrow',
      { kind: 'pleat-arrow', from: [0.46, 0.5], to: [0.54, 0.5], kinks: 1, mirrored: false },
    ],
  ] as [string, Extract<StepDiagramPrimitive, { headDotted?: true }>][])(
    'is solid on %s too short for a full one, and in dots where it keeps its size',
    (_, arrow) => {
      // Under at both ends, wherever its head is.
      const hidden = { ...under(0, 1, [box(-1, -1, 2, 2)]), headDotted: true } as const;
      const small = drawn([{ ...arrow, ...hidden }]);
      expect(headOf(small)!.getAttribute('d')).toBe(headOf(drawn([arrow]))!.getAttribute('d'));
      expect(tuckClips(small)).toHaveLength(0);
      expect(inside(small)).toHaveLength(0);
      expect(headOf(drawn([{ ...arrow, ...hidden, constantHead: true }]))).toBeNull();
    }
  );
});

describe('a fold arrow saved with an end behind a flap', () => {
  it.each(ARROWS)(
    '$name is dashed there, whatever its strokes run over, its head as it is in front',
    ({ arrow, headEnd: { hidden } }) => {
      const document = drawn([arrow({ hidden })]);
      expect(dashed(document).length).toBeGreaterThan(0);
      expect(outlines(document)).toEqual([]);
      expect(headOf(document)!.getAttribute('d')).toBe(
        headOf(drawn([arrow({})]))!.getAttribute('d')
      );
    }
  );
});
