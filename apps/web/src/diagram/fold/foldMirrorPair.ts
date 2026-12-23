/**
 * The second pair a point-onto-point fold (O2) brings together, where the fold
 * is symmetric: the paper it folds has a mirror at right angles to the fold
 * line, through the middle of the line's stretch across the paper. Then the
 * mirror images of the two points meet too, exactly — a reflection in that
 * mirror and the fold's reflection in its line commute — and a diagram
 * circles both pairs and joins each with its own arrow (the plan's round 3,
 * "both pairs of a symmetric fold"): the top points of two flaps folded down
 * together, two points of a strip's edges folded up onto two crossings. A
 * mountain fold's arrow loops over each flap instead, joining neither pair
 * (`foldStepMarkPlan.ts`).
 *
 * Not a fold in half: one that moves {@link FOLDED_IN_HALF} of the paper the
 * picture draws or more — a sheet folded in half by its corners — keeps its
 * one pair, as it keeps its arrow plain. Designers seldom circle one at all,
 * and four circles and two arrows on it say one fold twice.
 *
 * Only a mirror the fold's own paper shares counts: every piece of the
 * picture the fold moves paper of, or lays that paper over, has its mirror
 * image among those pieces, as many layers stacked there. So the images are
 * the same kind of points as the pair they mirror — corners to corners,
 * crossings to crossings — whatever lies beside the fold, and paper that only
 * looks symmetric from the front keeps its one pair. A point on the mirror is
 * its own image: a corner folded to the middle has no second pair.
 *
 * Pure: no React, no store, no engine.
 */
import {
  applyIsometry,
  clipConvex,
  insideConvex,
  invertIsometry,
  lineThrough,
  polygonArea,
  polygonCentroid,
  sideOf,
} from '../../fold/canvas/foldCanvasGeometry';
import type { SheetPoint } from '../../fold/document/foldSequenceDocument';
import type { FoldScene } from '../../fold/engine/foldEngineWire';
import { ringContains, type FoldStateFrame } from '../../fold/sequence/foldStateFrame';
import type { Point } from '../../lib/geometry';
import { FOLDED_IN_HALF } from './foldArrowLooks';

/** A point of the paper where the state before the fold shows it, and the sheet point it is. */
export interface MirroredPoint {
  scene: Point;
  sheet: SheetPoint;
}

/** One pair a fold brings together: the point that moves and the point it lands on. */
export interface FoldPointPair {
  mover: MirroredPoint;
  target: MirroredPoint;
}

/** What the mirror pair is read off: the state the fold folds from, and what the fold does to it. */
export interface FoldMirrorReading {
  scene: FoldScene;
  frame: FoldStateFrame;
  /** Whether the fold moves the paper of a face of `scene`, on the side of its line that moves. */
  movesFace: (face: number) => boolean;
  /** Where the state the fold lands puts a sheet point, in the frame of the state it folds from; null where it shows none. */
  landedAt: (sheet: SheetPoint) => Point | null;
  /** How many layers lie over a sheet point at a scene point, as the viewer sees them. */
  layersOver: (sheet: SheetPoint, at: Point) => number;
}

/**
 * How near two points must be, as a share of the sheet, to be one: a
 * symmetric state's rounding.
 */
const MIRRORED = 1e-6;

/** The reflection in the mirror at right angles to the stretch `a`–`b`, through its middle; null for no stretch. */
export function mirrorAcross([a, b]: readonly [Point, Point]): ((at: Point) => Point) | null {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(length > 0)) return null;
  const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return (at) => {
    const t = (at.x - middle.x) * along.x + (at.y - middle.y) * along.y;
    return { x: at.x - 2 * t * along.x, y: at.y - 2 * t * along.y };
  };
}

/**
 * The pair the fold's mirror gives `pair` — the fold's line `stretch` across
 * the paper, as the engine's picture has it — or null where there is none:
 * the points lie on the mirror, the fold folds the paper in half, the paper
 * the fold works on is not symmetric across it, or the paper at the images
 * does not move and stay as the pair's does (see the module docs).
 */
