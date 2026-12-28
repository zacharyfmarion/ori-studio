import { describe, expect, it } from 'vitest';
import { EDGE_CODE, creaseRunAt, projectVertices } from '@treemaker/origami-simulator';
import { emulateSpatialFrame } from '../../paper3d/spatialFrameEmulator.testSupport';
import { FRAME_SETTINGS } from '../../paper3d/spatialFrameCalls.testSupport';
import { spatialDrawLayout } from '../../paper3d/spatialDrawLayout';
import { prepareSpatialDrawPlan } from '../../paper3d/spatialDrawPlan';
import { prepareSpatialInkPlan } from '../../paper3d/spatialInkPlan';
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import {
  foldCoveringTriangles,
  foldMovingMesh,
  foldStackingPayload,
  placeFoldPaper,
  turnFoldPlanes,
  type FoldMovingMesh,
} from './foldMovingMesh';
import { foldStagesOf, type FoldMovingStage } from './foldMovingStage';
import {
  atRest,
  cameraOf,
  flapBehind,
  flapOver,
  flapsAround,
  foldedStrip,
  pleats,
  shotOf,
  thickFlapOpens,
  thickFlapOver,
} from './foldMovingPaper.testSupport';

const SIZE = { width: 48, height: 48 };

/** A vertex's place now, to a millionth. */
const placeOf = ({ places }: FoldMovingMesh, vertex: number) =>
  Array.from(places.subarray(4 * vertex, 4 * vertex + 3), (x) => Math.round(1e6 * x) / 1e6 + 0);

/** One of a paper's orders, as the painter would be given it, lying as the mesh now does. */
function payloadOf(mesh: FoldMovingMesh, stage: FoldMovingStage) {
  const { paper } = mesh;
  const stacking = new Map(foldStagesOf(paper)).get(stage);
  if (!stacking) throw new Error(`This paper has no order for ${stage}`);
  return { stacking, payload: foldStackingPayload(mesh, stacking) };
}

/**
 * The lines an order draws: the panel each is on, its pen, its two ends, which
 * of them are held back, how long the crease is that it is a piece of, and a
 * corner of the paper to its left and to its right.
 */
function linesOf(mesh: FoldMovingMesh, stage: FoldMovingStage) {
  const { payload } = payloadOf(mesh, stage);
  const ends = new Uint32Array(payload.edgeIndices);
  const pens = new Uint8Array(payload.edgeAssignments);
  const runs = new Float32Array(payload.creaseRuns);
  const beside = new Int32Array(payload.edgeBeside!);
  const onSheet = (vertex: number) => mesh.flat.subarray(3 * vertex, 3 * vertex + 2);
  return payload.spatial.edgeFaces.map((panel, line) => {
    const [from, to] = [ends[2 * line]!, ends[2 * line + 1]!];
    const { before, after, onBoundary } = creaseRunAt(runs, line);
    const [[x, y], [u, v]] = [onSheet(from), onSheet(to)];
    return {
      panel,
      pen: pens[line]!,
      from,
      to,
      held: [before, after].map((beyond, end) => onBoundary[end]! && beyond < 1e-5),
      crease: Math.hypot(u! - x!, v! - y!) * (1 + before + after),
      beside: Array.from(beside.subarray(2 * line, 2 * line + 2)),
    };
  });
}

