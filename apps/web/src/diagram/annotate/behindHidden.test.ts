import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PT_PER_MM } from '../../lib/paper/paperSvg';
import { DEFAULT_DIAGRAM_STYLE, type KnownDiagramAnnotation } from '../document/diagramDocument';
import { pictureInk } from '../pages/pictureInk';
import { annotationDrawing, annotationMarks } from './annotationPrimitives';
import { BEHIND_LAYERS } from './behindMarks.cases';
import { CARD_FRAME_PX, paintAnnotations } from './paintAnnotations';
import type { PicturePoint } from './annotationModel';

const FRAME = { width: 1, height: 0.75 };
const CARD = { x: 0, y: 0, width: 400, height: 300 };
const PAGE = { x: 12, y: 30, width: 283.46, height: 212.6 };

/** A valley arrow on the base in front of the flap, its tip under the flap ({@link BEHIND_LAYERS}). */
const TIP_UNDER: KnownDiagramAnnotation = {
  id: 'tip-under',
  kind: 'valley-arrow',
  from: [0.12, 0.3],
  to: [0.45, 0.35],
  bend: 0.2,
  behind: { to: 1 },
  behindLook: 'hidden',
};

/** A fold-and-unfold arrow from under the flap and the face over it, out onto the base. */
const TAIL_UNDER: KnownDiagramAnnotation = {
  id: 'tail-under',
  kind: 'fold-unfold-arrow',
  from: [0.45, 0.35],
  to: [0.88, 0.5],
  bend: 0.2,
  behind: { from: 1 },
  behindLook: 'hidden',
};

/** An arrow as it was drawn before the look: dotted behind the flap. */
function dotted(annotation: KnownDiagramAnnotation): KnownDiagramAnnotation {
  const { behindLook: _look, ...rest } = annotation;
  return rest;
}

const [, FLAP, OVER_FLAP] = BEHIND_LAYERS.covers;
/** A face's ring in the primitives' space, y up. */
const up = (ring: readonly PicturePoint[]) => ring.map(([x, y]) => [x, -y]);

const compiled = (annotation: KnownDiagramAnnotation) =>
  annotationDrawing([annotation], FRAME, CARD_FRAME_PX, DEFAULT_DIAGRAM_STYLE, BEHIND_LAYERS)
    .primitives;

describe('a fold arrow drawn going under the paper (Behind: Hidden)', () => {
  it('carries its look, and the faces over the end its head is on, into what it is drawn as', () => {
    const faces = [up(FLAP!.ring), up(OVER_FLAP!.ring)];
    expect(compiled(TIP_UNDER)[0]).toMatchObject({
      kind: 'one-way-arrow',
      behindLook: 'hidden',
      headCover: faces,
    });
    expect(compiled(TAIL_UNDER)[0]).toMatchObject({
      kind: 'fold-arrow',
      behindLook: 'hidden',
      headCover: faces,
    });
    // Its tail behind and its tip in front: no faces over its head's end.
    const [tail] = compiled({
      ...TIP_UNDER,
      from: [0.45, 0.35],
      to: [0.85, 0.3],
      behind: { from: 1 },
    });
    expect(tail).toMatchObject({ kind: 'one-way-arrow', behindLook: 'hidden' });
    expect(tail).not.toHaveProperty('headCover');
    // Dotted, as ever.
    expect(compiled(dotted(TIP_UNDER))[0]).not.toHaveProperty('behindLook');
  });

  it('is drawn in front, exactly, on a picture that knows no layers', () => {
    const { behind: _behind, behindLook: _look, ...front } = TIP_UNDER;
    expect(paintAnnotations([TIP_UNDER], CARD, CARD_FRAME_PX, DEFAULT_DIAGRAM_STYLE)).toEqual(
      paintAnnotations(
        [front as KnownDiagramAnnotation],
        CARD,
        CARD_FRAME_PX,
        DEFAULT_DIAGRAM_STYLE
      )
    );
  });

  it.each([TIP_UNDER, TAIL_UNDER])(
    'keeps $id’s head clipped by the faces it goes under on a card, a page and the canvas',
    (annotation) => {
      const card = paintAnnotations(
        [annotation],
        CARD,
        CARD_FRAME_PX,
        DEFAULT_DIAGRAM_STYLE,
        BEHIND_LAYERS
      )!.markup;
      const page = paintAnnotations(
        [annotation],
        PAGE,
        283.46,
        DEFAULT_DIAGRAM_STYLE,
        BEHIND_LAYERS
      )!.markup;
      const canvas = renderToStaticMarkup(
        createElement(
          'svg',
          null,
          annotationMarks(
            annotationDrawing(
              [annotation],
              FRAME,
              CARD_FRAME_PX,
              DEFAULT_DIAGRAM_STYLE,
              BEHIND_LAYERS
            )
          )
        )
      );
      for (const markup of [card, page, canvas]) {
        const id =
          /<clipPath id="(step-diagram-tuck-[^"]+)"><path d="[^"]+" clip-rule="evenodd">/.exec(
            markup
          )?.[1];
        expect(id).toBeDefined();
        expect(markup).toContain(`<g clip-path="url(#${id})">`);
        expect(markup).not.toContain('stroke-dasharray');
      }
    }
  );

  it('is measured on a page as far as it is drawn, its tucked head whole and none of the faces it is clipped by', () => {
    const ink = (annotation: KnownDiagramAnnotation) =>
      pictureInk(
        paintAnnotations([annotation], PAGE, 283.46, DEFAULT_DIAGRAM_STYLE, BEHIND_LAYERS)!.markup
      ).bounds!;
    const left = ink(TIP_UNDER);
    // The flap's edge the arrow goes under, in mm on the page.
    const edge = (PAGE.x + FLAP!.box[0] * PAGE.width) / PT_PER_MM;
    expect(ink(dotted(TIP_UNDER)).maxX).toBeGreaterThan(left.maxX + 10);
    expect(left.maxX).toBeGreaterThan(edge);
    expect(left.maxX).toBeLessThan(edge + 1);
  });
});
