/**
 * Made-up papers on the move, for the tests of what draws them: a strip of
 * paper folded across, one column after another, about the lines between them.
 */
import type { CameraUniforms, Mat3 } from '@treemaker/origami-simulator';
import {
  FOLD_PANEL_EDGE,
  type FoldMovingPaper,
  type FoldStacking,
} from '../engine/foldEngineMotionWire';
import type { FoldVideoShot, FoldVideoSize } from './foldVideo';

/** Layers of a strip, bottom first, each by its columns. */
type StripLayers = readonly (readonly number[])[];

/** Which of its crease marks a strip has: from one up to another. */
type StripMarks = readonly [first: number, end: number];

type StripFold = readonly [start: number, goal: number, during?: readonly [number, number]];

export interface FoldedStrip {
  /** Where the lines across the strip are, its two ends included. */
  columns: readonly number[];
  /** Where flat creases run along it, its two sides included. */
  rows?: readonly number[];
  /**
   * The angle at each line between two columns, at the start and at the goal:
   * degrees, valley positive. It turns all the way, or between two parts of it.
   */
  folds: readonly StripFold[];
  /** The column that stays on the table, its front up. */
  held?: number;
  /** The layers the strip lies in at each end, from the table up. */
  start: StripLayers;
  goal: StripLayers;
  /**
   * The planes it lies in on the way, their layers as the first column of each
   * sees them from its front, and the moment they do from. Every column has a
   * plane of its own but for what is said here.
   */
  moving?: readonly (readonly [from: number, planes: readonly StripLayers[]])[];
  /** Crease marks, `x0, y0, x1, y1` each, and those it has at its start, on the way and at its goal. */
  marks?: readonly number[];
  has?: readonly [start: StripMarks, moving: StripMarks, goal: StripMarks];
  /** How many moments the motion is given at. */
  moments?: number;
}

const { none, border, mountain, valley, crease } = FOLD_PANEL_EDGE;

export function foldedStrip({
  columns,
  rows = [0, 1],
  folds,
  held = 0,
  start,
  goal,
  moving = [[1, folds.concat([[0, 0]]).map((_, c) => [[c]])]],
  marks = [],
  has: [startMarks, movingMarks, goalMarks] = [
    [0, 0],
    [0, 0],
    [0, 0],
  ],
  moments = 33,
}: FoldedStrip): FoldMovingPaper {
  const panelsUp = rows.length - 1;
  const vertex = (line: number, row: number) => line * rows.length + row;
  const panelRings = columns
    .slice(1)
    .flatMap((_, c) =>
      rows
        .slice(1)
        .map((_, r) => [vertex(c, r), vertex(c + 1, r), vertex(c + 1, r + 1), vertex(c, r + 1)])
    );
  const stacking = (
    planes: readonly StripLayers[],
    pen: (fold: StripFold) => number,
    drawn: StripMarks
  ): FoldStacking => {
    const plane: number[] = [];
    const layer: number[] = [];
    const lead: number[] = [];
    const orders: number[] = [];
    let layers = 0;
    planes.forEach((stack, p) => {
      const inPlane = stack.flat();
      lead.push(panelsUp * (inPlane.includes(held) ? held : inPlane[0]!));
      stack.forEach((panels, level) => {
        for (const c of panels) {
          for (let r = 0; r < panelsUp; r += 1) {
            plane[panelsUp * c + r] = p;
            layer[panelsUp * c + r] = layers;
          }
        }
        for (const over of stack.slice(level + 1)) {
          orders.push(panelsUp * panels[0]!, panelsUp * over[0]!);
        }
        layers += 1;
      });
    });
    const across = (line: number) =>
      line === 0 || line === columns.length - 1 ? border : pen(folds[line - 1]!);
    const along = (row: number) => (row === 0 || row === panelsUp ? border : crease);
    return {
      plane: Uint32Array.from(plane),
      layer: Uint32Array.from(layer),
      lead: Uint32Array.from(lead),
      orders: Uint32Array.from(orders),
      edges: Uint8Array.from(
        folds
          .concat([[0, 0]])
          .flatMap((_, c) =>
            rows.slice(1).flatMap((_, r) => [along(r), across(c + 1), along(r + 1), across(c)])
          )
      ),
      marks: Uint32Array.from(drawn),
    };
  };
  const fold = (angle: number, flat: number) => (angle > 0 ? valley : angle < 0 ? mountain : flat);
  const turnsAt = (progress: number) => columnTurns(folds, held, progress);
  const times = Array.from({ length: moments }, (_, k) => k / (moments - 1));
  const lean = (end: number) =>
    times.map((at) => {
      const then = turnsAt(end);
      return Math.max(...turnsAt(at).map((turn, c) => Math.abs(turn - then[c]!)));
    });
  return {
    sheet: Float32Array.from(columns.flatMap((x) => rows.flatMap((y) => [x, y]))),
    ring_start: Uint32Array.from({ length: panelRings.length + 1 }, (_, panel) => 4 * panel),
    ring: Uint32Array.from(panelRings.flat()),
    marks: Float32Array.from(marks),
    moments: Float32Array.from(times),
    places: Float32Array.from(
      times.flatMap((at) =>
        linePlaces(columns, held, turnsAt(at)).flatMap(([x, z]) => rows.flatMap((y) => [x, y, z]))
      )
    ),
    start_lean: Float32Array.from(lean(0)),
    goal_lean: Float32Array.from(lean(1)),
    start: stacking([start], ([angle]) => fold(angle, none), startMarks),
    moving: moving.map(([from, planes]) => ({
      from,
      ...stacking(planes, ([before, after]) => fold(after || before, none), movingMarks),
    })),
    goal: stacking([goal], ([, angle]) => fold(angle, crease), goalMarks),
  };
}

