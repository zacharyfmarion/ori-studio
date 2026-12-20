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
  'hidden' | 'behindLook' | 'headCover'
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

      const left = drawn([arrow({ ...headEnd, behindLook: 'hidden' })]);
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
      const left = drawn([arrow({ ...otherEnd, behindLook: 'hidden' })]);
      expect(tuckClips(left)).toHaveLength(0);
      expect(left.querySelectorAll('[stroke-dasharray]')).toHaveLength(0);
      expect(headOf(left)!.getAttribute('d')).toBe(front);
    }
  );

  it.each(ARROWS)('$name draws nothing when none of it is in front', ({ arrow }) => {
    expect(painted(drawn([arrow({})])).length).toBeGreaterThan(0);
    const left = drawn([arrow({ hidden: [[0, 1]], behindLook: 'hidden', headCover: OVER_TIP })]);
    expect(painted(left)).toHaveLength(0);
  });

  it('clips the head by each face that comes near it, nested, and by none that does not', () => {
    const arrow: StepDiagramPrimitive = {
      kind: 'one-way-arrow',
      out: OUT,
      fold: 'valley',
      hidden: [[0.6, 1]],
      behindLook: 'hidden',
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

  it('is drawn dotted, exactly as before, without the look', () => {
    for (const { arrow, headEnd } of ARROWS) {
      const { headCover: _cover, ...dotted } = headEnd;
      expect(new XMLSerializer().serializeToString(drawn([arrow(headEnd)]))).toBe(
        new XMLSerializer().serializeToString(drawn([arrow(dotted)]))
      );
    }
  });
});
