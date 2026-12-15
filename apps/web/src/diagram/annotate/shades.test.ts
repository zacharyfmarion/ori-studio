import { describe, expect, it } from 'vitest';
import { DEFAULT_DIAGRAM_STYLE, type KnownDiagramAnnotation } from '../document/diagramDocument';
import { annotationEventDetail } from './annotationEventKind';
import { hitAnnotation } from './annotationHit';
import {
  ANNOTATION_REACH,
  carryAnnotation,
  cleanAnnotation,
  isDegenerate,
  MAX_SHADE_CORNERS,
  MIN_ANNOTATION_LENGTH,
  moveAnnotation,
  moveShadeCorner,
  shadeCorners,
  withColor,
  withShadeCorners,
  type PicturePoint,
} from './annotationModel';
import { annotationDrawing } from './annotationPrimitives';
import { CARD_FRAME_PX, paintAnnotations } from './paintAnnotations';
import { annotationSnapPoints } from './pictureSnap';
import { autoShadePaint, pickedShadePaint } from './shadeColor';

const CORNERS: readonly PicturePoint[] = [
  [0.2, 0.2],
  [0.7, 0.25],
  [0.5, 0.7],
];

/** Corners to six places, as a sum of tenths leaves them. */
function rounded(corners: readonly PicturePoint[]): PicturePoint[] {
  return corners.map(([x, y]) => [Number(x.toFixed(6)), Number(y.toFixed(6))]);
}

function shade(corners: readonly PicturePoint[] = CORNERS, id = 'shade'): KnownDiagramAnnotation {
  const first = corners[0]!;
  return withShadeCorners({ id, kind: 'shade', from: first, to: first }, corners);
}

/** About the canvas's, as the hit tests take them. */
const SIZES = {
  tolerance: 0.02,
  glyph: 0.05,
  label: 0.05,
  ink: 0.0066,
  calloutPen: 0.0025,
  px: 0.0025,
};

