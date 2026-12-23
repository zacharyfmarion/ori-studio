import { describe, expect, it } from 'vitest';
import {
  DIAGRAM_ANGLE_MARK_INK,
  DIAGRAM_ARROWHEAD_INK,
  DIAGRAM_DIVISIONS_INK,
  DIAGRAM_LINE_INK,
  DIAGRAM_MARK_INK,
  DIAGRAM_MARKS,
  DIAGRAM_PLEAT_INK,
  DIAGRAM_RIGHT_ANGLE_INK,
  DIAGRAM_STAR_INK,
  DIAGRAM_EYE_INK,
  DIAGRAM_FISHTAIL_PUSH_INK,
  DIAGRAM_REPEAT_INK,
  REFERENCES_VIEW_MARKS,
} from './diagramInk';
import {
  angleMarkArcPoints,
  angleMarkDrawn,
  angleMarkPathData,
  angleMarkShape,
  ARROWHEAD_ASPECT,
  ARROWHEAD_MIN_STROKES,
  ARROWHEAD_NOTCH,
  DIAGRAM_CARD_DASH_SCALE,
  OFF_PAPER_REACH,
  TURN_OVER_HEAD,
  TURN_OVER_HEAD_PATH,
  TURN_OVER_PATH,
  arcArrowhead,
  arcEndDirection,
  arcEndPoint,
  arcExtent,
  arcExtremes,
  arcPieces,
  arcStartDirection,
  arcPathData,
  arrowheadAt,
  arrowheadPath,
  arrowheadReach,
  arrowheadSize,
  auxMarkPen,
  createDiagramProjector,
  createOverlayProjector,
  fishtailPushOutline,
  fishtailPushSize,
  pushArrowDrawn,
  pushArrowShape,
  dashRulerAlong,
  dashZeroOf,
  divisionsDrawn,
  divisionsPathData,
  divisionsShape,
  divisionsStrokes,
  DIVISIONS_DIGIT_EMS,
  DIVISIONS_DIGIT_HALF_HEIGHT_EMS,
  erodeCreaseOnSheet,
  foldAndUnfoldArrow,
  foldAndUnfoldFromArc,
  arcPolyline,
  arcSamplePoints,
  arcThroughPoints,
  foldArrowArc,
  foldArrowDrawn,
  foldArrowLanding,
  foldArrowTrim,
  foldReturnOffset,
  halfArrowheadPath,
  headReadsInDots,
  oneWayArrow,
  oneWayArrowDrawn,
  pleatArrowDrawn,
  pleatArrowShape,
  pleatBolt,
  polylineMitres,
  polylinePieces,
  repeatArrowDrawn,
  repeatArrowPathData,
  repeatArrowShape,
  repeatArrowSize,
  returnStroke,
  reversedStretches,
  ringPieces,
  strokePieces,
  pushArrowOutline,
  rightAngleDrawn,
  starDrawn,
  STAR_MITER_LIMIT,
  eyeDrawn,
  eyePathData,
  EYE_MITER_LIMIT,
  rightAnglePathData,
  rightAngleReach,
  rightAngleShape,
  rotateGlyph,
  rotateLabelScale,
  strokedOutlinePoints,
  offPaperPathData,
  onSheetBoundary,
  paperRingPoints,
  paperSpan,
  sheetCorners,
  withPens,
  type Arrowhead,
  type DiagramArc,
  type DiagramRing,
  type SvgPoint,
} from './stepDiagramGeometry';
import { markRingWidth } from './labelLayout';
import { turnRotationGlyphText } from '../steps/turn';

const UNIT = { width: 1, height: 1 };
const CENTRE: readonly [number, number] = [0.5, 0.5];
/** A card's own projector, for the things that need one. */
const CARD = createDiagramProjector(UNIT, 100);

/** Pull the numbers back out of a path string. */
function numbers(path: string): number[] {
  return path
    .split(/[\sA-Za-z]+/)
    .filter((token) => token !== '')
    .map(Number);
}

describe('createDiagramProjector', () => {
  it('flips y so the sheet bottom lands at the bottom of the picture', () => {
    const project = createDiagramProjector(UNIT, 100);
    expect(project([0, 0])).toEqual({ x: 10, y: 90 });
    expect(project([1, 1])).toEqual({ x: 90, y: 10 });
    expect(project([0.5, 0])).toEqual({ x: 50, y: 90 });
    expect(project.scale).toBe(80);
    expect(project.viewBox).toBe('0 0 100 100');
  });

  it('centres a rectangle along its shorter side', () => {
    const project = createDiagramProjector({ width: 1, height: 0.5 }, 100);
    // Longer side spans the 80 units; the short side is centred in them.
    expect(project([0, 0])).toEqual({ x: 10, y: 70 });
    expect(project([1, 0.5])).toEqual({ x: 90, y: 30 });
  });

  // The pen's runs are measured against creases on the canvas and against the
  // paper on a card, where a valley's `12.8` is an eighth of the sheet: five
  // repeats across a thumbnail read as a few strokes, not as a dashed line.
  it('shortens a card’s dashes, and only a card’s', () => {
    expect(createDiagramProjector(UNIT, 100).dashScale).toBe(DIAGRAM_CARD_DASH_SCALE);
    expect(DIAGRAM_CARD_DASH_SCALE).toBe(0.5);
    const view = { origin: [0, 0] as const, ex: [1, 0] as const, ey: [0, -1] as const };
    expect(createOverlayProjector(view, 1).dashScale).toBe(1);
  });
});

describe('arcExtent', () => {
  it('measures along the direction of travel', () => {
    const quarter = { center: [0, 0] as const, radius: 1, from: 0, to: Math.PI / 2 };
    expect(arcExtent({ ...quarter, ccw: true })).toBeCloseTo(Math.PI / 2);
    expect(arcExtent({ ...quarter, ccw: false })).toBeCloseTo((3 * Math.PI) / 2);
  });

  it('wraps a negative sweep', () => {
    expect(arcExtent({ center: [0, 0], radius: 1, from: 2.6, to: -2.6, ccw: false })).toBeCloseTo(
      5.2
    );
  });
});

describe('arcPathData', () => {
  const project = createDiagramProjector(UNIT, 100);

  it('takes sweep 0 for a counter-clockwise arc, because the projection flips y', () => {
    const path = arcPathData(
      { center: [0.5, 0.5], radius: 0.5, from: 0, to: Math.PI / 2, ccw: true },
      project
    );
    const [x0, y0, rx, ry, rotation, large, sweep, x1, y1] = numbers(path);
    expect([x0, y0]).toEqual([90, 50]);
    expect([x1, y1]).toEqual([50, 10]);
    expect([rx, ry, rotation]).toEqual([40, 40, 0]);
    expect(large).toBe(0);
    expect(sweep).toBe(0);
  });

  it('marks the long way round with the large-arc flag', () => {
    const path = arcPathData(
      { center: [0.5, 0.5], radius: 0.5, from: 0, to: Math.PI / 2, ccw: false },
      project
    );
    const [, , , , , large, sweep] = numbers(path);
    expect(large).toBe(1);
    expect(sweep).toBe(1);
  });
});

describe('arcEndDirection', () => {
  it('points along the travel direction at the end, in screen space', () => {
    // Counter-clockwise from 0 to π/2 ends at the top of the circle travelling
    // toward −x; the screen tangent is leftward with no vertical component.
    const ccw = arcEndDirection(
      { center: [0, 0], radius: 1, from: 0, to: Math.PI / 2, ccw: true },
      CARD
    );
    expect(ccw.x).toBeCloseTo(-1);
    expect(ccw.y).toBeCloseTo(0);
    // Clockwise from π/2 down to 0 ends at the right, travelling toward −y in
    // sheet space, which is +y (down) on screen.
    const cw = arcEndDirection(
      { center: [0, 0], radius: 1, from: Math.PI / 2, to: 0, ccw: false },
      CARD
    );
    expect(cw.x).toBeCloseTo(0);
    expect(cw.y).toBeCloseTo(1);
  });
});

/** Measures a point against the line through `from` along `direction`: how far along it, and how far across. */
function frame(from: SvgPoint, direction: SvgPoint) {
  const norm = Math.hypot(direction.x, direction.y);
  const u = { x: direction.x / norm, y: direction.y / norm };
  return (p: SvgPoint) => ({
    along: (p.x - from.x) * u.x + (p.y - from.y) * u.y,
    across: (p.y - from.y) * u.x - (p.x - from.x) * u.y,
  });
}

/** The pieces of an arrowhead's path: `M tip L barb Q control barb Z`. */
function headPieces(d: string) {
  const match = /^M (\S+) (\S+) L (\S+) (\S+) Q (\S+) (\S+) (\S+) (\S+) Z$/.exec(d);
  if (!match) throw new Error(`not an arrowhead: ${d}`);
  const n = match.slice(1).map(Number);
  const point = (i: number) => ({ x: n[i]!, y: n[i + 1]! });
  return { tip: point(0), a: point(2), control: point(4), b: point(6) };
}

/** A point on the back's quadratic, from one barb (0) to the other (1). */
function onBack({ a, control, b }: ReturnType<typeof headPieces>, t: number): SvgPoint {
  const s = 1 - t;
  return {
    x: s * s * a.x + 2 * s * t * control.x + t * t * b.x,
    y: s * s * a.y + 2 * s * t * control.y + t * t * b.y,
  };
}

describe('arrowheadAt', () => {
  it('stands the tip a reach in front of the notch, and the barbs either side behind it', () => {
    const head = arrowheadAt({ x: 10, y: 10 }, { x: 1, y: 0 }, 10);
    expect(head.notch).toEqual({ x: 10, y: 10 });
    expect(head.tip.x).toBeCloseTo(10 + 10 * (1 - ARROWHEAD_NOTCH), 12);
    expect(head.tip.y).toBeCloseTo(10, 12);
    const [a, b] = head.barbs;
    // Both on the line through the barbs, a notch's depth behind the notch.
    expect(a.x).toBeCloseTo(10 - 10 * ARROWHEAD_NOTCH, 12);
    expect(b.x).toBeCloseTo(a.x, 12);
    expect(a.y - 10).toBeCloseTo(-(b.y - 10), 12);
    expect(Math.abs(a.y - b.y)).toBeCloseTo((2 * 10) / ARROWHEAD_ASPECT, 12);
  });

  it('normalises the direction', () => {
    const long = arrowheadAt({ x: 0, y: 0 }, { x: 0, y: 3 }, 6);
    const unit = arrowheadAt({ x: 0, y: 0 }, { x: 0, y: 1 }, 6);
    expect(long).toEqual(unit);
    expect(long.tip.y).toBeCloseTo(arrowheadReach(6), 12);
  });

  // A printed diagram's head is slim — a little over half as wide as it is
  // long — with a back that curves in toward the tip. The template's
  // straight-backed 2.5 : 1 triangle read as a blunt wedge beside one, and
  // twice as long as wide (4 : 1) as a little too narrow.
  it('is a little over half as wide as it is long, its back curving in by about a fifth of it', () => {
    expect(ARROWHEAD_ASPECT).toBe(3.4);
    expect(ARROWHEAD_NOTCH).toBeGreaterThanOrEqual(0.18);
    expect(ARROWHEAD_NOTCH).toBeLessThanOrEqual(0.22);
    const length = 10;
    const head = arrowheadAt({ x: 3, y: -2 }, { x: 0.6, y: 0.8 }, length);
    const [a, b] = head.barbs;
    const base = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const width = Math.hypot(a.x - b.x, a.y - b.y);
    expect(Math.hypot(head.tip.x - base.x, head.tip.y - base.y)).toBeCloseTo(length, 12);
    expect(length / width).toBeCloseTo(ARROWHEAD_ASPECT / 2, 12);
    expect(Math.hypot(head.notch.x - base.x, head.notch.y - base.y)).toBeCloseTo(
      ARROWHEAD_NOTCH * length,
      12
    );
  });
});

describe('arrowheadPath', () => {
  const head = arrowheadAt({ x: 20, y: 30 }, { x: 3, y: -4 }, 12);
  const pieces = headPieces(arrowheadPath(head));
  const at = frame(head.notch, { x: 3, y: -4 });

  it('runs tip, barb, back, barb, and closes', () => {
    expect(pieces.tip.x).toBeCloseTo(head.tip.x, 3);
    expect(pieces.tip.y).toBeCloseTo(head.tip.y, 3);
    expect(pieces.a.x).toBeCloseTo(head.barbs[0].x, 3);
    expect(pieces.b.y).toBeCloseTo(head.barbs[1].y, 3);
  });

  // The shaft ends at the notch, so the back's middle has to be exactly there
  // — anywhere else leaves a gap between the stroke and the head, or a lump.
  it('bends its back through the notch, on the axis', () => {
    const middle = onBack(pieces, 0.5);
    expect(middle.x).toBeCloseTo(head.notch.x, 3);
    expect(middle.y).toBeCloseTo(head.notch.y, 3);
    expect(at(head.notch).across).toBeCloseTo(0, 12);
  });

  it('is concave: every point of the back lies between the barbs’ line and the notch', () => {
    const barbs = at(head.barbs[0]).along;
    const tip = at(head.tip).along;
    // The notch is strictly between the barbs' line and the tip.
    expect(barbs).toBeLessThan(0);
    expect(tip).toBeGreaterThan(0);
    for (let t = 0.05; t < 1; t += 0.05) {
      const along = at(onBack(pieces, t)).along;
      expect(along).toBeGreaterThan(barbs + 2e-3);
      expect(along).toBeLessThanOrEqual(2e-3);
    }
  });
});

describe('arcArrowhead', () => {
  // A quarter circle, turning left as it goes: tight enough that the
  // tangent at the end and a reach before it differ by a lot.
  const arc: DiagramArc = { center: [0.5, 0.5], radius: 0.1, from: 0, to: Math.PI / 2, ccw: true };
  const length = 8;
  const head = arcArrowhead(arc, CARD, length);

  it('puts its notch where the stroke ends', () => {
    const end = CARD(arcEndPoint(arc));
    expect(head.notch.x).toBeCloseTo(end.x, 12);
    expect(head.notch.y).toBeCloseTo(end.y, 12);
  });

  // "Centred along the tangent line of the end of the line": the axis is the
  // stroke's own direction where it stops, not the direction some way further
  // round the circle, where the tip happens to land.
  it('lays its axis along the stroke’s direction where it stops', () => {
    const axis = { x: head.tip.x - head.notch.x, y: head.tip.y - head.notch.y };
    const norm = Math.hypot(axis.x, axis.y);
    const tangent = arcEndDirection(arc, CARD);
    expect(axis.x / norm).toBeCloseTo(tangent.x, 12);
    expect(axis.y / norm).toBeCloseTo(tangent.y, 12);
    // …which on a curve is not the direction further on.
    const further = { ...arc, to: arc.to + arrowheadReach(length) / (arc.radius * CARD.scale) };
    const there = arcEndDirection(further, CARD);
    expect(Math.abs(axis.x / norm - there.x) + Math.abs(axis.y / norm - there.y)).toBeGreaterThan(
      0.1
    );
  });
});

describe('foldArrowArc', () => {
  const on = (arc: DiagramArc, angle: number) => [
    arc.center[0] + arc.radius * Math.cos(angle),
    arc.center[1] + arc.radius * Math.sin(angle),
  ];

  it('passes through both points and subtends 60°, as CalcArrow builds it', () => {
    const arc = foldArrowArc([0, 1], [1, 1], CENTRE);
    expect(arc).not.toBeNull();
    if (!arc) return;
    expect(on(arc, arc.from)[0]).toBeCloseTo(0, 9);
    expect(on(arc, arc.from)[1]).toBeCloseTo(1, 9);
    expect(on(arc, arc.to)[0]).toBeCloseTo(1, 9);
    expect(on(arc, arc.to)[1]).toBeCloseTo(1, 9);
    // 2 * ha, with ha = 30° — upstream's fixed arc half-angle.
    expect(arcExtent(arc)).toBeCloseTo(Math.PI / 3, 9);
  });

  /**
   * "We'll want the bulge of the arc to always be toward the inside of the
   * square … so we pick the value of the center that's farther away"
   * (refDgmr.cpp:37-44).
   */
  it('puts the centre on the far side of the chord from the sheet middle', () => {
    const middle = [0.5, 0.5];
    for (const [from, to] of [
      [
        [0, 1],
        [1, 1],
      ],
      [
        [0, 0],
        [0, 1],
      ],
      [
        [1, 0],
        [0, 0.5],
      ],
    ] as const) {
      const arc = foldArrowArc(from, to, CENTRE);
      expect(arc).not.toBeNull();
      if (!arc) continue;
      const mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      const toCentre = [arc.center[0] - mid[0], arc.center[1] - mid[1]];
      const toMiddle = [middle[0] - mid[0], middle[1] - mid[1]];
      // Opposite sides of the chord: the arc bulges toward the sheet's middle.
      expect(toCentre[0] * toMiddle[0] + toCentre[1] * toMiddle[1]).toBeLessThanOrEqual(1e-9);
    }
  });

  it('draws nothing for a fold that moves a point onto itself', () => {
    expect(foldArrowArc([0.25, 0.25], [0.25, 0.25], CENTRE)).toBeNull();
  });
});

