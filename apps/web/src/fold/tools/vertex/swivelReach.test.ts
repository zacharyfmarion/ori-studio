import { describe, expect, it, vi } from 'vitest';
import type { FoldPick, FoldPickIndex, FoldSegmentPick } from '../../canvas/foldPicking';
import type { FoldVertexOp, SheetPoint } from '../../document/foldSequenceDocument';
import type { FoldCompoundAnalysis } from '../../engine/foldEngineCompoundWire';
import type {
  FoldSwivelEdgeAnalysis,
  FoldSwivelSite,
  FoldSwivelSites,
  FoldSwivelSitesOp,
  FoldVertexAnalysed,
} from '../../engine/foldEngineSquashWire';
import type { FoldEngineOutcome, FoldEngineRefused } from '../../engine/foldEngineWire';
import { FOLD_TOOL_INITIAL, type FoldToolState } from '../foldToolState';
import {
  SWIVEL_REACH_ASKING,
  SWIVEL_THROUGH,
  swivelOffered,
  swivelPickedLanding,
  swivelReach,
  swivelReachAsk,
  swivelReachesNothing,
  swivelReachView,
  swivelSiteOf,
  type FoldSwivelLanding,
  type FoldSwivelReachAsk,
} from './swivelReach';

/** A swivel on a folded edge's description, its target the line `target`. */
const analysis = (target = { n: [1, 0] as [number, number], d: 0.5 }): FoldSwivelEdgeAnalysis => ({
  pivot: [0, 0],
  vertex: [0, 0],
  meet: [0, 0],
  edge: [
    [0, 0],
    [1, 0],
  ],
  edge_faces: [0],
  foot: [0, 0],
  target,
  rotation: 0,
  landed: [],
  creases: [],
  ridges: [
    [0, 1],
    [1, 1],
  ],
  ridge: 0,
  layers: [0],
  regions: [],
});

const answered = (
  answer: Partial<FoldVertexAnalysed> = {}
): FoldEngineOutcome<FoldCompoundAnalysis> => ({
  status: 'ok',
  family: 'vertex',
  analysis: { kind: 'swivel-by-edge', ...analysis() },
  emergents: [true, true],
  orders: null,
  ...answer,
});

const refused: FoldEngineRefused = {
  status: 'refused',
  refusal: { code: 'swivel_target_parallel', faces: [0] },
  fixes: [],
  faces: [],
  vertices: [],
};

/** A site the engine found: where the creases meet, and which ways it lands there. */
const site = (fold: SheetPoint, compiles: [boolean, boolean], rotation = 0.5): FoldSwivelSite => {
  const laid: [SheetPoint, SheetPoint] = [fold, [fold[0], fold[1] + 0.5]];
  return {
    fold,
    vertex: fold,
    compiles,
    rotation,
    landed: [compiles[0] ? laid : null, compiles[1] ? laid : null],
  };
};

/**
 * The engine's sites for every op asked at once, each op's target a line of
 * its own: `found` per op, null where it is refused. Each site lays the
 * line on the op's own target every way it compiles.
 */
const sitesEach = (found: (op: FoldSwivelSitesOp) => FoldSwivelSite[] | null) =>
  vi.fn((ops: readonly FoldSwivelSitesOp[]): FoldSwivelSites => {
    const sites: FoldSwivelSite[][] = [];
    const onto: [boolean, boolean][][] = [];
    const line = ops.map((op) => {
      const each = found(op);
      onto.push(each?.map((one) => one.compiles) ?? []);
      if (!each) return null;
      sites.push(each);
      return sites.length - 1;
    });
    return { line, sites, onto };
  });

/** Lines by edge id, each named by a sheet point inside it. */
const lines = (...ids: number[]) => ids.map((id) => ({ id, at: [id / 10, 0] as SheetPoint }));

/** The line a target op names, by its sheet point's x (`lines`). */
const targetX = (op: FoldSwivelSitesOp) => (op.target.via === 'crease' ? op.target.at[0] : null);

const segment = (
  edge: number,
  [a, b]: [SheetPoint, SheetPoint] = [
    [0, 0],
    [1, 0],
  ]
) =>
  ({
    kind: 'segment',
    edge,
    segment: 'raw_edge',
    sheet: [a, b],
    scene: [
      { x: a[0], y: a[1] },
      { x: b[0], y: b[1] },
    ],
  }) satisfies FoldSegmentPick;

