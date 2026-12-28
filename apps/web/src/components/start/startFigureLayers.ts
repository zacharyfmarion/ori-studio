import earcut from 'earcut';
import { visibleFragments, type Point } from '@oristudio/layer-spread';
import { spatialBaseMesh, spatialSource } from '../../cp-workspace/folded/folded3dSpread';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import { validSpatialSolution } from '../../layer-spread/spatialProtocol';
import type { SpatialSpreadInput, SpatialSpreadSolution } from '../../paper3d/folded3dMaterial';
import { signedArea2, type Folded3dMesh } from '../../paper3d/folded3dMesh';
import { cellRing, cellStack, modelRadius, planeFrame } from '../../paper3d/folded3dModelReader';
import { projectSpatialMesh, type SpatialMeshPaper } from '../../paper3d/folded3dSpatialScene';
import { posedMesh } from '../../paper3d/posedMesh';
import type { StartFigureLayers, StartFigureView } from './startFigureAsset';
import {
  layersOrder,
  orient,
  orientOrder,
  standFigure,
  turntableCamera,
  type StartFigureFraming,
  type TurntableFrame,
} from './startFigureMesh';
import { rounder } from './startFigureSurface';

/**
 * Reduce a flat-folded model with its layers spread to the paper that shows as it turns.
 *
 * Run by `scripts/generate-start-figure.mjs` and never by the app, for the reason
 * `startFigureSurface.ts` gives: every layer together is the design. That file keeps the
 * two surfaces of a plane. Here the layers under the top one show at their edges, and
 * how far depends on how far the model turns.
 *
 * So every layer is cut along the outlines of all the others, into the cells the kernel
 * stacks its layers in, and a piece stays whole if any view on the way round shows some of
 * it. The views are the page's own (`standFigure`, `turntableCamera`), and what they show
 * is worked out exactly, by the code that draws a spread figure as vectors.
 *
 * `share` is how much of the model's paper that comes to.
 */
export function startFigureLayers(
  model: OristudioCpFolded3dRenderModel,
  /** The model with its layers opened, from {@link spreadMesh}. */
  spread: Folded3dMesh,
  view: StartFigureView,
  framing: StartFigureFraming = {}
): { layers: StartFigureLayers; share: number } {
  if (model.plane_count !== 1 || !model.material || !spread.spatial) {
    throw new Error('only a model that folds flat can have its layers spread here');
  }
  const pieces = cutAlongCells(model, spread);
  const whole = assemble(model, spread, pieces);
  const turn = view.turn ?? Math.PI;
  const steps = Math.ceil((2 * turn) / STEP);
  const yaw = (step: number) => view.yaw - turn + (2 * turn * step) / steps;
  const frameOf = ({ positions }: StartFigureLayers) => standFigure(positions, view, framing).frame;

  const seen = new Set<Piece>();
  const pieceShown = shownBy(
    paperOf(whole.layers),
    view,
    frameOf(whole.layers),
    (triangle) => whole.pieceOf[triangle]!
  );
  for (let step = 0; step <= steps; step += 1) {
    for (const [piece, area] of pieceShown(yaw(step))) if (area > GLIMPSE) seen.add(piece);
  }
  const kept = assemble(
    model,
    spread,
    pieces.filter((piece) => seen.has(piece))
  );

  // Halfway between those views, and from where the page will look, each layer has to show
  // as much as it does in the model nothing was cut from.
  const { triangleFaces } = spread.spatial;
  const groups = groupsOf(spread);
  const frame = frameOf(kept.layers);
  const before = shownBy(spread, view, frame, (triangle) => groups.get(triangleFaces[triangle]!)!);
  const after = shownBy(paperOf(kept.layers), view, frame, (t) => kept.pieceOf[t]!.group);
  for (let step = 0; step < steps; step += 1) {
    const at = yaw(step + 0.5);
    const [all, left] = [before(at), after(at)];
    let off = 0;
    for (const layer of new Set([...all.keys(), ...left.keys()])) {
      off += Math.abs((all.get(layer) ?? 0) - (left.get(layer) ?? 0));
    }
    if (off > MISSING) {
      const degrees = (((at - view.yaw) * 180) / Math.PI).toFixed(1);
      throw new Error(`turned ${degrees}°, the paper that was kept looks different (${off})`);
    }
  }

  const area = (all: Iterable<Piece>) => [...all].reduce((sum, piece) => sum + piece.area, 0);
  return { layers: kept.layers, share: area(seen) / area(pieces) };
}

