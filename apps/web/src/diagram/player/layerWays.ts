/**
 * The layers of paper at rest, opened by whoever reads the diagram: by which of
 * the app's three kinds of spread, which way, and how far. What had to be solved
 * for that was solved as the diagram was recorded (`RecordedLayers`); the rest
 * is arithmetic on the paper's own vertices.
 *
 * Pure.
 */
import type { Mat3 } from '@treemaker/origami-simulator';
import { affineOpening, fitAffine, type Affine } from '../../cp-workspace/folded/affineOpening';
import {
  spreadUnit,
  type AffineSpreadOptions,
  type LayerSpreadOptions,
  type SpreadKeep,
  type SpreadKind,
} from '../../cp-workspace/folded/foldedLayerSpread';
import {
  DEFAULT_AFFINE_SPREAD,
  DEFAULT_CONNECTED_SPREAD,
  DEFAULT_DEPTH_SPREAD,
  REVEAL_RADIUS,
  SPREAD_AMOUNT_RANGE,
} from '../../cp-workspace/folded/layerSpreadSettings';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import type { Point } from '../../lib/geometry';
import type { PlanePoint, RecordedLayers, RecordedSpread, SheetPlace } from './recordedDiagram';

/**
 * How layers open toward a place on a pad as wide as 1 from its middle, x right
 * and y down as they are seen: where the near ones go (Default), or the deep
 * ones (Depth).
 */
export interface PointedWay {
  kind: 'connected' | 'depth';
  pad: PlanePoint;
}
/** How they open by Affine, in the app's own values: its axis is one of the unfolded sheet. */
export type AffineWay = Omit<AffineSpreadOptions, 'amount'>;
export type LayerWay = PointedWay | AffineWay;

/** Paper at rest, at one of its ends, and how it is seen. */
export interface RestingPaper {
  paper: FoldMovingPaper;
  atEnd: boolean;
  layers: RecordedLayers;
  /** Its frame to the view's: x right, y up, z toward the eye. */
  rotation: Mat3;
}

/** The start of each kind, as the app has it where no earlier picture says otherwise. */
export const STARTS: Readonly<Record<SpreadKind, LayerSpreadOptions>> = {
  connected: DEFAULT_CONNECTED_SPREAD,
  affine: DEFAULT_AFFINE_SPREAD,
  depth: DEFAULT_DEPTH_SPREAD,
};

/** How far apart layers are is a share of the most that the app lets a kind of spread have them. */
export const amountAt = (kind: SpreadKind, apart: number) => SPREAD_AMOUNT_RANGE[kind].max * apart;
export const apartOf = ({ kind, amount }: LayerSpreadOptions) =>
  amount / SPREAD_AMOUNT_RANGE[kind].max;

/** The least of the solved heights that is kept: enough to say which layer is nearer. */
export const LEAST_THICKNESS = 0.03;
/** How much of those heights is open, whichever way the layers go: as much as Default opens. */
export const thicknessAt = (apart: number) =>
  Math.max(LEAST_THICKNESS, amountAt('connected', apart));

/** Whether any of it lies on other paper. */
export const isStacked = ({ deep }: RecordedLayers) =>
  deep.some((side) => side.some((level) => level > 0));

/** Whether the reader sees the front of the model. */
export const showsFront = ({
  layers: { up },
  rotation,
}: {
  layers: Pick<RecordedLayers, 'up'>;
  rotation: Mat3;
}) => rotation[8] * up > 0;

/** The panel that holds still, for Affine to keep what is asked; null where none is known to. */
export type HeldBy = (keep: SpreadKeep) => number | null;

/**
 * Where the paper's own front has what the app keeps. The app means the front of
 * the model in a picture of it (`isFront`), which need not be the paper's: one
 * folded from a crease pattern has it where it is seen from in front.
 */
export const keptSide = (
  resting: Parameters<typeof showsFront>[0],
  isFront: boolean,
  keep: SpreadKeep
): SpreadKeep => {
  if (showsFront(resting) === isFront) return keep;
  return keep === 'top' ? 'bottom' : 'top';
};

/** What keeps still on a paper: in the way of its author's picture, `held`, what that does. */
export function heldOn(
  resting: RestingPaper,
  { held, isFront }: Pick<RecordedSpread, 'held' | 'isFront'>
): HeldBy {
  return (keep) => {
    const theirs = held?.keep === keep ? panelAt(resting.paper, held.at) : null;
    return theirs ?? resting.layers.holds[keptSide(resting, isFront, keep)];
  };
}

