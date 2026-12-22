import { describe, expect, it } from 'vitest';
import { TINT } from '../../cp-workspace/renderer/fillTint';
import type { Rgba } from '../../cp-workspace/renderer/types';
import type { Point } from '../../lib/geometry';
import type { FoldHit, FoldPickIndex } from '../canvas/foldPicking';
import type { Vec3 } from '../canvas/placed/foldPlacedCamera';
import type { FoldPlacedMap } from '../canvas/placed/foldPlacedMap';
import { foldPlacedToolFills } from '../canvas/placed/foldPlacedOverlays';
import { foldPlacedHitTest } from '../canvas/placed/foldPlacedPicking';
import {
  PRECREASE_ACROSS,
  RADII,
  RAISE,
  SQUARE,
  STANDING_POINT,
  available,
  landed,
  lookingFrom,
  picking,
  planeOfPoint,
  raised,
  type Raised,
} from '../canvas/placed/foldPlacedPicks.fixtures';
import type { FoldPrecreaseOp, SheetPoint } from '../document/foldSequenceDocument';
import type { FoldCollapseHeld } from '../engine/foldEngineIoWire';
import type { FoldScene } from '../engine/foldEngineWire';
import { flatScene } from '../engine/foldFlatScenes.fixtures';
import { collapseExistingHit } from './creaseCollapseInput';
import { collapsePieceIndex, type FoldCollapsePieceIndex } from './creaseCollapsePieces';
import {
  collapseHeldDotsPlaced,
  collapseHoldHitPlaced,
  collapseHoldPiecesPlaced,
  collapseHoldRegionsPlaced,
  collapseHoldTintPlaced,
  collapseLitPlaced,
  collapsePlanePieceIndex,
} from './creaseCollapsePlaced';

/**
 * Collapse on a 3D preview over the real bridge
 * (`implementation-plans/fold-collapse-fold-angles.md`, D8): the 3D picks'
 * fixture state stands in for the Collapse previewed — a square creased
 * across at y = ½, its right half raised to 90° about x = ½, its front
 * toward the half on the table — and the step on screen, which the pieces
 * are of, is the square creased along both lines, flat.
 *
 * - A click on the folded pane takes the crease where the frame drew it, on
 *   the plane under the pointer, read from the side of the paper the eye
 *   sees, and lights it there: the same stretches the crease pattern's hover
 *   lights on the model.
 * - The Hold still pin reads the engine's pieces on the picture's faces,
 *   holds the paper under a click on either pane, and lights the pieces on
 *   the model as the 3D pane's tool fills light faces, in the face-pick ink.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */

/** The step on screen's second crease: along the hinge the preview raises the right half about. */
const PRECREASE_DOWN: FoldPrecreaseOp = {
  kind: 'precrease',
  direction: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
};

/** An eye above the table on the table's side of the hinge, which sees the standing half's front. */
const EYE: Vec3 = [-0.8, -0.7, 1.2];
/** An eye past the standing half, which sees its back. */
const BEHIND: Vec3 = [0.8, -0.7, 1.2];

const FACE_PICK: Rgba = [0.65, 0.55, 0.98, 1];
const OUTLINE: Rgba = [1, 1, 1, 1];
const ACCENT: Rgba = [0.2, 0.5, 0.9, 0.8];

/** The preview in 3D, and the flat step on screen whose creases Collapse sets. */
async function setUp(): Promise<{ r: Raised; parent: FoldScene }> {
  // Raised by a point off the crease across it: a point on a crease lies in no one face.
  const r = await raised([PRECREASE_ACROSS], { ...RAISE, moving: [0.75, 0.6], on: [0.75, 0.6] });
  let state = landed(r.e.calls.sheet(SQUARE)).state;
  for (const op of [PRECREASE_ACROSS, PRECREASE_DOWN])
    state = landed(r.e.calls.step(state, op)).state;
  return { r, parent: flatScene(r.e.calls.scene(state)) };
}

/** The piece with these sheet ends, either way round. */
function pieceOf(index: FoldCollapsePieceIndex, a: SheetPoint, b: SheetPoint): number {
  const same = (p: SheetPoint, q: SheetPoint) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9;
  const found = index.pieces.findIndex(
    ({ sheet: [p, q] }) => (same(p, a) && same(q, b)) || (same(p, b) && same(q, a))
  );
  if (found < 0) throw new Error(`no piece ${a} – ${b}`);
  return found;
}

/** How far `p` lies from the segment `a`–`b`. */
function offSegment(p: Point, [a, b]: readonly [Point, Point]): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

