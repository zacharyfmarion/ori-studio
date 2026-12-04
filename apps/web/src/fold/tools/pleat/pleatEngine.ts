/** A pleat composes ordinary native folds. No placement or connectivity rules are duplicated here. */
import type {
  FoldChoices,
  FoldModelLine,
  FoldPleatOp,
  FoldPleatPlacement,
  FoldWorkingPlane,
  SheetPoint,
} from '../../document/foldSequenceDocument';
import type { FoldStatePoses } from '../../engine/foldEngineSpatialWire';
import type { FoldWasmPlaneEngine } from '../../engine/foldEnginePlaneCalls';
import { frontRelativeLetter } from '../foldStepBuilder';
import { pleatPlanePaper, spatialPleatReturn } from './spatialPleat';
import type { FoldWasmEngine } from '../../engine/foldEngineCalls';
import { FoldSearchStopped, runFoldSearch, type FoldSearch } from '../../engine/foldSearch';
import type {
  FoldOrderQuery,
  FoldOrderSelection,
  FoldWasmCompoundEngine,
} from '../../engine/foldEngineCompoundCalls';
import {
  flatSceneOf,
  type FoldActed,
  type FoldAxiomCandidates,
  type FoldAnalysed,
  type FoldEngineOp,
  type FoldEngineOutcome,
  type FoldEngineRefused,
  type FoldScene,
  type FoldStateScene,
  type FoldStepLanded,
} from '../../engine/foldEngineWire';
import {
  applyIsometry,
  clipConvex,
  invertIsometry,
  insideConvex,
  lineThrough,
  polygonArea,
  polygonCentroid,
  toPair,
  toPoint,
  transformLine,
} from '../../canvas/foldCanvasGeometry';
import { faceAt, modelMap, reflection, RepeatFailure } from '../../repeat/repeatGeometry';

import { pleatArrow, pleatReturnSpans } from './pleatActionGeometry';

export type PleatEngine = FoldWasmEngine &
  FoldWasmCompoundEngine &
  Pick<FoldWasmPlaneEngine, 'plane_action' | 'plane_axiom_candidates'>;
export type PleatInput = Extract<FoldEngineOp, { kind: 'pleat' }>;
const fail = (reason: string): FoldEngineRefused => ({
  status: 'refused',
  refusal: { code: 'pleat_failed', reason },
  fixes: [],
  faces: [],
  vertices: [],
});
class Refused extends Error {
  constructor(readonly result: FoldEngineRefused) {
    super(result.refusal.code);
  }
}
/** Read the intermediate state of a pleat constructed in flat model coordinates. */
function flatScene(raw: PleatEngine, state: number): FoldScene {
  const scene = flatSceneOf(raw.scene(state) as FoldStateScene);
  if (!scene) {
    throw new Refused({
      status: 'refused',
      refusal: { code: 'placed_parent', op: 'pleat' },
      fixes: [],
      faces: [],
      vertices: [],
    });
  }
  return scene;
}
const take = <T>(value: FoldEngineOutcome<T>): T => {
  if (value.status !== 'ok') throw new Refused(value);
  return value;
};
/** Whether the end beyond the mountain line moves (Swap): the valley folds first, and the mountain returns it. */
export function pleatMovesMountainEnd(op: Pick<FoldPleatOp, 'end'>): boolean {
  return op.end === 'mountain';
}
/**
 * The fold a pleat makes first, along the line nearer the paper that stays:
 * the mountain along `line`, or with the mountain end moving the valley
 * along `second`. It takes the pleat's seed and moving side, and its first
 * placement once resolved.
 */