describe('the mesh of a moving paper', () => {
  it('covers every panel once, whatever its outline', () => {
    // An L with a corner halfway up its straight side, and the square that fills it.
    const paper: FoldMovingPaper = {
      ...atRest(flapOver()),
      sheet: Float32Array.of(0, 0, 2, 0, 2, 1, 1, 1, 1, 2, 0, 2, 0, 1, 2, 2),
      ring_start: Uint32Array.of(0, 7, 11),
      ring: Uint32Array.of(0, 1, 2, 3, 4, 5, 6, 3, 2, 7, 4),
      places: new Float32Array(24),
    };
    const { triangles, flat } = foldMovingMesh(paper);
    const area = ([a, b, c]: readonly number[]) => {
      const [ax, ay, bx, by, cx, cy] = [a!, b!, c!].flatMap((v) => [
        flat[3 * v]!,
        flat[3 * v + 1]!,
      ]);
      return ((bx! - ax!) * (cy! - ay!) - (by! - ay!) * (cx! - ax!)) / 2;
    };
    const areas = triangles.map((panel) => panel.map(area));
    expect(Math.min(...areas.flat())).toBeGreaterThan(0);
    expect(areas.map((panel) => panel.reduce((sum, one) => sum + one, 0))).toEqual([3, 1]);
    expect(triangles[0]!.flat()).toContain(6);
  });

  it('draws the line a fold is made about once the paper leaves the start', () => {
    const mesh = foldMovingMesh(flapOver());
    const penAtFold = (stage: FoldMovingStage) =>
      linesOf(mesh, stage)
        .filter(({ from, to }) => Math.min(from, to) === 2 && Math.max(from, to) === 3)
        .map(({ pen }) => pen);
    expect(penAtFold('start')).toEqual([]);
    expect(penAtFold(0)).toEqual([EDGE_CODE.valley, EDGE_CODE.valley]);
    expect(penAtFold('goal')).toEqual([EDGE_CODE.valley, EDGE_CODE.valley]);
    expect(linesOf(mesh, 'start').every(({ pen }) => pen === EDGE_CODE.border)).toBe(true);
    expect(linesOf(foldMovingMesh(flapBehind()), 'goal').map(({ pen }) => pen)).toContain(
      EDGE_CODE.mountain
    );
  });

  it('draws a crease that lies flat in the pen of flat creases', () => {
    const lines = linesOf(foldMovingMesh(pleats(2, 2)), 0);
    // The one line along both columns, on the panel at each side of it.
    expect(lines.filter(({ pen }) => pen === EDGE_CODE.aux)).toHaveLength(4);
  });

  it('counts the triangles that hide others as the painter draws them', () => {
    const mesh = foldMovingMesh(pleats(5, 3));
    const { stacking, payload } = payloadOf(mesh, 'goal');
    const { order } = spatialDrawLayout(payload.spatial, new Uint32Array(payload.faceIndices));
    const covers = prepareSpatialDrawPlan(order)[0]!.front.flatMap(({ maskRanges }) => maskRanges);
    // Five layers of three squares, each under all that are over it.
    expect(foldCoveringTriangles(mesh, stacking)).toBe(10 * 6);
    expect(covers.reduce((sum, { count }) => sum + count / 3, 0)).toBe(10 * 6);
  });

  describe('with crease marks', () => {
    // One on the fold line, one across it, and one this fold makes.
    const marked = () =>
      foldMovingMesh(
        foldedStrip({
          columns: [0, 0.6, 1],
          folds: [[0, 180]],
          start: [[0, 1]],
          goal: [[0], [1]],
          marks: [0.6, 0.7, 0.6, 0.9, 0.3, 0.4, 0.9, 0.4, 0.1, 0.9, 0.1, 1],
          has: [
            [0, 2],
            [1, 2],
            [1, 3],
          ],
        })
      );
    const marksOf = (mesh: FoldMovingMesh, stage: FoldMovingStage) =>
      linesOf(mesh, stage).filter(({ pen }) => pen === EDGE_CODE.aux);

    it('carries each part of a mark with the panel it lies on', () => {
      const mesh = marked();
      const reach = (panel: number) => {
        const ends = marksOf(mesh, 0)
          .filter((line) => line.panel === panel)
          .flatMap(({ from, to }) => [placeOf(mesh, from), placeOf(mesh, to)])
          .sort(([a], [b]) => a! - b!);
        return [ends[0], ends.at(-1)];
      };
      placeFoldPaper(mesh, 0);
      expect(reach(0)).toEqual([
        [0.3, 0.4, 0],
        [0.6, 0.4, 0],
      ]);
      expect(reach(1)).toEqual([
        [0.6, 0.4, 0],
        [0.9, 0.4, 0],
      ]);
      placeFoldPaper(mesh, 1);
      expect(reach(0)).toEqual([
        [0.3, 0.4, 0],
        [0.6, 0.4, 0],
      ]);
      expect(reach(1)).toEqual([
        [0.3, 0.4, 0],
        [0.6, 0.4, 0],
      ]);
    });

    it('gives every line the paper on both sides of it, and the outline the paper on its one', () => {
      const mesh = marked();
      const at = (vertex: number) => [mesh.flat[3 * vertex]!, mesh.flat[3 * vertex + 1]!] as const;
      for (const { pen, from, to, beside } of linesOf(mesh, 'goal')) {
        const [x, y] = at(from);
        const [dx, dy] = [at(to)[0] - x, at(to)[1] - y];
        const sides = beside.map((corner) =>
          corner < 0 ? 0 : Math.sign(dx * (at(corner)[1] - y) - dy * (at(corner)[0] - x))
        );
        expect(sides).toEqual(pen === EDGE_CODE.border ? [1, 0] : [1, -1]);
      }
    });

    it('shows one until the paper folds along it, and one the fold makes once it has landed', () => {
      const mesh = marked();
      placeFoldPaper(mesh, 0);
      const places = {
        onFold: [0.6, 0.8],
        left: [0.45, 0.4],
        right: [0.8, 0.4],
        made: [0.1, 0.95],
      };
      const seenAt = (stage: FoldMovingStage) => {
        const lines = marksOf(mesh, stage).map(({ from, to }) => [
          placeOf(mesh, from),
          placeOf(mesh, to),
        ]);
        const isSeen = ([x, y]: number[]) =>
          lines.some(([[a, b], [c, d]]) => {
            const length = Math.hypot(c! - a!, d! - b!);
            const past = Math.hypot(x! - a!, y! - b!) + Math.hypot(c! - x!, d! - y!) - length;
            return past < 1e-6;
          });
        return Object.entries(places).flatMap(([name, at]) => (isSeen(at) ? [name] : []));
      };
      expect(seenAt('start')).toEqual(['onFold', 'left', 'right']);
      expect(seenAt(0)).toEqual(['left', 'right']);
      expect(seenAt('goal')).toEqual(['left', 'right', 'made']);
    });

    it('says how long the crease is that a part of a mark is of: up to the folds it crosses', () => {
      const mesh = marked();
      const lengths = marksOf(mesh, 'goal').map(({ panel, from, crease }) => {
        const across = Math.abs(mesh.flat[3 * from + 1]! - 0.4) < 1e-6;
        return [panel, across, Number(crease.toFixed(5))];
      });
      expect(lengths.length).toBeGreaterThan(3);
      for (const [, across, length] of lengths) expect(length).toBe(across ? 0.3 : 0.1);
    });

    it('stops a mark short of a fold and of the paper’s edge, and nowhere else', () => {
      const mesh = marked();
      const heldBack = (stage: FoldMovingStage) =>
        marksOf(mesh, stage)
          .flatMap(({ panel, from, to, held }) => [
            { panel, at: placeOf(mesh, from), held: held[0] },
            { panel, at: placeOf(mesh, to), held: held[1] },
          ])
          .filter((end) => end.held)
          .map(({ panel, at }) => [panel, at[0], at[1]]);
      placeFoldPaper(mesh, 0);
      expect(heldBack('start')).toEqual([]);
      expect(heldBack('goal').sort()).toEqual([
        [0, 0.1, 1],
        [0, 0.6, 0.4],
        [1, 0.6, 0.4],
      ]);
    });
  });
});