const length = (strokes: readonly (readonly [Point, Point])[]) =>
  strokes.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0);

/** A click on the folded pane at `at`, as the canvas takes Collapse's on a 3D preview: on the plane under it. */
function clickFolded(
  map: FoldPlacedMap,
  r: Raised,
  at: Point,
  resolve: (index: FoldPickIndex) => FoldHit
): FoldHit | null {
  return foldPlacedHitTest(picking(r, map), 'folded', at, [], RADII.point, resolve);
}

describe.skipIf(!available)('Collapse on a 3D preview (the picks’ fixture, raised)', () => {
  it('takes the crease under the pointer where the frame drew it, on the plane under it, read from the side the eye sees', async () => {
    const { r, parent } = await setUp();
    const across = pieceOf(collapsePieceIndex(parent, parent), [0.5, 0.5], [1, 0.5]);
    for (const [eye, front] of [
      [EYE, true],
      [BEHIND, false],
    ] as const) {
      const map = r.mapAt(lookingFrom(eye));
      const standing = planeOfPoint(map, STANDING_POINT);
      // The crease across the standing half, where the pane draws it.
      const drawn: [Point, Point] = [
        map.sheetIn(standing, [0.5, 0.5])!,
        map.sheetIn(standing, [1, 0.5])!,
      ];
      const at = map.sheetIn(standing, [0.75, 0.5])!;
      const hit = clickFolded(map, r, at, (index) =>
        collapseExistingHit(
          collapsePlanePieceIndex(parent, index, map),
          'folded',
          at,
          RADII.line,
          false
        )
      );
      expect(hit?.collapse?.piece).toBe(across);
      // The letter a click sets is read as the eye sees the paper: its front, or from behind its back.
      expect(hit?.collapse?.frontUp).toBe(front);
      // Like every pick on a 3D state, it carries the plane it was made on.
      expect(hit?.pick?.placed?.plane).toBe(standing);
      // Lit where the pane draws it, all of it, as the eye sees the whole of it.
      const lit = hit!.collapse!.lit;
      expect(lit.length).toBeGreaterThan(0);
      for (const [a, b] of lit) {
        expect(offSegment(a, drawn)).toBeLessThan(1e-6);
        expect(offSegment(b, drawn)).toBeLessThan(1e-6);
      }
      expect(length(lit)).toBeCloseTo(length([drawn]), 6);
    }
  });

  it('lights on the model what the crease pattern’s hover sets through all layers, where the eye sees it, as a click on the model lights it', async () => {
    const { r, parent } = await setUp();
    const index = collapsePieceIndex(parent, parent);
    const across = pieceOf(index, [0.5, 0.5], [1, 0.5]);
    const onTable = pieceOf(index, [0, 0.5], [0.5, 0.5]);
    const map = r.mapAt(lookingFrom(EYE));
    const standing = planeOfPoint(map, STANDING_POINT);
    const at = map.sheetIn(standing, [0.75, 0.5])!;
    const clicked = clickFolded(map, r, at, (plane) =>
      collapseExistingHit(
        collapsePlanePieceIndex(parent, plane, map),
        'folded',
        at,
        RADII.line,
        false
      )
    );
    const hovered = collapseLitPlaced(map, index, across);
    expect(length(hovered)).toBeCloseTo(length(clicked!.collapse!.lit), 6);
    // With another set with it, each where the eye sees it: the table's crease on its own plane.
    const both = collapseLitPlaced(map, index, across, [{ piece: onTable }]);
    const table = planeOfPoint(map, [0.25, 0.5]);
    const tableDrawn: [Point, Point] = [
      map.sheetIn(table, [0, 0.5])!,
      map.sheetIn(table, [0.5, 0.5])!,
    ];
    expect(length(both)).toBeCloseTo(length(hovered) + length([tableDrawn]), 6);
    expect(
      both
        .slice(hovered.length)
        .every(([a, b]) => offSegment(a, tableDrawn) < 1e-6 && offSegment(b, tableDrawn) < 1e-6)
    ).toBe(true);
  });

  it('reads the paper held still on the picture’s faces, holds the paper under a click on either pane, and lights it on the model as the 3D pane’s fills light faces', async () => {
    const { r } = await setUp();
    const map = r.mapAt(lookingFrom(EYE));
    // The engine's pieces: the half on the table, held, and the standing half.
    const held: FoldCollapseHeld = {
      at: [0.25, 0.25],
      pieces: [
        [
          [0.25, 0.25],
          [0.25, 0.75],
        ],
        [
          [0.75, 0.25],
          [0.75, 0.75],
        ],
      ],
      piece: 0,
      root: 0,
    };
    const pieces = collapseHoldPiecesPlaced(map, r.scene, held)!;
    expect(pieces.faces.map((faces) => faces.length)).toEqual([2, 2]);
    expect(pieces.ids[1]).toEqual(pieces.faces[1]!.map((face) => r.scene.spatial.face_ids[face]));
    expect(pieces.heldFace).toBe(map.facesAt([0.25, 0.25])[0]);
    // A face the answer names no point in is paper another preview's: nothing is read.
    const partial = { ...held, pieces: [[[0.25, 0.25]], held.pieces[1]!] as SheetPoint[][] };
    expect(collapseHoldPiecesPlaced(map, r.scene, partial)).toBeNull();

    // A click on the standing half's paper on the folded pane holds that paper, on the plane under it.
    const standing = planeOfPoint(map, STANDING_POINT);
    const at = map.sheetIn(standing, [0.75, 0.25])!;
    const hit = clickFolded(map, r, at, (plane) => {
      const paper = collapseHoldHitPlaced(map, pieces, 'folded', at, plane);
      return paper
        ? { pane: 'folded', at, pick: null, collapseHold: paper }
        : { pane: 'folded', at, pick: null };
    });
    expect(hit?.collapseHold?.piece).toBe(1);
    expect(hit!.collapseHold!.sheet[0]).toBeCloseTo(0.75, 6);
    expect(hit!.collapseHold!.sheet[1]).toBeCloseTo(0.25, 6);
    // On the crease pattern, the sheet point under it; off the paper, nothing.
    expect(
      collapseHoldHitPlaced(map, pieces, 'crease-pattern', { x: 0.25, y: 0.75 }, null)
    ).toEqual({
      sheet: [0.25, 0.75],
      piece: 0,
    });
    expect(
      collapseHoldHitPlaced(map, pieces, 'crease-pattern', { x: 1.5, y: 0.5 }, null)
    ).toBeNull();
    // Read through another frame's map, the pieces name no face of this one: no piece lit.
    const other = r.mapAt(lookingFrom(BEHIND));
    expect(
      collapseHoldHitPlaced(other, pieces, 'crease-pattern', { x: 0.25, y: 0.75 }, null)
    ).toEqual({ sheet: [0.25, 0.75], piece: null });

    // On the model, the piece held picked and the one under the pointer lit, in the face-pick ink.
    const fills = foldPlacedToolFills(
      r.scene,
      { moving: null, targets: null, regions: collapseHoldTintPlaced(pieces, 1, FACE_PICK) },
      ACCENT
    );
    const ink = [FACE_PICK[0], FACE_PICK[1], FACE_PICK[2]];
    expect(fills).toEqual([
      { faces: pieces.faces[0], color: ink, mix: TINT.picked },
      { faces: pieces.faces[1], color: ink, mix: TINT.hover },
    ]);
    // The piece held under the pointer is lit once, as picked.
    expect(collapseHoldTintPlaced(pieces, 0, FACE_PICK).hovered).toEqual([]);
    // On the crease pattern, the pieces as a flat pane lights them; the model has none of its own.
    const regions = collapseHoldRegionsPlaced(pieces, FACE_PICK);
    expect(regions.folded).toBeUndefined();
    const sheetRegions = regions['crease-pattern']!;
    expect(sheetRegions).toMatchObject({ picked: 0, ink: FACE_PICK });
    expect(sheetRegions.polygons.map((rings) => rings.length)).toEqual([2, 2]);
    expect(sheetRegions.polygons[0]!.flat().every((p) => p.x <= 0.5 + 1e-9)).toBe(true);
    expect(
      sheetRegions.at({
        pane: 'crease-pattern',
        at,
        pick: null,
        collapseHold: { sheet: [0.75, 0.25], piece: 1 },
      })
    ).toBe(1);

    // Landed with the pin up: a dot in the middle of the face held, on the sheet and where the frame drew it.
    const dots = collapseHeldDotsPlaced(pieces, FACE_PICK, OUTLINE)!;
    expect(dots['crease-pattern']!.at.x).toBeCloseTo(0.25, 9);
    expect(dots['crease-pattern']!.at.y).toBeCloseTo(0.25, 9);
    const drawnAt = map.sheetOn(pieces.heldFace!, [0.25, 0.25])!;
    expect(dots.folded!.at.x).toBeCloseTo(drawnAt.x, 9);
    expect(dots.folded!.at.y).toBeCloseTo(drawnAt.y, 9);
    expect(dots.folded).toMatchObject({ radius: 4, fill: FACE_PICK, stroke: OUTLINE });
  });
});