describe('arrowheadSize', () => {
  // From the pen, not from the paper: the same picture is drawn over a camera,
  // where a share of the paper is a head that grows to eighty pixels on a fit
  // view and keeps growing as you zoom.
  it('is a fixed number of the drawing’s own units for a long arrow', () => {
    const arc = foldArrowArc([0, 0], [1, 1], CENTRE);
    if (!arc) throw new Error('no arc');
    expect(arrowheadSize(arc, CARD)).toBeCloseTo(8.5 * CARD.ink, 9);
  });

  // The reason a small arc does not end up mostly arrowhead. The cap is a share
  // of the chord because it is about that arrow, not about the pen.
  it('caps at a share of the chord for a short one', () => {
    const arc = foldArrowArc([0.35, 0.5], [0.65, 0.5], CENTRE);
    if (!arc) throw new Error('no arc');
    const capped = 0.26 * 0.3 * CARD.scale;
    expect(capped).toBeLessThan(8.5 * CARD.ink);
    expect(capped).toBeGreaterThan(ARROWHEAD_MIN_STROKES * stroke(CARD));
    expect(arrowheadSize(arc, CARD)).toBeCloseTo(capped, 9);
  });

  // Capped any shorter, the head is no wider than the stroke it ends, and the
  // stroke's cap shows through its sides — at a heavy pen, even on a long arc.
  it('is never shorter than four of the arrow’s own strokes', () => {
    const tiny = foldArrowArc([0.5, 0.5], [0.52, 0.5], CENTRE);
    if (!tiny) throw new Error('no arc');
    expect(0.26 * 0.02 * CARD.scale).toBeLessThan(ARROWHEAD_MIN_STROKES * stroke(CARD));
    expect(arrowheadSize(tiny, CARD)).toBeCloseTo(ARROWHEAD_MIN_STROKES * stroke(CARD), 9);
    const heavy = withPens(CARD, {
      ...DIAGRAM_LINE_INK,
      arrow: { ...DIAGRAM_LINE_INK.arrow, width: 4 },
    });
    const long = foldArrowArc([0, 0], [1, 1], CENTRE);
    if (!long) throw new Error('no arc');
    expect(arrowheadSize(long, heavy)).toBeCloseTo(ARROWHEAD_MIN_STROKES * 4 * CARD.ink, 9);
    // Its sides then stand clear of the stroke's round cap at the notch.
    const head = arcArrowhead(long, heavy, arrowheadSize(long, heavy));
    const [barb] = head.barbs;
    const side = { x: head.tip.x - barb.x, y: head.tip.y - barb.y };
    const toNotch = { x: head.notch.x - barb.x, y: head.notch.y - barb.y };
    const clearance =
      Math.abs(side.x * toNotch.y - side.y * toNotch.x) / Math.hypot(side.x, side.y);
    expect(clearance).toBeGreaterThan((4 * CARD.ink) / 2);
  });
});

describe('headReadsInDots', () => {
  const long = (length: number, turn = 0) =>
    arrowheadAt({ x: 31, y: 47 }, { x: Math.cos(turn), y: Math.sin(turn) }, length);

  it('is so of a head at the pen’s full size, whichever way it points, and of no smaller one', () => {
    for (let turn = 0; turn < 2 * Math.PI; turn += 0.1) {
      expect(headReadsInDots(long(8.5 * CARD.ink, turn), CARD)).toBe(true);
      expect(headReadsInDots(long(8.4 * CARD.ink, turn), CARD)).toBe(false);
    }
  });

  it('is so of every head of a pen heavy enough to draw them all longer than that', () => {
    const heavy = withPens(CARD, {
      ...DIAGRAM_LINE_INK,
      arrow: { ...DIAGRAM_LINE_INK.arrow, width: 4 },
    });
    const tiny = foldArrowArc([0.5, 0.5], [0.52, 0.5], CENTRE);
    if (!tiny) throw new Error('no arc');
    expect(headReadsInDots(oneWayArrowDrawn(tiny, heavy, []).head, heavy)).toBe(true);
    expect(headReadsInDots(oneWayArrowDrawn(tiny, CARD, []).head, CARD)).toBe(false);
  });
});

/** The arrow's stroke width in a projector's own units. */
function stroke(project: typeof CARD): number {
  return project.pens.arrow.width * project.ink;
}

describe('foldReturnOffset', () => {
  // The loop opens by what the head's length was before the head was made
  // smaller: a smaller head is no reason for the two strokes to crowd each
  // other. So this is exactly the old head, cap and all.
  it('is the old head’s length for a long arrow: 0.11 of the sheet on a card', () => {
    const arc = foldArrowArc([0, 0], [1, 1], CENTRE);
    if (!arc) throw new Error('no arc');
    expect(foldReturnOffset(arc, CARD)).toBeCloseTo(10.56 * CARD.ink, 9);
    expect(foldReturnOffset(arc, CARD)).toBeCloseTo(0.11 * CARD.scale, 9);
    expect(foldReturnOffset(arc, CARD)).toBeGreaterThan(arrowheadSize(arc, CARD));
  });

  it('caps at the same share of the chord as the head did', () => {
    const arc = foldArrowArc([0.5, 0.5], [0.6, 0.5], CENTRE);
    if (!arc) throw new Error('no arc');
    expect(foldReturnOffset(arc, CARD)).toBeCloseTo(0.26 * 0.1 * CARD.scale, 9);
  });
});

// `constantHead`: every arrow the Diagram draws from now on. Unsaid — an arrow
// saved before the choice, and References' — the caps above still hold.
describe('an arrow whose head keeps its size however short it is', () => {
  const FULL = 8.5 * CARD.ink;
  /** A head's length, tip to the middle of its barbs. */
  const lengthOf = (head: Arrowhead) =>
    Math.hypot(
      head.tip.x - (head.barbs[0].x + head.barbs[1].x) / 2,
      head.tip.y - (head.barbs[0].y + head.barbs[1].y) / 2
    );
  function short(): DiagramArc {
    const arc = foldArrowArc([0.35, 0.5], [0.65, 0.5], CENTRE);
    if (!arc) throw new Error('no arc');
    return arc;
  }

  it('has the pen’s whole head where a short arrow’s is otherwise a share of its chord', () => {
    expect(arrowheadSize(short(), CARD)).toBeLessThan(FULL);
    expect(arrowheadSize(short(), CARD, true)).toBeCloseTo(FULL, 9);
    expect(lengthOf(oneWayArrowDrawn(short(), CARD, [], true).head)).toBeCloseTo(FULL, 9);
    // A long arrow's head is the same either way.
    const long = foldArrowArc([0, 0], [1, 1], CENTRE);
    if (!long) throw new Error('no arc');
    expect(arrowheadSize(long, CARD, true)).toBe(arrowheadSize(long, CARD));
  });

  it('is still never shorter than four of the arrow’s own strokes', () => {
    const heavy = withPens(CARD, {
      ...DIAGRAM_LINE_INK,
      arrow: { ...DIAGRAM_LINE_INK.arrow, width: 4 },
    });
    expect(arrowheadSize(short(), heavy, true)).toBeCloseTo(
      ARROWHEAD_MIN_STROKES * 4 * CARD.ink,
      9
    );
  });

  // A whole head beside the mark needs a long arrow's room there, or its barb
  // runs over the stroke leaving the mark.
  it('opens a fold-and-unfold arrow’s return as wide as a long arrow’s', () => {
    expect(foldReturnOffset(short(), CARD)).toBeLessThan(10.56 * CARD.ink);
    expect(foldReturnOffset(short(), CARD, true)).toBeCloseTo(10.56 * CARD.ink, 9);
    const drawn = foldArrowDrawn(short(), CARD, [], true);
    expect(drawn?.back).not.toBeNull();
    expect(lengthOf(drawn!.head)).toBeCloseTo(FULL, 9);
  });

  // Its return is never shorter than its opening, so only a head longer than
  // that — a heavy pen's — leaves it no room.
  it('draws a fold-and-unfold arrow whose return has no room for its head as the head alone, never a return turned inside out', () => {
    const tiny = foldArrowArc([0.5, 0.5], [0.51, 0.5], CENTRE);
    if (!tiny) throw new Error('no arc');
    expect(foldArrowDrawn(tiny, CARD, [], true)?.back).not.toBeNull();
    const heavy = withPens(CARD, {
      ...DIAGRAM_LINE_INK,
      arrow: { ...DIAGRAM_LINE_INK.arrow, width: 6 },
    });
    const drawn = foldArrowDrawn(tiny, heavy, [], true);
    expect(drawn).not.toBeNull();
    expect(drawn!.back).toBeNull();
    expect(lengthOf(drawn!.head)).toBeCloseTo(ARROWHEAD_MIN_STROKES * 6 * CARD.ink, 9);
    // Its stroke still runs from the mark to the fold's far end.
    expect(arcExtent(drawn!.out)).toBeGreaterThan(0);
    // Unsaid, the same arrow draws as it always has: with its return.
    expect(foldArrowDrawn(tiny, heavy, [])?.back).not.toBeNull();
  });

  it('draws a pleat arrow’s head whole however short its chord', () => {
    const unsaid = pleatArrowDrawn([0.45, 0.5], [0.55, 0.5], 1, false, CARD)!;
    const kept = pleatArrowDrawn([0.45, 0.5], [0.55, 0.5], 1, false, CARD, true)!;
    expect(lengthOf(unsaid.head)).toBeLessThan(FULL);
    expect(lengthOf(kept.head)).toBeCloseTo(FULL, 9);
  });

  /** The way from one point to another, as a unit vector. */
  const way = (from: SvgPoint, to: SvgPoint) => {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  };

  // Laid on the tangent where a sliver of shaft stops, a whole head on a
  // short bent arrow points off it by the bend.
  it('draws a one-way arrow no longer than its head as that head alone, along it, its tip on its end', () => {
    const tiny = foldArrowArc([0.4, 0.4], [0.46, 0.4], CENTRE);
    if (!tiny) throw new Error('no arc');
    expect(tiny.radius * CARD.scale * arcExtent(tiny)).toBeLessThan(FULL);
    const { shaft, head } = oneWayArrowDrawn(tiny, CARD, [], true);
    expect(shaft).toBeNull();
    expect(lengthOf(head)).toBeCloseTo(FULL, 9);
    const end = CARD(arcEndPoint(tiny));
    expect(head.tip.x).toBeCloseTo(end.x, 9);
    expect(head.tip.y).toBeCloseTo(end.y, 9);
    const along = way(CARD([0.4, 0.4]), end);
    const axis = way(head.notch, head.tip);
    expect(axis.x).toBeCloseTo(along.x, 9);
    expect(axis.y).toBeCloseTo(along.y, 9);
    // Unsaid, its head is short enough for a shaft.
    expect(oneWayArrowDrawn(tiny, CARD, []).shaft).not.toBeNull();
  });

  it('keeps a pleat arrow’s whole head on its last run, the Zs moving back to make the room', () => {
    for (const length of [0.08, 0.1, 0.15]) {
      const drawn = pleatArrowDrawn([0.3, 0.5], [0.3 + length, 0.5], 1, false, CARD, true)!;
      const run = way(drawn.bolt.at(-2)!, drawn.bolt.at(-1)!);
      const axis = way(drawn.head.notch, drawn.head.tip);
      expect(axis.x, `${length}`).toBeCloseTo(run.x, 9);
      expect(axis.y, `${length}`).toBeCloseTo(run.y, 9);
      expect(lengthOf(drawn.head)).toBeCloseTo(FULL, 9);
      // The shaft stops at its notch, on that run.
      expect(drawn.shaft!.at(-1)!.x).toBeCloseTo(drawn.head.notch.x, 9);
      expect(drawn.shaft!.at(-1)!.y).toBeCloseTo(drawn.head.notch.y, 9);
    }
    // A long one's Zs sit where they always have, the runs alike.
    const long = pleatArrowDrawn([0.1, 0.5], [0.9, 0.5], 1, false, CARD, true)!;
    expect(long.bolt).toEqual(pleatArrowDrawn([0.1, 0.5], [0.9, 0.5], 1, false, CARD)!.bolt);
  });

  it('draws a pleat arrow shorter than its head’s reach as that head alone, along it, its tip on its tip', () => {
    const drawn = pleatArrowDrawn([0.3, 0.5], [0.35, 0.5], 1, false, CARD, true)!;
    expect(drawn.shaft).toBeNull();
    const tip = CARD([0.35, 0.5]);
    expect(drawn.head.tip.x).toBeCloseTo(tip.x, 9);
    expect(drawn.head.tip.y).toBeCloseTo(tip.y, 9);
    const axis = way(drawn.head.notch, drawn.head.tip);
    expect(axis.x).toBeCloseTo(1, 9);
    expect(lengthOf(drawn.head)).toBeCloseTo(FULL, 9);
  });
});

describe('a mirrored projector', () => {
  const sheet = { width: 1, height: 1 };

  it('reflects x about the sheet and leaves y alone', () => {
    const front = createDiagramProjector(sheet, 100);
    const back = createDiagramProjector(sheet, 100, true);
    // The sheet's corners swap sides; a point's height does not move.
    expect(back([0, 0.25])).toEqual(front([1, 0.25]));
    expect(back([1, 0.25])).toEqual(front([0, 0.25]));
    expect(back([0.5, 0.9])).toEqual(front([0.5, 0.9]));
    expect(back.viewBox).toBe(front.viewBox);
    expect(back.scale).toBe(front.scale);
  });

  // A reflection reverses handedness, so an arc drawn with the same sweep flag
  // would bow the wrong way — the arrow would say "fold the other direction".
  it('flips the arc sweep flag, not just the endpoints', () => {
    const arc = {
      center: [0.5, 0.5] as const,
      radius: 0.25,
      from: 0,
      to: Math.PI / 2,
      ccw: true,
    };
    const front = arcPathData(arc, createDiagramProjector(sheet, 100));
    const back = arcPathData(arc, createDiagramProjector(sheet, 100, true));
    const sweepOf = (d: string) => d.split(' ').at(-3);
    expect(sweepOf(front)).not.toBe(sweepOf(back));
  });

  it('turns the arrowhead round with the picture', () => {
    const arc = {
      center: [0.5, 0.5] as const,
      radius: 0.25,
      from: 0,
      to: Math.PI / 2,
      ccw: true,
    };
    const back = createDiagramProjector(UNIT, 100, true);
    expect(arcEndDirection(arc, back).x).toBeCloseTo(-arcEndDirection(arc, CARD).x, 12);
    expect(arcEndDirection(arc, back).y).toBeCloseTo(arcEndDirection(arc, CARD).y, 12);
    expect(arcStartDirection(arc, back).x).toBeCloseTo(-arcStartDirection(arc, CARD).x, 12);
  });
});