describe('where a moving paper is', () => {
  const paper = flapOver();
  const mesh = foldMovingMesh(paper);
  const vertices = paper.sheet.length / 2;
  const given = (moment: number) =>
    Array.from({ length: vertices }, (_, v) =>
      Array.from(
        paper.places.subarray(3 * (vertices * moment + v), 3 * (vertices * moment + v + 1))
      )
    );
  const placed = () =>
    Array.from({ length: vertices }, (_, v) => Array.from(mesh.places.subarray(4 * v, 4 * v + 3)));

  it('is where the engine says at each moment it gives', () => {
    for (const moment of [0, 7, 31, 32]) {
      placeFoldPaper(mesh, paper.moments[moment]!);
      expect(placed()).toEqual(given(moment));
    }
  });

  it('is on the way from one moment to the next between them', () => {
    placeFoldPaper(mesh, 10.25 / 32);
    const [from, to] = [given(10), given(11)];
    placed().forEach((place, v) =>
      place.forEach((x, axis) =>
        expect(x).toBeCloseTo(0.75 * from[v]![axis]! + 0.25 * to[v]![axis]!, 6)
      )
    );
  });

  it('stays where it is when it is at rest', () => {
    const resting = foldMovingMesh(atRest(paper));
    const goal = Array.from(resting.places);
    placeFoldPaper(resting, 0);
    expect(Array.from(resting.places)).toEqual(goal);
    placeFoldPaper(mesh, 1);
    expect(goal).toEqual(Array.from(mesh.places));
  });

  it('turns each plane with the panel it is read from', () => {
    placeFoldPaper(mesh, 0.5);
    const { stacking, payload } = payloadOf(mesh, 0);
    const [body, flap] = payload.spatial.planes;
    const facing = (normal: readonly number[]) => normal.map((x) => Math.round(1e5 * x) / 1e5 + 0);
    expect(facing(body!.normal)).toEqual([0, 0, 1]);
    expect(facing(flap!.normal)).toEqual([-1, 0, 0]);
    placeFoldPaper(mesh, 1);
    turnFoldPlanes(mesh, stacking.lead, payload.spatial.planes);
    expect(facing(body!.normal)).toEqual([0, 0, 1]);
    expect(facing(flap!.normal)).toEqual([0, 0, -1]);
  });
});