export function pleatFirst(op: PleatInput): FoldEngineOp {
  const mountainEnd = pleatMovesMountainEnd(op);
  const letter = mountainEnd ? 'valley' : 'mountain';
  return {
    kind: op.plane ? frontRelativeLetter(letter, op.plane.seen) : letter,
    ...(op.plane ? { on: op.plane.on } : {}),
    line: mountainEnd ? op.second : op.line,
    seed: op.seed,
    ...(op.moving ? { moving: op.moving } : {}),
    // A side is one of `line`'s, a model line's; the valley never is one.
    ...(op.side && !mountainEnd ? { side: op.side } : {}),
    ...(op.resolved ? { landing: op.resolved[0].landing } : {}),
  };
}
/** The first fold's choices: its line's root — the step's own, or the valley's (`secondRoot`) when it folds first — and its completion. */
export function pleatFirstChoices(choices?: FoldChoices, op?: PleatInput): FoldChoices | undefined {
  const root = op && pleatMovesMountainEnd(op) ? op.secondRoot : choices?.root;
  const completion = op?.resolved?.[0].completion;
  return root || completion
    ? { ...(root ? { root } : {}), ...(completion ? { completion } : {}) }
    : undefined;
}
function pointInModel(scene: FoldScene, at: SheetPoint) {
  const face = scene.faces.findIndex(
    (f) =>
      f.points.length >= 3 &&
      insideConvex(
        f.points.map((v) => scene.sheet_points[v]!),
        toPoint(at),
        1e-6
      )
  );
  if (face < 0) throw new RepeatFailure('repeat_reference');
  return applyIsometry(modelMap(scene, face), toPoint(at));
}
/**
 * The line a pleat folds second, located on the starting pose: the valley,
 * or with the mountain end moving the mountain. An axiom's by its root, a
 * free line through its points, a crease by its ends.
 */