/** The model's own mesh with its layers opened `amount`, as the app's Spread opens them. */
export function spreadMesh(
  model: OristudioCpFolded3dRenderModel,
  amount: number,
  /** `solve_spatial_spread`, from the layer solver's wasm. */
  solve: (input: SpatialSpreadInput) => SpatialSpreadSolution
): Folded3dMesh {
  const { input } = spatialSource(model);
  const solution = solve(input);
  if (!validSpatialSolution(solution, input)) throw new Error('its layers cannot be spread');
  return posedMesh(spatialBaseMesh(model, null, solution), amount);
}

/** The turn is looked at this often, and checked halfway between. */
const STEP = Math.PI / 180;
/** The frame it is looked at in, in pixels: about the size it has on a sharp screen. */
const FRAME = 1000;
/** Less than this of a piece, in square pixels of that frame, is rounding and not paper. */
const GLIMPSE = 0.01;
/** As much of the picture as may differ, in the same: rounding what the file holds takes one. */
const MISSING = 10;

/** A corner of a piece: where it lies in the flat fold, then where the spread puts it. */
type Corner = readonly [u: number, v: number, x: number, y: number, z: number];

type Line = readonly [Corner, Corner];

/** One layer's paper in one cell. */
interface Piece {
  /** The layer, by the number the spread mesh groups its faces under. */
  group: number;
  /** The paper itself, in shapes without a corner that points inwards. */
  shapes: (readonly Corner[])[];
  creases: { ends: Line; assignment: number }[];
  /** How much paper it is, where it lies flat. */
  area: number;
}

/** Every layer in every cell it is in, with its creases. */
function cutAlongCells(model: OristudioCpFolded3dRenderModel, spread: Folded3dMesh): Piece[] {
  const { positions, topology } = spread;
  const { triangleFaces, edgeFaces } = spread.spatial!;
  const frame = planeFrame(model, 0);
  const flat = (point: readonly number[]): Point => {
    const from = point.map((value, axis) => value - frame.origin[axis]!);
    const along = (axis: readonly number[]) => from.reduce((sum, d, i) => sum + d * axis[i]!, 0);
    return [along(frame.u), along(frame.v)];
  };
  const corners = model.material!.positions.map((point, vertex): Corner => [
    ...flat(point),
    positions[vertex * 3]!,
    positions[vertex * 3 + 1]!,
    positions[vertex * 3 + 2]!,
  ]);
  const corner = (indices: Uint32Array, at: number) => corners[indices[at]!]!;
  const triangles = model.material!.faces.map((): Corner[][] => []);
  triangleFaces.forEach((face, t) =>
    triangles[face]!.push([0, 1, 2].map((k) => corner(topology.faceIndices, t * 3 + k)))
  );
  const creases = model.material!.faces.map((): Piece['creases'] => []);
  edgeFaces.forEach((face, e) =>
    creases[face]!.push({
      ends: [corner(topology.edgeIndices, e * 2), corner(topology.edgeIndices, e * 2 + 1)],
      assignment: topology.edgeAssignments[e]!,
    })
  );
  const groups = groupsOf(spread);
  const slack = slackOf(model);

  return Array.from({ length: model.cell_count }, (_, cell) => {
    const ring = cellRing(model, cell).map(flat);
    // In triangles, because a cell can have a corner that points inwards, and only a
    // shape without one can be cut out side by side.
    const parts = threes(earcut(ring.flat()))
      .map((ids) => counterClockwise(ids.map((id) => ring[id]!)))
      .filter((part) => areaOf(part) > slack * slack)
      .map(sidesOf);
    return cellStack(model, cell).map((face): Piece => {
      const shapes = parts.flatMap((sides) =>
        triangles[face]!.map((triangle) => cutTo(sides, triangle)).filter(
          (shape) => Math.abs(areaOf(shape)) > slack * slack
        )
      );
      return {
        group: groups.get(face)!,
        shapes,
        creases: parts.flatMap((sides) =>
          creases[face]!.map(({ ends, assignment }) => ({
            ends: cutLine(sides, ends, slack),
            assignment,
          })).filter(
            // One that only touches the cell at a corner is another cell's.
            ({ ends: [a, b] }) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 100 * slack
          )
        ),
        area: shapes.reduce((sum, shape) => sum + Math.abs(areaOf(shape)), 0),
      };
    });
  }).flat();
}

