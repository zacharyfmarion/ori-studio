import { describe, expect, it } from 'vitest';
import type {
  PaperFaceItem,
  PaperItem,
  PaperLineItem,
  PaperScene,
  ScenePoint,
} from '@treemaker/origami-simulator';
import { DEFAULT_PAPER_PAGE } from '../../lib/paper/paperPage';
import { builtInPaperPreset } from '../../lib/paper/paperPresets';
import {
  DEFAULT_PAPER_STYLE,
  PT_TO_CSS_PX,
  type Hex,
  type PaperStyle,
  type Pen,
} from '../../lib/paper/paperStyle';
import {
  PAPER_STYLE_POLICIES,
  surfacePaperStyle,
  unitRgbToHex,
  type Vec3,
} from '../../lib/paper/paperStyleResolve';
import { paperSceneToSvg } from '../../lib/paper/paperSvg';
import {
  applyFoldedPlacementToPoint,
  cpContradictionFaceFills,
  cpUserAnchorForLineIds,
  placeFoldedFigureBesideCp,
  cpFoldedToScene,
  foldedFigureBox,
  foldedFigureLocalGeometry,
  foldedFigureUserBounds,
  foldedSceneLocalGeometry,
  paperSceneToFoldedGeometry,
  pieceInk,
  type FoldedFigureSpreadPicture,
  type FoldedSceneInk,
} from './cpFoldedToScene';
import { cpModelToSvg } from '../../lib/creasePatternViewport';
import { TRANSPARENT_FACE_ALPHA } from '../../paper3d/folded3dStyle';
import { IDENTITY_FOLDED_PLACEMENT } from '../../engine/oristudioCpTypes';
import type {
  FoldedFigurePlacement,
  OristudioCpContradictionFaceGeometry,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureSnapshot,
  OristudioCpFoldedRenderEdge,
  OristudioCpFoldedRenderPrimitive,
} from '../../engine/oristudioCpTypes';
import { SHADOW_REACH_RATIO, shadowStepReach } from '../folded/foldedShadowProfile';

function figure(
  primitives: OristudioCpFoldedRenderPrimitive[],
  placement: FoldedFigurePlacement = IDENTITY_FOLDED_PLACEMENT
): OristudioCpFoldedFigureEntry {
  return {
    id: 'f1',
    title: 'f1',
    handle: null,
    sourceKind: 'generated-from-current-cp',
    sourceCpRevision: null,
    startingFaceId: null,
    displayStyle: 'preview' as OristudioCpFoldedFigureEntry['displayStyle'],
    status: 'ready',
    snapshot: null,
    renderSnapshot: { schema_version: 1, fixture: null, pass: null, primitives },
    placement,
    error: null,
  };
}

const solid = (r: number, g: number, b: number, a: number) =>
  ({ kind: 'color', color: { red: r, green: g, blue: b, alpha: a } }) as const;

describe('cpFoldedToScene', () => {
  it('triangulates a fill polygon into fill vertices', () => {
    const geo = cpFoldedToScene([
      figure([
        {
          sequence: 0,
          kind: 'fill_polygon',
          style: { paint: solid(255, 0, 0, 255), stroke: { kind: 'none' }, antialias: 'default' },
          geometry: {
            kind: 'polygon',
            points: [
              { x: 0, y: 0 },
              { x: 10, y: 0 },
              { x: 10, y: 10 },
              { x: 0, y: 10 },
            ],
          },
        },
      ]),
    ]);
    // a quad triangulates into 2 triangles = 6 vertices
    expect(geo.fills.count).toBe(6);
    expect(geo.strokes.count).toBe(0);
    // red, full alpha
    expect(geo.fills.color[0]).toBeCloseTo(1);
    expect(geo.fills.color[3]).toBeCloseTo(1);
  });

  it('emits edge segments for a stroke polygon', () => {
    const geo = cpFoldedToScene([
      figure([
        {
          sequence: 0,
          kind: 'stroke_polygon',
          style: {
            paint: solid(0, 0, 0, 255),
            stroke: { kind: 'basic', width: 2, end_cap: 0, line_join: 0, miter_limit: 4 },
            antialias: 'default',
          },
          geometry: {
            kind: 'polygon',
            points: [
              { x: 0, y: 0 },
              { x: 4, y: 0 },
              { x: 4, y: 4 },
            ],
          },
        },
      ]),
    ]);
    expect(geo.fills.count).toBe(0);
    expect(geo.strokes.count).toBe(2); // 3 points -> 2 segments
    // Re-pinned: the kernel's Java2D width (2 here, 1.2 in a real snapshot) is
    // a screen hint, not a pen. The folded channel draws the paper style's
    // edge pen, so the multiplier is 1 until the per-figure pen comes in.
    expect(geo.strokes.widthMul[0]).toBe(1);
  });

  it('multiplies each figure’s own pen width into its strokes', () => {
    // The frame's base is device px per pt; a figure pinning a 2 pt edge pen
    // beside one following a 0.5 pt display style draws them at 2 : 0.5.
    const first = strokeTriangle();
    const second = { ...strokeTriangle(), id: 'f2' };
    const geo = cpFoldedToScene([first, second], undefined, (figure) =>
      figure.id === 'f2' ? 2 : 0.5
    );
    expect(geo.strokes.count).toBe(4);
    expect(geo.strokes.widthMul[0]).toBeCloseTo(0.5);
    expect(geo.strokes.widthMul[2]).toBeCloseTo(2);
    // And the cached local geometry is untouched by the pen.
    expect(foldedFigureLocalGeometry(first.renderSnapshot!).strokeWidthMul[0]).toBe(1);
  });

  it('skips figures without a render snapshot', () => {
    const geo = cpFoldedToScene([{ ...figure([]), renderSnapshot: null }]);
    expect(geo.fills.count).toBe(0);
    expect(geo.strokes.count).toBe(0);
  });
});

const strokeTriangle = (placement: FoldedFigurePlacement = IDENTITY_FOLDED_PLACEMENT) =>
  figure(
    [
      {
        sequence: 0,
        kind: 'stroke_polygon',
        style: {
          paint: solid(0, 0, 0, 255),
          stroke: { kind: 'basic', width: 1, end_cap: 0, line_join: 0, miter_limit: 4 },
          antialias: 'default',
        },
        geometry: {
          kind: 'polygon',
          points: [
            { x: 0, y: 0 },
            { x: 8, y: 0 },
            { x: 8, y: 8 },
          ],
        },
      },
    ],
    placement
  );

describe('draw order as depth', () => {
  // The canvas batches every folded fill into one draw and every folded stroke
  // into another, which throws away the painter order the picture computed —
  // so a crease behind a face drew over it. The depth attribute is that order
  // made numeric, and these are the properties the depth test relies on.
  const twoPrimitives = (): OristudioCpFoldedRenderPrimitive[] => [
    {
      sequence: 0,
      kind: 'fill_polygon',
      style: { paint: solid(255, 0, 0, 255), stroke: { kind: 'none' }, antialias: 'default' },
      geometry: {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
      },
    },
    {
      sequence: 1,
      kind: 'stroke_polygon',
      style: {
        paint: solid(0, 0, 0, 255),
        stroke: { kind: 'basic', width: 1, end_cap: 0, line_join: 0, miter_limit: 4 },
        antialias: 'default',
      },
      geometry: {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
        ],
      },
    },
  ];

  it('gives every primitive its own depth, increasing with sequence', () => {
    const geo = cpFoldedToScene([figure(twoPrimitives())]);
    const fill = geo.fills.depth!;
    const stroke = geo.strokes.depth!;
    expect(fill.length).toBe(geo.fills.count);
    expect(stroke.length).toBe(geo.strokes.count);
    // The fill is sequence 0 and the stroke sequence 1, so the stroke must be
    // nearer — that is the whole fix, in one assertion.
    expect(stroke[0]).toBeGreaterThan(fill[0]);
    // Inside (0, 1]: never 0, which is where a missing depth lands, and never
    // past the cleared value.
    for (const d of [...fill, ...stroke]) {
      expect(d).toBeGreaterThan(0);
      expect(d).toBeLessThanOrEqual(1);
    }
  });

  it('keeps two figures in their own depth bands, so they cannot interleave', () => {
    const first = { ...figure(twoPrimitives()), id: 'first' };
    const second = { ...figure(twoPrimitives()), id: 'second' };
    const geo = cpFoldedToScene([first, second]);
    const fill = geo.fills.depth!;
    // Every vertex of the second figure is nearer than every vertex of the
    // first, whatever their internal order — a later figure covers an earlier
    // one, which is what painter order did before.
    const half = fill.length / 2;
    const firstMax = Math.max(...Array.from(fill.slice(0, half)));
    const secondMin = Math.min(...Array.from(fill.slice(half)));
    expect(secondMin).toBeGreaterThan(firstMax);
  });

  it('is stable under placement, which only moves the figure', () => {
    const base = cpFoldedToScene([figure(twoPrimitives())]);
    const moved = cpFoldedToScene([
      figure(twoPrimitives(), { offset: { x: 40, y: 7 }, scale: 3, rotation: 1.2 }),
    ]);
    expect(Array.from(moved.fills.depth!)).toEqual(Array.from(base.fills.depth!));
  });
});