function secondLine(
  raw: PleatEngine,
  parent: number,
  scene: FoldScene,
  root: FoldModelLine | undefined,
  second: PleatInput['line'],
  plane?: FoldWorkingPlane
): FoldModelLine {
  if (second.via === 'model') return second.line;
  if (second.via === 'axiom') {
    const result = take(
      (plane
        ? raw.plane_axiom_candidates(parent, plane.on, second)
        : raw.axiom_candidates(parent, second)) as FoldEngineOutcome<FoldAxiomCandidates>
    );
    if (!root) throw new Refused(fail('reference'));
    const match = result.candidates.find(({ line }) => {
      const sign = line.n[0] * root.n[0] + line.n[1] * root.n[1] < 0 ? -1 : 1;
      return (
        Math.hypot(line.n[0] - sign * root.n[0], line.n[1] - sign * root.n[1]) < 1e-6 &&
        Math.abs(line.d - sign * root.d) < 1e-6
      );
    });
    if (!match) throw new Refused(fail('reference'));
    return match.line;
  }
  let ends: readonly [SheetPoint, SheetPoint];
  if (second.via === 'free') ends = second.through;
  else {
    const p = toPoint(second.at);
    const c = scene.creases.find((c) => {
      const dx = c.to.x - c.from.x,
        dy = c.to.y - c.from.y,
        length = Math.hypot(dx, dy);
      const u = ((p.x - c.from.x) * dx + (p.y - c.from.y) * dy) / (length * length);
      return (
        c.letter !== null &&
        u >= -1e-7 &&
        u <= 1 + 1e-7 &&
        Math.abs(dx * (p.y - c.from.y) - dy * (p.x - c.from.x)) < length * 1e-7
      );
    });
    if (!c) throw new Refused(fail('reference'));
    ends = [toPair(c.from), toPair(c.to)];
  }
  const line = lineThrough(pointInModel(scene, ends[0]), pointInModel(scene, ends[1]));
  if (!line) throw new Refused(fail('lines'));
  return line;
}
function geometry(raw: PleatEngine, parent: number, op: PleatInput, choices?: FoldChoices) {
  const mountainEnd = pleatMovesMountainEnd(op);
  const first = pleatFirst(op),
    rooted = pleatFirstChoices(choices, op);
  const { analysis, spatial } = take(
    raw.analyse(parent, first, rooted) as FoldEngineOutcome<FoldAnalysed>
  );
  const scene = raw.scene(parent) as FoldStateScene;
  const source =
    scene.spatial && spatial && op.plane
      ? pleatPlanePaper(scene, raw.poses(parent) as FoldStatePoses, spatial, op.plane)
      : flatSceneOf(scene);
  if (!source) throw new Refused(fail('reference'));
  const second = mountainEnd
      ? secondLine(raw, parent, source, choices?.root, op.line, spatial ? op.plane : undefined)
      : secondLine(raw, parent, source, op.secondRoot, op.second, spatial ? op.plane : undefined),
    a = analysis.line;
  const parallel = Math.abs(a.n[0] * second.n[1] - a.n[1] * second.n[0]) < 1e-8;
  const sign = a.n[0] * second.n[0] + a.n[1] * second.n[1] < 0 ? -1 : 1;
  const aligned = {
    n: [second.n[0] * sign, second.n[1] * sign] as const,
    d: second.d * sign,
  };
  const side = analysis.side === 'positive' ? 1 : -1;
  // The line folded second must lie on the side that moves, apart from the first.
  if (parallel && (aligned.d - a.d) * side <= 1e-6) throw new Refused(fail('lines'));
  return {
    first,
    rooted,
    analysis,
    source,
    second: aligned,
    side: side as 1 | -1,
    mountainEnd,
    spatial,
  };
}
function returnFold(
  raw: PleatEngine,
  parent: number,
  op: PleatInput,
  choices: FoldChoices | undefined,
  first: FoldStepLanded
) {
  const g = geometry(raw, parent, op, choices);
  if (g.spatial) {
    const back = spatialPleatReturn(
      g.source,
      g.analysis,
      g.second,
      g.side,
      raw.poses(first.state) as FoldStatePoses,
      g.mountainEnd ? 'mountain' : 'valley'
    );
    if (!back) throw new Refused(fail('tip'));
    return back;
  }
  const scene = flatScene(raw, first.state);
  const line = transformLine(reflection(g.analysis.line), g.second);
  const witnesses: SheetPoint[] = [],
    allowed = new Set<number>();
  for (let i = 0; i < scene.faces.length; i++) {
    const sheet = scene.faces[i]!.points.map((p) => scene.sheet_points[p]!);
    const at = toPair(polygonCentroid(sheet)),
      owner = faceAt(g.source, at),
      original = pointInModel(g.source, at);
    if (
      !g.analysis.moving.includes(g.source.lineage[owner]!.id) ||
      (g.analysis.line.n[0] * original.x + g.analysis.line.n[1] * original.y - g.analysis.line.d) *
        g.side <=
        1e-8
    )
      continue;
    allowed.add(scene.lineage[i]!.id);
    const transform = modelMap(scene, i);
    const tip = clipConvex(
      sheet.map((p) => applyIsometry(transform, p)),
      line,
      g.side
    );
    if (tip.length >= 3 && Math.abs(polygonArea(tip)) > 1e-10)
      witnesses.push(toPair(applyIsometry(invertIsometry(transform), polygonCentroid(tip))));
  }
  if (!witnesses.length) throw new Refused(fail('tip'));
  // The first fold turned the flap over. A mountain as seen now makes the
  // VALLEY line specified on the original pose, and a valley the MOUNTAIN
  // when the mountain end moves; either keeps the strip stationary.
  const second: FoldEngineOp = {
    kind: g.mountainEnd ? 'valley' : 'mountain',
    line: { via: 'model', line },
    side: g.side === 1 ? 'positive' : 'negative',
    seed: { scope: 'flaps', at: witnesses },
  };
  return { second, allowed };
}
function choiceFor(
  rooted: FoldChoices | undefined,
  p: FoldPleatPlacement
): FoldChoices | undefined {
  return rooted || p.completion
    ? { ...rooted, ...(p.completion ? { completion: p.completion } : {}) }
    : undefined;
}
function placed(op: FoldEngineOp, p: FoldPleatPlacement): FoldEngineOp {
  if (op.kind !== 'mountain' && op.kind !== 'valley')
    throw new Error('A pleat leg must be a plain fold');
  return { ...op, landing: p.landing };
}
/** One leg's placements: the engine's placement search, one batch (at most 150 ms) between yields. */
function* placements(
  raw: PleatEngine,
  state: number,
  op: FoldEngineOp,
  choices: FoldChoices | undefined,
  query: FoldOrderQuery
): FoldSearch<FoldPleatPlacement[]> {
  let result = take(
    raw.order_selection(state, op, choices, {
      ...query,
      index: 0,
      batch: 0,
    }) as FoldEngineOutcome<FoldOrderSelection>
  );
  for (let batch = 1; !result.count.exact && batch <= 8; batch++) {
    yield;
    result = take(
      raw.order_selection(state, op, choices, {
        ...query,
        index: 0,
        batch,
      }) as FoldEngineOutcome<FoldOrderSelection>
    );
  }
  if (!result.count.exact || result.count.orders > 64) throw new Refused(fail('limit'));
  const entries: FoldPleatPlacement[] = [];
  for (let i = 0; i < result.count.orders; i++) {
    if (i > 0) yield;
    const item =
      i === 0
        ? result
        : take(
            raw.order_selection(state, op, choices, {
              ...query,
              index: i,
              batch: 8,
            }) as FoldEngineOutcome<FoldOrderSelection>
          );
    entries.push({
      landing: item.landing ?? { kind: 'outer' },
      ...(item.completion ? { completion: item.completion } : {}),
    });
  }
  raw.release_order_search?.(state);
  return entries;
}
function verifySecond(
  raw: PleatEngine,
  state: number,
  op: FoldEngineOp,
  choices: FoldChoices | undefined,
  allowed: Set<number>
) {
  const a = take(raw.analyse(state, op, choices) as FoldEngineOutcome<FoldAnalysed>).analysis;
  const extra = a.moving.filter((face) => !allowed.has(face));
  if (extra.length) throw new Refused({ ...fail('material'), faces: extra });
}