/** An order of a paper with its plans made at one moment, to be drawn at others. */
function plansAt(mesh: FoldMovingMesh, stage: FoldMovingStage, progress: number) {
  placeFoldPaper(mesh, progress);
  const { stacking, payload } = payloadOf(mesh, stage);
  const edgeIndices = new Uint32Array(payload.edgeIndices);
  const laid = spatialDrawLayout(payload.spatial, new Uint32Array(payload.faceIndices));
  const plan = prepareSpatialDrawPlan(laid.order);
  const ink = prepareSpatialInkPlan(laid.order, plan, edgeIndices);
  return (at: number, seen: { up: number; round?: number }) => {
    placeFoldPaper(mesh, at);
    turnFoldPlanes(mesh, stacking.lead, payload.spatial.planes);
    const positions = Array.from(
      { length: mesh.flat.length },
      (_, k) => mesh.places[4 * Math.floor(k / 3) + (k % 3)]!
    );
    const camera = cameraOf(shotOf(mesh.paper, SIZE, seen), SIZE);
    const { color, depth } = emulateSpatialFrame(
      { positions, faceIndices: laid.faceIndices, edgeIndices },
      laid.order,
      plan,
      ink,
      camera,
      FRAME_SETTINGS
    );
    return { color, depth: Array.from(depth) };
  };
}