describe('a flat figure’s aux creases', () => {
  // The overlay hands the adapter pieces in the snapshot's coordinates and the
  // pen; the adapter maps and places them as it does the snapshot's own
  // primitives and strokes them at its own depth: over the fills, under the
  // edges the drawer painted after them.
  const fillThenStroke = (): OristudioCpFoldedRenderPrimitive[] => [
    {
      sequence: 0,
      kind: 'fill_polygon',
      style: { paint: solid(255, 0, 0, 255), stroke: { kind: 'none' }, antialias: 'default' },
      geometry: {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
      },
    },
    {
      sequence: 1,
      kind: 'stroke_polygon',
      style: {
        paint: solid(0, 0, 0, 255),
        stroke: { kind: 'basic', width: 1, end_cap: 0, line_join: 0, miter_limit: 4 },
        antialias: 'default',
      },
      geometry: {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
        ],
      },
    },
  ];
  const aux = {
    segments: [{ a: { x: 2, y: 3 }, b: { x: 8, y: 3 } }],
    color: [0.2, 0.4, 0.6, 1] as [number, number, number, number],
    widthMul: 0.5,
  };

  it('appends the pieces as strokes in the aux colour and width', () => {
    const geo = cpFoldedToScene(
      [figure(fillThenStroke())],
      undefined,
      () => 0.9,
      () => aux
    );
    // The snapshot's one edge, then the aux piece.
    expect(geo.strokes.count).toBe(2);
    const [red, green, blue, alpha] = Array.from(geo.strokes.color.slice(4));
    expect(red).toBeCloseTo(0.2);
    expect(green).toBeCloseTo(0.4);
    expect(blue).toBeCloseTo(0.6);
    expect(alpha).toBe(1);
    expect(geo.strokes.widthMul[1]).toBeCloseTo(0.5);
    expect(geo.strokes.widthMul[0]).toBeCloseTo(0.9);
    // Mapped through the same paper affine as the primitives.
    const a = cpModelToSvg({ x: 2, y: 3 });
    const b = cpModelToSvg({ x: 8, y: 3 });
    expect(geo.strokes.a[2]).toBeCloseTo(a.x);
    expect(geo.strokes.a[3]).toBeCloseTo(a.y);
    expect(geo.strokes.b[2]).toBeCloseTo(b.x);
    expect(geo.strokes.b[3]).toBeCloseTo(b.y);
  });

  it('draws them over the fills and under the strokes that followed', () => {
    const geo = cpFoldedToScene([figure(fillThenStroke())], undefined, undefined, () => aux);
    const fill = geo.fills.depth![0]!;
    const edge = geo.strokes.depth![0]!;
    const crease = geo.strokes.depth![1]!;
    expect(crease).toBeGreaterThan(fill);
    expect(crease).toBeLessThan(edge);
  });

  it('draws nothing extra when the reader answers null or no pieces', () => {
    const none = cpFoldedToScene([figure(fillThenStroke())], undefined, undefined, () => null);
    expect(none.strokes.count).toBe(1);
    const empty = cpFoldedToScene([figure(fillThenStroke())], undefined, undefined, () => ({
      ...aux,
      segments: [],
    }));
    expect(empty.strokes.count).toBe(1);
  });

  it('fades with the figure and follows its placement', () => {
    const placement = { offset: { x: 40, y: 7 }, scale: 3, rotation: 1.2 };
    const geo = cpFoldedToScene(
      [figure(fillThenStroke(), placement)],
      () => 0.5,
      undefined,
      () => aux
    );
    expect(geo.strokes.color[7]).toBeCloseTo(0.5);
    const local = foldedFigureLocalGeometry(figure(fillThenStroke()).renderSnapshot!);
    const placed = applyFoldedPlacementToPoint(
      cpModelToSvg({ x: 2, y: 3 }),
      placement,
      local.center
    );
    expect(geo.strokes.a[2]).toBeCloseTo(placed.x);
    expect(geo.strokes.a[3]).toBeCloseTo(placed.y);
  });
});

describe('folded figure placement', () => {
  /** The centre of the rendered geometry, which placement pivots on. */
  const drawnCenter = (entry: OristudioCpFoldedFigureEntry) => {
    const geo = cpFoldedToScene([entry]);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < geo.strokes.count * 2; i += 2) {
      for (const [x, y] of [
        [geo.strokes.a[i], geo.strokes.a[i + 1]],
        [geo.strokes.b[i], geo.strokes.b[i + 1]],
      ]) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  };

  it('translates by the placement offset', () => {
    const base = cpFoldedToScene([strokeTriangle()]);
    const moved = cpFoldedToScene([
      strokeTriangle({ offset: { x: 100, y: -25 }, scale: 1, rotation: 0 }),
    ]);
    for (let i = 0; i < base.strokes.count * 2; i += 2) {
      expect(moved.strokes.a[i]).toBeCloseTo(base.strokes.a[i] + 100);
      expect(moved.strokes.a[i + 1]).toBeCloseTo(base.strokes.a[i + 1] - 25);
    }
  });

  it('scales about the figure centre, so the centre does not move', () => {
    const base = drawnCenter(strokeTriangle());
    const scaled = drawnCenter(strokeTriangle({ offset: { x: 0, y: 0 }, scale: 3, rotation: 0 }));
    expect(scaled.x).toBeCloseTo(base.x);
    expect(scaled.y).toBeCloseTo(base.y);
  });

  it('rotates every vertex about the figure centre', () => {
    // The pivot is preserved, not the bounding box: turning a triangle changes
    // the box it occupies, so the invariant to assert is the per-vertex map
    // v ↦ c0 + R(θ)(v − c0), with c0 the unplaced centre.
    const angle = Math.PI / 3;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const pivot = foldedFigureBox(strokeTriangle())!.center;
    const base = cpFoldedToScene([strokeTriangle()]);
    const rotated = cpFoldedToScene([
      strokeTriangle({ offset: { x: 0, y: 0 }, scale: 1, rotation: angle }),
    ]);
    for (let i = 0; i < base.strokes.count * 2; i += 2) {
      const dx = base.strokes.a[i] - pivot.x;
      const dy = base.strokes.a[i + 1] - pivot.y;
      expect(rotated.strokes.a[i]).toBeCloseTo(pivot.x + dx * cos - dy * sin);
      expect(rotated.strokes.a[i + 1]).toBeCloseTo(pivot.y + dx * sin + dy * cos);
    }
  });

  it('a half-turn maps every vertex to its reflection through the centre', () => {
    const base = cpFoldedToScene([strokeTriangle()]);
    const center = drawnCenter(strokeTriangle());
    const turned = cpFoldedToScene([
      strokeTriangle({ offset: { x: 0, y: 0 }, scale: 1, rotation: Math.PI }),
    ]);
    for (let i = 0; i < base.strokes.count * 2; i += 2) {
      expect(turned.strokes.a[i]).toBeCloseTo(2 * center.x - base.strokes.a[i]);
      expect(turned.strokes.a[i + 1]).toBeCloseTo(2 * center.y - base.strokes.a[i + 1]);
    }
  });

  it('leaves other figures unaffected', () => {
    const other = { ...strokeTriangle(), id: 'other' };
    const base = cpFoldedToScene([other]);
    const withPlaced = cpFoldedToScene([
      other,
      { ...strokeTriangle({ offset: { x: 500, y: 500 }, scale: 4, rotation: 1 }), id: 'placed' },
    ]);
    for (let i = 0; i < base.strokes.count * 2; i += 2) {
      expect(withPlaced.strokes.a[i]).toBeCloseTo(base.strokes.a[i]);
    }
  });

  it('caches local geometry per render snapshot so drags avoid re-triangulating', () => {
    const entry = strokeTriangle();
    const snapshot = entry.renderSnapshot!;
    const first = foldedFigureLocalGeometry(snapshot);
    const second = foldedFigureLocalGeometry(snapshot);
    expect(second).toBe(first);
    // A different snapshot object is a different cache entry.
    expect(foldedFigureLocalGeometry({ ...snapshot })).not.toBe(first);
  });
});

describe('foldedFigureBox', () => {
  it('scales the box extents and carries the rotation', () => {
    const base = foldedFigureBox(strokeTriangle())!;
    const placed = foldedFigureBox(
      strokeTriangle({ offset: { x: 10, y: 20 }, scale: 2, rotation: 0.5 })
    )!;
    expect(placed.width).toBeCloseTo(base.width * 2);
    expect(placed.height).toBeCloseTo(base.height * 2);
    expect(placed.rotation).toBeCloseTo(0.5);
    expect(placed.center.x).toBeCloseTo(base.center.x + 10);
    expect(placed.center.y).toBeCloseTo(base.center.y + 20);
  });

  it('is null for a figure that draws nothing', () => {
    expect(foldedFigureBox(figure([]))).toBeNull();
    expect(foldedFigureBox({ ...figure([]), renderSnapshot: null })).toBeNull();
  });

  it('gives a 3D figure a square frame that does not follow its projection', () => {
    // The bug: a 3D figure's box was the bounding box of whatever the projection
    // produced, so turning the model resized and shifted its chrome under the
    // cursor. A figure is a window onto the model, and a window does not change
    // shape because you turned what is inside it.
    const framed = (primitives: Parameters<typeof figure>[0]) => ({
      ...figure(primitives),
      frameRadius: 30,
    });
    // Two *different* projections of the same figure — as an orbit produces.
    const wide = foldedFigureBox(framed(strokeTriangle().renderSnapshot!.primitives))!;
    const tall = foldedFigureBox(
      framed([
        {
          sequence: 0,
          kind: 'stroke_polygon',
          style: {
            paint: solid(0, 0, 0, 255),
            stroke: { kind: 'basic', width: 1, end_cap: 0, line_join: 0, miter_limit: 4 },
            antialias: 'default',
          },
          geometry: {
            kind: 'polygon',
            points: [
              { x: 0, y: 0 },
              { x: 1, y: 0 },
              { x: 1, y: 400 },
            ],
          },
        },
      ])
    )!;
    // Square, and the same box for two different projections — the point of the
    // frame. The side is `2 * frameRadius` carried into user coordinates by
    // `cpModelToSvg`, so it is asserted as square-and-stable rather than as a
    // number that restates the conversion.
    expect(wide.width).toBe(wide.height);
    expect(wide.width).toBeGreaterThan(0);
    expect(tall).toEqual(wide);
  });

  it('reports the box centre the drawing actually pivots about', () => {
    // The regression: a framed figure's box reported the placement offset alone
    // while `cpFoldedToScene` still pivoted on the local bbox centre, so the
    // overlay drew its invisible click polygon displaced from the visible figure
    // by exactly that centre — and the figure stopped responding to clicks.
    //
    // The contract is one point: whatever the box calls its centre, a local point
    // at the pivot must land there under the same placement the drawing uses.
    // `applyFoldedPlacementToPoint` is that placement, so this compares the two
    // halves against each other rather than against a remembered number.
    for (const placement of [
      IDENTITY_FOLDED_PLACEMENT,
      { offset: { x: 37, y: -11 }, scale: 1, rotation: 0 },
      { offset: { x: 37, y: -11 }, scale: 2.5, rotation: 0.9 },
    ]) {
      const entry = { ...strokeTriangle(placement), frameRadius: 30 };
      const box = foldedFigureBox(entry)!;
      // A framed figure pivots where the projection puts the model centroid,
      // which reaches this module through `cpModelToSvg` — so it is that point
      // in user coordinates, not user (0, 0). Getting this wrong is what put the
      // click polygon 380 units from the figure.
      const pivot = cpModelToSvg({ x: 0, y: 0 });
      const drawn = applyFoldedPlacementToPoint(pivot, placement, pivot);
      expect(box.center.x).toBeCloseTo(drawn.x);
      expect(box.center.y).toBeCloseTo(drawn.y);
    }
  });

  it('leaves a figure with no frame on its projected bounds', () => {
    // `frameRadius` is null on every flat figure, and on a 3D one written before
    // frames existed. Both keep the old behaviour — the box follows the drawing
    // — rather than collapsing to a square of side zero.
    const triangle = foldedFigureBox(strokeTriangle())!;
    const line = foldedFigureBox(
      figure([
        {
          sequence: 0,
          kind: 'stroke_polygon',
          style: {
            paint: solid(0, 0, 0, 255),
            stroke: { kind: 'basic', width: 1, end_cap: 0, line_join: 0, miter_limit: 4 },
            antialias: 'default',
          },
          geometry: {
            kind: 'polygon',
            points: [
              { x: 0, y: 0 },
              { x: 1, y: 0 },
              { x: 1, y: 400 },
            ],
          },
        },
      ])
    )!;
    expect(line.height).toBeGreaterThan(triangle.height * 10);
  });
});

