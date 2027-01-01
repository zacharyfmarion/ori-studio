/**
 * The layers of paper at rest, opened by whoever reads the diagram: by which of
 * the app's three kinds of spread, which way, and how far. What had to be solved
 * for that was solved as the diagram was recorded (`RecordedLayers`); the rest
 * is arithmetic on the paper's own vertices.
 *
 * Pure.
 */
import type { Mat3 } from '@treemaker/origami-simulator';
import {
  affineOpening,
  fitAffine,
  invert,
  transform,
  type Affine,
} from '../../cp-workspace/folded/affineOpening';
import {
  spreadUnit,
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
 * How layers open. `pad` is a place on a pad as wide as 1 from its middle, x
 * right and y down as they are seen: where the near layers go (Default), where
 * the deep ones go (Depth), or the axis that they open about, as far from the
 * middle as there is skew in it (Affine).
 */
export interface LayerWay {
  kind: SpreadKind;
  pad: PlanePoint;
  /** What holds still, for Affine. */
  keep: SpreadKeep;
}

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

/** How far apart a slider has the layers, from flat to the most the app allows: finer near flat, where diagrams are drawn. */
export const amountAt = (kind: SpreadKind, apart: number) =>
  SPREAD_AMOUNT_RANGE[kind].max * apart ** 2;
export const apartOf = ({ kind, amount }: LayerSpreadOptions) =>
  Math.sqrt(amount / SPREAD_AMOUNT_RANGE[kind].max);

/** The least of the solved heights that is kept: enough to say which layer is nearer. */
export const LEAST_THICKNESS = 0.03;
/** How much of those heights the slider opens, whichever way the layers go: as much as Default does. */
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

/** What keeps still on a paper: in the way of its author's picture, `held`, what that does. */
export function heldOn(resting: RestingPaper, held: RecordedSpread['held']): HeldBy {
  // On top is what the reader sees on top: from behind, the bottom of the paper's own front.
  const isFront = showsFront(resting);
  return (keep) => {
    const theirs = held?.keep === keep ? panelAt(resting.paper, held.at) : null;
    return theirs ?? resting.layers.holds[isFront === (keep === 'top') ? 'top' : 'bottom'];
  };
}

/** A spread of the app's, as a pad shows it on a paper. */
export function wayOf(spread: LayerSpreadOptions, resting: RestingPaper, heldBy: HeldBy): LayerWay {
  if (spread.kind === 'connected') {
    const [x, y] = spread.reveal;
    return { kind: 'connected', pad: [x / REVEAL_RADIUS.max, y / REVEAL_RADIUS.max], keep: 'top' };
  }
  if (spread.kind === 'depth') {
    const [x, y] = spreadUnit(spread.toward);
    return { kind: 'depth', pad: [x, y], keep: 'top' };
  }
  const { skew, keep, axisDeg } = spread;
  const axis = (axisDeg * Math.PI) / 180;
  const held = heldBy(keep);
  const lies = held === null ? null : liesOnSheet(resting, held);
  const seen = lies ? seenAxis(lies, resting.rotation, axis) : axis;
  return { kind: 'affine', pad: [skew * Math.cos(seen), skew * Math.sin(seen)], keep };
}

/** How near the middle of the pad the pointer is at the middle. */
const MIDDLE = 0.08;

/** The way with the pad pointed at somewhere else. Depth has a direction and nothing more. */
export function pointedTo(way: LayerWay, [x, y]: PlanePoint): LayerWay {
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

/** An axis of the crease pattern as it is seen on the screen, and back. */
function seenAxis({ linear }: Affine, [a, b, , d, e]: Mat3, axis: number): number {
  const { x, y } = transform(linear, { x: Math.cos(axis), y: Math.sin(axis) });
  return Math.atan2(-(d * x + e * y), a * x + b * y);
}
function patternAxis({ linear }: Affine, [a, b, , d, e]: Mat3, seen: number): number {
  const [across, down] = [Math.cos(seen), Math.sin(seen)];
  const unmap = invert(linear);
  if (!unmap) return seen;
  const { x, y } = transform(unmap, { x: across * a - down * d, y: across * b - down * e });
  return Math.atan2(y, x);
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
  { kind, pad }: LayerWay,
  apart: number,
  held: number | null
): Float32Array {
  const { paper, layers, rotation } = resting;
  const count = paper.sheet.length / 2;
  const moves = new Float32Array(3 * count);
  const amount = amountAt(kind, apart);
  if (amount <= 0) return moves;
  if (kind === 'affine') {
    if (held !== null) moveAffine(moves, resting, held, pad, amount);
    return moves;
  }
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
  pad: PlanePoint,
  amount: number
): void {
  const { paper, atEnd, rotation } = resting;
  const lies = liesOnSheet(resting, held);
  if (!lies) return;
  const skew = Math.min(1, Math.hypot(...pad));
  const axis = skew > 0 ? patternAxis(lies, rotation, Math.atan2(pad[1], pad[0])) : 0;
  const openedAt = affineOpening(lies, { amount, skew, axisDeg: (axis * 180) / Math.PI });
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