describe('the picture of a moving paper', () => {
  const VIEWS = [{ up: 90 }, { up: 50 }, { up: 12, round: 140 }, { up: -35, round: 70 }];

  it.each([
    ['a flap folding over', flapOver],
    ['a flap folding behind', flapBehind],
    ['a flap over and a flap behind', flapsAround],
    ['a flap of two layers folding over', thickFlapOver],
    ['ten pleats', pleats],
  ])('is the same moved to a moment as made there: %s', (_, make) => {
    const mesh = foldMovingMesh(make());
    const trips = [
      ['start', 0, 0.02],
      [0, 0.1, 0.9],
      [0, 0.8, 0.35],
      ['goal', 1, 0.98],
    ] as const;
    for (const [stage, madeAt, seenAt] of trips) {
      const moved = plansAt(mesh, stage, madeAt);
      const made = plansAt(mesh, stage, seenAt);
      for (const view of VIEWS) expect(moved(seenAt, view)).toEqual(made(seenAt, view));
    }
  });

  /** The columns whose paper is seen, from most to least of it. */
  const seenColumns = (
    make: () => FoldMovingPaper,
    stage: FoldMovingStage,
    at: number,
    up: number
  ) => {
    const counts = new Map<string, number>();
    for (const shown of plansAt(foldMovingMesh(make()), stage, at)(at, { up }).color)
      if (shown.startsWith('f')) counts.set(shown, (counts.get(shown) ?? 0) + 1);
    return [...counts].sort(([, a], [, b]) => b - a).map(([shown]) => Number(shown.slice(1)));
  };

  it('has the layer nearest the eye on top, from either side', () => {
    expect(seenColumns(flapOver, 'goal', 1, 90)).toEqual([1, 0]);
    expect(seenColumns(flapOver, 'goal', 1, -90)).toEqual([0]);
    expect(seenColumns(flapBehind, 'goal', 1, 90)).toEqual([0]);
    expect(seenColumns(flapBehind, 'goal', 1, -90)).toEqual([1, 0]);
    expect(seenColumns(flapsAround, 'goal', 1, 90)).toEqual([0, 1]);
    expect(seenColumns(flapsAround, 'goal', 1, -90)).toEqual([2, 1]);
    expect(seenColumns(pleats, 'goal', 1, 90)).toEqual([9]);
    expect(seenColumns(pleats, 'goal', 1, -90)).toEqual([0]);
  });

  it('keeps the layers of a flap together as it turns over', () => {
    // Its top layer covers the other until it stands upright, and lies under it from there.
    expect(seenColumns(thickFlapOver, 0, 0.25, 90)).toEqual([0, 2, 1]);
    expect(seenColumns(thickFlapOver, 0, 0.75, 90)).toEqual([0, 1]);
    expect(seenColumns(thickFlapOver, 'goal', 1, 90)).toEqual([1, 0]);
  });

  it('keeps layers together until they part, and has the nearest on top from there', () => {
    // Its two layers lie on each other to the last: how near they are says nothing.
    expect(seenColumns(thickFlapOpens, 0, 0.45, 90)).toEqual([0, 2, 1]);
    expect(seenColumns(thickFlapOpens, 0, 0.45, -90)).toEqual([0, 1]);
    // Then the one comes over and lands beside the other.
    expect(seenColumns(thickFlapOpens, 1, 0.55, 90)).toEqual([0, 2, 1]);
    expect(seenColumns(thickFlapOpens, 1, 0.95, 90)).toEqual([0, 1, 2]);
  });

  it('shows a sheet’s front to an eye over it, and its back once it is turned over', () => {
    const mesh = foldMovingMesh(flapOver());
    const { payload } = payloadOf(mesh, 0);
    const corners = new Uint32Array(payload.faceIndices);
    /** Per column, whether its triangles go counter-clockwise in the picture: how a front face is told. */
    const fronts = (at: number, up: number) => {
      placeFoldPaper(mesh, at);
      const positions = Float32Array.from(
        { length: mesh.flat.length },
        (_, k) => mesh.places[4 * Math.floor(k / 3) + (k % 3)]!
      );
      const { screen } = projectVertices(
        positions,
        cameraOf(shotOf(mesh.paper, SIZE, { up }), SIZE)
      );
      return [0, 1].map((column) => {
        const [a, b, c] = Array.from(
          corners.subarray(payload.spatial.ranges[column]!.faceIndexStart)
        ).map((v) => [screen[2 * v]!, -screen[2 * v + 1]!] as const);
        return (b![0] - a![0]) * (c![1] - a![1]) - (b![1] - a![1]) * (c![0] - a![0]) > 0;
      });
    };
    expect(fronts(0, 50)).toEqual([true, true]);
    expect(fronts(1, 50)).toEqual([true, false]);
    expect(fronts(0, -50)).toEqual([false, false]);
    expect(fronts(1, -50)).toEqual([false, true]);
  });
});