describe('foldedFigureUserBounds', () => {
  const polygonFigure = () =>
    figure([
      {
        sequence: 0,
        kind: 'fill_polygon',
        style: { paint: solid(255, 0, 0, 255), stroke: { kind: 'none' }, antialias: 'default' },
        geometry: {
          kind: 'polygon',
          points: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
            { x: 0, y: 10 },
          ],
        },
      },
    ]);

  it('returns one non-empty bounds per drawable figure', () => {
    const [entry, ...rest] = foldedFigureUserBounds([polygonFigure()]);
    expect(rest).toHaveLength(0);
    expect(entry.id).toBe('f1');
    expect(entry.bounds.maxX).toBeGreaterThan(entry.bounds.minX);
    expect(entry.bounds.maxY).toBeGreaterThan(entry.bounds.minY);
  });

  it('shifts bounds by the placement offset', () => {
    const base = foldedFigureUserBounds([polygonFigure()])[0].bounds;
    const shifted = foldedFigureUserBounds([
      {
        ...polygonFigure(),
        placement: { offset: { x: 100, y: 50 }, scale: 1, rotation: 0 },
      },
    ])[0].bounds;
    expect(shifted.minX - base.minX).toBeCloseTo(100);
    expect(shifted.maxX - base.maxX).toBeCloseTo(100);
    expect(shifted.minY - base.minY).toBeCloseTo(50);
    expect(shifted.maxY - base.maxY).toBeCloseTo(50);
  });

  it('omits figures with no drawable geometry', () => {
    expect(foldedFigureUserBounds([figure([])])).toHaveLength(0);
    expect(foldedFigureUserBounds([{ ...figure([]), renderSnapshot: null }])).toHaveLength(0);
  });

  it('takes the AABB over the rotated corners, so a rotated figure stays enclosed', () => {
    const square = foldedFigureUserBounds([polygonFigure()])[0].bounds;
    const side = square.maxX - square.minX;
    const turned = foldedFigureUserBounds([
      {
        ...polygonFigure(),
        placement: { offset: { x: 0, y: 0 }, scale: 1, rotation: Math.PI / 4 },
      },
    ])[0].bounds;
    // A square turned 45 degrees has a bounding box sqrt(2) times as wide.
    expect(turned.maxX - turned.minX).toBeCloseTo(side * Math.SQRT2);
    expect(turned.maxY - turned.minY).toBeCloseTo(side * Math.SQRT2);
  });
});

describe('cpContradictionFaceFills', () => {
  const quad = (x: number, y: number) => [
    { x, y },
    { x: x + 10, y },
    { x: x + 10, y: y + 10 },
    { x, y: y + 10 },
  ];

  function figureWithContradiction(
    faces: OristudioCpContradictionFaceGeometry | null
  ): OristudioCpFoldedFigureEntry {
    const snapshot = {
      contradiction_faces: faces,
    } as unknown as OristudioCpFoldedFigureSnapshot;
    return { ...figure([]), snapshot: faces ? snapshot : null };
  }

  it('is empty when no figure has a contradiction', () => {
    expect(cpContradictionFaceFills([figureWithContradiction(null)]).count).toBe(0);
  });

  it('triangulates both contradicting faces as translucent red, in model coords', () => {
    const geo = cpContradictionFaceFills([
      figureWithContradiction({ upper: quad(0, 0), lower: quad(20, 0) }),
    ]);
    // two quads -> 2 triangles each -> 12 vertices
    expect(geo.count).toBe(12);
    expect(geo.color[0]).toBeCloseTo(1); // red
    expect(geo.color[1]).toBeCloseTo(0);
    expect(geo.color[2]).toBeCloseTo(0);
    expect(geo.color[3]).toBeCloseTo(75 / 255); // Oriedita (255,0,0,75)
    // positions are the raw model coords (no SVG mapping): every vertex lies in
    // one of the two 10x10 quads.
    for (let i = 0; i < geo.count; i++) {
      const x = geo.position[i * 2];
      expect((x >= 0 && x <= 10) || (x >= 20 && x <= 30)).toBe(true);
    }
  });

  it('skips degenerate (sub-triangle) face rings', () => {
    const geo = cpContradictionFaceFills([
      figureWithContradiction({
        upper: [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
        lower: quad(0, 0),
      }),
    ]);
    // upper has < 3 points -> dropped; lower quad -> 6 vertices
    expect(geo.count).toBe(6);
  });
});

describe('placeFoldedFigureBesideCp', () => {
  const paper = { right: 200, top: 40 };
  /** Mirrors FOLDED_FIGURE_GAP; kept local so the tests state their own setup. */
  const FIGURE_GAP = 48;

  it('parks the figure clear of the crease pattern', () => {
    const figure = polygonFigureNamed('a');
    const placed = { ...figure, placement: placeFoldedFigureBesideCp(figure, [], paper) };
    expect(foldedFigureUserBounds([placed])[0].bounds.minX).toBeGreaterThanOrEqual(paper.right);
  });

  it('lines the figure top up with the paper top', () => {
    const figure = polygonFigureNamed('a');
    const placed = { ...figure, placement: placeFoldedFigureBesideCp(figure, [], paper) };
    expect(foldedFigureUserBounds([placed])[0].bounds.minY).toBeCloseTo(paper.top);
  });

  it('parks a framed 3D figure by its box, not by what it draws', () => {
    // The bug: the slot was sized from the drawing's extent and the offset
    // measured from the drawing's centre, while `foldedFigureBox` reports the
    // framed square about the projected centroid. Two different rectangles, so a
    // fresh 3D fold's chrome overlapped the crease pattern it was parked beside
    // even though the model itself sat clear of it.
    //
    // An inline simulation cannot have this bug: the rectangle it reserves *is*
    // the box it is given. This asserts the same property here — the box the
    // figure ends up with clears the paper, not merely its drawing.
    const framed = { ...polygonFigureNamed('a'), frameRadius: 40 };
    const placed = { ...framed, placement: placeFoldedFigureBesideCp(framed, [], paper) };
    const box = foldedFigureBox(placed)!;
    expect(box.center.x - box.width / 2).toBeGreaterThanOrEqual(paper.right);
    expect(box.center.y - box.height / 2).toBeCloseTo(paper.top);
  });

  it('leaves a flat figure placed exactly where it was', () => {
    // The framed branch must not move a figure that has no frame: for those the
    // identity box *is* the drawing's bounds and centre, so this is a byte
    // check that flat placement is untouched.
    const figure = polygonFigureNamed('a');
    const placement = placeFoldedFigureBesideCp(figure, [], paper);
    const placed = { ...figure, placement };
    expect(foldedFigureUserBounds([placed])[0].bounds.minX).toBeGreaterThanOrEqual(paper.right);
    expect(foldedFigureUserBounds([placed])[0].bounds.minY).toBeCloseTo(paper.top);
  });

  it('places without scaling or rotating', () => {
    const placement = placeFoldedFigureBesideCp(polygonFigureNamed('a'), [], paper);
    expect(placement.scale).toBe(1);
    expect(placement.rotation).toBe(0);
  });

  it('keeps every figure in the row top-aligned', () => {
    const first = polygonFigureNamed('a');
    const firstPlaced = { ...first, placement: placeFoldedFigureBesideCp(first, [], paper) };
    const second = polygonFigureNamed('b');
    const secondPlaced = {
      ...second,
      placement: placeFoldedFigureBesideCp(second, [firstPlaced], paper),
    };
    expect(foldedFigureUserBounds([secondPlaced])[0].bounds.minY).toBeCloseTo(
      foldedFigureUserBounds([firstPlaced])[0].bounds.minY
    );
  });

  it('lines a second figure up beside the first instead of stacking', () => {
    const first = polygonFigureNamed('a');
    const firstPlaced = {
      ...first,
      placement: placeFoldedFigureBesideCp(first, [], paper),
    };
    const second = polygonFigureNamed('b');
    const secondPlaced = {
      ...second,
      placement: placeFoldedFigureBesideCp(second, [firstPlaced], paper),
    };
    const a = foldedFigureUserBounds([firstPlaced])[0].bounds;
    const b = foldedFigureUserBounds([secondPlaced])[0].bounds;
    expect(b.minX).toBeGreaterThan(a.maxX);
  });

  it('ignores a figure parked outside the row, instead of fleeing right of it', () => {
    // The bug this replaced: any figure anywhere raised a high-water mark, so
    // one dragged far below still flung the next fold off to the right.
    const far = {
      ...polygonFigureNamed('far'),
      placement: { offset: { x: 5000, y: 5000 }, scale: 1, rotation: 0 },
    };
    const next = polygonFigureNamed('b');
    const alone = placeFoldedFigureBesideCp(next, [], paper);
    const withFar = placeFoldedFigureBesideCp(next, [far], paper);
    expect(withFar).toEqual(alone);
  });

  it('reuses a hole left in the middle of the row', () => {
    const first = polygonFigureNamed('a');
    const firstPlaced = { ...first, placement: placeFoldedFigureBesideCp(first, [], paper) };
    const second = polygonFigureNamed('b');
    const secondPlaced = {
      ...second,
      placement: placeFoldedFigureBesideCp(second, [firstPlaced], paper),
    };
    const third = polygonFigureNamed('c');
    const thirdPlaced = {
      ...third,
      placement: placeFoldedFigureBesideCp(third, [firstPlaced, secondPlaced], paper),
    };
    // Delete the middle one; the next fold should take its slot back rather than
    // landing past the third.
    const refilled = placeFoldedFigureBesideCp(
      polygonFigureNamed('d'),
      [firstPlaced, thirdPlaced],
      paper
    );
    expect(refilled).toEqual(secondPlaced.placement);
  });

  it('skips a slot that is too narrow and takes the next one', () => {
    // A neighbour leaving a real gap in front of it, but only half as wide as
    // the figure needs — first-fit must pass it by rather than squeeze in.
    const size = figureSize();
    const tight = figureAt('tight', paper.right + FIGURE_GAP + size.width / 2, paper.top);
    const placed = {
      ...polygonFigureNamed('d'),
      placement: placeFoldedFigureBesideCp(polygonFigureNamed('d'), [tight], paper),
    };
    const tightBounds = foldedFigureUserBounds([tight])[0].bounds;
    expect(foldedFigureUserBounds([placed])[0].bounds.minX).toBeGreaterThanOrEqual(
      tightBounds.maxX
    );
  });

  it('clears a rotated neighbour in the row by its turned extent', () => {
    const turned = figureAt('turned', paper.right + 200, paper.top, Math.PI / 4);
    const next = polygonFigureNamed('b');
    const placed = {
      ...next,
      placement: placeFoldedFigureBesideCp(next, [turned], paper),
    };
    const turnedBounds = foldedFigureUserBounds([turned])[0].bounds;
    const placedBounds = foldedFigureUserBounds([placed])[0].bounds;
    // Either it fits in the gap before the turned figure, or it clears it —
    // never overlapping the turned figure's true (rotated) extent.
    const clears = placedBounds.maxX <= turnedBounds.minX || placedBounds.minX >= turnedBounds.maxX;
    expect(clears).toBe(true);
  });

  it('is identity for a figure that draws nothing', () => {
    expect(placeFoldedFigureBesideCp(figure([]), [], paper)).toEqual(IDENTITY_FOLDED_PLACEMENT);
  });
});

/** The unplaced footprint of the test figure, in user units. */
function figureSize(): { width: number; height: number } {
  const local = foldedFigureLocalGeometry(polygonFigureNamed('m').renderSnapshot!);
  const bounds = local.bounds!;
  return { width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY };
}

/** A test figure whose unrotated top-left sits at (left, top) in user units. */
function figureAt(
  id: string,
  left: number,
  top: number,
  rotation = 0
): OristudioCpFoldedFigureEntry {
  const entry = polygonFigureNamed(id);
  const bounds = foldedFigureLocalGeometry(entry.renderSnapshot!).bounds!;
  return {
    ...entry,
    placement: {
      offset: { x: left - bounds.minX, y: top - bounds.minY },
      scale: 1,
      rotation,
    },
  };
}

function polygonFigureNamed(id: string): OristudioCpFoldedFigureEntry {
  return {
    ...figure([
      {
        sequence: 0,
        kind: 'fill_polygon',
        style: { paint: solid(255, 0, 0, 255), stroke: { kind: 'none' }, antialias: 'default' },
        geometry: {
          kind: 'polygon',
          points: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
            { x: 0, y: 10 },
          ],
        },
      },
    ]),
    id,
  };
}

