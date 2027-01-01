import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INLINE_LABEL_FONT } from '../../lib/stepDiagram/DiagramPrimitives';
import { DEFAULT_DIAGRAM_STYLE, type KnownDiagramAnnotation } from '../document/diagramDocument';
import { uploadTextFamily } from '../upload/uploadText';
import { withShadeCorners } from './annotationModel';
import {
  annotationAreas,
  annotationDrawing,
  annotationMarks,
  annotationScene,
  annotationShades,
  annotationsAsPainted,
  type AnnotationDrawing,
} from './annotationPrimitives';
import { BEHIND_CASES, BEHIND_LAYERS } from './behindMarks.cases';
import { CARD_FRAME_PX } from './paintAnnotations';

const FRAME = { width: 1, height: 0.75 };

/**
 * Two fold arrows going under the flap with their heads ({@link BEHIND_LAYERS}),
 * each head clipped by the faces over its end: a valley arrow's at its tip, a
 * fold-and-unfold arrow's beside its tail.
 */
const TUCKED: KnownDiagramAnnotation[] = [
  {
    id: 'tip-under',
    kind: 'valley-arrow',
    from: [0.12, 0.3],
    to: [0.45, 0.35],
    bend: 0.2,
    under: { to: 1, hidden: true },
  },
  {
    id: 'tail-under',
    kind: 'fold-unfold-arrow',
    from: [0.45, 0.35],
    to: [0.88, 0.5],
    bend: 0.2,
    under: { from: 1, hidden: true },
  },
];

/** The marks behind the flap, dotted, with a callout, an oval and a shade: nothing clipped. */
const UNCLIPPED: KnownDiagramAnnotation[] = [
  ...BEHIND_CASES,
  { id: 'callout', kind: 'callout', from: [0.15, 0.65], to: [0.55, 0.3], text: 'Repeat behind' },
  { id: 'oval', kind: 'oval', from: [0.5, 0.4], to: [0.5, 0.4], size: [0.3, 0.2] },
  withShadeCorners({ id: 'shade', kind: 'shade', from: [0.2, 0.2], to: [0.2, 0.2] }, [
    [0.2, 0.2],
    [0.7, 0.25],
    [0.5, 0.7],
  ]),
];

const drawingOf = (annotations: readonly KnownDiagramAnnotation[], only?: string) =>
  annotationDrawing(
    annotations,
    FRAME,
    CARD_FRAME_PX,
    DEFAULT_DIAGRAM_STYLE,
    BEHIND_LAYERS,
    null,
    only
  );

/** The scene's markup items, in order. */
const markupOf = (drawing: AnnotationDrawing) =>
  annotationScene(drawing)!.items.flatMap((item) => (item.kind === 'markup' ? [item.svg] : []));

/**
 * The markup items as React writes the shapes rendered on their own, the
 * marks' label fonts set for a page: what the scene was made of before, with
 * React's warnings about it kept quiet.
 */
function renderedAlone(drawing: AnnotationDrawing): string[] {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const shades = drawing.shades.length > 0 ? renderToStaticMarkup(annotationShades(drawing)) : '';
    const areas = drawing.areas.length > 0 ? renderToStaticMarkup(annotationAreas(drawing)) : '';
    const marks = renderToStaticMarkup(annotationMarks(drawing)).replaceAll(
      `font-family="${INLINE_LABEL_FONT}"`,
      `font-family="${uploadTextFamily('latin')}"`
    );
    return [shades, areas, marks].filter((svg) => svg !== '');
  } finally {
    quiet.mockRestore();
  }
}

describe('a drawing as a paper scene', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes the clips of heads tucked under the paper with no warning from React', () => {
    const error = vi.spyOn(console, 'error');
    const markup = markupOf(drawingOf(TUCKED)).join('');
    expect(markup.match(/<clipPath id="step-diagram-tuck-/g)?.length).toBeGreaterThanOrEqual(2);
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    ['with heads tucked under the paper', TUCKED],
    ['with nothing clipped', UNCLIPPED],
  ])('writes the markup the shapes rendered on their own make, %s', (_, annotations) => {
    const drawing = drawingOf(annotations);
    const markup = markupOf(drawing);
    expect(markup.length).toBeGreaterThan(0);
    expect(markup).toEqual(renderedAlone(drawing));
  });

  it('has a markup item each for its shades, its areas and its marks', () => {
    const drawing = drawingOf(UNCLIPPED);
    expect([drawing.shades, drawing.areas, drawing.callouts].map((drawn) => drawn.length)).toEqual([
      1, 1, 1,
    ]);
    expect(markupOf(drawing)).toHaveLength(3);
  });

  it('can be made one mark at a time, each after those it is over', () => {
    const marks = [...UNCLIPPED, ...TUCKED];
    const inOrder = annotationsAsPainted(marks);
    expect(new Set(inOrder)).toEqual(new Set(marks));
    const alone = inOrder.flatMap(({ id }) => markupOf(drawingOf(marks, id)));
    const shapes = (markup: readonly string[]) =>
      markup.join('').replaceAll(/step-diagram-tuck-[^")]+/g, 'tuck');
    expect(shapes(alone)).toBe(shapes(markupOf(drawingOf(marks))));
  });
});