/** A rejected return is shown on the original paper, before the first leg split it. */
function rejectedReturn(
  raw: PleatEngine,
  parent: number,
  first: number,
  op: PleatInput,
  detail: FoldEngineRefused
): FoldEngineRefused {
  const refusal = fail('return');
  if (!op.plane || (!detail.faces.length && !detail.edges?.length)) return refusal;
  const before = raw.poses(parent) as FoldStatePoses;
  const after = raw.poses(first) as FoldStatePoses;
  const faces = new Set<number>();
  for (const id of detail.faces) {
    const piece = after.faces.find((face) => face.id === id);
    if (!piece) continue;
    const inside = polygonCentroid(piece.ring.map((v) => after.sheet_points[v]!));
    const original = before.faces.find((face) =>
      insideConvex(
        face.ring.map((v) => before.sheet_points[v]!),
        inside
      )
    );
    if (original) faces.add(original.id);
  }
  const edges = detail.edges?.filter((id) => before.creases.some((crease) => crease.id === id));
  return {
    ...refusal,
    faces: [...faces].sort((a, b) => a - b),
    ...(edges?.length ? { edges } : {}),
  };
}
/**
 * How long a pleat's order search may run: two legs whose placement searches
 * each run all nine of the engine's 150 ms batches (2.7 s), and the folds
 * between them. Of 740 pleats across every state of the design fixtures
 * (`engine/foldSearchTiming.wasm.test.ts`) the slowest took 2.5 s (heart, 52
 * faces, refused by the count cap) and the slowest that landed 1.3 s; the
 * counts alone allow sixty-five legs, about 90 s. A search for more orders
 * (`FoldOrderQuery.maxNodes`, four times as many each time) gets as many
 * times as long.
 */
export const PLEAT_SEARCH_MS = 4000;

/** The order search's budget for a query: {@link PLEAT_SEARCH_MS}, times how much more it asks to search. */
export function pleatSearchBudget(query: FoldOrderQuery): number {
  const asked = query.maxNodes ?? DEFAULT_MAX_NODES;
  return PLEAT_SEARCH_MS * Math.max(1, Math.min(64, asked / DEFAULT_MAX_NODES));
}