describe('cpUserAnchorForLineIds', () => {
  const doc = (segments: { a: { x: number; y: number }; b: { x: number; y: number } }[]) => ({
    crease_pattern: { line_segments: segments },
  });
  /** Mirrors CANVAS_OBJECT_GAP; kept local so the tests state their own setup. */
  const FIGURE_GAP = 48;

  // Regression: an `.ori` worksheet holds several 400-unit patterns tiled across
  // a canvas thousands of units from the nominal paper square, so "near the
  // paper" is not an assumption the placement path may make. The figure has to
  // land beside the creases it came from wherever those creases are, measured
  // through the one canvas mapping (`cpModelToSvg`) that draws them.
  it('parks the figure beside creases that sit far from the paper square', () => {
    // A real region from lamprey-draft-v0.6.ori.
    const document = doc([{ a: { x: 259.7, y: 1744.2 }, b: { x: 659.7, y: 2144.2 } }]);
    const anchor = cpUserAnchorForLineIds(document, [1]);
    const placed = {
      ...polygonFigureNamed('a'),
      placement: placeFoldedFigureBesideCp(polygonFigureNamed('a'), [], anchor),
    };
    const bounds = foldedFigureUserBounds([placed])[0].bounds;

    // Adjacent to where those creases actually draw, one gap to their right and
    // aligned to their top -- not to the paper square, and not off in space.
    expect(bounds.minX).toBeCloseTo(cpModelToSvg({ x: 659.7, y: 0 }).x + FIGURE_GAP);
    expect(bounds.minY).toBeCloseTo(cpModelToSvg({ x: 0, y: 1744.2 }).y);
  });

  it('anchors to the folded creases, not the whole sheet', () => {
    // Two patterns in the sheet; folding only the right-hand one must anchor to
    // that one, so the figure lands beside what was folded.
    const document = doc([
      { a: { x: 0, y: 0 }, b: { x: 0.1, y: 0.1 } },
      { a: { x: 0.6, y: 0.5 }, b: { x: 0.9, y: 0.8 } },
    ]);
    const left = cpUserAnchorForLineIds(document, [1]);
    const right = cpUserAnchorForLineIds(document, [2]);
    expect(right.right).toBeGreaterThan(left.right);
    expect(right.top).toBeGreaterThan(left.top);
  });

  it('spans every folded crease', () => {
    const document = doc([
      { a: { x: 0.2, y: 0.4 }, b: { x: 0.3, y: 0.5 } },
      { a: { x: 0.7, y: 0.1 }, b: { x: 0.8, y: 0.2 } },
    ]);
    const both = cpUserAnchorForLineIds(document, [1, 2]);
    expect(both.right).toBe(cpUserAnchorForLineIds(document, [2]).right);
    expect(both.top).toBe(cpUserAnchorForLineIds(document, [2]).top);
  });

  it('ignores ids that resolve to nothing', () => {
    const document = doc([{ a: { x: 0.2, y: 0.2 }, b: { x: 0.4, y: 0.4 } }]);
    expect(cpUserAnchorForLineIds(document, [1, 99])).toEqual(
      cpUserAnchorForLineIds(document, [1])
    );
  });

  it('falls back to the paper square when nothing resolves', () => {
    const anchor = cpUserAnchorForLineIds(doc([]), [1]);
    expect(Number.isFinite(anchor.right)).toBe(true);
    expect(Number.isFinite(anchor.top)).toBe(true);
  });
});

describe('cpFoldedToScene figure opacity', () => {
  const square = [
    {
      sequence: 0,
      kind: 'fill_polygon',
      style: { paint: solid(255, 0, 0, 255), stroke: { kind: 'none' }, antialias: 'default' },
      geometry: {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
          { x: 0, y: 10 },
        ],
      },
    },
  ] as unknown as OristudioCpFoldedRenderPrimitive[];

  function alphas(geo: ReturnType<typeof cpFoldedToScene>): number[] {
    const out: number[] = [];
    for (let i = 3; i < geo.fills.color.length; i += 4) out.push(geo.fills.color[i]);
    return out;
  }

  it('draws figures fully opaque by default', () => {
    const geo = cpFoldedToScene([figure(square)]);
    expect(alphas(geo).every((a) => a === 1)).toBe(true);
  });

  it('scales only the alpha channel, leaving colour intact', () => {
    const geo = cpFoldedToScene([figure(square)], () => 0.45);
    expect(alphas(geo).every((a) => Math.abs(a - 0.45) < 1e-6)).toBe(true);
    // Red stays red: fading must not desaturate a user-chosen paper colour.
    expect(geo.fills.color[0]).toBe(1);
    expect(geo.fills.color[1]).toBe(0);
  });

  // The cached local geometry is keyed on the render snapshot, so a naive
  // implementation that baked opacity into it would serve the first figure's
  // alpha to the second.
  it('applies per-figure opacity even when two figures share a snapshot', () => {
    const shared = figure(square);
    const other = { ...shared, id: 'f2' };
    const geo = cpFoldedToScene([shared, other], (f) => (f.id === 'f2' ? 0.45 : 1));
    const values = alphas(geo);
    const half = values.length / 2;
    expect(values.slice(0, half).every((a) => a === 1)).toBe(true);
    expect(values.slice(half).every((a) => Math.abs(a - 0.45) < 1e-6)).toBe(true);
  });
});