/** How far from a line, where the paper lies flat, a point the kernel put on it can be. */
const slackOf = (model: OristudioCpFolded3dRenderModel): number => model.span * 1e-6;

/** The layer each face of the model is part of: faces a flat crease joins are one. */
function groupsOf(spread: Folded3dMesh): Map<number, number> {
  const [plane] = spread.spatial!.planes;
  return new Map(plane!.faces.map((face, i) => [face, plane!.groups[i]!]));
}

/** Pieces as a figure's file holds them, a layer at a time, and the piece each triangle is of. */
interface Assembled {
  layers: StartFigureLayers;
  pieceOf: Piece[];
}

function assemble(
  model: OristudioCpFolded3dRenderModel,
  spread: Folded3dMesh,
  pieces: readonly Piece[]
): Assembled {
  const length = rounder(modelRadius(model));
  const direction = rounder(1);
  const slack = slackOf(model);
  const positions: number[] = [];
  const vertices = new Map<string, number>();
  const vertex = ([, , ...place]: Corner): number => {
    const rounded = place.map(length);
    const key = rounded.join();
    const known = vertices.get(key);
    if (known !== undefined) return known;
    vertices.set(key, vertices.size);
    positions.push(...rounded);
    return vertices.size - 1;
  };

  const faceIndices: number[] = [];
  const edgeIndices: number[] = [];
  const edgeAssignments: number[] = [];
  const pieceOf: Piece[] = [];
  const groups = [...new Set(pieces.map(({ group }) => group))];
  const ranges = groups.map((group) => {
    const [faceIndexStart, edgeStart] = [faceIndices.length, edgeAssignments.length];
    const ofLayer = pieces.filter((piece) => piece.group === group);
    const corners = new Map(
      ofLayer.flatMap(({ shapes }) => shapes.flat().map((corner) => [vertex(corner), corner]))
    );
    for (const piece of ofLayer) {
      for (const shape of piece.shapes) {
        const ids = shape.map(vertex).filter((id, k, all) => id !== all.at(k - 1));
        for (const triangle of inTriangles(ids, corners, slack)) {
          faceIndices.push(...triangle);
          pieceOf.push(piece);
        }
      }
      for (const { ends, assignment } of piece.creases) {
        const ids = ends.map(vertex);
        if (ids[0] === ids[1]) continue;
        edgeIndices.push(...ids);
        edgeAssignments.push(assignment);
      }
    }
    return {
      faceIndexStart,
      faceIndexCount: faceIndices.length - faceIndexStart,
      edgeStart,
      edgeCount: edgeAssignments.length - edgeStart,
    };
  });

  const [plane] = spread.spatial!.planes;
  const layerOf = groupsOf(spread);
  const orders = new Map<string, [number, number]>();
  for (const pair of plane!.orders) {
    const [under, over] = pair.map((face) => groups.indexOf(layerOf.get(face)!));
    if (under! < 0 || over! < 0 || under === over) continue;
    orders.set(`${under},${over}`, [under!, over!]);
  }

  const [nx, ny, nz] = plane!.normal;
  const [ox, oy, oz] = plane!.origin;
  return {
    layers: {
      positions,
      faceIndices,
      edgeIndices,
      edgeAssignments,
      sheet: length(spread.sheet),
      plane: {
        normal: [direction(nx), direction(ny), direction(nz)],
        origin: [length(ox), length(oy), length(oz)],
      },
      ranges,
      orders: [...orders.values()],
    },
    pieceOf,
  };
}

const paperOf = (layers: StartFigureLayers): SpatialMeshPaper => ({
  positions: Float32Array.from(layers.positions),
  topology: { faceIndices: layers.faceIndices },
  spatial: layersOrder(layers),
});

/**
 * How much shows at an angle, in square pixels of {@link FRAME}, of whatever `of` says
 * each triangle is part of.
 */
function shownBy<Part>(
  { positions, topology, spatial }: SpatialMeshPaper,
  view: StartFigureView,
  frame: TurntableFrame,
  of: (triangle: number) => Part
): (yaw: number) => Map<Part, number> {
  const mesh = {
    positions: orient(positions, view.orient),
    topology,
    spatial: orientOrder(spatial!, view.orient),
  };
  return (yaw) => {
    const camera = turntableCamera(frame, { yaw }, FRAME, FRAME);
    const { projected, sourceTriangles } = projectSpatialMesh(mesh, camera);
    const shown = new Map<Part, number>();
    for (const { triangle, polygon } of visibleFragments(projected)) {
      const part = of(sourceTriangles[triangle]!);
      shown.set(part, (shown.get(part) ?? 0) + Math.abs(areaOf(polygon)));
    }
    return shown;
  };
}