/** The way that a spread of the app's goes, without how far. */
export function wayOf(spread: LayerSpreadOptions): LayerWay {
  if (spread.kind === 'affine') {
    const { kind, keep, skew, axisDeg } = spread;
    return { kind, keep, skew, axisDeg };
  }
  if (spread.kind === 'depth') return { kind: 'depth', pad: spreadUnit(spread.toward) };
  const [x, y] = spread.reveal;
  return { kind: 'connected', pad: [x / REVEAL_RADIUS.max, y / REVEAL_RADIUS.max] };
}

/** How near the middle of the pad the pointer is at the middle. */
const MIDDLE = 0.08;

/** The way with the pad pointed at somewhere else. Depth has a direction and nothing more. */
export function pointedTo(way: PointedWay, [x, y]: PlanePoint): PointedWay {
  const long = Math.hypot(x, y);
  if (way.kind === 'depth') return long < 0.01 ? way : { ...way, pad: [x / long, y / long] };
  if (long < MIDDLE) return { ...way, pad: [0, 0] };
  const reach = Math.min(1, long) / long;
  return { ...way, pad: [x * reach, y * reach] };
}

/** Where a paper's vertices at one of its ends begin in its `places`. */
const firstPlace = ({ places, sheet }: FoldMovingPaper, atEnd: boolean) =>
  atEnd ? places.length - 1.5 * sheet.length : 0;

/** A vertex on the crease pattern, where y goes down. */
const onPattern = ({ sheet }: FoldMovingPaper, v: number): Point => ({
  x: sheet[2 * v]!,
  y: -sheet[2 * v + 1]!,
});

/** From the crease pattern to where a panel lies. */
function liesOnSheet({ paper, atEnd }: RestingPaper, panel: number): Affine | null {
  const { places } = paper;
  const first = firstPlace(paper, atEnd);
  const corners = cornersOf(paper, panel);
  return fitAffine(
    corners.map((v) => onPattern(paper, v)),
    corners.map((v) => ({ x: places[first + 3 * v]!, y: places[first + 3 * v + 1]! }))
  );
}

/** The sides of the sheet: where its shares are of. */
function sheetSides({ sheet }: FoldMovingPaper) {
  const [low, high] = [
    [Infinity, Infinity],
    [-Infinity, -Infinity],
  ];
  sheet.forEach((value, k) => {
    low[k % 2] = Math.min(low[k % 2]!, value);
    high[k % 2] = Math.max(high[k % 2]!, value);
  });
  return { left: low[0]!, right: high[0]!, bottom: low[1]!, top: high[1]! };
}

/** A point of the unfolded sheet, as a share of it. */
export function sheetPlaceOf(paper: FoldMovingPaper, [x, y]: PlanePoint): SheetPlace {
  const { left, right, bottom, top } = sheetSides(paper);
  return [(x - left) / (right - left), (top - y) / (top - bottom)];
}

/** And back. */
export function sheetPointAt(paper: FoldMovingPaper, [across, down]: SheetPlace): PlanePoint {
  const { left, right, bottom, top } = sheetSides(paper);
  return [left + across * (right - left), top - down * (top - bottom)];
}

/** The panel at a place of the sheet. */
export function panelAt(paper: FoldMovingPaper, place: SheetPlace): number | null {
  const { sheet, ring, ring_start } = paper;
  const [x, y] = sheetPointAt(paper, place);
  for (let panel = 0; panel + 1 < ring_start.length; panel += 1) {
    let isInside = false;
    const [from, to] = [ring_start[panel]!, ring_start[panel + 1]!];
    for (let k = from, before = to - 1; k < to; before = k, k += 1) {
      const [a, b] = [2 * ring[k]!, 2 * ring[before]!];
      const [ax, ay, bx, by] = [sheet[a]!, sheet[a + 1]!, sheet[b]!, sheet[b + 1]!];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) isInside = !isInside;
    }
    if (isInside) return panel;
  }
  return null;
}

/** A panel's corners, as vertices. */
export const cornersOf = ({ ring, ring_start }: FoldMovingPaper, panel: number): number[] => [
  ...ring.subarray(ring_start[panel], ring_start[panel + 1]),
];

/** How finely a panel is looked through for its roomiest place. */
const LOOKS = 60;

/** The place on a panel that is farthest from its edges: its middle need not be on it. */
export function placeOnPanel(paper: FoldMovingPaper, panel: number): SheetPlace {
  const corners = cornersOf(paper, panel).map((v) =>
    sheetPlaceOf(paper, [paper.sheet[2 * v]!, paper.sheet[2 * v + 1]!])
  );
  const [low, high] = [Math.min, Math.max].map((most) =>
    [0, 1].map((axis) => most(...corners.map((corner) => corner[axis]!)))
  );
  let roomiest = { at: corners[0]!, room: -1 };
  for (let i = 1; i < LOOKS; i += 1) {
    for (let j = 1; j < LOOKS; j += 1) {
      const at: SheetPlace = [
        low![0]! + ((high![0]! - low![0]!) * i) / LOOKS,
        low![1]! + ((high![1]! - low![1]!) * j) / LOOKS,
      ];
      const room = roomAt(corners, at);
      if (room > roomiest.room) roomiest = { at, room };
    }
  }
  return roomiest.at;
}