describe('layer shadow paint', () => {
  /**
   * A receiving strip of paper with one casting edge along its top: the shape
   * a flap's shadow takes on the layer under it.
   */
  const shadowed = (
    edges: OristudioCpFoldedRenderEdge[] = [{ from: { x: 0, y: 0 }, to: { x: 40, y: 0 }, step: 1 }]
  ): OristudioCpFoldedRenderPrimitive => ({
    sequence: 1,
    kind: 'fill_path',
    style: {
      paint: { kind: 'layer_shadow', width: 10, strength: 0.2, occluder_edges: edges },
      stroke: { kind: 'none' },
      antialias: 'default',
    },
    geometry: {
      kind: 'path',
      commands: [
        { command: 'move_to', point: { x: 0, y: 0 } },
        { command: 'line_to', point: { x: 40, y: 0 } },
        { command: 'line_to', point: { x: 40, y: 8 } },
        { command: 'line_to', point: { x: 0, y: 8 } },
        { command: 'close' },
      ],
    },
  });

  /** User units per model unit: what the snapshot's reach is scaled by. */
  const unitsPerModel = cpModelToSvg({ x: 1, y: 0 }).x - cpModelToSvg({ x: 0, y: 0 }).x;

  /** The paper under the shadow, drawn first as the kernel draws it. */
  const paper: OristudioCpFoldedRenderPrimitive = {
    sequence: 0,
    kind: 'fill_path',
    style: { paint: solid(233, 233, 233, 255), stroke: { kind: 'none' }, antialias: 'default' },
    geometry: {
      kind: 'path',
      commands: [
        { command: 'move_to', point: { x: 0, y: 0 } },
        { command: 'line_to', point: { x: 40, y: 0 } },
        { command: 'line_to', point: { x: 40, y: 8 } },
        { command: 'line_to', point: { x: 0, y: 8 } },
        { command: 'close' },
      ],
    },
  };

  it('shades the receiving polygon, not the fill channel', () => {
    const geo = cpFoldedToScene([figure([shadowed()])]);

    expect(geo.fills.count).toBe(0);
    expect(geo.shadows?.count).toBe(6);
    expect(geo.shadows?.edgeCount).toBe(1);
  });

  it('carries the casting edge into user space beside the paper it shades', () => {
    const geo = cpFoldedToScene([figure([shadowed()])]);
    const edges = geo.shadows?.edges ?? new Float32Array();
    const from = cpModelToSvg({ x: 0, y: 0 });
    const to = cpModelToSvg({ x: 40, y: 0 });

    expect([...edges]).toEqual([from.x, from.y, to.x, to.y].map((v) => Math.fround(v)));
    // Every vertex names that one edge.
    for (let v = 0; v < (geo.shadows?.count ?? 0); v++) {
      expect(geo.shadows?.edgeRange[v * 2]).toBe(0);
      expect(geo.shadows?.edgeRange[v * 2 + 1]).toBe(1);
    }
  });

  it('scales the reach into user units and keeps the edge darkness', () => {
    const geo = cpFoldedToScene([figure([shadowed()])]);

    expect(geo.shadows?.falloff[0]).toBeCloseTo(10 * unitsPerModel, 4);
    expect(geo.shadows?.falloff[1]).toBeCloseTo(0.2, 6);
  });

  it('drops casting edges that cannot reach the polygon, and the polygon when none can', () => {
    const far = { from: { x: 0, y: 500 }, to: { x: 40, y: 500 }, step: 1 };
    const near = { from: { x: 0, y: 0 }, to: { x: 40, y: 0 }, step: 1 };

    expect(cpFoldedToScene([figure([shadowed([near, far])])]).shadows?.edgeCount).toBe(1);
    expect(cpFoldedToScene([figure([shadowed([far])])]).shadows?.count).toBe(0);
  });

  it('keeps a taller ledge that only its longer reach brings within range', () => {
    // 16 model units off the paper: past a one-sheet ledge's reach, inside a six-sheet one's.
    const distance = 24;
    const low = { from: { x: 0, y: distance }, to: { x: 40, y: distance }, step: 1 };
    const tall = { from: { x: 0, y: distance }, to: { x: 40, y: distance }, step: 6 };
    const reach = (step: number) => 10 * unitsPerModel * shadowStepReach(step) * SHADOW_REACH_RATIO;
    expect(reach(1)).toBeLessThan((distance - 8) * unitsPerModel);
    expect(reach(6)).toBeGreaterThan((distance - 8) * unitsPerModel);

    expect(cpFoldedToScene([figure([shadowed([low])])]).shadows?.edgeCount).toBe(0);
    expect(cpFoldedToScene([figure([shadowed([tall])])]).shadows?.edgeCount).toBe(1);
  });

  it("carries each casting edge's ledge height, clamped to what the table can hold", () => {
    const geo = cpFoldedToScene([
      figure([
        shadowed([
          { from: { x: 0, y: 0 }, to: { x: 20, y: 0 }, step: 3 },
          { from: { x: 20, y: 0 }, to: { x: 40, y: 0 }, step: 1000 },
        ]),
      ]),
    ]).shadows;

    expect([...(geo?.edgeSteps ?? [])]).toEqual([3, 255]);
  });

  it('follows the placement: outline and paper move together, reach scales with the figure', () => {
    const placement: FoldedFigurePlacement = {
      offset: { x: 100, y: -30 },
      scale: 2,
      rotation: Math.PI / 2,
    };
    // With the paper it falls on, as the kernel draws it: the figure turns
    // about the centre of its extent, and a shadow adds nothing to that.
    const still = cpFoldedToScene([figure([paper, shadowed()])]).shadows;
    const moved = cpFoldedToScene([figure([paper, shadowed()], placement)]).shadows;
    const local = foldedFigureLocalGeometry(figure([paper, shadowed()]).renderSnapshot!);
    const center = local.center;
    expect(still && moved).toBeTruthy();
    if (!still || !moved) return;

    // A vertex and the edge endpoint that coincide before the placement still
    // coincide after it — both went through the same affine.
    const vertex = applyFoldedPlacementToPoint(
      { x: still.position[0], y: still.position[1] },
      placement,
      center
    );
    const edgeStart = applyFoldedPlacementToPoint(
      { x: still.edges[0], y: still.edges[1] },
      placement,
      center
    );
    expect(moved.position[0]).toBeCloseTo(vertex.x, 3);
    expect(moved.position[1]).toBeCloseTo(vertex.y, 3);
    expect(moved.edges[0]).toBeCloseTo(edgeStart.x, 3);
    expect(moved.edges[1]).toBeCloseTo(edgeStart.y, 3);
    expect(moved.falloff[0]).toBeCloseTo(still.falloff[0] * 2, 4);
  });

  it("offsets a second figure's edge runs past the first figure's edges", () => {
    const first = figure([shadowed()]);
    const second = {
      ...figure([shadowed()], { ...IDENTITY_FOLDED_PLACEMENT, offset: { x: 300, y: 0 } }),
      id: 'f2',
    };
    const geo = cpFoldedToScene([first, second]).shadows;

    expect(geo?.edgeCount).toBe(2);
    expect(geo?.edgeRange[0]).toBe(0);
    expect(geo?.edgeRange[6 * 2]).toBe(1);
  });

  it('fades the shadow with the figure', () => {
    const geo = cpFoldedToScene([figure([shadowed()])], () => 0.5).shadows;

    expect(geo?.falloff[1]).toBeCloseTo(0.1, 6);
  });

  it("shares the figure's depth stream, so it lands between its fills and its edges", () => {
    const geo = cpFoldedToScene([figure([paper, shadowed()])]);
    const fillDepth = geo.fills.depth?.[0] ?? 0;
    const shadowDepth = geo.shadows?.depth[0] ?? 0;

    expect(shadowDepth).toBeGreaterThan(fillDepth);
  });

  it('keeps a solid fill uniform', () => {
    const geo = cpFoldedToScene([
      figure([
        {
          sequence: 0,
          kind: 'fill_polygon',
          style: {
            paint: solid(0, 0, 255, 128),
            stroke: { kind: 'none' },
            antialias: 'default',
          },
          geometry: {
            kind: 'polygon',
            points: [
              { x: 0, y: 0 },
              { x: 10, y: 0 },
              { x: 10, y: 10 },
            ],
          },
        },
      ]),
    ]);

    const alphas = new Set<number>();
    for (let i = 3; i < geo.fills.color.length; i += 4) alphas.add(geo.fills.color[i]);
    // Colours round-trip through a Float32Array, so compare with tolerance.
    expect(alphas.size).toBe(1);
    expect([...alphas][0]).toBeCloseTo(128 / 255, 6);
  });
});

/**
 * A 3D figure's stored picture, drawn by the same channel as a flat figure's
 * kernel stream.
 *
 * The scene is already in the figure's local user space (`folded3dStoredScene`
 * puts it there), so nothing here maps coordinates — what is under test is the
 * ink: a face's fill is its side's paper under its shade, a line's stroke is
 * its role's pen, and both come from the very functions the SVG painter uses.
 */