describe('foldArrowTrim', () => {
  const at = (arc: DiagramArc, angle: number): [number, number] => [
    arc.center[0] + arc.radius * Math.cos(angle),
    arc.center[1] + arc.radius * Math.sin(angle),
  ];

  /** A fold across the card, its strokes trimmed as the card trims them, in sheet units. */
  function trimmedArrow() {
    const out = foldArrowArc([1, 0.5], [0, 0.5], CENTRE);
    if (!out) throw new Error('no arc');
    const head = arrowheadSize(out, CARD) / CARD.scale;
    const offset = foldReturnOffset(out, CARD) / CARD.scale;
    const arrow = foldAndUnfoldFromArc(out, offset);
    if (!arrow) throw new Error('no arrow');
    const rim = (DIAGRAM_MARK_INK.radius * CARD.ink) / CARD.scale;
    return { arrow, head, offset, rim, trimmed: foldArrowTrim(arrow, head, rim) };
  }

  // Two rules, and both were wrong in turn. A shaft that begins inside the ring
  // hides the mark under its own line; a head that carries on round the circle
  // ends up past the mark and across the shaft that starts there, which reads
  // as a tangle rather than a journey.
  it('starts the shaft on the ring and leaves the head beside the mark', () => {
    const { arrow, head, offset, rim, trimmed } = trimmedArrow();
    const mark = at(arrow.out, arrow.out.from);
    const image = at(arrow.out, arrow.out.to);
    const start = at(trimmed.out, trimmed.out.from);
    const tip = arcArrowhead(trimmed.back, CARD, head * CARD.scale).tip;

    // On the rim, not at the centre.
    expect(Math.hypot(start[0] - mark[0], start[1] - mark[1])).toBeCloseTo(rim, 3);

    // Beside the mark: the head is offset across the fold's travel, and level
    // with the mark along it rather than beyond it — by the return's offset,
    // give or take the hair the tip lands off the circle by.
    const from = CARD(mark);
    const to = CARD(image);
    const toward = frame(from, { x: to.x - from.x, y: to.y - from.y });
    const { along: beyond, across } = toward(tip);
    expect(Math.abs(across)).toBeGreaterThan(Math.abs(beyond) * 4);
    expect(Math.abs(Math.abs(across) - offset * CARD.scale)).toBeLessThan(0.05 * head * CARD.scale);
  });

  // The head sits on the shaft: its notch is where the return now stops, and
  // it reaches from there along the stroke to within a hair of where the
  // return used to end — the arc's bend over the reach, `reach² / 2r`.
  it('stops the return a head’s reach short, so the head’s tip lands where the return ended', () => {
    const { arrow, head, trimmed } = trimmedArrow();
    const length = (arc: DiagramArc) => arc.radius * arcExtent(arc);
    const reach = arrowheadReach(head);
    expect(length(trimmed.back)).toBeCloseTo(length(arrow.back) - reach, 12);
    expect(trimmed.back.from).toBe(arrow.back.from);

    const tip = arcArrowhead(trimmed.back, CARD, head * CARD.scale).tip;
    const ended = CARD(arcEndPoint(arrow.back));
    const radius = arrow.back.radius * CARD.scale;
    const hair = (reach * CARD.scale) ** 2 / (2 * radius);
    expect(Math.hypot(tip.x - ended.x, tip.y - ended.y)).toBeLessThan(hair * 1.05);
    expect(hair).toBeLessThan(0.05 * head * CARD.scale);
  });

  // "Back" should read as the same journey returned, not a longer one.
  it('comes back about as far as it went', () => {
    for (const [from, to] of [
      [
        [1, 0.5],
        [0, 0.5],
      ],
      [
        [0.5, 0.08],
        [0.5, 0.52],
      ],
      [
        [1, 0],
        [0, 1],
      ],
    ] as const) {
      const arrow = foldAndUnfoldArrow(from, to, CENTRE, 0.05);
      if (!arrow) throw new Error('no arrow');
      const length = (arc: DiagramArc) => arc.radius * arcExtent(arc);
      const ratio = length(arrow.back) / length(arrow.out);
      expect(ratio).toBeGreaterThan(0.85);
      expect(ratio).toBeLessThan(1.2);
    }
  });
});

describe('a return drawn beside its arrow (`tightReturn`)', () => {
  /** A fold across the card, bowed `bend` of its length, its return both ways, in sheet units. */
  function returns(bend: number) {
    const out = arcThroughPoints([1, 0.5], [0.5, 0.5 + bend], [0, 0.5]);
    if (!out) throw new Error('no arc');
    const offset = foldReturnOffset(out, CARD) / CARD.scale;
    const usual = returnStroke(out, offset);
    const tight = returnStroke(out, offset, true);
    if (!usual || !tight) throw new Error('no return');
    return { out, usual, tight };
  }
  const near = (a: readonly [number, number], b: readonly [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]);
  /** How far outside its arrow's circle a return runs at most: none where it crosses back inside. */
  const standsOff = (back: DiagramArc, out: DiagramArc) =>
    arcPolyline(back).map((p) => near(p, out.center) - out.radius);

  it('runs from the same turn to the same end as the usual return, turning as its arrow does', () => {
    const { out, usual, tight } = returns(0.134);
    const [beside, wide] = [arcPolyline(tight), arcPolyline(usual)];
    expect(near(beside[0]!, wide[0]!)).toBeLessThan(1e-12);
    expect(near(beside.at(-1)!, wide.at(-1)!)).toBeLessThan(1e-12);
    expect(arcExtent(tight)).toBeCloseTo(arcExtent(out), 9);
    expect(arcExtent(tight)).toBeLessThan(arcExtent(usual));
  });

  it('runs nearer its arrow than the usual return, on its outer side the whole way', () => {
    const { out, usual, tight } = returns(0.134);
    const [beside, wide] = [standsOff(tight, out), standsOff(usual, out)];
    // Never farther out than at its end, beside the tail, where the usual return bows out past that.
    expect(Math.max(...beside)).toBeCloseTo(beside.at(-1)!, 9);
    expect(Math.max(...wide)).toBeGreaterThan(1.3 * wide.at(-1)!);
    // Halfway back, half as far out or less; and never across its arrow.
    const half = (each: number[]) => each[Math.floor(each.length / 2)]!;
    expect(half(beside)).toBeLessThan(half(wide) / 2);
    expect(Math.min(...beside)).toBeGreaterThan(-1e-9);
  });

  it('turns no more than the usual return where its arrow turns further', () => {
    const { usual, tight } = returns(0.3);
    expect(tight).toEqual(usual);
  });
});

// Drawn from its tail, as every one laid now is, the landing's rule at the
// other end: a References mark is circled, and a shaft from its middle would
// run over it; an arrow put down anywhere else starts where it was put, not a
// rim further on. An arrow saved before keeps the rim, as References' do.
describe('where a fold-and-unfold arrow’s shaft starts', () => {
  const rim = DIAGRAM_MARK_INK.radius * CARD.ink;
  const p: [number, number] = [0.2, 0.2];
  const q: [number, number] = [0.8, 0.6];
  const out = foldArrowArc(p, q, CENTRE)!;
  const tail = CARD(p);
  const drawnWith = (marks: readonly DiagramRing[], fromTail = true) =>
    foldArrowDrawn(out, CARD, marks, false, fromTail)!;
  /** Where the drawn shaft starts, on the card. */
  const startWith = (marks: readonly DiagramRing[]) => {
    const drawn = drawnWith(marks).out;
    return CARD(arcEndPoint({ ...drawn, to: drawn.from }));
  };
  const away = (point: SvgPoint, from: SvgPoint) => Math.hypot(point.x - from.x, point.y - from.y);

  it('starts a rim along from its tail, ring or no ring, on an arrow saved before, as References’ arrows always have', () => {
    for (const marks of [[], [CARD(q)], [tail], [{ x: tail.x + rim * 1.1, y: tail.y }]]) {
      const drawn = drawnWith(marks, false).out;
      expect(Math.abs(drawn.from - out.from) * out.radius).toBeCloseTo(rim / CARD.scale, 12);
    }
  });

  it('starts at its tail where no ring is: none, one only at the far end, or one beyond the rim', () => {
    for (const marks of [[], [CARD(q)], [{ x: tail.x + rim * 1.1, y: tail.y }]]) {
      expect(drawnWith(marks).out.from).toBeCloseTo(out.from, 12);
      expect(away(startWith(marks), tail)).toBeLessThan(1e-9);
    }
  });

  it('starts a rim along from a ring at its tail, as a References mark’s arrow always has', () => {
    const drawn = drawnWith([tail]).out;
    expect(Math.abs(drawn.from - out.from) * out.radius).toBeCloseTo(rim / CARD.scale, 12);
    expect(away(startWith([tail]), tail)).toBeCloseTo(rim, 2);
  });

  it('starts on the rim of a larger circle round its tail, or of a ring it is in off the middle', () => {
    const radius = 0.12 * CARD.scale;
    expect(away(startWith([{ ...tail, radius }]), tail)).toBeCloseTo(radius, 1);
    const along = frame(tail, { x: CARD(q).x - tail.x, y: CARD(q).y - tail.y });
    for (const mark of [
      { x: tail.x + 0.5 * rim, y: tail.y },
      { x: tail.x - 0.4 * rim, y: tail.y + 0.3 * rim },
    ]) {
      const start = startWith([mark]);
      expect(away(start, mark)).toBeCloseTo(rim, 4);
      // Out of the ring the way the arrow goes.
      expect(along(start).along).toBeGreaterThan(0);
    }
  });

  it('moves nothing else: the far end, the return and the head are where an arrow saved before has them', () => {
    const saved = drawnWith([], false);
    for (const drawn of [drawnWith([]), drawnWith([tail])]) {
      expect(drawn.out.to).toBe(saved.out.to);
      expect(drawn.back).toEqual(saved.back);
      expect(drawn.head).toEqual(saved.head);
    }
  });
});

describe('the turn-over glyph', () => {
  /** The stroke's opening: where it starts, and its first control point. */
  const [x0, y0, x1, y1] = /^M (\S+) (\S+) C (\S+) (\S+) /
    .exec(TURN_OVER_PATH)!
    .slice(1)
    .map(Number);

  // The glyph's stroke is the house's, verbatim, except for the stretch the
  // head covers: it stops at the notch as a fold arrow's shaft does.
  it('starts its stroke at the head’s notch, and draws the rest as transcribed', () => {
    expect(x0).toBeCloseTo(TURN_OVER_HEAD.notch.x, 3);
    expect(y0).toBeCloseTo(TURN_OVER_HEAD.notch.y, 3);
    expect(TURN_OVER_PATH).toContain(
      '13.926 1.855 C 8.533 2.887 8.711 7.191 8.711 7.191 C 8.698 9.071 9.698 10.738 11.328 11.674 ' +
        'C 12.958 12.610 14.966 12.596 16.583 11.638 C 18.200 10.679 19.176 8.925 19.138 7.046 ' +
        'C 19.138 7.046 19.318 2.887 13.925 1.855 C 13.925 1.855 5.675 0.094 1.496 5.066'
    );
  });

  // The stroke is written from the head end, so the head points back against
  // its opening direction — the tangent where it now starts, not where it was
  // transcribed to start, twenty degrees round the curve.
  it('lays the head along the stroke where the stroke meets it', () => {
    const axis = frame(TURN_OVER_HEAD.notch, { x: x0 - x1, y: y0 - y1 });
    expect(axis(TURN_OVER_HEAD.tip).across).toBeCloseTo(0, 2);
    expect(axis(TURN_OVER_HEAD.tip).along).toBeCloseTo(arrowheadReach(4.1), 2);
  });

  it('keeps its length, and puts its tip within two thirds of a unit of the transcribed end', () => {
    const [a, b] = TURN_OVER_HEAD.barbs;
    const base = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    expect(Math.hypot(TURN_OVER_HEAD.tip.x - base.x, TURN_OVER_HEAD.tip.y - base.y)).toBeCloseTo(
      4.1,
      9
    );
    expect(Math.hypot(TURN_OVER_HEAD.tip.x - 25.282, TURN_OVER_HEAD.tip.y - 4.923)).toBeLessThan(
      2 / 3
    );
    expect(TURN_OVER_HEAD_PATH).toBe(arrowheadPath(TURN_OVER_HEAD));
  });
});

describe('foldArrowLanding', () => {
  it('lands on the actual radius of a circle drawn by its bounds', () => {
    const q: [number, number] = [0.8, 0.6];
    const out = foldArrowArc([0.1, 0.1], q, CENTRE)!;
    const radius = 0.12 * CARD.scale;
    const mark = { ...CARD(q), radius };
    const landed = foldArrowLanding(out, [mark], DIAGRAM_MARK_INK.radius * CARD.ink, CARD);
    expect(out.radius * arcExtent(out) - landed.radius * arcExtent(landed)).toBeCloseTo(0.12, 9);
    const end = CARD(arcEndPoint(landed));
    expect(Math.hypot(end.x - mark.x, end.y - mark.y)).toBeCloseTo(radius, 1);
  });

  const rim = DIAGRAM_MARK_INK.radius * CARD.ink;

  // A point folded onto a point: the far end of the arc is another mark, and a
  // stroke drawn to its centre crosses the ring and turns round inside it.
  it('stops an arc one rim short of the mark it lands on', () => {
    const p: [number, number] = [0.2, 0.2];
    const q: [number, number] = [0.8, 0.6];
    const out = foldArrowArc(p, q, CENTRE);
    if (!out) throw new Error('no arc');
    const landed = foldArrowLanding(out, [CARD(p), CARD(q)], rim, CARD);
    const end = CARD(arcEndPoint(landed));
    const mark = CARD(q);
    // Trimmed along the arc, whose chord is a hair shorter than the arc.
    expect(Math.hypot(end.x - mark.x, end.y - mark.y)).toBeCloseTo(rim, 2);
    // Shorter by exactly that much, from the same start, on the same circle.
    expect(landed.radius * arcExtent(landed)).toBeCloseTo(
      out.radius * arcExtent(out) - rim / CARD.scale,
      9
    );
    expect(landed.from).toBe(out.from);
    expect(landed.center).toEqual(out.center);
  });

  // An annotation's end put down off a ring's middle: on the ring, not a rim back from where it was.
  it('stops an arc that ends elsewhere in a ring on its near side', () => {
    const p: [number, number] = [0.2, 0.2];
    const q: [number, number] = [0.8, 0.6];
    const out = foldArrowArc(p, q, CENTRE);
    if (!out) throw new Error('no arc');
    const end = CARD(arcEndPoint(out));
    // The arc's direction where it ends, on the card.
    const before = CARD(arcEndPoint({ ...out, to: out.to - (out.ccw ? 1 : -1) * 0.01 }));
    const length = Math.hypot(end.x - before.x, end.y - before.y);
    const along = { x: (end.x - before.x) / length, y: (end.y - before.y) / length };
    // The mark ahead of the end (0.9 and 0.5 of a rim) and behind it, the end past the middle.
    for (const share of [0.9, 0.5, -0.5]) {
      const mark = { x: end.x + along.x * share * rim, y: end.y + along.y * share * rim };
      const landed = foldArrowLanding(out, [mark], rim, CARD);
      const stop = CARD(arcEndPoint(landed));
      expect(Math.hypot(stop.x - mark.x, stop.y - mark.y)).toBeCloseTo(rim, 4);
      // On the near side: the stroke stops before reaching the mark.
      expect((mark.x - stop.x) * along.x + (mark.y - stop.y) * along.y).toBeGreaterThan(0);
    }
  });

  // A point folded onto a line lands on nothing marked, and the arc ends where
  // it ends — the two strokes meet on the line.
  it('leaves an arc that lands on a line alone', () => {
    const p: [number, number] = [0.25, 0.8];
    const onLine: [number, number] = [0.8, 0.2];
    const out = foldArrowArc(p, onLine, CENTRE);
    if (!out) throw new Error('no arc');
    expect(foldArrowLanding(out, [CARD(p)], rim, CARD)).toBe(out);
  });

  it('counts a mark within the rim as landed on, and one beyond it as not', () => {
    const p: [number, number] = [0.2, 0.2];
    const q: [number, number] = [0.8, 0.6];
    const out = foldArrowArc(p, q, CENTRE);
    if (!out) throw new Error('no arc');
    const nudge = (by: number): [number, number] => [q[0] + by / CARD.scale, q[1]];
    expect(foldArrowLanding(out, [CARD(nudge(rim * 0.9))], rim, CARD)).not.toBe(out);
    expect(foldArrowLanding(out, [CARD(nudge(rim * 1.1))], rim, CARD)).toBe(out);
  });

  // The start gives up a rim too; an arc with no room for both would turn
  // inside out rather than shorten.
  it('leaves an arc too short to trim at both ends', () => {
    const p: [number, number] = [0.5, 0.5];
    const q: [number, number] = [0.5 + rim / CARD.scale, 0.5];
    const out = foldArrowArc(p, q, CENTRE);
    if (!out) throw new Error('no arc');
    expect(foldArrowLanding(out, [CARD(q)], rim, CARD)).toBe(out);
  });
});

describe('an arc across a change of coordinates', () => {
  /** A similarity: scale, rotate, flip — what a real frame map is. */
  const map = (p: readonly [number, number]): [number, number] => {
    const [c, s] = [Math.cos(0.7), Math.sin(0.7)];
    const [x, y] = [p[0] * 37, -p[1] * 37];
    return [x * c - y * s + 11, x * s + y * c - 4];
  };

  // A centre, a radius and two angles are not points, and no point map moves
  // them. Three points on the arc are — and because the map is a similarity, a
  // circle's image is a circle, so the three images determine it exactly.
  it('survives as three points and comes back the same arc', () => {
    for (const arc of [
      foldArrowArc([0, 0], [1, 1], CENTRE),
      foldArrowArc([1, 0.5], [0, 0.5], CENTRE),
      foldArrowArc([0.5, 0.1], [0.5, 0.9], CENTRE),
    ]) {
      if (!arc) throw new Error('no arc');
      const [a, m, b] = arcSamplePoints(arc).map(map) as [
        [number, number],
        [number, number],
        [number, number],
      ];
      const back = arcThroughPoints(a, m, b);
      expect(back).not.toBeNull();
      if (!back) continue;

      // The image circle: centre mapped, radius scaled by the similarity.
      const centre = map(arc.center);
      expect(back.center[0]).toBeCloseTo(centre[0], 6);
      expect(back.center[1]).toBeCloseTo(centre[1], 6);
      expect(back.radius).toBeCloseTo(arc.radius * 37, 6);
      // The same sweep, and the ends in the same order — the direction is what
      // the middle sample is for, and the reflection in the map reverses it.
      expect(arcExtent(back)).toBeCloseTo(arcExtent(arc), 6);
      expect(back.ccw).toBe(!arc.ccw);
    }
  });

  it('refuses three points on a line rather than inventing a circle', () => {
    expect(arcThroughPoints([0, 0], [1, 1], [2, 2])).toBeNull();
    expect(arcThroughPoints([0, 0], [0, 0], [0, 0])).toBeNull();
  });
});