/** How far each column has turned from the table, in radians, toward its front. */
function columnTurns(
  folds: FoldedStrip['folds'],
  held: number,
  progress: number
): readonly number[] {
  const angle = ([from, to, [sets, lands] = [0, 1]]: StripFold) => {
    const share = Math.min(1, Math.max(0, (progress - sets) / (lands - sets)));
    return ((from + share * (to - from)) * Math.PI) / 180;
  };
  const turns: number[] = [];
  turns[held] = 0;
  for (let c = held + 1; c <= folds.length; c += 1) turns[c] = turns[c - 1]! + angle(folds[c - 1]!);
  for (let c = held - 1; c >= 0; c -= 1) turns[c] = turns[c + 1]! + angle(folds[c]!);
  return turns;
}

/** Where each line across the strip is: how far along, and how high over the table. */
function linePlaces(
  columns: readonly number[],
  held: number,
  turns: readonly number[]
): [number, number][] {
  const places: [number, number][] = [];
  places[held] = [columns[held]!, 0];
  for (let line = held + 1; line < columns.length; line += 1) {
    const [x, z] = places[line - 1]!;
    const width = columns[line]! - columns[line - 1]!;
    const turn = turns[line - 1]!;
    places[line] = [x + width * Math.cos(turn), z + width * Math.sin(turn)];
  }
  for (let line = held - 1; line >= 0; line -= 1) {
    const [x, z] = places[line + 1]!;
    const width = columns[line + 1]! - columns[line]!;
    places[line] = [x - width * Math.cos(turns[line]!), z + width * Math.sin(turns[line]!)];
  }
  return places;
}

/** One flap folded over the rest of the sheet, toward the reader. */
export const flapOver = (moments?: number) =>
  foldedStrip({
    columns: [0, 0.6, 1],
    folds: [[0, 180]],
    start: [[0, 1]],
    goal: [[0], [1]],
    moments,
  });

/** One flap folded behind the rest of the sheet. */
export const flapBehind = () =>
  foldedStrip({
    columns: [0, 0.6, 1],
    folds: [[0, -180]],
    start: [[0, 1]],
    goal: [[1], [0]],
  });