describe('a stored PaperScene', () => {
  const FRONT_TRIANGLE: PaperFaceItem = {
    kind: 'face',
    face: 0,
    side: 'front',
    rings: [
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
    ],
    shade: 1,
    hidden: false,
  };

  const MOUNTAIN: PaperLineItem = {
    kind: 'line',
    role: 'mountain',
    a: [0, 0],
    b: [10, 10],
    onBoundary: [false, false],
    hidden: false,
  };

  function scene(items: PaperItem[], sheet = 100): PaperScene {
    return { bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 }, sheet, items };
  }

  function sceneFigure(items: PaperItem[], sheet = 100): OristudioCpFoldedFigureEntry {
    return { ...figure([]), renderSnapshot: null, scene: scene(items, sheet) };
  }

  const style = (overrides: Partial<PaperStyle> = {}): PaperStyle => ({
    ...DEFAULT_PAPER_STYLE,
    ...overrides,
  });

  it('draws, where a figure with neither picture draws nothing', () => {
    const drawn = cpFoldedToScene(
      [sceneFigure([FRONT_TRIANGLE, MOUNTAIN])],
      undefined,
      undefined,
      undefined,
      () => style()
    );
    expect(drawn.fills.count).toBe(3);
    expect(drawn.strokes.count).toBe(1);

    const blank = cpFoldedToScene([{ ...figure([]), renderSnapshot: null }]);
    expect(blank.fills.count).toBe(0);
    expect(blank.strokes.count).toBe(0);
  });

  // A 3D figure draws every fold as an edge (Phase 9): its mountain-role line
  // takes the edge pen, whatever the mountain pen says.
  it('fills each face with its own side’s paper, and strokes a fold with the edge pen', () => {
    const back: PaperFaceItem = { ...FRONT_TRIANGLE, face: 1, side: 'back' };
    const custom = style({
      paper: { front: '#ff0000', back: '#0000ff' },
      edges: { ...DEFAULT_PAPER_STYLE.edges, color: '#00ff00', width: 3 },
      mountainFolds: { ...DEFAULT_PAPER_STYLE.mountainFolds, color: '#ff00ff', width: 5 },
    });
    const drawn = cpFoldedToScene(
      [sceneFigure([FRONT_TRIANGLE, back, MOUNTAIN])],
      undefined,
      // Ignored for a scene: its lines already carry their role's pen in pt.
      () => 9,
      undefined,
      () => custom
    );
    const fill = (vertex: number) => [...drawn.fills.color.slice(vertex * 4, vertex * 4 + 3)];
    expect(fill(0)).toEqual([1, 0, 0]);
    expect(fill(3)).toEqual([0, 0, 1]);
    expect([...drawn.strokes.color.slice(0, 3)]).toEqual([0, 1, 0]);
    expect(drawn.strokes.widthMul[0]).toBe(3);
  });

  it('strokes every line role it can be handed, a step’s instruction in the edge pen as any fold', () => {
    // A figure never draws an instruction, so its policy leaves the
    // diagram-crease pens out and they are its fold pens — the edge pen here.
    const custom = style({
      edges: { ...DEFAULT_PAPER_STYLE.edges, color: '#00ff00', width: 3 },
      mountainDiagramCreases: {
        ...DEFAULT_PAPER_STYLE.mountainDiagramCreases,
        color: '#ff00ff',
        width: 5,
      },
      valleyDiagramCreases: {
        ...DEFAULT_PAPER_STYLE.valleyDiagramCreases,
        color: '#ff00ff',
        width: 5,
      },
    });
    const lines = (['diagram-mountain', 'diagram-valley'] as const).map((role): PaperLineItem => ({
      ...MOUNTAIN,
      role,
    }));
    const drawn = cpFoldedToScene(
      [sceneFigure(lines)],
      undefined,
      undefined,
      undefined,
      () => custom
    );
    expect(drawn.strokes.count).toBe(2);
    for (let i = 0; i < 2; i += 1) {
      expect([...drawn.strokes.color.slice(i * 4, i * 4 + 3)]).toEqual([0, 1, 0]);
      expect(drawn.strokes.widthMul[i]).toBe(3);
    }
  });

  it('strokes a face’s own outline over its fill, as the lines it stands for', () => {
    const outlined: PaperFaceItem = { ...FRONT_TRIANGLE, outline: 'edge' };
    const custom = style({ edges: { ...DEFAULT_PAPER_STYLE.edges, color: '#00ff00', width: 3 } });
    const drawn = cpFoldedToScene(
      [sceneFigure([outlined])],
      undefined,
      undefined,
      undefined,
      () => custom
    );
    expect(drawn.fills.count).toBe(3);
    expect(drawn.strokes.count).toBe(3);
    for (let i = 0; i < 3; i += 1) {
      expect([...drawn.strokes.color.slice(i * 4, i * 4 + 3)]).toEqual([0, 1, 0]);
      expect(drawn.strokes.widthMul[i]).toBe(3);
      // At the face's own depth, which the depth test passes over its fill.
      expect(drawn.strokes.depth![i]).toBe(drawn.fills.depth![0]);
    }

    const unseen = cpFoldedToScene(
      [sceneFigure([{ ...outlined, outline: 'aux' }])],
      undefined,
      undefined,
      undefined,
      () => style({ auxCreases: { ...DEFAULT_PAPER_STYLE.auxCreases, visible: false } })
    );
    expect(unseen.fills.count).toBe(3);
    expect(unseen.strokes.count).toBe(0);
  });

  it('shades a face rather than painting its side flat', () => {
    const lit: PaperFaceItem = { ...FRONT_TRIANGLE, shade: 0.5 };
    const drawn = cpFoldedToScene([sceneFigure([lit])], undefined, undefined, undefined, () =>
      style({ paper: { front: '#ffffff', back: '#000000' } })
    );
    expect(drawn.fills.color[0]).toBeLessThan(1);
    expect(drawn.fills.color[0]).toBeGreaterThan(0);
  });

  it('leaves out what nothing shows, and what the style has no pen for', () => {
    const buried: PaperFaceItem = { ...FRONT_TRIANGLE, face: 4, hidden: true };
    const aux: PaperLineItem = { ...MOUNTAIN, role: 'aux' };
    const hiddenLine: PaperLineItem = { ...MOUNTAIN, hidden: true };
    const items = [FRONT_TRIANGLE, buried, aux, hiddenLine, MOUNTAIN];
    const drawn = cpFoldedToScene([sceneFigure(items)], undefined, undefined, undefined, () =>
      style()
    );
    // One visible face; the two visible lines, aux included — the style shows
    // aux creases by default.
    expect(drawn.fills.count).toBe(3);
    expect(drawn.strokes.count).toBe(2);

    const noAux = cpFoldedToScene([sceneFigure(items)], undefined, undefined, undefined, () =>
      style({ auxCreases: { ...DEFAULT_PAPER_STYLE.auxCreases, visible: false } })
    );
    expect(noAux.strokes.count).toBe(1);
  });

  it('keeps every layer, translucent, under X-ray', () => {
    // The scene marks buried pieces and the canvas drops them — except under a
    // style the eye sees through, which is the one style that makes two
    // solutions of a figure look different (`foldedFigureCapabilities`). The
    // window draws it translucent, so an unwindowed figure has to as well.
    const buried: PaperFaceItem = { ...FRONT_TRIANGLE, face: 4, hidden: true };
    const hiddenLine: PaperLineItem = { ...MOUNTAIN, hidden: true };
    const items = [FRONT_TRIANGLE, buried, MOUNTAIN, hiddenLine];
    const drawn = (displayStyle: OristudioCpFoldedFigureEntry['displayStyle']) =>
      cpFoldedToScene(
        [{ ...sceneFigure(items), displayStyle }],
        undefined,
        undefined,
        undefined,
        () => style()
      );

    const opaque = drawn('Paper5');
    expect(opaque.fills.count).toBe(3);
    expect(opaque.fills.color[3]).toBe(1);
    expect(opaque.strokes.count).toBe(1);

    const xray = drawn('Transparent3');
    expect(xray.fills.count).toBe(6);
    expect(xray.fills.color[3]).toBeCloseTo(TRANSPARENT_FACE_ALPHA, 6);
    expect(xray.strokes.count).toBe(2);
  });

  it('cuts a face’s holes out of it', () => {
    const withHole: PaperFaceItem = {
      ...FRONT_TRIANGLE,
      rings: [
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
        ],
        [
          [2, 2],
          [8, 2],
          [8, 8],
          [2, 8],
        ],
      ],
    };
    const solidSquare: PaperFaceItem = { ...withHole, rings: [withHole.rings[0]!] };
    const holed = cpFoldedToScene([sceneFigure([withHole])], undefined, undefined, undefined, () =>
      style()
    );
    const whole = cpFoldedToScene(
      [sceneFigure([solidSquare])],
      undefined,
      undefined,
      undefined,
      () => style()
    );
    // A ring of holes is more triangles and less area, never one quad.
    expect(holed.fills.count).toBeGreaterThan(whole.fills.count);
  });

  it('fills a face’s rings as one even-odd set: pieces, holes, and islands in holes', () => {
    const square = (x: number, y: number, side: number): [number, number][] => [
      [x, y],
      [x + side, y],
      [x + side, y + side],
      [x, y + side],
    ];
    const area = (rings: [number, number][][]) => {
      const { fills } = cpFoldedToScene(
        [sceneFigure([{ ...FRONT_TRIANGLE, rings }])],
        undefined,
        undefined,
        undefined,
        () => style()
      );
      let total = 0;
      for (let v = 0; v + 2 < fills.count; v += 3) {
        const [ax, ay, bx, by, cx, cy] = fills.position.slice(v * 2, v * 2 + 6);
        total += Math.abs((bx! - ax!) * (cy! - ay!) - (cx! - ax!) * (by! - ay!)) / 2;
      }
      return total;
    };
    // Two pieces that share an edge — a flat figure's face on top of two
    // neighbouring subfaces — are both filled, not one read as the other's hole.
    expect(area([square(0, 0, 10), square(10, 0, 10)])).toBeCloseTo(200, 6);
    // A holed piece, a separate piece, and an island inside the hole.
    expect(
      area([square(0, 0, 10), square(2, 2, 6), square(20, 0, 10), square(4, 4, 2)])
    ).toBeCloseTo(100 - 36 + 100 + 4, 6);
  });

  it('erodes a line back from the boundary, as the painter does', () => {
    const onBoundary: PaperLineItem = { ...MOUNTAIN, onBoundary: [true, true] };
    const eroded = cpFoldedToScene(
      [sceneFigure([onBoundary], 100)],
      undefined,
      undefined,
      undefined,
      () => style({ erode: 0.02 })
    );
    expect(eroded.strokes.count).toBe(1);
    expect(eroded.strokes.a[0]).toBeGreaterThan(0);
    expect(eroded.strokes.b[0]).toBeLessThan(10);
  });

  it('leaves out an aux crease too short to read as a line, as the figure’s file does', () => {
    // A sheet of 1000: 7.5 is the shortest. One crease 7 long, and the two pieces, 5 and 4, of one 9 long.
    const aux = (a: ScenePoint, b: ScenePoint): PaperLineItem => ({
      ...MOUNTAIN,
      role: 'aux',
      a,
      b,
    });
    const items = [aux([0, 2], [7, 2]), aux([0, 4], [5, 4]), aux([5, 4], [9, 4]), MOUNTAIN];
    const drawn = cpFoldedToScene([sceneFigure(items, 1000)], undefined, undefined, undefined, () =>
      style()
    );
    expect(drawn.strokes.count).toBe(3);
    const { svg } = paperSceneToSvg(scene(items, 1000), style(), DEFAULT_PAPER_PAGE, 'figure');
    expect(svg.match(/<line /g)).toHaveLength(3);
  });

  it('boxes and pivots a framed figure on its frame, not on the picture inside it', () => {
    // The same answer as a snapshot-backed figure's: the frame is a window onto
    // the model and does not move as the model turns inside it.
    const framed = { ...sceneFigure([FRONT_TRIANGLE]), frameRadius: 5 };
    const turned = {
      ...framed,
      scene: scene([
        {
          ...FRONT_TRIANGLE,
          rings: [
            [
              [-3, -3],
              [40, 1],
              [2, 40],
            ],
          ],
        },
      ]),
    };
    expect(foldedFigureBox(framed)).toEqual(foldedFigureBox(turned));
    expect(foldedFigureBox(framed)?.center).toEqual(cpModelToSvg({ x: 0, y: 0 }));
  });

  it('re-inks without re-triangulating, and re-triangulates when the ink moves a vertex', () => {
    const entry = sceneFigure([MOUNTAIN], 100);
    const red = style({ edges: { ...DEFAULT_PAPER_STYLE.edges, color: '#ff0000' } });
    const first = foldedSceneLocalGeometry(entry.scene!, style());
    expect(foldedSceneLocalGeometry(entry.scene!, style())).toBe(first);
    // A fresh style object of equal value is the common case — the effective
    // style is a merge, so identity would miss on every frame.
    expect(foldedSceneLocalGeometry(entry.scene!, red)).not.toBe(first);
  });

  /** Every role a scene can hand the channel, one line each, in this order. */
  const ROLES = [
    'edge',
    'mountain',
    'valley',
    'diagram-mountain',
    'diagram-valley',
    'diagram-hidden',
    'aux',
  ] as const;

  /** A style with a pen of its own, dashed or not, for every role. */
  const everyPenOwn = (): PaperStyle =>
    style({
      edges: { width: 0.9, color: '#101010', dash: null, cap: 'butt' },
      mountainFolds: { width: 1.1, color: '#a00000', dash: null, cap: 'butt' },
      valleyFolds: { width: 0.7, color: '#0000a0', dash: [3, 1], cap: 'butt' },
      mountainDiagramCreases: { width: 1.3, color: '#c04000', dash: [8, 2, 1, 2], cap: 'butt' },
      valleyDiagramCreases: { width: 1.2, color: '#0040c0', dash: [4, 2], cap: 'butt' },
      auxCreases: {
        visible: true,
        pen: { width: 0.4, color: '#808080', dash: [1, 1], cap: 'butt' },
      },
    });

  it('reads the style as the surface it is told, the folded figure’s unless told', () => {
    const lines = ROLES.map((role, i): PaperLineItem => ({
      ...MOUNTAIN,
      role,
      a: [0, i],
      b: [10, i],
    }));
    const custom = everyPenOwn();
    const asFigure = foldedSceneLocalGeometry(scene(lines), custom);
    const asStep = foldedSceneLocalGeometry(scene(lines), custom, {
      policy: PAPER_STYLE_POLICIES.fold,
    });
    const colours = (geometry: { strokeColor: Float32Array }) =>
      ROLES.map((_, i) => unitRgbToHex([...geometry.strokeColor.slice(i * 4, i * 4 + 3)] as Vec3));
    // A figure draws every fold and instruction as an edge; a step in its own pens.
    expect(colours(asFigure)).toEqual([
      '#101010',
      '#101010',
      '#101010',
      '#101010',
      '#101010',
      '#101010',
      '#808080',
    ]);
    expect(colours(asStep)).toEqual([
      '#101010',
      '#a00000',
      '#0000a0',
      '#c04000',
      '#0040c0',
      '#101010',
      '#808080',
    ]);
  });

  it('strokes each role in the colour and width the painter writes, under the fold policy', () => {
    const lines = ROLES.map((role, i): PaperLineItem => ({
      ...MOUNTAIN,
      role,
      a: [0, i],
      b: [10, i],
    }));
    const custom = everyPenOwn();
    const fold = PAPER_STYLE_POLICIES.fold;
    const canvas = foldedSceneLocalGeometry(scene(lines), custom, { policy: fold });
    // The painter is handed the style as the surface draws it, which is the
    // export target's `paintStyle`.
    const { svg } = paperSceneToSvg(
      scene(lines),
      surfacePaperStyle(custom, fold),
      DEFAULT_PAPER_PAGE
    );
    const painted = [
      ...svg.matchAll(/<line [^>]*stroke="(#[0-9a-f]{6})" stroke-width="([\d.]+)"/g),
    ];
    expect(painted).toHaveLength(ROLES.length);
    expect(canvas.strokeA.length / 2).toBe(ROLES.length);
    painted.forEach(([, colour, width], i) => {
      expect(unitRgbToHex([...canvas.strokeColor.slice(i * 4, i * 4 + 3)] as Vec3), ROLES[i]).toBe(
        colour
      );
      // The painter's page is in pt, and a canvas stroke's multiplier is pt.
      expect(canvas.strokeWidthMul[i], ROLES[i]).toBeCloseTo(Number(width), 2);
    });
  });

  describe('per-face ink', () => {
    const BURIED: PaperFaceItem = { ...FRONT_TRIANGLE, face: 4, hidden: true };
    const ON_BURIED: PaperLineItem = { ...MOUNTAIN, face: 4, hidden: true };
    const white = () => style({ paper: { front: '#ffffff', back: '#ffffff' } });
    const fillOf = (geometry: { fillColor: Float32Array }, vertex: number) => [
      ...geometry.fillColor.slice(vertex * 4, vertex * 4 + 4),
    ];

    it('lays a tint over one face’s paper at the tint’s alpha, and leaves the rest alone', () => {
      const other: PaperFaceItem = { ...FRONT_TRIANGLE, face: 1 };
      const drawn = foldedSceneLocalGeometry(scene([FRONT_TRIANGLE, other, MOUNTAIN]), white(), {
        faces: new Map([[1, { tint: [0, 0.5, 0.5, 0.5] }]]),
      });
      expect(fillOf(drawn, 0)).toEqual([1, 1, 1, 1]);
      // Half of white, half of teal: drawn over the paper, never in its place.
      expect(fillOf(drawn, 3)).toEqual([0.5, 0.75, 0.75, 1]);
      // The lines on the paper keep their pen.
      const plain = foldedSceneLocalGeometry(scene([FRONT_TRIANGLE, other, MOUNTAIN]), white());
      expect([...drawn.strokeColor]).toEqual([...plain.strokeColor]);
    });

    it('draws one face translucent, and then what it was hiding', () => {
      const items = [BURIED, ON_BURIED, FRONT_TRIANGLE, MOUNTAIN];
      const opaque = foldedSceneLocalGeometry(scene(items), white(), {
        faces: new Map([[4, { tint: [0, 0.5, 0.5, 1] }]]),
      });
      // A tint alone reveals nothing: the paper over the buried face is opaque.
      expect(opaque.fillPos.length / 2).toBe(3);
      expect(opaque.strokeA.length / 2).toBe(1);

      const peeled = foldedSceneLocalGeometry(scene(items), white(), {
        faces: new Map([
          [0, { alpha: 0.4 }],
          [4, { tint: [0, 0.5, 0.5, 1] }],
        ]),
      });
      // Both faces and both lines, the buried face tinted under the peeled one.
      expect(peeled.fillPos.length / 2).toBe(6);
      expect(peeled.strokeA.length / 2).toBe(2);
      expect(fillOf(peeled, 0)).toEqual([0, 0.5, 0.5, 1]);
      expect(fillOf(peeled, 3)[3]).toBeCloseTo(0.4, 6);
    });

    it('keeps an override’s alpha over every face’s', () => {
      const drawn = foldedSceneLocalGeometry(scene([FRONT_TRIANGLE]), white(), {
        faceAlpha: 0.3,
        faces: new Map([[0, { alpha: 1 }]]),
      });
      expect(fillOf(drawn, 0)[3]).toBe(1);
    });

    it('hits the cache for an equal map built afresh, and misses for a changed one', () => {
      const once = scene([FRONT_TRIANGLE]);
      const ink = (alpha: number): FoldedSceneInk => ({
        faces: new Map([[0, { tint: [0, 1, 0, 0.5], alpha }]]),
      });
      const first = foldedSceneLocalGeometry(once, white(), ink(0.5));
      expect(foldedSceneLocalGeometry(once, white(), ink(0.5))).toBe(first);
      expect(foldedSceneLocalGeometry(once, white(), ink(0.6))).not.toBe(first);
      // The clip's tint is ink too: a new one draws anew.
      const clipped = (blue: number): FoldedSceneInk => ({
        faces: new Map([[0, { clipTint: [0, 0, blue, 0.5] }]]),
      });
      const second = foldedSceneLocalGeometry(once, white(), clipped(1));
      expect(foldedSceneLocalGeometry(once, white(), clipped(1))).toBe(second);
      expect(foldedSceneLocalGeometry(once, white(), clipped(0.5))).not.toBe(second);
    });

    it('fills a face’s pieces its clip reaches with the clip’s tint, and the rest of the face with its own', () => {
      // One face cut in two at its clip (`PaperFaceItem.clipped`), as the main-thread 3D picture cuts a fold's moving faces.
      const beyond: PaperFaceItem = { ...FRONT_TRIANGLE, clipped: true };
      const drawn = foldedSceneLocalGeometry(scene([FRONT_TRIANGLE, beyond]), white(), {
        faces: new Map([[0, { tint: [1, 0, 0, 0.5], clipTint: [0, 0, 1, 0.5] }]]),
      });
      expect(fillOf(drawn, 0)).toEqual([1, 0.5, 0.5, 1]);
      expect(fillOf(drawn, 3)).toEqual([0.5, 0.5, 1, 1]);
      // A face with no clip's tint fills its clipped pieces as the rest of it; one with only a clip's tint, only those.
      expect(pieceInk(new Map([[0, { tint: [1, 0, 0, 0.5] }]]), beyond)).toEqual({
        tint: [1, 0, 0, 0.5],
      });
      expect(pieceInk(new Map([[0, { clipTint: [0, 0, 1, 0.5] }]]), FRONT_TRIANGLE)).toEqual({
        clipTint: [0, 0, 1, 0.5],
      });
      const only = foldedSceneLocalGeometry(scene([FRONT_TRIANGLE, beyond]), white(), {
        faces: new Map([[0, { clipTint: [0, 0, 1, 0.5] }]]),
      });
      expect(fillOf(only, 0)).toEqual([1, 1, 1, 1]);
      expect(fillOf(only, 3)).toEqual([0.5, 0.5, 1, 1]);
    });
  });
});