describe('the dash ruler on a line that is only nearly axis-aligned', () => {
  // One crease drawn twice — once from the document, once recovered by
  // interpolating along its own chord — is the case this exists for. The
  // recovered copy carries about 1e-16 of drift, and an exact `dx === 0` test
  // canonicalised it the opposite way: the two dashed copies then landed half a
  // period apart and filled each other's gaps, so the line read solid.
  it('agrees with the exact line about which way it runs', () => {
    const exact = dashRulerAlong(0, 200, 0, 150);
    for (const drift of [1e-16, -1e-16, 1e-13, -1e-13]) {
      const nearly = dashRulerAlong(drift, 200, drift, 150);
      expect(nearly.ay, `drift ${drift}`).toBeCloseTo(exact.ay, 9);
      expect(nearly.by, `drift ${drift}`).toBeCloseTo(exact.by, 9);
      expect(nearly.phase, `drift ${drift}`).toBeCloseTo(exact.phase, 6);
    }
  });

  it('still tells a real slope from vertical', () => {
    // A line a reader could see is not vertical keeps its own direction.
    const sloped = dashRulerAlong(0, 0, -1, 1);
    expect(sloped.ax).toBeCloseTo(-1, 9);
    expect(sloped.ay).toBeCloseTo(1, 9);
  });

  // markhor step 41: a crease 0.02 long, whose start measured from the origin
  // fell inside a gap of the pattern — a fold the reader could not see. On a
  // ruler that starts where the crease starts it opens with a dash, and the
  // pieces after it carry the pattern on from there.
  it('starts the pattern where the crease begins when told where that is', () => {
    const pieces: (readonly [{ x: number; y: number }, { x: number; y: number }])[] = [
      [
        { x: 0.552, y: 0.979 },
        { x: 0.537, y: 0.963 },
      ],
      [
        { x: 0.687, y: 1.123 },
        { x: 0.762, y: 1.203 },
      ],
    ];
    const zero = dashZeroOf(pieces);
    expect(zero).toEqual({ x: 0.537, y: 0.963 });
    const first = dashRulerAlong(0.552, 0.979, 0.537, 0.963, zero);
    expect(first.phase).toBeCloseTo(0, 9);
    // The next piece's phase is its distance along the line from that start.
    const next = dashRulerAlong(0.687, 1.123, 0.762, 1.203, zero);
    expect(next.phase).toBeCloseTo(Math.hypot(0.687 - 0.537, 1.123 - 0.963), 6);
    // Without a zero the ruler is the origin's, as before.
    expect(dashRulerAlong(0.552, 0.979, 0.537, 0.963).phase).not.toBeCloseTo(0, 3);
    expect(dashZeroOf([])).toBeUndefined();
  });
});

describe('erodeCreaseOnSheet', () => {
  // D8, on a step's sheet: an end on the paper's edge retreats by the share of
  // the longer side, an end inside stays, a crease the pull would invert is
  // dropped. Sheet units, before projection.
  it('pulls an end on the edge in and leaves one inside alone', () => {
    expect(erodeCreaseOnSheet([0, 0.5], [1, 0.5], UNIT, 0.1)).toEqual([
      [0.1, 0.5],
      [0.9, 0.5],
    ]);
    expect(erodeCreaseOnSheet([0, 0.5], [0.6, 0.5], UNIT, 0.1)).toEqual([
      [0.1, 0.5],
      [0.6, 0.5],
    ]);
    expect(erodeCreaseOnSheet([0.2, 0.2], [0.7, 0.7], UNIT, 0.1)).toEqual([
      [0.2, 0.2],
      [0.7, 0.7],
    ]);
  });

  it('measures the share against the longer side, and finds the edge round the centre', () => {
    // A 2 × 1 sheet: 0.1 of it is 0.2.
    const wide = { width: 2, height: 1 };
    expect(erodeCreaseOnSheet([0, 0.5], [2, 0.5], wide, 0.1)).toEqual([
      [0.2, 0.5],
      [1.8, 0.5],
    ]);
    // On the canvas the paper sits where the document put it.
    const placed = { width: 2, height: 1, centre: [10, 10] as const };
    expect(erodeCreaseOnSheet([9, 10], [11, 10], placed, 0.1)).toEqual([
      [9.2, 10],
      [10.8, 10],
    ]);
    // A point on the edge's line but off the paper is not on its edge.
    expect(erodeCreaseOnSheet([-1, 0.5], [0.5, 0.5], UNIT, 0.1)).toEqual([
      [-1, 0.5],
      [0.5, 0.5],
    ]);
  });

  it('finds the edge of a turned sheet along its own axes', () => {
    // A square of side 2 turned 45° about (10, 10): its corners are 2/√2 out
    // along the diagonals, and its edges run along (1, 1)/√2 and (−1, 1)/√2.
    // A book fold from one edge's middle to the opposite one runs along the
    // y axis of the space from (10, 9) to (10, 11) — strictly inside the
    // upright 2 × 2 box, and on the paper's edge at both ends.
    const r = Math.SQRT1_2;
    const turned = {
      width: 2,
      height: 2,
      centre: [10, 10] as const,
      axes: { x: [r, r] as const, y: [-r, r] as const },
    };
    const fold = erodeCreaseOnSheet([10, 10 - 2 * r], [10, 10 + 2 * r], turned, 0.1)!;
    expect(fold[0].map((v) => Number(v.toFixed(6)))).toEqual([
      10,
      Number((10 - 2 * r + 0.2).toFixed(6)),
    ]);
    expect(fold[1].map((v) => Number(v.toFixed(6)))).toEqual([
      10,
      Number((10 + 2 * r - 0.2).toFixed(6)),
    ]);
    // An end on the upright box's edge is inside the turned paper and stays.
    expect(erodeCreaseOnSheet([11, 10], [10, 10], turned, 0.1)).toEqual([
      [11, 10],
      [10, 10],
    ]);
    // A corner is on the edge; the middle is not.
    expect(
      erodeCreaseOnSheet([10 + 2 * r, 10], [10, 10], turned, 0.1)!.map((p) =>
        p.map((v) => Number(v.toFixed(6)))
      )
    ).toEqual([
      [Number((10 + 2 * r - 0.2).toFixed(6)), 10],
      [10, 10],
    ]);
  });

  it('drops a crease the pull would invert, and is the identity at zero', () => {
    expect(erodeCreaseOnSheet([0, 0.5], [1, 0.5], UNIT, 0.5)).toBeNull();
    expect(erodeCreaseOnSheet([0, 0.5], [1, 0.5], UNIT, 0)).toEqual([
      [0, 0.5],
      [1, 0.5],
    ]);
  });
});

describe('the sheet’s edge', () => {
  const r = Math.SQRT1_2;
  const turned = {
    width: 2,
    height: 2,
    centre: [10, 10] as const,
    axes: { x: [r, r] as const, y: [-r, r] as const },
  };
  const round = (p: readonly number[]) => p.map((v) => Number(v.toFixed(6)));

  it('is the rule erode reads an endpoint by', () => {
    expect(onSheetBoundary([0, 0.5], UNIT)).toBe(true);
    expect(onSheetBoundary([0.5, 1], UNIT)).toBe(true);
    expect(onSheetBoundary([0.5, 0.5], UNIT)).toBe(false);
    // On the edge's line but off the paper: not on its edge.
    expect(onSheetBoundary([-1, 0.5], UNIT)).toBe(false);
    // Found round the centre, along the paper's own axes.
    expect(onSheetBoundary([10, 10 - 2 * r], turned)).toBe(true);
    expect(onSheetBoundary([11, 10], turned)).toBe(false);
    expect(onSheetBoundary([0.5, 0.5], { width: 0, height: 0 })).toBe(false);
  });

  it('runs through the four corners, which are all on it', () => {
    expect(sheetCorners(UNIT)).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
    expect(sheetCorners({ width: 2, height: 1, centre: [10, 10] })).toEqual([
      [9, 9.5],
      [11, 9.5],
      [11, 10.5],
      [9, 10.5],
    ]);
    const corners = sheetCorners(turned);
    expect(corners.map(round)).toEqual([
      round([10, 10 - 2 * r]),
      round([10 + 2 * r, 10]),
      round([10, 10 + 2 * r]),
      round([10 - 2 * r, 10]),
    ]);
    for (const corner of corners) expect(onSheetBoundary(corner, turned)).toBe(true);
  });
});

describe('a polygon sheet', () => {
  // The unit square with its top-right corner cut away: a pentagon whose
  // slanted side runs from (1, 0.5) to (0.5, 1). Its extent is still 1 × 1.
  const outline = [
    [0, 0],
    [1, 0],
    [1, 0.5],
    [0.5, 1],
    [0, 1],
  ] as const;
  const pentagon = { width: 1, height: 1, outline };
  const round = (p: readonly number[]) => p.map((v) => Number(v.toFixed(6)));

  it('has its outline for corners, every one of them on its edge', () => {
    expect(sheetCorners(pentagon)).toBe(outline);
    for (const corner of outline) expect(onSheetBoundary(corner, pentagon)).toBe(true);
  });

  it('has its outline for an edge, not the rectangle of its extent', () => {
    // On the slanted side, and on a straight one.
    expect(onSheetBoundary([0.75, 0.75], pentagon)).toBe(true);
    expect(onSheetBoundary([0, 0.5], pentagon)).toBe(true);
    // The corner the cut took and the box's edge beside it are off the paper.
    expect(onSheetBoundary([1, 1], pentagon)).toBe(false);
    expect(onSheetBoundary([1, 0.75], pentagon)).toBe(false);
    expect(onSheetBoundary([0.5, 0.5], pentagon)).toBe(false);
    // Read to a millionth of the sheet, as the rectangle's edge is.
    expect(onSheetBoundary([0.75 + 1e-7, 0.75], pentagon)).toBe(true);
    expect(onSheetBoundary([0.75 + 1e-4, 0.75], pentagon)).toBe(false);
  });

  it('is eroded at its own edge, by the share of its extent’s longer side', () => {
    const fold = erodeCreaseOnSheet([0.75, 0.75], [0, 0.75], pentagon, 0.1)!;
    expect(fold.map(round)).toEqual([
      [0.65, 0.75],
      [0.1, 0.75],
    ]);
    // An end inside stays.
    expect(erodeCreaseOnSheet([0.75, 0.75], [0.5, 0.5], pentagon, 0.1)!.map(round)).toEqual([
      round([0.75 - 0.1 * Math.SQRT1_2, 0.75 - 0.1 * Math.SQRT1_2]),
      [0.5, 0.5],
    ]);
  });
});

describe('arcPolyline', () => {
  it('runs from the start to the end in the direction of travel, on the circle', () => {
    const arc: DiagramArc = { center: [0, 0], radius: 2, from: 0, to: Math.PI / 2, ccw: true };
    const points = arcPolyline(arc);
    expect(points.length).toBeGreaterThanOrEqual(3);
    expect(points[0]!.map((v) => Number(v.toFixed(9)))).toEqual([2, 0]);
    expect(points[points.length - 1]!.map((v) => Number(v.toFixed(9)))).toEqual([0, 2]);
    for (const [x, y] of points) expect(Math.hypot(x, y)).toBeCloseTo(2, 9);
    // The same ends the other way round go the long way, clockwise.
    const long = arcPolyline({ ...arc, ccw: false });
    expect(long.length).toBeGreaterThan(points.length);
    expect(long[Math.floor(long.length / 2)]![0]).toBeLessThan(0);
  });

  it('spaces its vertices under a pen: a chord of 5° at most', () => {
    const arc: DiagramArc = { center: [0, 0], radius: 1, from: 0, to: Math.PI, ccw: true };
    const points = arcPolyline(arc);
    expect(points.length).toBe(37);
    for (let i = 1; i < points.length; i += 1) {
      const [ax, ay] = points[i - 1]!;
      const [bx, by] = points[i]!;
      expect(Math.hypot(bx - ax, by - ay)).toBeLessThanOrEqual(2 * Math.sin(Math.PI / 72) + 1e-9);
    }
  });
});

describe('withPens', () => {
  it('is the same projection with the pens swapped', () => {
    const pens = { ...DIAGRAM_LINE_INK, arrow: { ...DIAGRAM_LINE_INK.arrow, width: 9 } };
    const copy = withPens(CARD, pens);
    expect(copy([0.25, 0.75])).toEqual(CARD([0.25, 0.75]));
    expect(copy.pens).toBe(pens);
    expect(CARD.pens).toBe(DIAGRAM_LINE_INK);
    for (const key of [
      'scale',
      'ex',
      'ey',
      'ink',
      'dashScale',
      'viewBox',
      'size',
      'mirrored',
    ] as const) {
      expect(copy[key]).toEqual(CARD[key]);
    }
  });
});

describe('paperSpan', () => {
  const square: readonly (readonly [number, number])[] = sheetCorners(UNIT);
  const span = (
    from: readonly [number, number],
    to: readonly [number, number],
    outline: readonly (readonly [number, number])[] = square
  ) => {
    const found = paperSpan(from, to, outline);
    return found && found.map((t) => Number(t.toFixed(9)));
  };

  it('is the whole of a segment on the paper, and none of one off it', () => {
    expect(span([0.2, 0.2], [0.8, 0.6])).toEqual([0, 1]);
    expect(span([1.2, 0.2], [1.5, 0.9])).toBeNull();
    // Beside the paper and parallel to an edge: off it all the way along.
    expect(span([-0.2, 0.1], [-0.2, 0.9])).toBeNull();
  });

  it('is the stretch between where the segment crosses the outline', () => {
    // In from the left, out through the right.
    expect(span([-0.5, 0.5], [1.5, 0.5])).toEqual([0.25, 0.75]);
    // Leaving through one edge only.
    expect(span([0.5, 0.5], [0.5, 2])).toEqual([0, 1 / 3].map((t) => Number(t.toFixed(9))));
    // Through a corner's neighbourhood diagonally.
    expect(span([-1, -1], [2, 2])).toEqual([1 / 3, 2 / 3].map((t) => Number(t.toFixed(9))));
  });

  it('counts a segment along an edge, or just touching a corner from inside, as on the paper', () => {
    expect(span([0, 0.2], [0, 0.8])).toEqual([0, 1]);
    expect(span([0.5, 0.5], [1, 1])).toEqual([0, 1]);
    // Touching the paper at one point is not a stretch of it.
    expect(span([1, 1], [2, 1.5])).toBeNull();
  });

  it('reads the outline wound either way, and turned', () => {
    expect(span([-0.5, 0.5], [1.5, 0.5], [...square].reverse())).toEqual([0.25, 0.75]);
    // A diamond: the unit square turned 45° about its middle.
    const r = Math.SQRT1_2;
    const diamond = [
      [0.5, 0.5 - r],
      [0.5 + r, 0.5],
      [0.5, 0.5 + r],
      [0.5 - r, 0.5],
    ] as const;
    const [t0, t1] = paperSpan([-1, 0.5], [2, 0.5], diamond)!;
    expect(t0).toBeCloseTo((1.5 - r) / 3, 9);
    expect(t1).toBeCloseTo((1.5 + r) / 3, 9);
  });

  it('is none without a paper to lie on', () => {
    expect(span([0, 0], [1, 1], [])).toBeNull();
    expect(
      span(
        [0, 0],
        [1, 1],
        [
          [0, 0],
          [1, 1],
          [2, 2],
        ]
      )
    ).toBeNull();
  });
});

describe('offPaperPathData', () => {
  const ring = [
    { x: 10, y: 10 },
    { x: 90, y: 10 },
    { x: 90, y: 90 },
    { x: 10, y: 90 },
  ];

  it('cuts the paper out of a box that reaches well past it', () => {
    const reach = OFF_PAPER_REACH * 80;
    expect(offPaperPathData([ring])).toBe(
      `M ${10 - reach} ${10 - reach} H ${90 + reach} V ${90 + reach} H ${10 - reach} Z ` +
        'M 10 10 L 90 10 L 90 90 L 10 90 Z'
    );
    expect(paperRingPoints(ring)).toBe('10,10 90,10 90,90 10,90');
  });

  it('cuts every ring, skips an empty one, and is empty with no paper at all', () => {
    const flap = [
      { x: 90, y: 10 },
      { x: 130, y: 10 },
      { x: 130, y: 90 },
    ];
    const path = offPaperPathData([ring, [], flap]);
    expect(path.match(/M /g)).toHaveLength(3);
    // The box spans both rings.
    const reach = OFF_PAPER_REACH * 120;
    expect(path.startsWith(`M ${10 - reach} ${10 - reach} H ${130 + reach} `)).toBe(true);
    expect(offPaperPathData([[], []])).toBe('');
  });
});