/** The engine's own default search size (`OrderQuery::limits`), which a search for more orders multiplies. */
const DEFAULT_MAX_NODES = 200_000;

/**
 * A search that ran out of time: whether the pleat fits is not known. The
 * engine's own refusal for one (`CompletionRefusal::BudgetExceeded`), which
 * the order review answers with a search for more.
 */
function outOfTime(): FoldEngineRefused {
  return {
    status: 'refused',
    refusal: { code: 'budget_exceeded', limit: 'deadline', nodes: 0 },
    fixes: [],
    faces: [],
    vertices: [],
  };
}

/** The pleat's orders, run to the end within {@link pleatSearchBudget}: for the synchronous calls. */
export function pleatOrders(
  raw: PleatEngine,
  parent: number,
  op: PleatInput,
  choices: FoldChoices | undefined,
  query: FoldOrderQuery
): FoldEngineOutcome<FoldOrderSelection> {
  return runFoldSearch(pleatOrderSearch(raw, parent, op, choices, query), pleatSearchBudget(query));
}

type PleatFound = { resolved: NonNullable<FoldPleatOp['resolved']>; key: string }[];

function pleatAnswer(
  results: PleatFound,
  query: FoldOrderQuery,
  exact: boolean
): FoldEngineOutcome<FoldOrderSelection> {
  const index = query.index % results.length;
  return {
    status: 'ok',
    index,
    count: { orders: results.length, exact },
    completion: null,
    pleat: results[index]!.resolved,
  };
}

/**
 * Every way the pleat lands: each placement of its mountain, then each of
 * the valley that returns it, as a search (`engine/foldSearch.ts`) that
 * yields between engine calls. Every state it lands is let go however it
 * ends. Out of time, it answers with the ways found so far as an incomplete
 * count, as the engine's own order searches do, or with {@link outOfTime}
 * when it has found none.
 */
export function* pleatOrderSearch(
  raw: PleatEngine,
  parent: number,
  op: PleatInput,
  choices: FoldChoices | undefined,
  query: FoldOrderQuery
): FoldSearch<FoldEngineOutcome<FoldOrderSelection>> {
  const owned: number[] = [];
  const results: PleatFound = [];
  try {
    const input = { ...op, resolved: undefined },
      g = geometry(raw, parent, input, choices);
    let refusal = fail('placement'),
      attempts = 0;
    for (const p of yield* placements(raw, parent, g.first, g.rooted, query)) {
      yield;
      const one = take(
        raw.apply(
          parent,
          placed(g.first, p),
          choiceFor(g.rooted, p)
        ) as FoldEngineOutcome<FoldStepLanded>
      );
      owned.push(one.state);
      try {
        const firstOp = { ...input, resolved: [p, p] as const };
        const { second, allowed } = returnFold(raw, parent, firstOp, choices, one);
        yield;
        for (const q of yield* placements(raw, one.state, second, undefined, query)) {
          if (++attempts > 256) throw new Refused(fail('limit'));
          yield;
          try {
            const twoOp = placed(second, q),
              twoChoices = choiceFor(undefined, q);
            verifySecond(raw, one.state, twoOp, twoChoices, allowed);
            const two = take(
              raw.apply(one.state, twoOp, twoChoices) as FoldEngineOutcome<FoldStepLanded>
            );
            owned.push(two.state);
            const key = [...raw.canonical_keys(two.state)].sort().join('\n');
            if (!results.some((r) => r.key === key)) results.push({ resolved: [p, q], key });
          } catch (error) {
            if (!(error instanceof Refused)) throw error;
            refusal = rejectedReturn(raw, parent, one.state, input, error.result);
          }
        }
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        if ('reason' in error.result.refusal && error.result.refusal.reason === 'limit')
          throw error;
        refusal = rejectedReturn(raw, parent, one.state, input, error.result);
      }
    }
    return results.length ? pleatAnswer(results, query, true) : refusal;
  } catch (error) {
    if (error instanceof Refused) return error.result;
    if (error instanceof RepeatFailure) return fail('reference');
    if (error instanceof FoldSearchStopped && error.reason === 'budget')
      return results.length ? pleatAnswer(results, query, false) : outOfTime();
    throw error;
  } finally {
    raw.release_order_search?.(parent);
    raw.release(Uint32Array.from(owned));
  }
}