/**
 * An Affine or Depth spread is a painter-ordered scene drawn in place of the
 * figure's snapshot. Under X-ray every layer's lines go over all of its
 * see-through fills, as the kernel's own X-ray stream and Default spread draw
 * them, and still under a figure drawn after it.
 */
describe('a spread figure’s painted scene', () => {
  const square = (face: number, x: number): PaperFaceItem => ({
    kind: 'face',
    face,
    side: 'front',
    rings: [
      [
        [x, 0],
        [x + 10, 0],
        [x + 10, 10],
        [x, 10],
      ],
    ],
    outline: 'edge',
    shade: 1,
    hidden: false,
  });
  // A crease on the lower layer, under the flap that covers it.
  const crease: PaperLineItem = {
    kind: 'line',
    role: 'aux',
    a: [7, 0],
    b: [7, 10],
    onBoundary: [false, false],
    face: 0,
    hidden: false,
  };
  const scene: PaperScene = {
    bounds: { minX: 0, minY: 0, maxX: 15, maxY: 10 },
    sheet: 100,
    items: [square(0, 0), crease, square(1, 5)],
  };
  const later = {
    ...figure([
      {
        sequence: 0,
        kind: 'fill_polygon',
        style: { paint: solid(255, 0, 0, 255), stroke: { kind: 'none' }, antialias: 'default' },
        geometry: {
          kind: 'polygon',
          points: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
          ],
        },
      },
    ]),
    id: 'later',
  };
  const drawn = (faceAlpha: number) =>
    cpFoldedToScene(
      [figure([]), later],
      undefined,
      undefined,
      undefined,
      () => DEFAULT_PAPER_STYLE,
      (entry): FoldedFigureSpreadPicture | null =>
        entry.id === 'f1' ? { kind: 'scene', scene, faceAlpha, pivot: { x: 0, y: 0 } } : null
    );
  /** The spread figure's two faces, then the later figure's triangle. */
  const SPREAD_FILL_VERTICES = 12;

  it('draws every layer’s lines over all its fills under X-ray, inside its own band', () => {
    const { fills, strokes } = drawn(0.4);
    // Both outlines and the crease between them.
    expect(strokes.count).toBe(9);
    const lines = Array.from(strokes.depth!);
    const own = Array.from(fills.depth!.slice(0, SPREAD_FILL_VERTICES));
    const after = Array.from(fills.depth!.slice(SPREAD_FILL_VERTICES));
    expect(Math.min(...lines)).toBeGreaterThanOrEqual(Math.max(...own));
    expect(Math.max(...lines)).toBeLessThan(Math.min(...after));
  });

  it('leaves Paper’s lower lines under the layer above them, as the painter does', () => {
    const { fills, strokes } = drawn(1);
    // The lower face's outline lies at its own fill's depth, under the flap's.
    expect(strokes.depth![0]).toBe(fills.depth![0]);
    expect(strokes.depth![0]).toBeLessThan(fills.depth![SPREAD_FILL_VERTICES - 1]!);
  });
});

describe('paperSceneToFoldedGeometry', () => {
  const face: PaperFaceItem = {
    kind: 'face',
    face: 0,
    side: 'back',
    rings: [
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
    ],
    outline: 'edge',
    shade: 1,
    hidden: false,
  };
  const valley: PaperLineItem = {
    kind: 'line',
    role: 'valley',
    a: [0, 0],
    b: [10, 10],
    onBoundary: [false, false],
    hidden: false,
  };
  const scene = (): PaperScene => ({
    bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
    sheet: 10,
    items: [face, valley],
  });

  it('draws a scene as the channel draws a figure holding it, unplaced', () => {
    const drawn = paperSceneToFoldedGeometry(scene(), DEFAULT_PAPER_STYLE);
    const asFigure = cpFoldedToScene(
      [{ ...figure([]), renderSnapshot: null, scene: scene() }],
      undefined,
      undefined,
      undefined,
      () => DEFAULT_PAPER_STYLE
    );
    expect([...drawn.fills.position]).toEqual([...asFigure.fills.position]);
    expect([...drawn.fills.color]).toEqual([...asFigure.fills.color]);
    expect([...drawn.fills.depth!]).toEqual([...asFigure.fills.depth!]);
    expect([...drawn.strokes.a]).toEqual([...asFigure.strokes.a]);
    expect([...drawn.strokes.b]).toEqual([...asFigure.strokes.b]);
    expect([...drawn.strokes.color]).toEqual([...asFigure.strokes.color]);
    expect([...drawn.strokes.widthMul]).toEqual([...asFigure.strokes.widthMul]);
    expect([...drawn.strokes.depth!]).toEqual([...asFigure.strokes.depth!]);
    expect(drawn.fills.count).toBe(6);
    // The outline's four edges and the valley.
    expect(drawn.strokes.count).toBe(5);
    expect(drawn.shadows).toBeUndefined();
  });

  it('inks it as told: the surface, and the faces', () => {
    const custom: PaperStyle = {
      ...DEFAULT_PAPER_STYLE,
      paper: { front: '#ffffff', back: '#000000' },
      valleyFolds: { ...DEFAULT_PAPER_STYLE.valleyFolds, color: '#0000ff', width: 2 },
    };
    const drawn = paperSceneToFoldedGeometry(scene(), custom, {
      policy: PAPER_STYLE_POLICIES.fold,
      faces: new Map([[0, { alpha: 0.5 }]]),
    });
    expect(drawn.fills.color[3]).toBe(0.5);
    // The valley is the scene's last item, so the last segment: its own pen.
    expect([...drawn.strokes.color.slice(16, 19)]).toEqual([0, 0, 1]);
    expect(drawn.strokes.widthMul[4]).toBe(2);
  });
});