describe('a projector’s marks', () => {
  const view = { origin: [0, 0], ex: [400, 0], ey: [0, -400] } as const;
  /** A long arc, whose chord does not cap its head. */
  const arc = { center: [0.5, 0.5], radius: 0.4, from: 0, to: Math.PI / 2, ccw: true } as const;

  it('are the print sizes on a page and a card, and carried by a copy', () => {
    expect(createOverlayProjector(view, 1).marks).toEqual(DIAGRAM_MARKS);
    expect(createDiagramProjector({ width: 1, height: 1 }, 100).marks).toEqual(DIAGRAM_MARKS);
    const screen = createOverlayProjector(view, 1, DIAGRAM_LINE_INK, REFERENCES_VIEW_MARKS);
    expect(withPens(screen, DIAGRAM_LINE_INK).marks).toBe(REFERENCES_VIEW_MARKS);
  });

  it('size an arrowhead, so the References view draws a larger one than a page', () => {
    const page = createOverlayProjector(view, 1);
    const screen = createOverlayProjector(view, 1, DIAGRAM_LINE_INK, REFERENCES_VIEW_MARKS);
    expect(arrowheadSize(arc, page)).toBeCloseTo(DIAGRAM_MARKS.arrowheadLength, 9);
    expect(arrowheadSize(arc, screen)).toBeCloseTo(REFERENCES_VIEW_MARKS.arrowheadLength, 9);
  });
});

describe('the Diagram’s glyphs', () => {
  const close = (a: { x: number; y: number }, b: { x: number; y: number }, digits = 6) => {
    expect(a.x).toBeCloseTo(b.x, digits);
    expect(a.y).toBeCloseTo(b.y, digits);
  };
  const arc = { center: [0.5, 0.2] as const, radius: 0.4, from: 2.2, to: 0.9, ccw: false };

  it('stops a one-way arrow’s stroke at its head’s notch, the tip where the stroke used to end', () => {
    const head = arrowheadSize(arc, CARD);
    const { shaft, head: drawn } = oneWayArrow(arc, CARD, head);
    expect(shaft).not.toBeNull();
    close(CARD(arcEndPoint(shaft!)), drawn.notch);
    const tip = CARD(arcEndPoint(arc));
    // Within a hair of the old end: how far the arc bends from its tangent over the reach, reach² / 2r.
    const hair = arrowheadReach(head) ** 2 / (2 * arc.radius * CARD.scale);
    expect(Math.hypot(drawn.tip.x - tip.x, drawn.tip.y - tip.y)).toBeLessThan(1.5 * hair);
    // Too short for a shaft: the head alone.
    expect(oneWayArrow({ ...arc, to: 2.19 }, CARD, head).shaft).toBeNull();
  });

  it('gives a mountain fold’s head one barb, on the outside of the curve, wider than a filled head’s', () => {
    const { head } = oneWayArrow(arc, CARD, arrowheadSize(arc, CARD));
    const centre = CARD(arc.center);
    const path = halfArrowheadPath(head, centre);
    const [tip, barb, notch] = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
    }));
    close(tip!, head.tip, 2);
    close(notch!, head.notch, 2);
    const away = (p: { x: number; y: number }) => Math.hypot(p.x - centre.x, p.y - centre.y);
    expect(away(barb!)).toBeGreaterThan(Math.max(...head.barbs.map(away)));
  });

  it('outlines a push arrow from its cleft tail to its tip, and shrinks it whole when it is short', () => {
    const size = { head: 12, headHalf: 7.5, shaftHalf: 3.2, cleft: 4.5 };
    const outline = pushArrowOutline({ x: 0, y: 0 }, { x: 100, y: 0 }, size)!;
    expect(outline).toHaveLength(8);
    close(outline[0]!, { x: 100, y: 0 });
    // The head's barbs, the shaft's sides at the tail, the cleft between them.
    expect(outline.map((p) => Math.abs(p.y))).toEqual([0, 7.5, 3.2, 3.2, 0, 3.2, 3.2, 7.5]);
    close(outline[4]!, { x: 4.5, y: 0 });
    const short = pushArrowOutline({ x: 0, y: 0 }, { x: 10.5, y: 0 }, size)!;
    expect(Math.max(...short.map((p) => p.y))).toBeCloseTo(7.5 / 2, 6);
    expect(pushArrowOutline({ x: 1, y: 1 }, { x: 1, y: 1 }, size)).toBeNull();
  });

  /** The page's own frame: a point where it is. */
  const IDENTITY_VIEW = { origin: [0, 0], ex: [1, 0], ey: [0, 1] } as const;

  it('outlines Lang’s fishtail at its own length, its tip at the arrow’s, pointing the way it runs', () => {
    const size = fishtailPushSize(1);
    const outline = fishtailPushOutline({ x: -500, y: 0 }, { x: 100, y: 0 }, size)!;
    close(outline[0]!, { x: 100, y: 0 });
    // Its own length, however far the tail end was given.
    expect(Math.min(...outline.map((p) => p.x))).toBeCloseTo(
      100 - DIAGRAM_FISHTAIL_PUSH_INK.length,
      9
    );
    // The head and the tail points as wide as each other; the notch's apex on the spine.
    expect(Math.max(...outline.map((p) => p.y))).toBeCloseTo(DIAGRAM_FISHTAIL_PUSH_INK.headHalf, 9);
    const notch = outline.find((p) => Math.abs(p.y) < 1e-9 && p.x < 100)!;
    expect(notch.x).toBeCloseTo(
      100 - DIAGRAM_FISHTAIL_PUSH_INK.length + DIAGRAM_FISHTAIL_PUSH_INK.notch,
      9
    );
    // Mirror-symmetric about its spine.
    const ys = outline.map((p) => p.y);
    expect(ys.slice(1).map((y, k) => y + ys[ys.length - 1 - k]!)).toEqual(ys.slice(1).map(() => 0));
    // The shaft narrows to its waist before it flares to the tail.
    const shaft = outline.filter((p) => p.y > 0 && p.x < 100 - DIAGRAM_FISHTAIL_PUSH_INK.head);
    expect(Math.min(...shaft.map((p) => p.y))).toBeLessThan(DIAGRAM_FISHTAIL_PUSH_INK.neckHalf);
    // Turned with its direction.
    const down = fishtailPushOutline({ x: 0, y: 0 }, { x: 0, y: 50 }, size)!;
    close(down[0]!, { x: 0, y: 50 });
    expect(Math.min(...down.map((p) => p.y))).toBeCloseTo(50 - DIAGRAM_FISHTAIL_PUSH_INK.length, 9);
    expect(fishtailPushOutline({ x: 1, y: 1 }, { x: 1, y: 1 }, size)).toBeNull();
  });

  it('draws a straight push as it always was and a fishtail at its own size, beside an arrowhead the view enlarges', () => {
    const { length, standoff } = DIAGRAM_FISHTAIL_PUSH_INK;
    const print = createOverlayProjector(IDENTITY_VIEW, 2);
    const straight = pushArrowDrawn([0, 0], [300, 0], print)!;
    expect(straight).toEqual(pushArrowShape({ x: 0, y: 0 }, { x: 300, y: 0 }, 2, undefined));
    expect(Math.min(...straight.map((p) => p.x))).toBeCloseTo(0, 9);
    close(straight[0]!, { x: 300, y: 0 });
    const fishtail = pushArrowDrawn([0, 0], [300, 0], print, 'fishtail')!;
    close(fishtail[0]!, { x: 300 - 2 * standoff, y: 0 });
    expect(Math.min(...fishtail.map((p) => p.x))).toBeCloseTo(300 - 2 * (length + standoff), 9);
    // A view whose arrowheads are half as large again draws its fishtail so too, and its gap.
    const larger = createOverlayProjector(IDENTITY_VIEW, 2, DIAGRAM_LINE_INK, {
      ...DIAGRAM_MARKS,
      arrowheadLength: DIAGRAM_MARKS.arrowheadLength * 1.5,
    });
    const enlarged = pushArrowDrawn([0, 0], [300, 0], larger, 'fishtail')!;
    close(enlarged[0]!, { x: 300 - 3 * standoff, y: 0 });
    expect(Math.min(...enlarged.map((p) => p.x))).toBeCloseTo(300 - 3 * (length + standoff), 9);
    expect(pushArrowDrawn([0, 0], [300, 0], larger)).toEqual(straight);
  });

  it('stops a fishtail’s tip short of the point it pushes, pointing the way its ends run however near its tail is', () => {
    const { standoff } = DIAGRAM_FISHTAIL_PUSH_INK;
    const tip = (from: SvgPoint, to: SvgPoint) => pushArrowShape(from, to, 1, 'fishtail')![0]!;
    close(tip({ x: 0, y: 0 }, { x: 0, y: 50 }), { x: 0, y: 50 - standoff });
    // A tail nearer the point than the gap still points it the same way, not back at itself.
    close(tip({ x: 0, y: 50 - standoff / 2 }, { x: 0, y: 50 }), { x: 0, y: 50 - standoff });
    const outline = pushArrowShape({ x: 0, y: 49 }, { x: 0, y: 50 }, 1, 'fishtail')!;
    expect(Math.max(...outline.map((p) => p.y))).toBeCloseTo(50 - standoff, 9);
    expect(pushArrowShape({ x: 3, y: 3 }, { x: 3, y: 3 }, 1, 'fishtail')).toBeNull();
  });

  it('draws the rotate glyph as two arrows going the way the model turns', () => {
    const centre = { x: 50, y: 50 };
    for (const direction of ['cw', 'ccw'] as const) {
      const { heads } = rotateGlyph(centre, 12, 6, direction);
      for (const head of heads) {
        // Each head points along the circle, the right way round: clockwise on the page is
        // (radius × direction) pointing into the page with y down.
        const r = { x: head.notch.x - centre.x, y: head.notch.y - centre.y };
        const d = { x: head.tip.x - head.notch.x, y: head.tip.y - head.notch.y };
        const turn = Math.sign(r.x * d.y - r.y * d.x);
        expect(turn).toBe(direction === 'cw' ? 1 : -1);
        expect(Math.hypot(r.x, r.y)).toBeCloseTo(12, 6);
      }
    }
  });

  it('prints a preset as its fraction, and an angle of a diagram’s own as its degrees (`turnRotationGlyphText`)', () => {
    expect(turnRotationGlyphText({ amount: 'eighth', direction: 'cw' })).toBe('1/8');
    expect(turnRotationGlyphText({ amount: 'quarter', direction: 'cw' })).toBe('1/4');
    expect(turnRotationGlyphText({ amount: 'half', direction: 'cw' })).toBe('1/2');
    expect(turnRotationGlyphText({ amount: 'degrees', degrees: 135, direction: 'cw' })).toBe(
      '135°'
    );
    expect(turnRotationGlyphText({ amount: 'degrees', degrees: 22.5, direction: 'cw' })).toBe(
      '22.5°'
    );
    // An angle that is a preset's is still an angle, and no ".0" trails a whole one.
    expect(turnRotationGlyphText({ amount: 'degrees', degrees: 90, direction: 'cw' })).toBe('90°');
    expect(turnRotationGlyphText({ amount: 'degrees', degrees: 45.0, direction: 'cw' })).toBe(
      '45°'
    );
    expect(turnRotationGlyphText({ amount: 'degrees', degrees: 0.1 + 0.2, direction: 'cw' })).toBe(
      '0.3°'
    );
  });

  it('sets an angle as wide as "135°" at the fraction’s size, and a wider one smaller to fit', () => {
    for (const label of ['1/8', '45°', '90°', '135°', '359°'])
      expect(rotateLabelScale(label), label).toBe(1);
    const wide = ['22.5°', '157.5°', '359.9°'].map(rotateLabelScale);
    for (const scale of wide) expect(scale).toBeLessThan(1);
    // The wider, the smaller: each set to the same width.
    expect(wide[0]).toBeGreaterThan(wide[1]!);
    expect(wide[1]).toBeCloseTo(wide[2]!, 9);
  });
});

describe('a right-angle mark (Revision 2)', () => {
  const close = (a: SvgPoint, b: SvgPoint, digits = 9) => {
    expect(a.x).toBeCloseTo(b.x, digits);
    expect(a.y).toBeCloseTo(b.y, digits);
  };
  const length = (a: SvgPoint, b: SvgPoint) => Math.hypot(b.x - a.x, b.y - a.y);
  const size = { inset: 4, side: 7, leg: 11 };

  it('is an ∟ set into the angle off its vertex, with a closed square in its corner', () => {
    // Opening down and to the right from (10, 20), y down: the lines it marks run along x and y from there.
    const { legs, square } = rightAngleShape(
      { x: 10, y: 20 },
      { x: Math.SQRT1_2, y: Math.SQRT1_2 },
      size
    );
    const [endA, inner, endB] = legs;
    // Its inner corner 4 in from each line: inset·√2 along the diagonal.
    close(inner, { x: 14, y: 24 });
    expect(length({ x: 10, y: 20 }, inner)).toBeCloseTo(4 * Math.SQRT2, 9);
    // Each leg parallel to a line, `leg` long, ending 15 out along it: past the square.
    close(endA, { x: 25, y: 24 });
    close(endB, { x: 14, y: 35 });
    // The square in the ∟'s corner, its far corner (inset + side)·√2 out along the diagonal.
    const [onA, far, onB] = square;
    close(onA, { x: 21, y: 24 });
    close(far, { x: 21, y: 31 });
    close(onB, { x: 14, y: 31 });
    expect(length({ x: 10, y: 20 }, far)).toBeCloseTo(11 * Math.SQRT2, 9);
  });

  it('keeps its shape turned any way: legs square and `leg` long, the square’s far sides ending on them', () => {
    const vertex = { x: 0, y: 0 };
    const diagonal = { x: Math.cos(0.3), y: Math.sin(0.3) };
    const { legs, square } = rightAngleShape(vertex, diagonal, size);
    const [endA, inner, endB] = legs;
    const [onA, far, onB] = square;
    const along = (from: SvgPoint, to: SvgPoint) => ({
      x: (to.x - from.x) / length(from, to),
      y: (to.y - from.y) / length(from, to),
    });
    const a = along(inner, endA);
    const b = along(inner, endB);
    expect(length(inner, endA)).toBeCloseTo(11, 9);
    expect(length(inner, endB)).toBeCloseTo(11, 9);
    expect(a.x * b.x + a.y * b.y).toBeCloseTo(0, 9);
    // Each leg 45° off the diagonal, the first anticlockwise of it on the page (y down), the second clockwise.
    expect(Math.atan2(a.y, a.x)).toBeCloseTo(0.3 - Math.PI / 4, 9);
    expect(Math.atan2(b.y, b.x)).toBeCloseTo(0.3 + Math.PI / 4, 9);
    close(inner, { x: 4 * Math.SQRT2 * diagonal.x, y: 4 * Math.SQRT2 * diagonal.y });
    close(far, { x: 11 * Math.SQRT2 * diagonal.x, y: 11 * Math.SQRT2 * diagonal.y });
    // The square's far sides end on the legs, `side` from the inner corner, and meet square at the far corner.
    close(onA, { x: inner.x + 7 * a.x, y: inner.y + 7 * a.y });
    close(onB, { x: inner.x + 7 * b.x, y: inner.y + 7 * b.y });
    expect((onA.x - far.x) * (onB.x - far.x) + (onA.y - far.y) * (onB.y - far.y)).toBeCloseTo(0, 9);
    expect(length(onA, far)).toBeCloseTo(7, 9);
    expect(length(onB, far)).toBeCloseTo(7, 9);
  });

  it('is drawn at its ink’s size, the way its diagonal goes through the projector, mirrored on the back', () => {
    const overlay = createOverlayProjector({ origin: [0, 0], ex: [100, 0], ey: [0, -100] }, 2);
    // Sheet units are y up: toward (1, 1) from (0.5, 0.5) is up and to the right on the page.
    const drawn = rightAngleDrawn([0.5, 0.5], [0.6, 0.6], overlay)!;
    const ink = 2;
    // Half the size 16a built (Zach, 2026-10-06): 2 in, a 3.5 square, legs ending 7.5 out.
    expect(DIAGRAM_RIGHT_ANGLE_INK).toEqual({ inset: 2, side: 3.5, leg: 5.5 });
    close(drawn.legs[0], { x: 50 + 2 * ink, y: -50 - 7.5 * ink });
    close(drawn.legs[1], { x: 50 + 2 * ink, y: -50 - 2 * ink });
    close(drawn.legs[2], { x: 50 + 7.5 * ink, y: -50 - 2 * ink });
    close(drawn.square[1], { x: 50 + 5.5 * ink, y: -50 - 5.5 * ink });
    // The back of a card: it opens the other way across, as the paper does.
    const back = createDiagramProjector(UNIT, 100, true);
    const front = createDiagramProjector(UNIT, 100, false);
    const onBack = rightAngleDrawn([0.2, 0.2], [0.3, 0.3], back)!;
    const onFront = rightAngleDrawn([0.2, 0.2], [0.3, 0.3], front)!;
    for (const part of ['legs', 'square'] as const) {
      onBack[part].forEach((point, index) => {
        const mirror = onFront[part][2 - index]!;
        // Symmetric about its diagonal: its first leg on the back is its second on the front, mirrored.
        expect(point.x - back([0.2, 0.2]).x).toBeCloseTo(-(mirror.x - front([0.2, 0.2]).x), 9);
        expect(point.y).toBeCloseTo(mirror.y, 9);
      });
    }
    // Only its direction is read: a point twice as far draws the same mark.
    expect(rightAngleDrawn([0.5, 0.5], [0.7, 0.7], overlay)).toEqual(
      rightAngleDrawn([0.5, 0.5], [0.6, 0.6], overlay)
    );
    // Opening no way, it draws nothing.
    expect(rightAngleDrawn([0.5, 0.5], [0.5, 0.5], overlay)).toBeNull();
  });

  it('is one path of two subpaths: its ∟, then its square’s far sides', () => {
    const shape = rightAngleShape({ x: 10, y: 20 }, { x: Math.SQRT1_2, y: Math.SQRT1_2 }, size);
    expect(rightAnglePathData(shape)).toBe('M 25 24 L 14 24 L 14 35 M 21 24 L 21 31 L 14 31');
  });

  it('reaches half its pen past its four square ends, and √2 of that past its two mitred corners', () => {
    const reach = rightAngleReach(2);
    expect(reach.legs[0]).toBe(1);
    expect(reach.legs[1]).toBeCloseTo(Math.SQRT2, 12);
    expect(reach.legs[2]).toBe(1);
    expect(reach.square[0]).toBe(1);
    expect(reach.square[1]).toBeCloseTo(Math.SQRT2, 12);
    expect(reach.square[2]).toBe(1);
  });

  it('is drawn in the aux lines’ pen, whatever the arrow’s, not a ring’s (Zach, 2026-10-06)', () => {
    const pens = {
      ...DIAGRAM_LINE_INK,
      aux: { ...DIAGRAM_LINE_INK.aux, width: 0.3 },
      arrow: { ...DIAGRAM_LINE_INK.arrow, width: 2 },
    };
    const project = createOverlayProjector(
      { origin: [0, 0], ex: [100, 0], ey: [0, -100] },
      2,
      pens
    );
    expect(auxMarkPen(project)).toBeCloseTo(0.6, 12);
    expect(markRingWidth(project)).toBeCloseTo(3, 12);
  });
});

