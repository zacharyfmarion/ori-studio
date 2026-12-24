import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createDiagramRenderContext, diagramShapes } from './DiagramPrimitives';
import { createDiagramProjector, foldArrowArc, type DiagramCubic } from './stepDiagramGeometry';
import type { DiagramHeadCover, StepDiagramPrimitive } from './stepDiagramModel';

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
const box = (x0: number, y0: number, x1: number, y1: number): DiagramHeadCover[number] => [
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
const OVER_TIP: DiagramHeadCover = [box(0.55, -1, 2, 2)];
const OVER_TAIL: DiagramHeadCover = [box(-1, -1, 0.35, 2)];

type Behind = Pick<
  Extract<StepDiagramPrimitive, { kind: 'one-way-arrow' }>,
  'hidden' | 'headDotted' | 'leftOut' | 'headCover'
>;

/**
 * A fold arrow's primitive, drawn on an arc or along a path; the end its head
 * is on, and the stretch behind a flap there and the faces over it.
 */
interface ArrowCase {
  name: string;
  arrow: (behind: Behind) => StepDiagramPrimitive;
  headEnd: Behind;
  otherEnd: Behind;
}

const ARROWS: ArrowCase[] = [
  ...(['valley', 'mountain'] as const).flatMap((fold): ArrowCase[] => [
    {
      name: `a ${fold} arc arrow`,
      arrow: (behind: Behind): StepDiagramPrimitive => ({
        kind: 'one-way-arrow',
        out: OUT,
        fold,
        ...behind,
      }),
      headEnd: { hidden: [[0.6, 1]], headCover: OVER_TIP },
      otherEnd: { hidden: [[0, 0.3]] },
    },
    {
      name: `a ${fold} path arrow`,
      arrow: (behind: Behind): StepDiagramPrimitive => ({
        kind: 'path-arrow',
        path: STRAIGHT,
        fold,
        ...behind,
      }),
      headEnd: { hidden: [[0.6, 1]], headCover: OVER_TIP },
      otherEnd: { hidden: [[0, 0.3]] },
    },
  ]),
  {
    name: 'a fold-and-unfold arc arrow',
    arrow: (behind) => ({ kind: 'fold-arrow', out: OUT, ...behind }),
    headEnd: { hidden: [[0, 0.25]], headCover: OVER_TAIL },
    otherEnd: { hidden: [[0.7, 1]] },
  },
  {
    name: 'a fold-and-unfold path arrow',
    arrow: (behind) => ({ kind: 'path-arrow', path: STRAIGHT, fold: 'fold-unfold', ...behind }),
    headEnd: { hidden: [[0, 0.25]], headCover: OVER_TAIL },
    otherEnd: { hidden: [[0.7, 1]] },
  },
];

/** The head of an arrow drawn in front: the filled head, or a mountain's outline, mitred. */
const headOf = (document: Document) =>
  document.querySelector('path.step-diagram__arrowhead, path[stroke-linejoin="miter"]');

/** The clips a tucked head is drawn through, not the paper's. */
const tuckClips = (document: Document) =>
  document.querySelectorAll('clipPath[id^="step-diagram-tuck-"]');

/** What is painted: every path but a clip's. */
const painted = (document: Document) =>
  [...document.querySelectorAll('path')].filter((path) => !path.closest('clipPath'));

/** An arrow's strokes, its head's outline aside. */
const strokes = (document: Document) =>
  [...document.querySelectorAll('path.step-diagram__line--arrow')].filter(
    (path) => path.getAttribute('stroke-linejoin') !== 'miter'
  );

describe('a fold arrow whose stretches behind a flap are left out (Behind: Hidden)', () => {
  it.each(ARROWS)(
    '$name draws none of them, and tucks its head under the faces over its end',
    ({ arrow, headEnd }) => {
      const dotted = drawn([arrow(headEnd)]);
      expect(dotted.querySelectorAll('[stroke-dasharray]').length).toBeGreaterThan(0);
      const front = headOf(drawn([arrow({})]))!.getAttribute('d');

      const left = drawn([arrow({ ...headEnd, leftOut: true })]);
      expect(left.querySelectorAll('[stroke-dasharray]')).toHaveLength(0);
      // Its strokes in front, each stopped short of where the dotted look's solid one ran to.
      const solid = strokes(dotted).filter((path) => !path.hasAttribute('stroke-dasharray'));
      expect(strokes(left)).toHaveLength(solid.length);
      expect(strokes(left).map((path) => path.getAttribute('d'))).not.toEqual(
        solid.map((path) => path.getAttribute('d'))
      );
      // Its clip written once, the box round the head less the face, for both of its drawings.
      const clips = tuckClips(left);
      expect(clips).toHaveLength(1);
      const id = clips[0]!.getAttribute('id')!;
      expect(id).toMatch(/^step-diagram-tuck-/);
      expect(clips[0]!.querySelector('path')!.getAttribute('clip-rule')).toBe('evenodd');
      const tucked = left.querySelectorAll(`g[clip-path="url(#${id})"]`);
      expect(tucked).toHaveLength(2);
      // The head in it, laid back from where it was drawn in front.
      const head = tucked[0]!.querySelector('path')!;
      expect(head.getAttribute('d')).not.toBe(front);
      expect(head.closest('clipPath')).toBeNull();
    }
  );

  it.each(ARROWS)(
    '$name keeps its head as it was when its end is in front',
    ({ arrow, otherEnd }) => {
      const front = headOf(drawn([arrow({})]))!.getAttribute('d');
      const left = drawn([arrow({ ...otherEnd, leftOut: true })]);
      expect(tuckClips(left)).toHaveLength(0);
      expect(left.querySelectorAll('[stroke-dasharray]')).toHaveLength(0);
      expect(headOf(left)!.getAttribute('d')).toBe(front);
    }
  );

  it.each(ARROWS)('$name draws nothing when none of it is in front', ({ arrow }) => {
    expect(painted(drawn([arrow({})])).length).toBeGreaterThan(0);
    const left = drawn([arrow({ hidden: [[0, 1]], leftOut: true, headCover: OVER_TIP })]);
    expect(painted(left)).toHaveLength(0);
  });

  it('clips the head by each face that comes near it, nested, and by none that does not', () => {
    const arrow: StepDiagramPrimitive = {
      kind: 'one-way-arrow',
      out: OUT,
      fold: 'valley',
      hidden: [[0.6, 1]],
      leftOut: true,
      // The flap over the tip, a face over its corner that reaches past it, and one far off.
      headCover: [...OVER_TIP, box(0.5, 0.3, 0.7, 0.7), box(0.9, 0.9, 0.95, 0.95)],
    };
    const left = drawn([arrow]);
    const ids = [...tuckClips(left)].map((clip) => clip.getAttribute('id'));
    expect(ids).toHaveLength(2);
    const [outer, inner] = ids;
    const nested = left.querySelector(
      `g[clip-path="url(#${outer})"] > g[clip-path="url(#${inner})"]`
    );
    expect(nested!.querySelector('path.step-diagram__arrowhead')).not.toBeNull();
  });
});

/** What is filled with the paper's face. */
const inside = (document: Document) => document.querySelectorAll('path.step-diagram__sheet');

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
  const TIP = { cover: OVER_TIP, tip: 0.35 / 0.6 };
  const clipped = (path: Element) => path.closest('g[clip-path*="step-diagram-tuck-"]') !== null;

  it.each(FILLS)(
    'has the %s arrow’s fill and outline only where the paper is not over it',
    (fill) => {
      const front = painted(drawn([arrow(fill)]));
      const document = drawn([arrow(fill, TIP)]);
      const [solid, dots] = [false, true].map((dotted) =>
        painted(document).filter((path) => path.hasAttribute('stroke-dasharray') === dotted)
      );
      // Every path it is drawn with in front, as it was but for the clip.
      expect(solid!.map((path) => path.outerHTML)).toEqual(front.map((path) => path.outerHTML));
      expect(solid!.every(clipped)).toBe(true);
      // Round the rest of it in the same ink, with nothing inside: on the paper and off it.
      expect(dots).toHaveLength(2 * 6);
      for (const path of dots!) {
        expect(clipped(path)).toBe(false);
        expect(path.getAttribute('class')).toBe('step-diagram__arc step-diagram__line--arrow');
      }
    }
  );

  it.each(FILLS)('leaves the rest of the %s arrow out when it is hidden', (fill) => {
    const document = drawn([arrow(fill, { ...TIP, leftOut: true })]);
    expect(document.querySelectorAll('[stroke-dasharray]')).toHaveLength(0);
    expect(painted(document).length).toBeGreaterThan(0);
    expect(painted(document).every(clipped)).toBe(true);
    const whole = drawn([arrow(fill, { cover: OVER_TIP, tip: 0, leftOut: true })]);
    expect(painted(whole)).toHaveLength(0);
  });

  it('is clipped by one path to a clip, each inside the last, which a PDF keeps as clips', () => {
    const cover = [...OVER_TIP, box(0.5, 0.3, 0.7, 0.7)];
    const document = drawn([arrow('white', { cover, tip: 0.5 })]);
    const clips = [...tuckClips(document)];
    expect(clips).toHaveLength(2);
    for (const clip of clips) {
      expect(clip.children).toHaveLength(1);
      expect(clip.children[0]!.getAttribute('clip-rule')).toBe('evenodd');
      expect(clip.hasAttribute('clip-path')).toBe(false);
    }
    const [outer, inner] = clips.map((clip) => `g[clip-path="url(#${clip.id})"]`);
    expect(document.querySelectorAll(`${outer} > ${inner}`)).toHaveLength(2);
  });

  it('has a dot on each corner of what is under the paper, and even gaps between', () => {
    const [dots] = [...drawn([arrow('white', TIP)]).querySelectorAll('[stroke-dasharray]')];
    const width = Number(dots!.getAttribute('stroke-width'));
    const [on, off] = dots!.getAttribute('stroke-dasharray')!.split(' ').map(Number);
    expect(on).toBeCloseTo(width, 6);
    expect(off! / width).toBeGreaterThan(1.5);
    expect(off! / width).toBeLessThan(2.5);
    expect(Number(dots!.getAttribute('stroke-dashoffset'))).toBeCloseTo(width / 2, 6);
    const [x0, y0, x1, y1] = dots!
      .getAttribute('d')!
      .match(/-?[\d.]+/g)!
      .map(Number);
    const length = Math.hypot(x1! - x0!, y1! - y0!);
    const times = length / (on! + off!);
    expect(times).toBeCloseTo(Math.round(times), 1);
  });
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
        expect(face!.getAttribute('d')).toBe(headOf(document)!.getAttribute('d'));
        expect(face!.nextElementSibling!.getAttribute('stroke-linejoin')).toBe('miter');
      }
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
    const { hidden } = headEnd;
    const solid = drawn([arrow({ hidden })]);
    const dotted = drawn([arrow({ hidden, headDotted: true })]);
    expect(headOf(dotted)).toBeNull();
    expect(inside(dotted)).toHaveLength(0);
    // Each side of it a dotted stroke of its own, on the paper and off it, from its tip and barb where the solid one's are.
    const dots = (document: Document) =>
      strokes(document).filter((path) => path.hasAttribute('stroke-dasharray'));
    const sides = headOf(solid)!.getAttribute('stroke-linejoin') === 'miter' ? 3 : 4;
    expect(dots(dotted).length - dots(solid).length).toBe(2 * sides);
    const corners = (path: Element) => path.getAttribute('d')!.match(/-?[\d.]+ -?[\d.]+/g)!;
    const ends = dots(dotted).slice(-sides).flatMap(corners);
    for (const corner of corners(headOf(solid)!).slice(0, 2))
      expect(ends.filter((end) => end === corner)).toHaveLength(2);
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
  const FILLED = 'path.step-diagram__arrowhead';
  const OUTLINE = 'path[stroke-linejoin="miter"]';
  it.each([
    ['a valley arc arrow', { kind: 'one-way-arrow', out: SHORT_OUT, fold: 'valley' }, FILLED],
    ['a mountain arc arrow', { kind: 'one-way-arrow', out: SHORT_OUT, fold: 'mountain' }, OUTLINE],
    ['a valley path arrow', { kind: 'path-arrow', path: SHORT_PATH, fold: 'valley' }, FILLED],
    ['a mountain path arrow', { kind: 'path-arrow', path: SHORT_PATH, fold: 'mountain' }, OUTLINE],
    ['a fold-and-unfold arc arrow', { kind: 'fold-arrow', out: SHORT_OUT }, FILLED],
    [
      'a fold-and-unfold path arrow',
      { kind: 'path-arrow', path: SHORT_PATH, fold: 'fold-unfold' },
      FILLED,
    ],
    [
      'a pleat arrow',
      { kind: 'pleat-arrow', from: [0.46, 0.5], to: [0.54, 0.5], kinks: 1, mirrored: false },
      FILLED,
    ],
  ] as [string, Extract<StepDiagramPrimitive, { headDotted?: true }>, string][])(
    'is solid on %s too short for a full one, and in dots where it keeps its size',
    (_, arrow, headed) => {
      // Under at both ends, wherever its head is.
      const under = { hidden: [[0, 1]], headDotted: true } as const;
      const head = (document: Document) => document.querySelector(headed)?.getAttribute('d');
      const small = drawn([{ ...arrow, ...under }]);
      expect(head(small)).toBe(head(drawn([arrow])));
      expect(inside(small)).toHaveLength(0);
      expect(strokes(small).every((path) => path.hasAttribute('stroke-dasharray'))).toBe(true);
      expect(head(drawn([{ ...arrow, ...under, constantHead: true }]))).toBeUndefined();
    }
  );

  it('is solid, with its stretches dotted, unless it says so', () => {
    for (const { arrow, headEnd } of ARROWS) {
      const document = drawn([arrow({ hidden: headEnd.hidden })]);
      expect(headOf(document)!.getAttribute('d')).toBe(
        headOf(drawn([arrow({})]))!.getAttribute('d')
      );
      expect(strokes(document).some((path) => path.hasAttribute('stroke-dasharray'))).toBe(true);
    }
  });
});