/**
 * A dashed pen on the folded channel. The program draws a segment's pattern
 * from its start plus `dashPhase` user units, in CSS px runs (the frame scales
 * them by the dpr, as it scales a pt-wide stroke); the painter centres each
 * line's pattern on it. These check the first against the second.
 */
describe('dashes on the folded channel', () => {
  const line = (role: PaperLineItem['role'], y: number, length = 37): PaperLineItem => ({
    kind: 'line',
    role,
    a: [0, y],
    b: [length, y],
    onBoundary: [false, false],
    hidden: false,
  });
  const scene = (items: PaperItem[]): PaperScene => ({
    bounds: { minX: 0, minY: 0, maxX: 40, maxY: 10 },
    sheet: 40,
    items,
  });
  const pen = (width: number, color: Hex, dash: number[] | null): Pen => ({
    width,
    color,
    dash,
    cap: 'butt',
  });
  const STEP = { policy: PAPER_STYLE_POLICIES.fold };

  it('gives a dashed pen its runs, and a solid one none', () => {
    const style: PaperStyle = {
      ...DEFAULT_PAPER_STYLE,
      edges: pen(0.9, '#000000', null),
      valleyFolds: pen(1.5, '#0000ff', [4, 2]),
    };
    const { strokes } = paperSceneToFoldedGeometry(
      scene([line('edge', 0), line('valley', 5)]),
      style,
      STEP
    );
    // The valley's pen, 1.5 pt wide, as CSS px — started half way into its
    // first run, so that each line's pattern can be centred on it.
    const css = (pt: number) => pt * 1.5 * PT_TO_CSS_PX;
    expect(strokes.dashPatterns).toHaveLength(1);
    expect(strokes.dashPatterns![0]).toEqual(
      [css(2), css(2), css(2), 0].map((run) => expect.closeTo(run, 9))
    );
    expect([...strokes.dashSlot!]).toEqual([0, 1]);
    expect(strokes.dashPhase![0]).toBe(0);
    expect(strokes.dashPhase![1]).toBeCloseTo(-37 / 2, 5);

    const solid = paperSceneToFoldedGeometry(
      scene([line('edge', 0), line('valley', 5)]),
      DEFAULT_PAPER_STYLE,
      STEP
    );
    expect(solid.strokes.dashPatterns).toBeUndefined();
    expect(solid.strokes.dashSlot).toBeUndefined();
    expect(solid.strokes.dashPhase).toBeUndefined();
  });

  it('dashes each role where the painter does, at the size the file is', () => {
    const custom: PaperStyle = {
      ...DEFAULT_PAPER_STYLE,
      edges: pen(0.9, '#101010', null),
      mountainFolds: pen(1.1, '#a00000', [6, 2, 1, 2]),
      valleyFolds: pen(0.7, '#0000a0', [3]),
      mountainDiagramCreases: pen(1.3, '#c04000', [8, 2, 1, 2]),
      valleyDiagramCreases: pen(1.2, '#0040c0', [4, 2]),
      auxCreases: { visible: true, pen: pen(0.4, '#808080', [1, 1]) },
    };
    const roles = [
      'mountain',
      'valley',
      'diagram-mountain',
      'diagram-valley',
      'diagram-hidden',
      'aux',
    ] as const;
    const lines = roles.map((role, i) => line(role, i, 23 + 3.1 * i));
    const canvas = paperSceneToFoldedGeometry(scene(lines), custom, STEP).strokes;
    const { svg } = paperSceneToSvg(
      scene(lines),
      surfacePaperStyle(custom, PAPER_STYLE_POLICIES.fold),
      DEFAULT_PAPER_PAGE
    );
    const painted = [
      ...svg.matchAll(
        /<line x1="([\d.]+)" y1="[\d.]+" x2="([\d.]+)" [^>]*stroke-dasharray="([\d. ]+)" stroke-dashoffset="([\d.]+)"/g
      ),
    ];
    expect(painted).toHaveLength(roles.length);
    painted.forEach(([, x1, x2, dasharray, dashoffset], i) => {
      const lengthPt = Number(x2) - Number(x1);
      const sceneLength = lines[i]!.b[0] - lines[i]!.a[0];
      // Drawn at the file's size: a scene unit is the page's pt, as CSS px.
      const cssPerUnit = (lengthPt / sceneLength) * PT_TO_CSS_PX;
      const slot = canvas.dashSlot![i]!;
      expect(slot, roles[i]).toBeGreaterThan(0);
      const pattern = canvas.dashPatterns![slot - 1]!;
      const phaseCss = canvas.dashPhase![i]! * cssPerUnit;
      const svgRuns = dasharray.split(' ').map(Number);
      let compared = 0;
      for (let k = 0; k < 400; k += 1) {
        const atPt = ((k + 0.5) / 400) * lengthPt;
        // Off the painter's run ends, where its two-decimal attributes round.
        if (nearRunEnd(svgRuns, atPt + Number(dashoffset), 0.02)) continue;
        compared += 1;
        expect(inPattern(pattern, atPt * PT_TO_CSS_PX + phaseCss), `${roles[i]} at ${atPt}pt`).toBe(
          inPattern(svgRuns, atPt + Number(dashoffset))
        );
      }
      expect(compared, roles[i]).toBeGreaterThan(300);
    });
  });

  it('starts a pattern too long to centre at each line’s start', () => {
    const long: PaperStyle = {
      ...DEFAULT_PAPER_STYLE,
      valleyFolds: pen(1, '#0000ff', [3, 1, 1, 1, 1, 1]),
    };
    const { strokes } = paperSceneToFoldedGeometry(scene([line('valley', 0)]), long, STEP);
    expect(strokes.dashPatterns![0]).toEqual(
      [3, 1, 1, 1, 1, 1].map((run) => expect.closeTo(run * PT_TO_CSS_PX, 9))
    );
    expect(strokes.dashPhase![0]).toBe(0);
  });

  it('draws past the program’s six patterns solid', () => {
    // Seven roles, seven different dashes: the last to come is drawn solid.
    const seven: PaperStyle = {
      ...DEFAULT_PAPER_STYLE,
      edges: pen(1, '#000000', [1, 3]),
      mountainFolds: pen(1, '#000000', [2, 3]),
      valleyFolds: pen(1, '#000000', [3, 3]),
      mountainDiagramCreases: pen(1, '#000000', [4, 3]),
      valleyDiagramCreases: pen(1, '#000000', [5, 3]),
      auxCreases: { visible: true, pen: pen(1, '#000000', [6, 3]) },
    };
    const roles = [
      'edge',
      'mountain',
      'valley',
      'diagram-mountain',
      'diagram-valley',
      'diagram-hidden',
      'aux',
    ] as const;
    const { strokes } = paperSceneToFoldedGeometry(
      scene(roles.map((role, i) => line(role, i))),
      seven,
      STEP
    );
    expect(strokes.dashPatterns).toHaveLength(6);
    expect([...strokes.dashSlot!]).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(strokes.dashPhase![6]).toBe(0);
  });

  it('shares one table between figures, and scales a phase with its figure', () => {
    const dashed: PaperStyle = { ...DEFAULT_PAPER_STYLE, edges: pen(1, '#000000', [4, 2]) };
    const holding = (id: string, scale: number): OristudioCpFoldedFigureEntry => ({
      ...figure([], { ...IDENTITY_FOLDED_PLACEMENT, scale }),
      id,
      renderSnapshot: null,
      scene: scene([line('edge', 0, 20)]),
    });
    const { strokes } = cpFoldedToScene(
      [holding('f1', 1), holding('f2', 2)],
      undefined,
      undefined,
      undefined,
      () => dashed
    );
    expect(strokes.dashPatterns).toHaveLength(1);
    expect([...strokes.dashSlot!]).toEqual([1, 1]);
    expect(strokes.dashPhase![0]).toBeCloseTo(-10, 5);
    // Twice the size, so twice the length: still half of it before the start.
    expect(strokes.dashPhase![1]).toBeCloseTo(-20, 5);
  });

  it('dashes nothing of a 3D figure under the Default and Diagram presets', () => {
    // A figure draws its folds and instructions in the edge pen, solid in
    // both: the channel uploads exactly what it did before it could dash.
    const roles = [
      'edge',
      'mountain',
      'valley',
      'diagram-mountain',
      'diagram-valley',
      'aux',
    ] as const;
    for (const id of ['default', 'diagram'] as const) {
      const { strokes } = cpFoldedToScene(
        [
          {
            ...figure([]),
            renderSnapshot: null,
            scene: scene(roles.map((role, i) => line(role, i))),
          },
        ],
        undefined,
        undefined,
        undefined,
        () => builtInPaperPreset(id).style
      );
      expect(strokes.count, id).toBe(roles.length);
      expect(strokes.dashPatterns, id).toBeUndefined();
      expect(strokes.dashSlot, id).toBeUndefined();
    }
  });
});

/** Whether `at` falls in an "on" run of `runs`, as SVG and the stroke program both read a pattern. */
function inPattern(runs: readonly number[], at: number): boolean {
  const pattern = runs.length % 2 === 1 ? [...runs, ...runs] : runs;
  const period = pattern.reduce((sum, run) => sum + run, 0);
  if (!(period > 0)) return true;
  let t = ((at % period) + period) % period;
  for (let i = 0; i < pattern.length; i += 1) {
    if (t < pattern[i]!) return i % 2 === 0;
    t -= pattern[i]!;
  }
  return true;
}

/** Whether `at` lies within `tolerance` of a run boundary of `runs`. */
function nearRunEnd(runs: readonly number[], at: number, tolerance: number): boolean {
  const pattern = runs.length % 2 === 1 ? [...runs, ...runs] : runs;
  const period = pattern.reduce((sum, run) => sum + run, 0);
  const t = ((at % period) + period) % period;
  let edge = 0;
  for (const run of [0, ...pattern]) {
    edge += run;
    if (Math.abs(t - edge) < tolerance || Math.abs(t - edge + period) < tolerance) return true;
  }
  return false;
}