describe('a star (Revision 3)', () => {
  const overlay = createOverlayProjector({ origin: [0, 0], ex: [100, 0], ey: [0, -100] }, 2);
  const at = [0.5, 0.5] as const;
  const centre = { x: 50, y: -50 };
  const distance = (p: SvgPoint) => Math.hypot(p.x - centre.x, p.y - centre.y);
  // Clockwise on the y-down page from straight up, in degrees.
  const bearing = (p: SvgPoint) =>
    ((((Math.atan2(p.x - centre.x, -(p.y - centre.y)) * 180) / Math.PI) % 360) + 360) % 360;

  it('is ten corners, a tip then an inner corner, one tip straight up at angle 0, 3 mm across at its ink', () => {
    const { points } = starDrawn(at, 0, 1, overlay);
    expect(points).toHaveLength(10);
    points.forEach((point, index) => {
      expect(distance(point)).toBeCloseTo(index % 2 === 0 ? 4.5 * 2 : 4.5 * 2 * 0.382, 9);
      expect(bearing(point)).toBeCloseTo((index * 36) % 360, 6);
    });
    // Its first tip straight above its centre.
    expect(points[0]!.x).toBeCloseTo(50, 9);
    expect(points[0]!.y).toBeCloseTo(-50 - 9, 9);
    expect(DIAGRAM_STAR_INK).toEqual({ radius: 4.5, inner: 0.382 });
    // 9 ink across at an annotation's 0.331 mm.
    expect(2 * DIAGRAM_STAR_INK.radius * 0.331).toBeCloseTo(2.98, 2);
  });

  it('is turned clockwise by its angle and sized by its scale', () => {
    const { points } = starDrawn(at, 30, 2, overlay);
    expect(distance(points[0]!)).toBeCloseTo(4.5 * 2 * 2, 9);
    expect(bearing(points[0]!)).toBeCloseTo(30, 6);
    expect(bearing(points[2]!)).toBeCloseTo(102, 6);
  });

  it('is never turned or mirrored by its projector: a turned or mirrored picture moves it, upright', () => {
    const turned = (degrees: number, mirrored: boolean) => {
      const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      return createOverlayProjector(
        {
          origin: [40, 70],
          ex: [100 * c, 100 * s],
          ey: mirrored ? [100 * s, -100 * c] : [-100 * s, 100 * c],
        },
        2
      );
    };
    for (const project of [turned(90, false), turned(33, false), turned(-120, true)]) {
      const { points } = starDrawn(at, 0, 1, project);
      const middle = project(at);
      // Its first tip still straight up the page above wherever it now is.
      expect(points[0]!.x).toBeCloseTo(middle.x, 9);
      expect(points[0]!.y).toBeCloseTo(middle.y - 9, 9);
    }
  });

  it('is outlined in a ring’s pen, mitred at its tips under SVG’s own limit', () => {
    const { pen } = starDrawn(at, 0, 1, overlay);
    expect(pen).toBeCloseTo(markRingWidth(overlay), 12);
    // A regular star's tip is 36°: its mitre is 1 / sin 18° of the pen, 3.24, inside the limit, so never bevelled.
    expect(1 / Math.sin(Math.PI / 10)).toBeLessThan(STAR_MITER_LIMIT);
  });
});

describe('an eye (Revision 3)', () => {
  const overlay = createOverlayProjector({ origin: [0, 0], ex: [100, 0], ey: [0, -100] }, 2);
  const at = [0.5, 0.5] as const;
  const unit = (p: SvgPoint) => {
    const length = Math.hypot(p.x, p.y);
    return { x: p.x / length, y: p.y / length };
  };
  // The way its open side faces on the page: from the corner where its lids meet to its cornea's apex.
  const facing = (eye: ReturnType<typeof eyeDrawn>) =>
    unit({ x: eye.cornea.apex.x - eye.lids[1].x, y: eye.cornea.apex.y - eye.lids[1].y });
  // Clockwise on the y-down page from looking right, in degrees.
  const bearing = (p: SvgPoint) => ((((Math.atan2(p.y, p.x) * 180) / Math.PI) % 360) + 360) % 360;

  it('opens the way it looks, clockwise from right on the page, at 0°, 90° and 217°', () => {
    for (const angle of [0, 90, 217]) {
      const eye = eyeDrawn(at, angle, 1, overlay);
      expect(bearing(facing(eye)), `${angle}`).toBeCloseTo(angle, 6);
      // Its lids run forward from the back corner, either side of the way it looks, their fronts ahead of the cornea.
      const [front, back, other] = eye.lids;
      const ahead = (p: SvgPoint) =>
        (p.x - back.x) * facing(eye).x + (p.y - back.y) * facing(eye).y;
      expect(ahead(front)).toBeCloseTo(DIAGRAM_EYE_INK.length * 2, 6);
      expect(ahead(other)).toBeCloseTo(DIAGRAM_EYE_INK.length * 2, 6);
      expect(ahead(eye.cornea.apex)).toBeLessThan(ahead(front));
      // The iris bulges back into the eye from the cornea.
      expect(ahead(eye.iris.via)).toBeLessThan(ahead(eye.iris.from));
    }
  });

  it('is centred on its point, 15 ink long and 9.6 ink across at its ink, about 5 mm long at an annotation’s', () => {
    const eye = eyeDrawn(at, 0, 1, overlay);
    const [front, back, other] = eye.lids;
    // Its middle on its point, (50, −50).
    expect((back.x + (front.x + other.x) / 2) / 2).toBeCloseTo(50, 9);
    expect((front.y + other.y) / 2).toBeCloseTo(-50, 9);
    expect(back).toEqual({ x: 50 - 7.5 * 2, y: -50 });
    expect(Math.abs(front.y - other.y)).toBeCloseTo(2 * 4.8 * 2, 9);
    expect(DIAGRAM_EYE_INK.length * 0.331).toBeCloseTo(4.97, 2);
    // The lids meet at about 35°, mitred under SVG's own limit, never bevelled.
    const half = Math.atan(DIAGRAM_EYE_INK.spread / DIAGRAM_EYE_INK.length);
    expect((2 * half * 180) / Math.PI).toBeCloseTo(35.5, 1);
    expect(1 / Math.sin(half)).toBeLessThan(EYE_MITER_LIMIT);
  });

  it('puts its cornea’s ends on its lids, bulging forward, and its iris’s on the cornea, a half circle', () => {
    const eye = eyeDrawn(at, 30, 1.5, overlay);
    const [front, back] = eye.lids;
    const cross = (a: SvgPoint, b: SvgPoint, c: SvgPoint) =>
      (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    // On the lid from the back corner to its front: no area between them.
    expect(
      cross(back, front, eye.cornea.from) / Math.hypot(front.x - back.x, front.y - back.y)
    ).toBeCloseTo(0, 9);
    const iris = eye.iris;
    const middle = { x: (iris.from.x + iris.to.x) / 2, y: (iris.from.y + iris.to.y) / 2 };
    expect(Math.hypot(iris.from.x - iris.to.x, iris.from.y - iris.to.y)).toBeCloseTo(
      2 * iris.radius,
      9
    );
    expect(Math.hypot(iris.via.x - middle.x, iris.via.y - middle.y)).toBeCloseTo(iris.radius, 9);
    expect(iris.radius).toBeCloseTo(DIAGRAM_EYE_INK.iris * 2 * 1.5, 9);
  });

  it('is sized by its scale, and stroked in a ring’s pen, as an outlined star is (R3-26 A, amended for the eye)', () => {
    const big = eyeDrawn(at, 0, 2, overlay);
    expect(big.lids[1]).toEqual({ x: 50 - 7.5 * 2 * 2, y: -50 });
    expect(big.pen).toBeCloseTo(markRingWidth(overlay), 12);
    expect(eyeDrawn(at, 0, 1, overlay).pen).toBe(big.pen);
  });

  it('looks the way the paper does: a turned or mirrored projector turns it with the paper', () => {
    const projector = (degrees: number, mirrored: boolean) => {
      const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      return createOverlayProjector(
        {
          origin: [40, 70],
          ex: [100 * c, 100 * s],
          ey: mirrored ? [100 * s, -100 * c] : [-100 * s, 100 * c],
        },
        2
      );
    };
    // Looking along the sheet's +x: on the page, wherever the projector puts +x.
    for (const [degrees, mirrored] of [
      [90, false],
      [33, false],
      [-120, true],
    ] as const) {
      const project = projector(degrees, mirrored);
      expect(bearing(facing(eyeDrawn(at, 0, 1, project))), `${degrees} ${mirrored}`).toBeCloseTo(
        bearing(project.ex),
        6
      );
    }
    // A mirror across the page's vertical: looking right becomes looking left; looking 30° below right, 30° below left.
    const mirror = createOverlayProjector({ origin: [0, 0], ex: [-100, 0], ey: [0, -100] }, 2);
    expect(bearing(facing(eyeDrawn(at, 0, 1, mirror)))).toBeCloseTo(180, 6);
    expect(bearing(facing(eyeDrawn(at, 30, 1, mirror)))).toBeCloseTo(150, 6);
  });

  it('is one path: its lids as one run, its cornea’s arc and its iris’s two quarters', () => {
    const d = eyePathData(eyeDrawn(at, 0, 1, overlay));
    expect(d.match(/M /g)).toHaveLength(3);
    expect(d.match(/ L /g)).toHaveLength(2);
    expect(d.match(/ A /g)).toHaveLength(3);
    // Never the large arc: each is under a half turn.
    for (const [, flags] of d.matchAll(/A [\d.-]+ [\d.-]+ (0 0 [01])/g))
      expect(flags).toMatch(/^0 0 [01]$/);
  });
});

describe('an angle mark (15b)', () => {
  const size = { radius: 10, tick: 1, spacing: 2 };

  it('sweeps the angle between its arms, under a half turn, whichever arm comes first', () => {
    // Arms along +x and +y (y down: a quarter turn clockwise on the page).
    const shape = angleMarkShape({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 3 }, 1, size)!;
    expect(shape.start).toBeCloseTo(0, 12);
    expect(shape.sweep).toBeCloseTo(Math.PI / 2, 12);
    // The other way round sweeps back: the same arc.
    const back = angleMarkShape({ x: 0, y: 0 }, { x: 0, y: 3 }, { x: 5, y: 0 }, 1, size)!;
    expect(back.sweep).toBeCloseTo(-Math.PI / 2, 12);
    // An obtuse angle across the ±π seam is still the angle the arms make, never its reflex.
    const obtuse = angleMarkShape({ x: 0, y: 0 }, { x: -1, y: 0.2 }, { x: -1, y: -0.2 }, 1, size)!;
    expect(Math.abs(obtuse.sweep)).toBeCloseTo(2 * Math.atan(0.2), 12);
  });

  it('puts each half’s ticks across its middle, spaced along the arc, each its length either side', () => {
    const shape = angleMarkShape({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 3 }, 1, size)!;
    expect(shape.ticks).toHaveLength(2);
    const [inner, outer] = shape.ticks[0]!;
    // A quarter of the way: 22.5°, from 9 to 11.
    expect(Math.atan2(inner.y, inner.x)).toBeCloseTo(Math.PI / 8, 12);
    expect(Math.hypot(inner.x, inner.y)).toBeCloseTo(9, 12);
    expect(Math.hypot(outer.x, outer.y)).toBeCloseTo(11, 12);
    expect(Math.atan2(shape.ticks[1]![0].y, shape.ticks[1]![0].x)).toBeCloseTo(
      (3 * Math.PI) / 8,
      12
    );
    // Two ticks a half: 2 apart along the arc, either side of its middle.
    const two = angleMarkShape({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 3 }, 2, size)!;
    expect(two.ticks).toHaveLength(4);
    const [a, b] = [two.ticks[0]![0], two.ticks[1]![0]];
    // Measured along the arc: 2 at a radius of 10 is a fifth of a radian.
    expect(Math.atan2(b.y, b.x) - Math.atan2(a.y, a.x)).toBeCloseTo(2 / 10, 12);
  });

  it('is nothing when an arm has no direction, or the arms lie along one line', () => {
    expect(angleMarkShape({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 3 }, 1, size)).toBeNull();
    expect(angleMarkShape({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 2, y: 0 }, 1, size)).toBeNull();
    expect(angleMarkShape({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: -2, y: 0 }, 1, size)).toBeNull();
  });

  it('is drawn at its ink’s size — about 5 mm at an annotation’s ink — mirrored with the paper', () => {
    expect(DIAGRAM_ANGLE_MARK_INK.radius * 0.331).toBeCloseTo(5, 0);
    const overlay = createOverlayProjector({ origin: [0, 0], ex: [100, 0], ey: [0, -100] }, 2);
    const shape = angleMarkDrawn(
      [0.5, 0.5],
      [
        [0.9, 0.5],
        [0.5, 0.9],
      ],
      1,
      overlay
    )!;
    expect(shape.radius).toBe(DIAGRAM_ANGLE_MARK_INK.radius * 2);
    // Sheet y up: the second arm is up the page, so the arc sweeps anticlockwise there.
    expect(shape.sweep).toBeCloseTo(-Math.PI / 2, 12);
    const back = createDiagramProjector(UNIT, 100, true);
    const front = createDiagramProjector(UNIT, 100, false);
    const arms = [
      [0.4, 0.2],
      [0.2, 0.4],
    ] as const;
    expect(angleMarkDrawn([0.2, 0.2], arms, 1, back)!.sweep).toBeCloseTo(
      -angleMarkDrawn([0.2, 0.2], arms, 1, front)!.sweep,
      12
    );
  });

  it('writes its arc and ticks as one path, and gives its arc as points a degree apart at most', () => {
    const shape = angleMarkShape({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 3 }, 1, size)!;
    const d = angleMarkPathData(shape);
    // The arc from the first arm to the second, then a tick a half.
    expect(d.startsWith('M 10 0 A 10 10 0 0 1 0 10 M ')).toBe(true);
    expect(d.match(/M /g)).toHaveLength(3);
    const points = angleMarkArcPoints(shape);
    expect(points).toHaveLength(91);
    expect(points[45]!.x).toBeCloseTo(10 * Math.SQRT1_2, 12);
  });
});

describe('arcExtremes', () => {
  it('is an arc’s bounds exactly, under a projector that turns and mirrors it', () => {
    const turned = (degrees: number, mirrored: boolean) => {
      const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      return createOverlayProjector(
        { origin: [40, 70], ex: [3 * c, 3 * s], ey: mirrored ? [3 * s, -3 * c] : [-3 * s, 3 * c] },
        1
      );
    };
    const arcs: DiagramArc[] = [
      { center: [10, 5], radius: 4, from: 0.3, to: 2.9, ccw: true },
      { center: [10, 5], radius: 4, from: 0.3, to: 2.9, ccw: false },
      { center: [-2, 1], radius: 7, from: -1.2, to: -1.1, ccw: true },
    ];
    for (const project of [turned(0, false), turned(33, false), turned(-120, true)]) {
      for (const arc of arcs) {
        const box = (points: SvgPoint[]) => ({
          left: Math.min(...points.map(({ x }) => x)),
          right: Math.max(...points.map(({ x }) => x)),
          top: Math.min(...points.map(({ y }) => y)),
          bottom: Math.max(...points.map(({ y }) => y)),
        });
        const extent = arcExtent(arc);
        const sampled = Array.from({ length: 20001 }, (_, i) => {
          const angle = arc.from + (arc.ccw ? 1 : -1) * extent * (i / 20000);
          return project([
            arc.center[0] + arc.radius * Math.cos(angle),
            arc.center[1] + arc.radius * Math.sin(angle),
          ]);
        });
        const [exact, fine] = [box(arcExtremes(arc, project)), box(sampled)];
        for (const side of ['left', 'right', 'top', 'bottom'] as const)
          expect(exact[side]).toBeCloseTo(fine[side], 4);
      }
    }
  });
});

describe('strokedOutlinePoints', () => {
  const box = (points: SvgPoint[]) => ({
    left: Math.min(...points.map(({ x }) => x)),
    right: Math.max(...points.map(({ x }) => x)),
    top: Math.min(...points.map(({ y }) => y)),
    bottom: Math.max(...points.map(({ y }) => y)),
  });

  it('bounds a mitred outline by its mitres’ tips, and a corner past the limit by its edges’ ends', () => {
    // A right angle mitres √2 half pens out along its bisector: a square's corners, a pen past each side.
    const square = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(box(strokedOutlinePoints(square, 2))).toEqual({
      left: -1,
      right: 11,
      top: -1,
      bottom: 11,
    });
    // A 20° spike mitres 5.76 half pens out: bevelled at SVG's 4, mitred under a limit of 6.
    const spike = [
      { x: 0, y: 0 },
      { x: 100, y: Math.tan((10 * Math.PI) / 180) * 100 },
      { x: 100, y: -Math.tan((10 * Math.PI) / 180) * 100 },
    ];
    expect(box(strokedOutlinePoints(spike, 2)).left).toBeCloseTo(
      -Math.sin((10 * Math.PI) / 180),
      12
    );
    expect(box(strokedOutlinePoints(spike, 2, 6)).left).toBeCloseTo(
      -1 / Math.sin((10 * Math.PI) / 180),
      9
    );
  });

  it('bounds an outline smaller than its pen by its edges’ inner sides too, which reach past its far side', () => {
    // A thin sliver, a pen of 20: its long edge's inner side is 10 past it, beyond the bevelled far corner's ends.
    const sliver = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 2, y: 0.5 },
    ];
    const points = strokedOutlinePoints(sliver, 20);
    expect(box(points).top).toBeCloseTo(-10, 12);
    expect(box(points).bottom).toBeGreaterThanOrEqual(10);
    // Repeated points draw no edge of their own.
    expect(box(strokedOutlinePoints([...sliver, sliver[2]!, sliver[0]!], 20))).toEqual(box(points));
  });
});