describe('a shade', () => {
  it('keeps its corners in order, its first at `from` and `to`', () => {
    const laid = shade();
    expect(shadeCorners(laid)).toEqual(CORNERS);
    expect(laid.from).toEqual([0.2, 0.2]);
    expect(laid.to).toEqual([0.2, 0.2]);
    // Its first corner moved: `from` and `to` with it.
    const moved = moveShadeCorner(laid, 0, [0.1, 0.15]);
    expect(shadeCorners(moved)).toEqual([[0.1, 0.15], CORNERS[1], CORNERS[2]]);
    expect([moved.from, moved.to]).toEqual([
      [0.1, 0.15],
      [0.1, 0.15],
    ]);
    // Another corner: that one alone.
    expect(shadeCorners(moveShadeCorner(laid, 2, [0.4, 0.8]))).toEqual([
      CORNERS[0],
      CORNERS[1],
      [0.4, 0.8],
    ]);
    expect(moveShadeCorner(laid, 3, [0.4, 0.8])).toBe(laid);
  });

  it('is cleaned to the corners this build lays, within reach — and left as it is when it is so', () => {
    const laid = shade();
    expect(cleanAnnotation(laid)).toBe(laid);
    const many = Array.from({ length: MAX_SHADE_CORNERS + 6 }, (_, index): PicturePoint => {
      const turn = (index / (MAX_SHADE_CORNERS + 6)) * 2 * Math.PI;
      return [0.5 + 0.4 * Math.cos(turn), 0.5 + 0.4 * Math.sin(turn)];
    });
    const { points: _kept, ...bare } = laid;
    const cleaned = cleanAnnotation({ ...bare, from: many[0]!, to: many[0]!, points: many });
    expect(shadeCorners(cleaned)).toHaveLength(MAX_SHADE_CORNERS);
    const far = cleanAnnotation({
      ...bare,
      points: [
        [0.2, 0.2],
        [9, 0.25],
        [0.5, 0.7],
      ],
    });
    expect(shadeCorners(far)[1]).toEqual([ANNOTATION_REACH, 0.25]);
  });

  it('moves whole, its shape kept against reach’s edge', () => {
    expect(rounded(shadeCorners(moveAnnotation(shade(), [0.1, -0.1])))).toEqual([
      [0.3, 0.1],
      [0.8, 0.15],
      [0.6, 0.6],
    ]);
    // As far as its furthest corner may go, every corner the same way.
    const edge = moveAnnotation(shade(), [ANNOTATION_REACH, 0]);
    const [a, b, c] = shadeCorners(edge);
    expect(b![0]).toBeCloseTo(ANNOTATION_REACH);
    expect(b![0] - a![0]).toBeCloseTo(0.5);
    expect(c![0] - a![0]).toBeCloseTo(0.3);
  });

  it('is no area when its corners lie along a line', () => {
    expect(isDegenerate(shade(), MIN_ANNOTATION_LENGTH)).toBe(false);
    const along = shade([
      [0.1, 0.1],
      [0.5, 0.5],
      [0.9, 0.9],
    ]);
    expect(isDegenerate(along, MIN_ANNOTATION_LENGTH)).toBe(true);
  });

  it('goes with the picture: every corner where its point went', () => {
    const mirrored = carryAnnotation(shade(), {
      point: ([x, y]) => [1 - x, y],
      mirrors: true,
      turnDeg: 0,
    });
    expect(mirrored.kind).toBe('shade');
    const corners = shadeCorners(mirrored);
    expect(rounded(corners)).toEqual([
      [0.8, 0.2],
      [0.3, 0.25],
      [0.5, 0.7],
    ]);
    expect(mirrored.from).toEqual(corners[0]);
  });

  it('offers its corners to snap to', () => {
    expect(annotationSnapPoints(shade())).toEqual(CORNERS);
  });

  it('is counted by its colour, Auto or picked — never the colour itself', () => {
    expect(annotationEventDetail(shade())).toEqual({ color: 'auto' });
    expect(annotationEventDetail(withColor(shade(), '#c0d8ff'))).toEqual({ color: 'custom' });
  });
});