/** How far a place is from the edges of the ring it is in; below zero off it. */
function roomAt(ring: readonly SheetPlace[], [x, y]: SheetPlace): number {
  let isInside = false;
  let room = Infinity;
  ring.forEach(([bx, by], k) => {
    const [ax, ay] = ring.at(k - 1)!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) isInside = !isInside;
    const [dx, dy] = [bx - ax, by - ay];
    const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.min(1, Math.max(0, along));
    room = Math.min(room, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  });
  return isInside ? room : -room;
}

/**
 * How far each vertex goes from where it lies, in the plane it lies in: `x, y,
 * z` of each in the paper's own frame. `held` is the panel an Affine opening
 * holds still.
 */
export function layerMoves(
  resting: RestingPaper,
  way: LayerWay,
  apart: number,
  held: number | null
): Float32Array {
  const { paper, layers, rotation } = resting;
  const count = paper.sheet.length / 2;
  const moves = new Float32Array(3 * count);
  const amount = amountAt(way.kind, apart);
  if (amount <= 0) return moves;
  if (way.kind === 'affine') {
    if (held !== null) moveAffine(moves, resting, held, { ...way, amount });
    return moves;
  }
  const { kind, pad } = way;
  const [ax, ay, az, bx, by, bz] = rotation;
  const side = showsFront(resting) ? 0 : 1;
  const slide = (v: number, across: number, down: number) => {
    moves[3 * v]! += across * ax - down * bx;
    moves[3 * v + 1]! += across * ay - down * by;
    moves[3 * v + 2]! += across * az - down * bz;
  };
  if (kind === 'depth') {
    const long = Math.hypot(...pad);
    const [x, y] = long > 0 ? [pad[0] / long, pad[1] / long] : [0, 1];
    for (let v = 0; v < count; v += 1) {
      const level = amount * layers.deep[side][v]!;
      slide(v, x * level, y * level);
    }
    return moves;
  }
  const { lift } = layers;
  if (!lift) return moves;
  const settled = Math.min(amount, 1) ** 2;
  const near = (side === 0 ? 1 : -1) * amount * REVEAL_RADIUS.max;
  for (let v = 0; v < count; v += 1) {
    moves[3 * v] = settled * lift.shifts[side][2 * v]!;
    moves[3 * v + 1] = settled * lift.shifts[side][2 * v + 1]!;
    const above = near * lift.above[side][v]!;
    slide(v, pad[0] * above, pad[1] * above);
  }
  return moves;
}

function moveAffine(
  moves: Float32Array,
  resting: RestingPaper,
  held: number,
  spread: AffineSpreadOptions
): void {
  const { paper, atEnd } = resting;
  const lies = liesOnSheet(resting, held);
  const openedAt = lies && affineOpening(lies, spread);
  if (!openedAt) return;
  const first = firstPlace(paper, atEnd);
  for (let v = 0; 3 * v < moves.length; v += 1) {
    const folded = { x: paper.places[first + 3 * v]!, y: paper.places[first + 3 * v + 1]! };
    const { x, y } = openedAt(folded, onPattern(paper, v));
    moves[3 * v] = x;
    moves[3 * v + 1] = y;
  }
}

/** A copy of a paper as it lies at one of its ends, for its vertices to be moved from there. */
export function restingAt(paper: FoldMovingPaper, atEnd: boolean): FoldMovingPaper {
  const first = firstPlace(paper, atEnd);
  return {
    ...paper,
    moments: Float32Array.of(1),
    places: paper.places.slice(first, first + 1.5 * paper.sheet.length),
    start_lean: Float32Array.of(0),
    goal_lean: Float32Array.of(0),
    start: null,
    moving: [],
    goal: atEnd ? paper.goal : (paper.start ?? paper.goal),
  };
}

/** How deep it is there from its nearest place to its furthest, as it is seen turned that way. */
export function depthOf(paper: FoldMovingPaper, atEnd: boolean, [, , , , , , x, y, z]: Mat3) {
  const { places } = restingAt(paper, atEnd);
  let [low, high] = [Infinity, -Infinity];
  for (let k = 0; k < places.length; k += 3) {
    const near = x * places[k]! + y * places[k + 1]! + z * places[k + 2]!;
    [low, high] = [Math.min(low, near), Math.max(high, near)];
  }
  return high - low;
}