describe('a pleat arrow (15c)', () => {
  const size = { step: 4, back: 2, gap: 6, head: 5 };
  const tail = { x: 0, y: 0 };
  const tip = { x: 100, y: 0 };
  /** Its runs: every other segment, the first, the last and the gaps between its Zs. */
  const runs = (bolt: readonly SvgPoint[]) =>
    bolt
      .slice(1)
      .flatMap((point, index) => (index % 2 === 0 ? [[bolt[index]!, point] as const] : []));
  const direction = ([a, b]: readonly [SvgPoint, SvgPoint]) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  };

  it('starts on its tail and ends on its tip, its runs parallel and stepped apart by a Z each', () => {
    for (const kinks of [1, 2, 3, 5]) {
      const bolt = pleatBolt(tail, tip, kinks, false, size)!;
      // Its tail, its first run's end, a Z each, a gap between each, its tip.
      expect(bolt).toHaveLength(2 * kinks + 2);
      expect(bolt[0]).toEqual(tail);
      expect(bolt.at(-1)).toEqual(tip);
      const way = runs(bolt).map(direction);
      expect(way).toHaveLength(kinks + 1);
      for (const each of way) {
        expect(each.x).toBeCloseTo(way[0]!.x, 12);
        expect(each.y).toBeCloseTo(way[0]!.y, 12);
      }
      // Each Z steps `step` across the runs, and `back` back along them.
      const d = way[0]!;
      for (let z = 0; z < kinks; z += 1) {
        const [a, b] = [bolt[1 + 2 * z]!, bolt[2 + 2 * z]!];
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        expect(dx * -d.y + dy * d.x).toBeCloseTo(size.step, 12);
        expect(dx * d.x + dy * d.y).toBeCloseTo(-size.back, 12);
      }
      // The first run and the last alike: the Zs in the middle.
      const [first, last] = [runs(bolt)[0]!, runs(bolt).at(-1)!];
      expect(Math.hypot(first[1].x - first[0].x, first[1].y - first[0].y)).toBeCloseTo(
        Math.hypot(last[1].x - last[0].x, last[1].y - last[0].y),
        12
      );
    }
  });

  it('steps its Zs to the right of the way it points on a y-down page, mirrored to the left, its runs leaning the other way', () => {
    // Pointing along +x, y down: the right is +y.
    const right = pleatBolt(tail, tip, 1, false, size)!;
    expect(right[2]!.y - right[1]!.y).toBeGreaterThan(0);
    expect(right[1]!.y).toBeLessThan(0);
    const left = pleatBolt(tail, tip, 1, true, size)!;
    expect(left[2]!.y - left[1]!.y).toBeLessThan(0);
    expect(left[1]!.y).toBeGreaterThan(0);
    // A mirror image of each other across the line from tail to tip.
    left.forEach((point, index) => {
      expect(point.x).toBeCloseTo(right[index]!.x, 12);
      expect(point.y).toBeCloseTo(-right[index]!.y, 12);
    });
  });

  it('draws its Zs smaller on an arrow too short for them, as a short push does, and nothing for one of no length', () => {
    // At its full size: two heads' room either side, and the Zs.
    const full = 4 * size.head + 2 * (size.step + size.back) + size.gap;
    const fits = pleatBolt(tail, { x: full, y: 0 }, 2, false, size)!;
    const short = pleatBolt(tail, { x: full / 2, y: 0 }, 2, false, size)!;
    const across = (bolt: readonly SvgPoint[]) => {
      const d = direction([bolt[0]!, bolt[1]!]);
      return (bolt[2]!.x - bolt[1]!.x) * -d.y + (bolt[2]!.y - bolt[1]!.y) * d.x;
    };
    expect(across(fits)).toBeCloseTo(size.step, 12);
    expect(across(short)).toBeCloseTo(size.step / 2, 12);
    expect(pleatBolt(tail, tail, 1, false, size)).toBeNull();
  });

  it('puts the valley arrow’s head on its last run, its tip on the bolt’s and the shaft stopped at its notch', () => {
    const shape = pleatArrowShape(tail, tip, 1, false, size, 8)!;
    expect(shape.head.tip.x).toBeCloseTo(tip.x, 12);
    expect(shape.head.tip.y).toBeCloseTo(tip.y, 12);
    const end = shape.shaft!.at(-1)!;
    expect(end).toEqual(shape.head.notch);
    // Along the last run: the bolt's way there.
    const way = direction([shape.bolt.at(-2)!, shape.bolt.at(-1)!]);
    const axis = direction([shape.head.notch, shape.head.tip]);
    expect(axis.x).toBeCloseTo(way.x, 12);
    expect(axis.y).toBeCloseTo(way.y, 12);
    expect(Math.hypot(tip.x - end.x, tip.y - end.y)).toBeCloseTo(arrowheadReach(8), 12);
  });

  it('is drawn at its ink’s size, its head a fold arrow’s, its Zs on the paper’s side of it in a picture of the back too', () => {
    expect(DIAGRAM_PLEAT_INK.step * 0.331).toBeCloseTo(2.25, 2);
    const overlay = createOverlayProjector({ origin: [0, 0], ex: [400, 0], ey: [0, -400] }, 2);
    const drawn = pleatArrowDrawn([0.1, 0.5], [0.9, 0.5], 1, false, overlay)!;
    const across = drawn.bolt[2]!.y - drawn.bolt[1]!.y;
    // y down on the page, the arrow pointing along +x: its Zs step down, the ink's step.
    expect(across).toBeGreaterThan(0);
    const d = direction([drawn.bolt[0]!, drawn.bolt[1]!]);
    expect((drawn.bolt[2]!.x - drawn.bolt[1]!.x) * -d.y + across * d.x).toBeCloseTo(
      DIAGRAM_PLEAT_INK.step * 2,
      9
    );
    // A fold arrow's head at this ink: its full length, as the arrow is long enough for it.
    expect(
      Math.hypot(drawn.head.tip.x - drawn.head.notch.x, drawn.head.tip.y - drawn.head.notch.y)
    ).toBeCloseTo(arrowheadReach(DIAGRAM_ARROWHEAD_INK.length * 2), 9);
    // A picture of the paper's back mirrors it: the Zs step to the other side on the page.
    const back = createDiagramProjector(UNIT, 100, true);
    const front = createDiagramProjector(UNIT, 100, false);
    const side = (project: typeof back) => {
      const bolt = pleatArrowDrawn([0.2, 0.5], [0.8, 0.5], 1, false, project)!.bolt;
      const run = direction([bolt[0]!, bolt[1]!]);
      return Math.sign((bolt[2]!.x - bolt[1]!.x) * -run.y + (bolt[2]!.y - bolt[1]!.y) * run.x);
    };
    expect(side(back)).toBe(-side(front));
  });

  it('stands its Zs’ mitres out past half its pen, as SVG mitres them, and no further than its limit', () => {
    // A right angle: its mitre √2 halves of the pen out along its bisector.
    const corner = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    const [tip] = polylineMitres(corner, 2);
    expect(tip!.x).toBeCloseTo(11, 12);
    expect(tip!.y).toBeCloseTo(-1, 12);
    // Its ends are caps, not joins; a corner sharper than the limit is bevelled.
    const spike = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 1 },
    ];
    expect(polylineMitres(spike, 2)).toEqual([]);
    expect(polylineMitres(spike, 2, 40)).toHaveLength(1);
  });
});

describe('a repeat arrow', () => {
  const size = repeatArrowSize(1);
  const tail = { x: 0, y: 0 };
  const tip = { x: 100, y: 0 };

  it('runs its stem from tail to tip, its open head’s sides 45° off it, and a stroke square across it near the tail for each repeat', () => {
    for (const repeats of [1, 2, 3, 10]) {
      const shape = repeatArrowShape(tail, tip, repeats, size)!;
      expect(shape.stem).toEqual([tail, tip]);
      // The head: a side's end, the tip, the other side's end — as deep as it is half wide.
      const [sideA, point, sideB] = shape.head;
      expect(point).toEqual(tip);
      expect(sideA.x).toBeCloseTo(100 - DIAGRAM_REPEAT_INK.head, 12);
      expect(sideA.y).toBeCloseTo(DIAGRAM_REPEAT_INK.head, 12);
      expect(sideB.x).toBeCloseTo(100 - DIAGRAM_REPEAT_INK.head, 12);
      expect(sideB.y).toBeCloseTo(-DIAGRAM_REPEAT_INK.head, 12);
      // A stroke for each repeat, the first near the tail, the rest a gap apart, each as wide as the head.
      expect(shape.strokes).toHaveLength(repeats);
      shape.strokes.forEach(([a, b], index) => {
        const along = DIAGRAM_REPEAT_INK.first + index * DIAGRAM_REPEAT_INK.gap;
        expect(a.x).toBeCloseTo(along, 12);
        expect(b.x).toBeCloseTo(along, 12);
        expect(a.y).toBeCloseTo(DIAGRAM_REPEAT_INK.tick, 12);
        expect(b.y).toBeCloseTo(-DIAGRAM_REPEAT_INK.tick, 12);
      });
    }
  });

  it('turns with the way it points: its strokes stay square across its stem', () => {
    const shape = repeatArrowShape(tail, { x: 30, y: 40 }, 2, size)!;
    const way = { x: 30 / 50, y: 40 / 50 };
    for (const [a, b] of shape.strokes) {
      expect((b.x - a.x) * way.x + (b.y - a.y) * way.y).toBeCloseTo(0, 12);
      // Centred on the stem.
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      expect(middle.x * way.y - middle.y * way.x).toBeCloseTo(0, 12);
    }
  });

  it('draws the whole glyph smaller on an arrow too short for it, as a short push arrow is, and nothing for one of no length', () => {
    // At its full size: the strokes, the room after them, and the head.
    const full =
      DIAGRAM_REPEAT_INK.first +
      2 * DIAGRAM_REPEAT_INK.gap +
      DIAGRAM_REPEAT_INK.clear +
      DIAGRAM_REPEAT_INK.head;
    const fits = repeatArrowShape(tail, { x: full, y: 0 }, 3, size)!;
    const short = repeatArrowShape(tail, { x: full / 2, y: 0 }, 3, size)!;
    expect(fits.strokes[0]![0].y).toBeCloseTo(DIAGRAM_REPEAT_INK.tick, 12);
    expect(short.strokes[0]![0].y).toBeCloseTo(DIAGRAM_REPEAT_INK.tick / 2, 12);
    expect(short.strokes[2]![0].x).toBeCloseTo(
      (DIAGRAM_REPEAT_INK.first + 2 * DIAGRAM_REPEAT_INK.gap) / 2,
      12
    );
    expect(short.head[0].x).toBeCloseTo(full / 2 - DIAGRAM_REPEAT_INK.head / 2, 12);
    // A longer arrow keeps the full glyph, its strokes where they were from the tail.
    expect(repeatArrowShape(tail, tip, 3, size)!.strokes).toEqual(fits.strokes);
    expect(repeatArrowShape(tail, tail, 1, size)).toBeNull();
  });

  it('draws a whole number of strokes, one at least', () => {
    expect(repeatArrowShape(tail, tip, 0, size)!.strokes).toHaveLength(1);
    expect(repeatArrowShape(tail, tip, 2.4, size)!.strokes).toHaveLength(2);
  });

  it('is drawn at its ink’s size, as an arrowhead is: larger in a view that draws its arrowheads larger', () => {
    // At an annotation's ink (0.331 mm) its head is 3.3 mm wide.
    expect(2 * DIAGRAM_REPEAT_INK.head * 0.331).toBeCloseTo(3.31, 2);
    const view = { origin: [0, 0], ex: [400, 0], ey: [0, -400] } as const;
    const page = repeatArrowDrawn([0.1, 0.5], [0.9, 0.5], 1, createOverlayProjector(view, 2))!;
    expect(page.stem[0]).toEqual({ x: 40, y: -200 });
    expect(page.head[1]).toEqual({ x: 360, y: -200 });
    expect(page.strokes[0]![0].x).toBeCloseTo(40 + DIAGRAM_REPEAT_INK.first * 2, 9);
    expect(Math.abs(page.strokes[0]![0].y + 200)).toBeCloseTo(DIAGRAM_REPEAT_INK.tick * 2, 9);
    const screen = repeatArrowDrawn(
      [0.1, 0.5],
      [0.9, 0.5],
      1,
      createOverlayProjector(view, 2, DIAGRAM_LINE_INK, REFERENCES_VIEW_MARKS)
    )!;
    const scale = REFERENCES_VIEW_MARKS.arrowheadLength / DIAGRAM_MARKS.arrowheadLength;
    expect(Math.abs(screen.strokes[0]![0].y + 200)).toBeCloseTo(
      DIAGRAM_REPEAT_INK.tick * 2 * scale,
      9
    );
  });

  it('paints a run each for its stem, every stroke and its head', () => {
    const shape = repeatArrowShape(tail, tip, 3, size)!;
    const d = repeatArrowPathData(shape);
    expect(d.match(/M/g)).toHaveLength(1 + 3 + 1);
    // The head last, its tip its middle point.
    expect(numbers(d).slice(-6)).toEqual([95, 5, 100, 0, 95, -5]);
  });
});