/**
 * A shape as triangles, with a corner wherever another piece of its layer has one along
 * its sides. Two pieces then have the same corners along the edge they share. Without
 * that, rounding moves the one's edge off the other's by a hair, and specks of what is
 * behind show through as the figure turns.
 */
function inTriangles(
  shape: readonly number[],
  corners: ReadonlyMap<number, Corner>,
  slack: number
): number[][] {
  const at = (id: number) => corners.get(id)!;
  const left = shape.flatMap((id, k) => {
    const [a, b] = [at(id), at(shape[(k + 1) % shape.length]!)];
    const along = ([x, y]: Corner) => (x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1]);
    const between = [...corners].filter(
      ([other, corner]) =>
        !shape.includes(other) &&
        along(corner) > 0 &&
        along(corner) < along(b) &&
        Math.abs(heightOf(corner, a, b)) <= slack
    );
    return [id, ...between.sort(([, p], [, q]) => along(p) - along(q)).map(([other]) => other)];
  });

  const triangles: number[][] = [];
  while (left.length >= 3) {
    // The smallest corner comes off first: taking a big one could leave a line of
    // points with nothing across from them to make a triangle with.
    const ears = left
      .map((id, k) => [left.at(k - 1)!, id, left[(k + 1) % left.length]!])
      .filter(([a, tip, b]) => Math.abs(heightOf(at(tip!), at(a!), at(b!))) > slack)
      .map((ear) => ({ ear, area: Math.abs(areaOf(ear.map(at))) }))
      .sort((p, q) => p.area - q.area);
    if (ears.length === 0) break;
    triangles.push(ears[0]!.ear);
    left.splice(left.indexOf(ears[0]!.ear[1]!), 1);
  }
  return triangles;
}

/** How far a point is from the line from `a` to `b`, positive on its left. */
const heightOf = (point: readonly number[], a: readonly number[], b: readonly number[]): number =>
  signedArea2(a[0]!, a[1]!, b[0]!, b[1]!, point[0]!, point[1]!) /
  Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);

/** How far a point is inside each side of a shape without a corner that points inwards. */
type Sides = readonly ((point: readonly number[]) => number)[];

const sidesOf = (ring: readonly Point[]): Sides =>
  ring.map((a, i) => (point) => heightOf(point, a, ring[(i + 1) % ring.length]!));

/** The part of `shape` inside all of `sides`. */
function cutTo(sides: Sides, shape: readonly Corner[]): readonly Corner[] {
  return sides.reduce((left, side) => {
    const inside = left.map(side);
    return left.flatMap((corner, k) => {
      const next = (k + 1) % left.length;
      const kept = inside[k]! >= 0 ? [corner] : [];
      if (inside[k]! * inside[next]! >= 0) return kept;
      return [...kept, between(corner, left[next]!, inside[k]! / (inside[k]! - inside[next]!))];
    });
  }, shape);
}

/** The part of a line inside all of `sides`, or within `slack` of it: no length, if none is. */
function cutLine(sides: Sides, [a, b]: Line, slack: number): Line {
  let [from, to] = [0, 1];
  for (const side of sides) {
    const [atA, atB] = [side(a) + slack, side(b) + slack];
    if (atA < 0 && atB < 0) return [a, a];
    if (atA < 0) from = Math.max(from, atA / (atA - atB));
    if (atB < 0) to = Math.min(to, atA / (atA - atB));
  }
  return from < to ? [between(a, b, from), between(a, b, to)] : [a, a];
}

const between = (a: Corner, b: Corner, part: number): Corner => {
  const at = (axis: number) => a[axis]! + part * (b[axis]! - a[axis]!);
  return [at(0), at(1), at(2), at(3), at(4)];
};

const threes = (ids: readonly number[]): number[][] =>
  Array.from({ length: ids.length / 3 }, (_, at) => ids.slice(at * 3, at * 3 + 3));

const areaOf = (ring: readonly (readonly number[])[]): number => {
  const [first] = ring;
  return ring.reduce((sum, a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return sum + signedArea2(first![0]!, first![1]!, a[0]!, a[1]!, b[0]!, b[1]!) / 2;
  }, 0);
};

const counterClockwise = (ring: Point[]): Point[] => (areaOf(ring) < 0 ? ring.reverse() : ring);