/** The sheet's two sides, folded one over its middle and one behind it. */
export const flapsAround = () =>
  foldedStrip({
    columns: [0, 0.3, 0.75, 1],
    folds: [
      [0, 180],
      [0, -180],
    ],
    held: 1,
    start: [[0, 1, 2]],
    goal: [[2], [1], [0]],
  });

/** A flap of two layers, folded over the rest of the sheet: what was its top lands inside. */
export const thickFlapOver = () =>
  foldedStrip({
    columns: [0, 0.5, 0.8, 1],
    folds: [
      [0, 180],
      [180, 180],
    ],
    start: [[0, 1], [2]],
    goal: [[0], [2], [1]],
    moving: [[1, [[[0]], [[1], [2]]]]],
  });

/** The same flap opened: over to its own side in one piece, and only then into one layer. */
export const thickFlapOpens = () =>
  foldedStrip({
    columns: [0, 0.5, 0.8, 1],
    folds: [
      [180, 0, [0, 0.5]],
      [180, 0, [0.5, 1]],
    ],
    start: [[0], [2], [1]],
    goal: [[0, 1, 2]],
    moving: [
      [1, [[[0]], [[1], [2]]]],
      [17, [[[0]], [[1]], [[2]]]],
    ],
  });

/** A strip pleated into `layers` layers, each cut into `rows` panels by flat creases. */
export const pleats = (layers = 10, rows = 1) =>
  foldedStrip({
    columns: Array.from({ length: layers + 1 }, (_, c) => c / layers),
    rows: Array.from({ length: rows + 1 }, (_, r) => (0.4 * r) / rows),
    folds: Array.from({ length: layers - 1 }, (_, c) => [0, c % 2 === 0 ? 180 : -180] as const),
    start: [Array.from({ length: layers }, (_, c) => c)],
    goal: Array.from({ length: layers }, (_, c) => [c]),
  });

/** A paper at rest where a motion leaves it. */
export function atRest(paper: FoldMovingPaper): FoldMovingPaper {
  return {
    ...paper,
    moments: Float32Array.of(1),
    places: paper.places.slice(-1.5 * paper.sheet.length),
    start_lean: Float32Array.of(0),
    goal_lean: Float32Array.of(0),
    start: null,
    moving: [],
  };
}

/** The camera of a shot. */
export function cameraOf(
  { rotation, centre, radius, scale, principal }: FoldVideoShot,
  { width, height }: FoldVideoSize
): CameraUniforms {
  return {
    center: [...centre],
    rotation,
    scale,
    width,
    height,
    depthRange: 2 * radius,
    camDist: 3.2 * radius,
    principal,
  };
}

/**
 * The paper in the middle of a picture that all of its motion fits in, seen
 * from `up` degrees over the table and `round` degrees to the right of its near
 * side. 90 is from straight above; below 0 is from under the table.
 */
export function shotOf(
  { places }: FoldMovingPaper,
  { width, height }: FoldVideoSize,
  { up = 90, round = 0 }: { up?: number; round?: number } = {}
): FoldVideoShot {
  const [e, a] = [(up * Math.PI) / 180, (round * Math.PI) / 180];
  const rotation: Mat3 = [
    Math.cos(a),
    Math.sin(a),
    0,
    -Math.sin(e) * Math.sin(a),
    Math.sin(e) * Math.cos(a),
    Math.cos(e),
    Math.cos(e) * Math.sin(a),
    -Math.cos(e) * Math.cos(a),
    Math.sin(e),
  ];
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  places.forEach((place, k) => {
    low[k % 3] = Math.min(low[k % 3]!, place);
    high[k % 3] = Math.max(high[k % 3]!, place);
  });
  const centre = low.map((from, axis) => (from + high[axis]!) / 2) as [number, number, number];
  let radius = 0;
  for (let k = 0; k < places.length; k += 3) {
    radius = Math.max(radius, Math.hypot(...centre.map((c, axis) => places[k + axis]! - c)));
  }
  return {
    rotation,
    centre,
    radius,
    scale: (0.42 * Math.min(width, height)) / radius,
    principal: [0, 0],
  };
}