describe('a shade drawn', () => {
  it('is toned in Auto from the style’s paper, or in its own colour as a highlighter', () => {
    const drawing = (annotation: KnownDiagramAnnotation) =>
      annotationDrawing(
        [annotation],
        { width: 1, height: 0.75 },
        CARD_FRAME_PX,
        DEFAULT_DIAGRAM_STYLE
      );
    // The Diagram preset's white and grey.
    expect(drawing(shade()).shades).toEqual([
      {
        id: 'shade',
        points: CORNERS.map(([x, y]) => [x * CARD_FRAME_PX, y * CARD_FRAME_PX]),
        paint: autoShadePaint({ front: '#ffffff', back: '#b3b3b3' }),
      },
    ]);
    expect(drawing(withColor(shade(), '#c0d8ff')).shades[0]!.paint).toEqual(
      pickedShadePaint('#c0d8ff')
    );
  });

  // Zach, 2026-12-15: it sat to the middle of a line laid through its corners, and showed in a dashed line's gaps.
  it('sits behind the lines drawn along its edges, out to their far side; an edge with none stays on its corners', () => {
    const corners: readonly PicturePoint[] = [
      [0.2, 0.2],
      [0.6, 0.2],
      [0.4, 0.5],
    ];
    const mountain: KnownDiagramAnnotation = {
      id: 'mountain',
      kind: 'mountain-line',
      from: [0.2, 0.2],
      to: [0.6, 0.2],
    };
    const solid: KnownDiagramAnnotation = {
      id: 'solid',
      kind: 'solid-line',
      from: [0.6, 0.2],
      to: [0.4, 0.5],
    };
    const drawn = annotationDrawing(
      [shade(corners), mountain, solid],
      { width: 1, height: 0.75 },
      CARD_FRAME_PX,
      DEFAULT_DIAGRAM_STYLE
    );
    const [p0, p1, p2] = corners.map(([x, y]) => [x * CARD_FRAME_PX, y * CARD_FRAME_PX]) as [
      number[],
      number[],
      number[],
    ];
    // Half the mountain pen: 0.75 pt.
    const mountainReach = drawn.lines[0]!.halfWidth;
    expect(mountainReach).toBeCloseTo((0.75 * 4) / 3 / 2, 9);
    const outline = drawn.shades[0]!.points;
    expect(outline).toHaveLength(6);
    const near = (point: number[]) => [expect.closeTo(point[0]!, 9), expect.closeTo(point[1]!, 9)];
    // The first corner, on its point where its other edge has no line; the top edge out past the mountain line.
    expect(outline.slice(0, 3)).toEqual([
      near(p0),
      near([p0[0]!, p0[1]! - mountainReach]),
      near([p1[0]!, p1[1]! - mountainReach]),
    ]);
    // The slanting edge out past the solid line, as far at each end; and the last corner on its point.
    const solidReach = Math.hypot(outline[3]![0] - p1[0]!, outline[3]![1] - p1[1]!);
    expect(solidReach).toBeGreaterThan(0);
    expect(outline[4]).toEqual(
      near([p2[0]! + outline[3]![0] - p1[0]!, p2[1]! + outline[3]![1] - p1[1]!])
    );
    expect(outline[5]).toEqual(near(p2));
    // With no line along any edge, its corners as laid.
    const alone = annotationDrawing(
      [shade(corners)],
      { width: 1, height: 0.75 },
      CARD_FRAME_PX,
      DEFAULT_DIAGRAM_STYLE
    );
    expect(alone.shades[0]!.points).toEqual([p0, p1, p2]);
  });

  it('is painted under every other mark, a plain translucent fill', () => {
    const line: KnownDiagramAnnotation = {
      id: 'line',
      kind: 'valley-line',
      from: [0.1, 0.4],
      to: [0.9, 0.4],
    };
    const painted = paintAnnotations(
      [line, shade()],
      { x: 0, y: 0, width: 400, height: 300 },
      CARD_FRAME_PX,
      DEFAULT_DIAGRAM_STYLE
    )!;
    const polygon = painted.markup.indexOf('<polygon');
    expect(polygon).toBeGreaterThanOrEqual(0);
    expect(painted.markup.slice(polygon)).toMatch(
      /^<polygon points="[^"]+" fill="#000000" fill-opacity="0\.45" stroke="none"/
    );
    expect(painted.markup.indexOf('<line')).toBeGreaterThan(polygon);
    expect(painted.markup).not.toMatch(/mix-blend-mode|multiply/);
  });
});

describe('a shade pressed', () => {
  const line: KnownDiagramAnnotation = {
    id: 'line',
    kind: 'valley-line',
    from: [0.1, 0.4],
    to: [0.9, 0.4],
  };

  it('is taken anywhere inside it, and anything drawn over it first', () => {
    const marks = [shade(), line];
    expect(hitAnnotation(marks, [0.5, 0.35], SIZES, null)).toEqual({
      annotationId: 'shade',
      part: 'body',
    });
    expect(hitAnnotation(marks, [0.5, 0.4], SIZES, null)).toEqual({
      annotationId: 'line',
      part: 'body',
    });
    // Laid after the line, it is still under it.
    expect(hitAnnotation([line, shade()], [0.5, 0.4], SIZES, null)?.annotationId).toBe('line');
    expect(hitAnnotation(marks, [0.9, 0.9], SIZES, null)).toBeNull();
  });

  it('offers its corners to take hold of while it is selected', () => {
    const marks = [shade(), line];
    expect(hitAnnotation(marks, [0.705, 0.255], SIZES, 'shade')).toEqual({
      annotationId: 'shade',
      part: 'point',
      point: 1,
    });
    expect(hitAnnotation(marks, [0.705, 0.255], SIZES, null)).toEqual({
      annotationId: 'shade',
      part: 'body',
    });
  });
});
