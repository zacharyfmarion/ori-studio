import { describe, expect, it } from 'vitest';
import { markOfKind } from '../annotate/everyKind.fixtures';
import {
  DEFAULT_DIAGRAM_STYLE,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import type { PictureBox } from '../pictures/paintDiagramStep';
import { xrayAt } from '../xray/xray.cases';
import { ZOOM_CASES } from '../zoom/zoom.cases';
import { craneStep } from '../zoom/zoom.fixtures';
import {
  diagramVideoStepLayers,
  diagramVideoStepParts,
  holding,
  scaled,
} from './diagramVideoPictureLayers';

/** The pens of a picture as wide as the video's. */
const PX = { paper: 540, marks: 252 };
const crane = craneStep('S.none');

const layersOf = (step: DiagramStep, assets = {}) =>
  diagramVideoStepLayers(step, assets, DEFAULT_DIAGRAM_STYLE, PX);
const withMarks = (...annotations: KnownDiagramAnnotation[]) => layersOf({ ...crane, annotations });

/** The faces of paper painted in it. */
const facesIn = (markup: string) => markup.match(/<path d="M[^"]*Z" fill=/g)?.length ?? 0;
const holds = (outer: PictureBox, inner: PictureBox) => {
  const both = holding([outer, inner]);
  return (['x', 'y', 'width', 'height'] as const).every(
    (side) => Math.abs(both[side] - outer[side]) < 1e-9
  );
};

describe('a step’s picture taken apart for a video', () => {
  it('has what shows in the paper with the paper, and every other mark over it', () => {
    const inPaper = [xrayAt('x', [0.45, 0.6], 0.08, 2), markOfKind('shade')];
    const over = [markOfKind('push-arrow'), markOfKind('label')];
    const plain = withMarks();
    expect(plain.marks).toBeNull();
    const shown = withMarks(...inPaper);
    expect(shown.marks).toBeNull();
    expect(shown.paper!.markup).not.toBe(plain.paper!.markup);
    expect(withMarks(...over).paper).toEqual(plain.paper);
    expect(withMarks(...over, ...inPaper)).toEqual({
      paper: shown.paper,
      marks: withMarks(...over).marks,
    });
  });

  it('shows the paper again, larger, inside a close-up, with what shows in it', () => {
    const closeUp: KnownDiagramAnnotation = {
      ...markOfKind('close-up'),
      from: [0.45, 0.6],
      to: [1.2, 0.6],
      radius: 0.1,
      scale: 2,
    };
    const { marks } = withMarks(closeUp);
    expect(facesIn(marks!.markup)).toBe(facesIn(withMarks().paper!.markup));
    const xray = xrayAt('x', [0.45, 0.6], 0.08, 2);
    expect(facesIn(withMarks(closeUp, xray).marks!.markup)).toBeGreaterThan(facesIn(marks!.markup));
  });

  it('can have each mark apart, as it is among the others', () => {
    const label = markOfKind('label');
    const arrow = markOfKind('push-arrow');
    const annotations = [label, markOfKind('shade'), arrow];
    const { paper, marks } = diagramVideoStepParts(
      { ...crane, annotations },
      {},
      DEFAULT_DIAGRAM_STYLE,
      PX
    );
    const whole = withMarks(...annotations);
    expect(paper).toEqual(whole.paper);
    // Words are painted over arrows.
    expect(marks.map(({ mark }) => mark)).toEqual([arrow, label]);
    expect(holding(marks.map(({ layer }) => layer.box))).toEqual(whole.marks!.box);
    expect(marks[0]!.layer).toEqual(withMarks(arrow).marks);
  });

  it('has the paper round an enlarged step’s outline, cut nowhere', () => {
    const { step } = ZOOM_CASES.find(({ id }) => id === 'look-1')!;
    const { centre, radius = 0 } = step.zoom!.frame!;
    const across = 2 * radius;
    const outline = { x: centre[0] - radius, y: centre[1] - radius, width: across, height: across };
    const { paper, marks } = layersOf(step);
    const drawn = scaled(paper!.box, 1 / PX.paper);
    expect(holds(drawn, outline)).toBe(true);
    expect(drawn.width).toBeLessThan(1.5 * across);
    expect(facesIn(paper!.markup)).toBeLessThan(facesIn(withMarks().paper!.markup));
    // Its valley line, from 0.15 of the way across the outline.
    expect(marks!.box.x / PX.marks).toBeCloseTo(outline.x + 0.15 * across, 1);
    expect(paper!.markup + marks!.markup).not.toContain('clip-path');
  });
});