export function applyPleat(
  raw: PleatEngine,
  parent: number,
  input: PleatInput,
  choices: FoldChoices | undefined,
  hold: (state: number, children: number[]) => void
): FoldEngineOutcome<FoldStepLanded> {
  const owned: number[] = [];
  try {
    let op = input;
    if (!op.resolved) {
      const result = take(pleatOrders(raw, parent, op, choices, { index: 0 }));
      // One way found before the time ran out is not the only way.
      if (result.count.orders !== 1 || !result.count.exact)
        return {
          status: 'refused',
          refusal: { code: 'choice_needed', choice: 'completion' },
          fixes: [],
          faces: [],
          vertices: [],
        };
      op = { ...op, resolved: result.pleat };
    }
    const [p, q] = op.resolved!,
      g = geometry(raw, parent, op, choices);
    const first = take(
      raw.apply(
        parent,
        placed(g.first, p),
        choiceFor(g.rooted, p)
      ) as FoldEngineOutcome<FoldStepLanded>
    );
    owned.push(first.state);
    const { second, allowed } = returnFold(raw, parent, op, choices, first),
      two = placed(second, q),
      chosen = choiceFor(undefined, q);
    verifySecond(raw, first.state, two, chosen, allowed);
    const last = take(raw.apply(first.state, two, chosen) as FoldEngineOutcome<FoldStepLanded>);
    owned.push(last.state);
    hold(last.state, [first.state]);
    owned.length = 0;
    // The final leg's tuck/compound report describes only half of the pleat.
    return { status: 'ok', state: last.state, summary: last.summary, report: null };
  } catch (error) {
    if (error instanceof Refused)
      return owned.length
        ? rejectedReturn(raw, parent, owned[0]!, input, error.result)
        : error.result;
    if (error instanceof RepeatFailure) return fail('reference');
    throw error;
  } finally {
    raw.release(Uint32Array.from(owned));
  }
}
export function pleatAction(
  raw: PleatEngine,
  parent: number,
  op: PleatInput,
  choices?: FoldChoices
): FoldEngineOutcome<FoldActed> {
  try {
    const g = geometry(raw, parent, op, choices),
      original = take(
        (op.plane && g.spatial
          ? raw.plane_action(parent, g.first, g.rooted, op.plane.seen)
          : raw.action(parent, g.first, g.rooted)) as FoldEngineOutcome<FoldActed>
      );
    // The first fold's spans are its own letter's: the return's are the other.
    const spans = pleatReturnSpans(
      g.source,
      g.analysis.moving,
      g.analysis.line,
      g.second,
      g.side,
      g.mountainEnd ? 'mountain' : 'valley'
    );
    const view = original.spatial?.flipped
      ? ([-1, 0, 0, 0, 1, 0] as const)
      : g.source.view_transform;
    const returned = original.spatial?.flipped
      ? spans.map((s) => ({
          ...s,
          from: applyIsometry(view, s.from),
          to: applyIsometry(view, s.to),
        }))
      : spans;
    const arrow = pleatArrow(
      transformLine(view, g.analysis.line),
      transformLine(view, g.second),
      returned
    );
    return {
      status: 'ok',
      ...original,
      action: {
        ...original.action,
        grip: null,
        spans: [...original.action.spans, ...returned],
        ...(arrow ? { pleat: arrow } : {}),
      },
    };
  } catch (error) {
    if (error instanceof Refused) return error.result;
    if (error instanceof RepeatFailure) return fail('reference');
    throw error;
  }
}