const point = (x: number, y: number): FoldPick => ({
  kind: 'point',
  provenance: 'vertex',
  sheet: [x, y],
  mark: null,
  scene: { x, y },
});

describe('a swivel’s reach', () => {
  it('asks where the line can swivel onto every other line, and describes the first site that lands the folder’s way', () => {
    const sitesOf = sitesEach((op) =>
      // Onto line 2: the nearer site compiles only as a mountain, the farther as a valley. Line 3: nowhere.
      targetX(op) === 0.2 ? [site([0.4, 0.4], [false, true]), site([0.6, 0.6], [true, false])] : []
    );
    // Each site lands the ways it compiles.
    const ask = vi.fn((op: FoldVertexOp) =>
      answered({ directions: 'fold' in op && op.fold[0] === 0.4 ? [false, true] : [true, false] })
    );
    const request: FoldSwivelReachAsk = {
      line: { id: 1, at: [0.1, 0] },
      direction: 'valley',
      targets: lines(1, 2, 3),
    };
    const reach = swivelReach(ask, sitesOf, request);
    // Never onto its own line, and every other line in one call, with no site named.
    expect(sitesOf).toHaveBeenCalledTimes(1);
    const [[asked, ...rest] = []] = sitesOf.mock.calls[0] ?? [];
    expect(rest).toHaveLength(1);
    expect(asked).toMatchObject({
      kind: 'swivel',
      via: 'edge',
      edge: [0.1, 0],
      target: { via: 'crease', at: [0.2, 0] },
      direction: 'valley',
      lineOntoLine: true,
    });
    expect(asked).not.toHaveProperty('fold');
    // Line 2's sites are each described once; its ways are every site's.
    expect(ask).toHaveBeenCalledTimes(2);
    expect(reach.landings).toHaveLength(1);
    const [landing] = reach.landings;
    expect(landing).toMatchObject({ line: 1, target: 2, directions: [true, true] });
    expect(landing?.op).toMatchObject({
      fold: [0.6, 0.6],
      direction: 'valley',
      lineOntoLine: true,
    });
  });

  it('offers a line that lands only the other way, kept the folder’s way at the first site that lands', () => {
    const sitesOf = sitesEach(() => [
      site([0.4, 0.4], [false, true]),
      site([0.6, 0.6], [false, true]),
    ]);
    const ask = vi.fn(() => answered({ emergents: [], directions: [false, true] }));
    const reach = swivelReach(ask, sitesOf, {
      line: { id: 1, at: [0.1, 0] },
      direction: 'valley',
      targets: lines(2),
    });
    expect(reach.landings).toHaveLength(1);
    expect(reach.landings[0]?.directions).toEqual([false, true]);
    // Folded the folder's way all the same: the click previews it refused,
    // and the refusal offers the other way, never the other way folded
    // without a word (owner feedback, 2026-10-20).
    expect(reach.landings[0]?.op).toMatchObject({ fold: [0.4, 0.4], direction: 'valley' });
  });

  it('keeps nothing for a line the engine refuses, lands nowhere on, or cannot describe', () => {
    const sitesOf = sitesEach((op) => {
      if (targetX(op) === 0.2) return null;
      if (targetX(op) === 0.3) return [site([0.3, 0.3], [false, false])];
      if (targetX(op) === 0.4) return [site([0.4, 0.4], [true, false])];
      return [site([0.5, 0.5], [true, false])];
    });
    // Line 4's site compiles but finds no layer order; line 5's cannot be described.
    const ask = vi.fn((op: FoldVertexOp) =>
      'fold' in op && op.fold[0] === 0.4 ? answered({ directions: [false, false] }) : refused
    );
    const reach = swivelReach(ask, sitesOf, {
      line: { id: 1, at: [0.1, 0] },
      direction: 'valley',
      targets: lines(2, 3, 4, 5),
    });
    expect(reach.landings).toEqual([]);
    // Only lines 4 and 5 have a site that compiles: the only ones described.
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('passes over a nearer site that compiles but does not land', () => {
    const sitesOf = sitesEach(() => [
      site([0.4, 0.4], [true, true]),
      site([0.6, 0.6], [true, false]),
    ]);
    // The nearer site finds no order either way; the farther lands as a valley.
    const ask = vi.fn((op: FoldVertexOp) =>
      answered({ directions: 'fold' in op && op.fold[0] === 0.4 ? [false, false] : [true, false] })
    );
    const reach = swivelReach(ask, sitesOf, {
      line: { id: 1, at: [0.1, 0] },
      direction: 'valley',
      targets: lines(2),
    });
    expect(reach.landings[0]?.directions).toEqual([true, false]);
    expect(reach.landings[0]?.op).toMatchObject({ fold: [0.6, 0.6], direction: 'valley' });
  });

  it('describes each line once: targets on one line land alike, each folded onto its own', () => {
    // Lines 2 and 3 are one line in the model, line 4 another.
    const sitesOf = vi.fn((ops: readonly FoldSwivelSitesOp[]): FoldSwivelSites => ({
      line: ops.map((op) => (targetX(op) === 0.4 ? 1 : 0)),
      sites: [[site([0.5, 0.5], [true, false])], [site([0.7, 0.7], [true, false])]],
      onto: ops.map(() => [[true, false]]),
    }));
    const ask = vi.fn(() => answered({ directions: [true, false] }));
    const reach = swivelReach(ask, sitesOf, {
      line: { id: 1, at: [0.1, 0] },
      direction: 'valley',
      targets: lines(2, 3, 4),
    });
    // One description per line, not per target.
    expect(ask).toHaveBeenCalledTimes(2);
    expect(reach.landings.map((landing) => landing.target)).toEqual([2, 3, 4]);
    // Each folds at its line's site, onto the line clicked.
    expect(reach.landings.map((landing) => landing.op)).toEqual([
      expect.objectContaining({ fold: [0.5, 0.5], target: { via: 'crease', at: [0.2, 0] } }),
      expect.objectContaining({ fold: [0.5, 0.5], target: { via: 'crease', at: [0.3, 0] } }),
      expect.objectContaining({ fold: [0.7, 0.7], target: { via: 'crease', at: [0.4, 0] } }),
    ]);
    // And previews what its line's description draws.
    expect(reach.landings[1]?.answer).toBe(reach.landings[0]?.answer);
  });

  it('offers a target only at the sites that lay the line on its own crease', () => {
    // Lines 2, 3 and 4 are one line in the model, with two sites on it. The
    // nearer lays the line on crease 2 only, the farther on crease 3 only;
    // neither reaches crease 4 (owner feedback, 2026-12-08: a line lands on
    // another only where their paper overlaps).
    const onto: Record<number, [boolean, boolean][]> = {
      0.2: [
        [true, false],
        [false, false],
      ],
      0.3: [
        [false, false],
        [true, false],
      ],
      0.4: [
        [false, false],
        [false, false],
      ],
    };
    const sitesOf = vi.fn((ops: readonly FoldSwivelSitesOp[]): FoldSwivelSites => ({
      line: ops.map(() => 0),
      sites: [[site([0.4, 0.4], [true, false]), site([0.6, 0.6], [true, false])]],
      onto: ops.map((op) => onto[targetX(op) ?? 0] ?? []),
    }));
    const ask = vi.fn(() => answered({ directions: [true, false] }));
    const reach = swivelReach(ask, sitesOf, {
      line: { id: 1, at: [0.1, 0] },
      direction: 'valley',
      targets: lines(2, 3, 4),
    });
    expect(reach.landings.map((landing) => landing.target)).toEqual([2, 3]);
    expect(reach.landings.map((landing) => landing.op)).toEqual([
      expect.objectContaining({ fold: [0.4, 0.4], target: { via: 'crease', at: [0.2, 0] } }),
      expect.objectContaining({ fold: [0.6, 0.6], target: { via: 'crease', at: [0.3, 0] } }),
    ]);
    // Each site described once, for the targets it lays the line on.
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks the kind preferred, and the line through two points as a free target', () => {
    const sitesOf = sitesEach(() => []);
    swivelReach(vi.fn(), sitesOf, {
      line: { id: 1, at: [0.1, 0] },
      direction: 'mountain',
      kind: 'inside',
      targets: [
        {
          id: SWIVEL_THROUGH,
          through: [
            [0, 1],
            [1, 0.5],
          ],
        },
      ],
    });
    expect(sitesOf.mock.calls[0]?.[0]?.[0]).toMatchObject({
      target: {
        via: 'free',
        through: [
          [0, 1],
          [1, 0.5],
        ],
      },
      direction: 'mountain',
      swivel: 'inside',
    });
  });

  it('asks from the line that moves: every other line of either pane once, or the line through two points once both are in', () => {
    const index = {
      folded: {
        segments: [
          segment(1, [
            [0, 0],
            [1, 0],
          ]),
          segment(2, [
            [0, 0],
            [0, 1],
          ]),
          // A crease mark locates a line by its stretch: never offered here.
          {
            ...segment(5, [
              [0.2, 0.2],
              [0.4, 0.4],
            ]),
            creaseMark: true,
          },
        ],
      },
      creasePattern: {
        segments: [
          segment(2, [
            [0, 0],
            [0, 1],
          ]),
          segment(3, [
            [0, 1],
            [1, 1],
          ]),
        ],
      },
    } as unknown as FoldPickIndex;
    const tools: FoldToolState = {
      ...FOLD_TOOL_INITIAL,
      tool: 'swivel',
      swivelInput: 'line',
      swivelTarget: 'crease',
      vertexDirection: 'mountain',
    };
    const moving = segment(1, [
      [0, 0],
      [1, 0],
    ]);
    // Nothing before the line that moves, or by its valley and mountain.
    expect(swivelReachAsk(index, tools)).toBeNull();
    expect(
      swivelReachAsk(index, { ...tools, swivelInput: 'valley-mountain', picks: [moving] })
    ).toBeNull();
    expect(swivelReachAsk(index, { ...tools, picks: [moving] })).toEqual({
      line: { id: 1, at: [0.5, 0] },
      direction: 'mountain',
      targets: [
        { id: 2, at: [0, 0.5] },
        { id: 3, at: [0.5, 1] },
      ],
    });
    const byPoints = { ...tools, swivelTarget: 'points' as const };
    expect(swivelReachAsk(index, { ...byPoints, picks: [moving] })).toBeNull();
    expect(swivelReachAsk(index, { ...byPoints, picks: [moving, point(0, 1)] })).toBeNull();
    expect(
      swivelReachAsk(index, { ...byPoints, picks: [moving, point(0, 1), point(1, 0.5)] })?.targets
    ).toEqual([
      {
        id: SWIVEL_THROUGH,
        through: [
          [0, 1],
          [1, 0.5],
        ],
      },
    ]);
  });

  it('offers the lines the line that moves lands on, nothing while asked, and the site the clicks name', () => {
    const landing = (line: number, target: number, fold: SheetPoint): FoldSwivelLanding => ({
      line,
      target,
      directions: [true, false],
      op: {
        kind: 'swivel',
        via: 'edge',
        fold,
        edge: [0, 0],
        target: { via: 'crease', at: [0, 0] },
        direction: 'valley',
        lineOntoLine: true,
      },
      answer: {
        analysis: { kind: 'swivel-by-edge', ...analysis() },
        emergents: [],
        orders: null,
      },
    });
    const view = swivelReachView({
      landings: [
        landing(1, 2, [0.2, 0.2]),
        landing(1, 4, [0.4, 0.4]),
        landing(1, SWIVEL_THROUGH, [0.7, 0.7]),
      ],
    });
    const moving = segment(1);
    const offered = swivelOffered(view, [moving]);
    expect([2, 3, 4].map((id) => offered?.(id))).toEqual([true, false, true]);
    // Before the line, or after the target, the reach decides nothing.
    expect(swivelOffered(view, [])).toBeNull();
    expect(swivelOffered(view, [moving, segment(2)])).toBeNull();
    expect(swivelOffered(null, [moving])).toBeNull();
    // While the worker is asked, nothing is offered.
    expect(swivelOffered(SWIVEL_REACH_ASKING, [moving])?.(2)).toBe(false);
    // The clicks' swivel: onto a line clicked, or onto the line through two points.
    expect(swivelPickedLanding(view, [moving, segment(4)])?.target).toBe(4);
    expect(swivelPickedLanding(view, [moving, point(0, 1), point(1, 0)])?.target).toBe(
      SWIVEL_THROUGH
    );
    // Where it swivels: the reach's site; none where it lands nowhere; not known while asked.
    expect(swivelSiteOf(view, [moving, segment(2)])).toEqual([0.2, 0.2]);
    expect(swivelSiteOf(view, [moving, point(0, 1), point(1, 0)])).toEqual([0.7, 0.7]);
    expect(swivelSiteOf(view, [moving, segment(3)])).toBeNull();
    expect(swivelSiteOf(SWIVEL_REACH_ASKING, [moving, segment(2)])).toBeUndefined();
    expect(swivelSiteOf(null, [moving, segment(2)])).toBeUndefined();
    expect(swivelReachesNothing(view)).toBe(false);
    expect(swivelReachesNothing(swivelReachView({ landings: [] }))).toBe(true);
    expect(swivelReachesNothing(SWIVEL_REACH_ASKING)).toBe(false);
  });
});