describe('a stroke behind a flap, in pieces (15e)', () => {
  it('cuts a stretch where a hidden one starts and ends, each piece in front or behind', () => {
    expect(strokePieces(0, 1, undefined)).toEqual([{ start: 0, end: 1, hidden: false }]);
    expect(strokePieces(0, 1, [[0.2, 0.5]])).toEqual([
      { start: 0, end: 0.2, hidden: false },
      { start: 0.2, end: 0.5, hidden: true },
      { start: 0.5, end: 1, hidden: false },
    ]);
    // A stroke stopped short of its mark's end: the stretch past it is not drawn.
    expect(strokePieces(0, 0.4, [[0, 0.6]])).toEqual([{ start: 0, end: 0.4, hidden: true }]);
    expect(reversedStretches([[0, 0.3]])).toEqual([[0.7, 1]]);
  });

  it('cuts an arc shaft by shares of the arc its mark was compiled as, the drawn one a stretch of it', () => {
    const whole = { center: [0, 0] as const, radius: 1, from: 0, to: Math.PI / 2, ccw: true };
    // Stopped short of its head at 80% of the way.
    const drawn = { ...whole, to: 0.8 * (Math.PI / 2) };
    const pieces = arcPieces(drawn, whole, [[0, 0.5]]);
    expect(pieces.map(({ hidden }) => hidden)).toEqual([true, false]);
    expect(pieces[0]!.arc.from).toBeCloseTo(0, 12);
    expect(pieces[0]!.arc.to).toBeCloseTo(Math.PI / 4, 12);
    expect(pieces[1]!.arc.to).toBeCloseTo(drawn.to, 12);
    // Nothing hidden: the drawn arc itself, not one rebuilt from shares.
    expect(arcPieces(drawn, whole, undefined)).toEqual([{ arc: drawn, hidden: false }]);
  });

  it('cuts a run of lines at the shares of its mark’s length, through its corners', () => {
    const run = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    const pieces = polylinePieces(run, 20, [[0.25, 0.75]]);
    expect(pieces.map(({ hidden, length }) => [hidden, length])).toEqual([
      [false, 5],
      [true, 10],
      [false, 5],
    ]);
    // The hidden piece turns the corner.
    expect(pieces[1]!.points).toEqual([
      { x: 5, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
    ]);
  });

  it('draws a ring’s hidden arcs from its rightmost point, clockwise as the page shows it', () => {
    // Sheet y up, the page's y down, one unit a px.
    const project = createOverlayProjector({ origin: [0, 0], ex: [1, 0], ey: [0, -1] }, 1);
    const pieces = ringPieces([0, 0], 10, [[0, 0.25]], project);
    expect(pieces.map(({ hidden }) => hidden)).toEqual([true, false]);
    // From the right to the bottom of the page: a quarter, clockwise (sweep 1).
    expect(numbers(pieces[0]!.d)).toEqual([10, 0, 10, 10, 0, 0, 1, 0, 10]);
    expect(pieces[0]!.length).toBeCloseTo(5 * Math.PI, 12);
  });
});

describe('equal divisions (Revision 2)', () => {
  /** An annotation's ink in mm, as the canvas and a page print one. */
  const INK_MM = 0.3307;
  const mm = (value: number) => value / INK_MM;
  /** The sizes at one ink: the shape is then in ink. */
  const size = (offset: number) => ({
    offset,
    overshoot: DIAGRAM_DIVISIONS_INK.overshoot,
    tick: DIAGRAM_DIVISIONS_INK.tick,
    spacing: DIAGRAM_DIVISIONS_INK.spacing,
    tickFloor: DIAGRAM_DIVISIONS_INK.tickFloor,
    spacingFloor: 1.2,
    lean: (DIAGRAM_DIVISIONS_INK.leanDeg * Math.PI) / 180,
    number: DIAGRAM_DIVISIONS_INK.number,
    gap: DIAGRAM_DIVISIONS_INK.gap,
  });
  const look = { parts: 4, ticks: 1, mirrored: false, numbered: false, shortDividers: false };
  const from = { x: 0, y: 0 };
  const to = { x: 100, y: 0 };
  /** A segment as a sorted key, whichever end it is drawn from. */
  const key = ([a, b]: readonly [SvgPoint, SvgPoint]) =>
    [a, b]
      .map(({ x, y }) => `${x.toFixed(9)},${y.toFixed(9)}`)
      .sort()
      .join(' ');

  it('stands a divider square to the line it measures at each end and between parts, `parts + 1` of them', () => {
    const shape = divisionsShape(from, to, { ...look, parts: 5 }, size(mm(2.5)))!;
    expect(shape.dividers).toHaveLength(6);
    shape.dividers.forEach(([a, b], i) => {
      expect(a.x).toBeCloseTo((100 * i) / 5, 12);
      expect(b.x).toBeCloseTo((100 * i) / 5, 12);
    });
    // To the right of the way it runs, y down: below a line running right.
    expect(shape.side).toEqual({ x: -0, y: 1 });
    expect(shape.line[0].y).toBeCloseTo(mm(2.5), 12);
    expect(shape.line[1]).toMatchObject({ x: 100 });
    // `mirrored`, to the left.
    expect(
      divisionsShape(from, to, { ...look, mirrored: true }, size(mm(2.5)))!.line[0].y
    ).toBeCloseTo(-mm(2.5), 12);
    expect(divisionsShape(from, from, look, size(5))).toBeNull();
  });

  it('runs a divider from the line it measures to 1.65 mm past its line, straddling the line evenly where it is nearer than that (ED4)', () => {
    const ends = (offset: number) => {
      const [a, b] = divisionsShape(from, to, look, size(mm(offset)))!.dividers[1]!;
      return [a.y, b.y].map((y) => Number((y * INK_MM).toFixed(2)) + 0);
    };
    // 2.5 mm: in the margin, from the edge out past the line.
    expect(ends(2.5)).toEqual([0, 4.15]);
    // 1 mm: as far on the paper's side of its line as past it, 0.65 mm into the paper.
    expect(ends(1)).toEqual([-0.65, 2.65]);
    // None: the template's |\|\| symbol, the line on the edge, dividers straddling it.
    expect(ends(0)).toEqual([-1.65, 1.65]);
  });

  it('leans each tick 20° off square as a backslash does across a level line, whichever way the line was drawn', () => {
    const forward = divisionsShape(from, to, { ...look, ticks: 2 }, size(mm(2.5)))!;
    // Drawn the other way, on the same side: the very same ticks.
    const backward = divisionsShape(
      to,
      from,
      { ...look, ticks: 2, mirrored: true },
      size(mm(2.5))
    )!;
    expect(backward.ticks.map(key).sort()).toEqual(forward.ticks.map(key).sort());
    for (const [a, b] of forward.ticks) {
      // Down and to the right, top to bottom: a backslash.
      const lean = Math.atan2(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      expect((b.x - a.x) * (b.y - a.y)).toBeGreaterThan(0);
      expect((lean * 180) / Math.PI).toBeCloseTo(20, 9);
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(2 * DIAGRAM_DIVISIONS_INK.tick, 9);
    }
    // Two ticks a part, spaced along the line at its middle.
    const first = forward.ticks.slice(0, 2).map(([a, b]) => (a.x + b.x) / 2);
    expect(first[1]! - first[0]!).toBeCloseTo(DIAGRAM_DIVISIONS_INK.spacing, 9);
    expect((first[0]! + first[1]!) / 2).toBeCloseTo(12.5, 9);
  });

  it('leans its ticks as a backslash on the page in a picture of the paper’s back, its line kept on the paper’s side', () => {
    const drawn = (mirrored: boolean) =>
      divisionsDrawn(
        [0.2, 0.8],
        [0.8, 0.8],
        { ...look, offset: 7.5 },
        createDiagramProjector(UNIT, 100, mirrored)
      )!;
    const [front, back] = [drawn(false), drawn(true)];
    for (const shape of [front, back]) {
      for (const [a, b] of shape.ticks) expect((b.x - a.x) * (b.y - a.y)).toBeGreaterThan(0);
    }
    // The paper's side of its line is mirrored with it: the line stays on the same side of the edge on the page.
    expect(Math.sign(back.side.y)).toBe(Math.sign(front.side.y));
  });

  it('draws a crowded part’s ticks smaller, down to their floor and no further, and says so: 32 parts on 25 mm', () => {
    const short = { x: mm(25), y: 0 };
    const three = divisionsShape(from, short, { ...look, parts: 32, ticks: 3 }, size(mm(2.5)))!;
    expect(three.crowded).toBe(true);
    const group = three.ticks.slice(0, 3).map(([a, b]) => (a.x + b.x) / 2);
    // Spaced at the floor: two pens.
    expect(group[1]! - group[0]!).toBeCloseTo(1.2, 9);
    const [a, b] = three.ticks[0]!;
    expect(Math.hypot(b.x - a.x, b.y - a.y) / 2).toBeCloseTo(DIAGRAM_DIVISIONS_INK.tickFloor, 9);
    // One tick a part shrinks too, and fits above its floor.
    const one = divisionsShape(from, short, { ...look, parts: 32 }, size(mm(2.5)))!;
    expect(one.crowded).toBe(false);
    const [c, d] = one.ticks[0]!;
    const half = Math.hypot(d.x - c.x, d.y - c.y) / 2;
    expect(half).toBeLessThan(DIAGRAM_DIVISIONS_INK.tick);
    expect(half).toBeGreaterThan(DIAGRAM_DIVISIONS_INK.tickFloor);
    // A part long enough: the sketch's size.
    expect(divisionsShape(from, to, look, size(mm(2.5)))!.crowded).toBe(false);
  });

  it('prints its count upright beside its line’s middle, its box 2 ink past the dividers’ ends, on level and upright lines', () => {
    const offset = mm(2.5);
    const level = divisionsShape(
      from,
      to,
      { ...look, parts: 7, numbered: true },
      size(offset)
    )!.number!;
    expect(level.text).toBe('7');
    expect(level.size).toBe(DIAGRAM_DIVISIONS_INK.number);
    expect(level.at.x).toBeCloseTo(50, 9);
    const past = offset + DIAGRAM_DIVISIONS_INK.overshoot + DIAGRAM_DIVISIONS_INK.gap;
    expect(level.at.y - level.halfHeight).toBeCloseTo(past, 9);
    expect(level.halfHeight).toBeCloseTo(
      DIVISIONS_DIGIT_HALF_HEIGHT_EMS * DIAGRAM_DIVISIONS_INK.number,
      9
    );
    // Upright, to the left of a line running down: its box's side 2 ink past.
    const upright = divisionsShape(
      from,
      { x: 0, y: 100 },
      { ...look, parts: 12, numbered: true },
      size(offset)
    )!.number!;
    expect(upright.halfWidth).toBeCloseTo(DIVISIONS_DIGIT_EMS * DIAGRAM_DIVISIONS_INK.number, 9);
    expect(upright.at.y).toBeCloseTo(50, 9);
    expect(upright.at.x + upright.halfWidth).toBeCloseTo(-past, 9);
    expect(divisionsShape(from, to, look, size(offset))!.number).toBeNull();
  });

  it('is drawn at its ink, every stroke one path in the aux lines’ pen, its offset taken in ink (Revision 3)', () => {
    const overlay = createOverlayProjector({ origin: [0, 0], ex: [400, 0], ey: [0, -400] }, 2);
    const drawn = divisionsDrawn([0.1, -0.5], [0.9, -0.5], { ...look, offset: 7.5 }, overlay)!;
    expect(drawn.pen).toBe(auxMarkPen(overlay));
    expect(drawn.pen).toBeCloseTo(DIAGRAM_LINE_INK.aux.width * 2, 12);
    expect(drawn.line[0].y - 200).toBeCloseTo(15, 9);
    expect(drawn.dividers[0]![1].y - 200).toBeCloseTo(15 + DIAGRAM_DIVISIONS_INK.overshoot * 2, 9);
    // One path: the line, then the dividers, then the ticks.
    const d = divisionsPathData(drawn);
    expect(d.match(/M/g)).toHaveLength(1 + 5 + 4);
    expect(d.startsWith(`M ${drawn.line[0].x} ${drawn.line[0].y} L`)).toBe(true);
    expect(divisionsStrokes(drawn)).toHaveLength(1 + 5 + 4);
  });

  it('draws every stroke in the aux lines’ pen, whatever the arrow’s, and crowds where two of a ring’s pens no longer fit (Revision 3)', () => {
    // The Diagram preset's pens: aux 0.25 pt, the arrow 0.75 pt — so a ring 0.5625 pt.
    const pens = {
      ...DIAGRAM_LINE_INK,
      aux: { ...DIAGRAM_LINE_INK.aux, width: 0.25 },
      arrow: { ...DIAGRAM_LINE_INK.arrow, width: 0.75 },
    };
    const project = createOverlayProjector(
      { origin: [0, 0], ex: [400, 0], ey: [0, -400] },
      2,
      pens
    );
    const drawn = divisionsDrawn([0.1, -0.5], [0.9, -0.5], { ...look, offset: 7.5 }, project)!;
    expect(drawn.pen).toBeCloseTo(0.25 * 2, 12);
    expect(markRingWidth(project)).toBeCloseTo(0.5625 * 2, 12);
    // A heavier arrow changes no stroke of theirs.
    const heavy = createOverlayProjector({ origin: [0, 0], ex: [400, 0], ey: [0, -400] }, 2, {
      ...pens,
      arrow: { ...pens.arrow, width: 3 },
    });
    expect(
      divisionsDrawn([0.1, -0.5], [0.9, -0.5], { ...look, offset: 7.5 }, heavy)!.pen
    ).toBeCloseTo(0.25 * 2, 12);
    // The floor is two of a ring's pens, as it was: 32 parts with three ticks on a 25 mm edge crowd, spaced at it.
    const ink = 2;
    const sheet = (mm: number) => (mm / INK_MM / 400) * ink;
    const crowded = divisionsDrawn(
      [0, -0.5],
      [sheet(25), -0.5],
      { ...look, parts: 32, ticks: 3, offset: 7.5 },
      project
    )!;
    expect(crowded.crowded).toBe(true);
    const group = crowded.ticks.slice(0, 3).map(([a, b]) => (a.x + b.x) / 2);
    expect(group[1]! - group[0]!).toBeCloseTo(2 * markRingWidth(project), 9);
    expect(
      divisionsDrawn([0, -0.5], [sheet(25), -0.5], { ...look, parts: 32, offset: 7.5 }, project)!
        .crowded
    ).toBe(false);
  });

  describe('short dividers (Revision 3, R3-1 A, R3-2 A)', () => {
    const ends = (offset: number, shortDividers: boolean) =>
      divisionsShape(from, to, { ...look, shortDividers }, size(mm(offset)))!.dividers.map(
        ([a, b]) => [a.y, b.y].map((y) => Number((y * INK_MM).toFixed(2)) + 0)
      );

    it('draws the dividers between the ends 1.65 mm either side of the line, at 2.5 mm and at 10 mm', () => {
      for (const offset of [2.5, 10]) {
        const drawn = ends(offset, true);
        for (const inner of drawn.slice(1, -1))
          expect(inner).toEqual([
            Number((offset - 1.65).toFixed(2)),
            Number((offset + 1.65).toFixed(2)),
          ]);
        // The two at the ends still run from the line they measure.
        expect(drawn[0]).toEqual([0, Number((offset + 1.65).toFixed(2))]);
        expect(drawn.at(-1)).toEqual([0, Number((offset + 1.65).toFixed(2))]);
        // Every divider's outer end lines up, as with full dividers.
        expect(new Set(drawn.map(([, outer]) => outer)).size).toBe(1);
      }
      expect(ends(10, false).every(([inner]) => inner === 0)).toBe(true);
    });

    it('changes nothing where the line lies within 1.65 mm of the line it measures', () => {
      for (const offset of [0, 1, 1.65]) expect(ends(offset, true)).toEqual(ends(offset, false));
    });

    it('changes nothing but the dividers: the line, the ticks, the count and the crowding', () => {
      const full = divisionsShape(
        from,
        to,
        { ...look, parts: 3, ticks: 2, numbered: true },
        size(mm(10))
      )!;
      const short = divisionsShape(
        from,
        to,
        { ...look, parts: 3, ticks: 2, numbered: true, shortDividers: true },
        size(mm(10))
      )!;
      expect({ ...short, dividers: [] }).toEqual({ ...full, dividers: [] });
      expect(short.dividers.map(([, outer]) => outer)).toEqual(
        full.dividers.map(([, outer]) => outer)
      );
    });
  });
});
