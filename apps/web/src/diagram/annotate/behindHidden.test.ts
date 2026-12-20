import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PT_PER_MM } from '../../lib/paper/paperSvg';
import { DEFAULT_DIAGRAM_STYLE, type KnownDiagramAnnotation } from '../document/diagramDocument';
import { pictureInk } from '../pages/pictureInk';
import { arrowPolyline, drawnArrowPolyline } from './annotationHit';
import { annotationDrawing, annotationMarks } from './annotationPrimitives';
import { facesOverMarkEnd, hiddenStretches } from './behindFlaps';
import { BEHIND_LAYERS } from './behindMarks.cases';
import { INK_UNITS, mmInPictureUnits } from './canvasInk';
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

const [BASE, FLAP, OVER_FLAP] = BEHIND_LAYERS.covers;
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

  it('reads a U standing on a tip behind the paper along the U as each picture draws it, at its print size', () => {
    // A right-angled tip left of the flap, the U's head 0.7 mm inside its right edge: short of the flap on a card,
    // under the base there, and under the flap on a page printing the frame at half the size, where the U's ends
    // slide out twice as far.
    const tip: PicturePoint = [0.25, 0.2];
    const depth = mmInPictureUnits((7.35 + 0.7 * Math.SQRT2) / 3);
    const u: KnownDiagramAnnotation = {
      id: 'u',
      kind: 'mountain-arrow',
      from: [tip[0] - depth, tip[1] + depth],
      to: [tip[0] + depth - mmInPictureUnits(0.7 * Math.SQRT2), tip[1] + depth],
      bend: 0.1,
      hook: true,
      standsOn: tip,
      behind: { to: 1 },
      behindLook: 'hidden',
    };
    expect(u.to[0]).toBeLessThan(FLAP!.box[0]);
    expect(tip[0] + 2 * (u.to[0] - tip[0])).toBeGreaterThan(FLAP!.box[0]);
    const drawnAt = (framePx: number) =>
      annotationDrawing([u], FRAME, framePx, DEFAULT_DIAGRAM_STYLE, BEHIND_LAYERS).primitives[0]!;
    // The faces its head is clipped by: from the base up on the card, from the flap up on the page.
    const coverOn = (line: readonly PicturePoint[]) =>
      facesOverMarkEnd(line, 'to', u.behind!, BEHIND_LAYERS).map((face) => up(face.ring));
    const atCard = coverOn(drawnArrowPolyline(u, INK_UNITS));
    expect(atCard[0]).toEqual(up(BASE!.ring));
    expect(drawnAt(CARD_FRAME_PX)).toMatchObject({ headCover: atCard });
    const page = drawnAt(CARD_FRAME_PX / 2);
    const line = drawnArrowPolyline(u, 2 * INK_UNITS);
    const atPage = coverOn(line);
    expect(atPage[0]).toEqual(up(FLAP!.ring));
    const hidden = hiddenStretches(line, u.behind!, BEHIND_LAYERS);
    expect(page).toMatchObject({ hidden, behindLook: 'hidden', headCover: atPage });
    // Its head's stretch under the flap, not the whole U under the base its head is over on the canvas.
    expect(hidden).toHaveLength(1);
    expect(hidden[0]![1]).toBe(1);
    expect(hidden[0]![0]).toBeGreaterThan(0.5);
    expect(hiddenStretches(arrowPolyline(u), u.behind!, BEHIND_LAYERS)).toEqual([[0, 1]]);
  });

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