export function foldMirrorPair(
  stretch: readonly [Point, Point],
  pair: FoldPointPair,
  reading: FoldMirrorReading
): FoldPointPair | null {
  const mirror = mirrorAcross(stretch);
  const fold = lineThrough(stretch[0], stretch[1]);
  if (!mirror || !fold) return null;
  const tolerance = MIRRORED * reading.scene.sheet;
  const [mover, target] = [mirror(pair.mover.scene), mirror(pair.target.scene)];
  if (distance(mover, pair.mover.scene) <= tolerance) return null;
  const keep = Math.sign(sideOf(fold, pair.mover.scene));
  if (keep === 0) return null;
  const pieces = worksOn(reading.scene, fold, keep, reading.movesFace, tolerance);
  const moving = pieces.reduce((sum, piece) => sum + (piece.moves ? piece.area : 0), 0);
  const paper = reading.scene.subfaces.reduce((sum, { polygon }) => sum + polygonArea(polygon), 0);
  if (!(moving < FOLDED_IN_HALF * paper)) return null;
  if (pieces.length === 0 || !symmetric(pieces, mirror, tolerance)) return null;
  // The paper at each image that lands on the target's image, as deep in its stack as the point it mirrors.
  const moved = paperAt(mover, pair.mover, target, reading, tolerance);
  const stays = moved ? paperAt(target, pair.target, target, reading, tolerance) : null;
  return moved && stays ? { mover: moved, target: stays } : null;
}

/** A piece of a region of the picture on one side of the fold line. */
interface Piece {
  polygon: Point[];
  centre: Point;
  area: number;
  layers: number;
  moves: boolean;
}

/**
 * The pieces of the picture of `scene` the fold `fold` works on: the regions'
 * parts on the side `keep` of its line it moves paper of, and their parts on
 * the other side that paper lands over.
 */
function worksOn(
  scene: FoldScene,
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  keep: number,
  movesFace: (face: number) => boolean,
  tolerance: number
): Piece[] {
  const pieces: (Piece & { kept: boolean })[] = [];
  for (const { polygon, faces_top_to_bottom } of scene.subfaces) {
    for (const kept of [true, false]) {
      const part = clipConvex(polygon, fold, (kept ? keep : -keep) as 1 | -1);
      const area = polygonArea(part);
      if (!(area > tolerance * scene.sheet)) continue;
      pieces.push({
        polygon: part,
        centre: polygonCentroid(part),
        area,
        layers: faces_top_to_bottom.length,
        moves: kept && faces_top_to_bottom.some(movesFace),
        kept,
      });
    }
  }
  const moving = pieces.filter((piece) => piece.moves);
  const across = (at: Point) => {
    const s = sideOf(fold, at);
    return { x: at.x - 2 * s * fold.n[0], y: at.y - 2 * s * fold.n[1] };
  };
  return pieces.filter(
    (piece) =>
      piece.moves ||
      (!piece.kept &&
        moving.some(({ polygon }) => insideConvex(polygon, across(piece.centre), tolerance)))
  );
}

/**
 * Whether `mirror` maps `pieces` onto one another: each onto one of them with
 * the same middle and area, within `tolerance`, as many layers stacked there,
 * and the fold moving its paper or not alike.
 */
function symmetric(
  pieces: readonly Piece[],
  mirror: (at: Point) => Point,
  tolerance: number
): boolean {
  const cell = Math.max(tolerance * 1e3, 1e-9);
  const key = (x: number, y: number) => `${x},${y}`;
  const byCentre = new Map<string, Piece[]>();
  for (const piece of pieces) {
    const at = key(Math.round(piece.centre.x / cell), Math.round(piece.centre.y / cell));
    byCentre.set(at, [...(byCentre.get(at) ?? []), piece]);
  }
  return pieces.every((piece) => {
    const centre = mirror(piece.centre);
    const [cx, cy] = [Math.round(centre.x / cell), Math.round(centre.y / cell)];
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (const other of byCentre.get(key(cx + dx, cy + dy)) ?? []) {
          if (
            other.layers === piece.layers &&
            other.moves === piece.moves &&
            distance(other.centre, centre) <= tolerance &&
            Math.abs(other.area - piece.area) <=
              MIRRORED * Math.max(other.area, piece.area) + tolerance * tolerance
          )
            return true;
        }
      }
    }
    return false;
  });
}

/**
 * The paper at the scene point `at` that the fold lands at `lands` — the
 * highest of it, the one fewest layers lie over: a corner of several folded
 * layers is a point of each — where as many layers lie over it as over
 * `like`, the point it mirrors; null otherwise.
 */
function paperAt(
  at: Point,
  like: MirroredPoint,
  lands: Point,
  { frame, landedAt, layersOver }: FoldMirrorReading,
  tolerance: number
): MirroredPoint | null {
  let highest: { sheet: SheetPoint; over: number } | null = null;
  for (const face of frame.faces) {
    const paper = applyIsometry(invertIsometry(face.toScene), at);
    const sheet: SheetPoint = [paper.x, paper.y];
    if (!ringContains(face.sheet, sheet)) continue;
    const landed = landedAt(sheet);
    if (!landed || distance(landed, lands) > tolerance) continue;
    const over = layersOver(sheet, at);
    if (!highest || over < highest.over) highest = { sheet, over };
  }
  return highest && highest.over === layersOver(like.sheet, like.scene)
    ? { scene: at, sheet: highest.sheet }
    : null;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
