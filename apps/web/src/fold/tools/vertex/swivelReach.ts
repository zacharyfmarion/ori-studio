/**
 * Where a swivel lays the line it moves (owner feedback, 2026-12-08: a
 * swivel puts one line onto another — on a roof, the crease from the apex
 * swung onto the centre line). Once the line that moves is clicked, every
 * line the folder might lay it on is asked, in one call in the worker: one
 * round trip per pick, never one per pointer move (plan D14, tier 1). The
 * engine lists where the line can swivel onto each (`swivel_sites`: the
 * folded edges the line halfway between them crosses, nearest where they
 * meet first, each with the ways it compiles), once per line: on a grid most
 * lines are many creases (a 291-crease model has 44 lines). A target is
 * offered only where the line lands on its own crease (owner feedback,
 * 2026-12-08: only lines whose sections on the paper overlap), so the
 * engine says, per target, which sites lay the line on it which way. The
 * sites are described through the compound question in that order, each at
 * most once for every target on its line, until one lands the folder's way
 * on the target and it is known whether the other way lands on it at any: a
 * site that compiles may still find no layer order, and only the compound
 * answer says it lands. The swivel is kept at the first site that lands the
 * folder's way, else the first that lands the other. What lands
 * is kept with the answer its preview draws, so the canvas lights
 * the lines it can land on, previews a swivel under the pointer before it is
 * clicked, and the click takes that site (owner feedback, 2026-10-12: offer
 * only the choices that land, and show them at every pick).
 *
 * A line is offered when the line that moves lands on it one way or the
 * other. It is kept as it will be folded (`vertexChosenOp`): the folder's
 * way and kind, whether or not they land at its site — one that lands only
 * the other way is folded as asked and refused, and the refusal offers the
 * other way (owner feedback, 2026-10-20: never fold another way than the one
 * asked without saying so). Turned the other way, the line may land at
 * another site, so the folder's way is part of what is asked.
 *
 * Pure: the engine's two questions are handed in.
 */
import {
  workingPlaneFields,
  type FoldDirection,
  type FoldSwivelKind,
  type FoldSwivelTarget,
  type FoldVertexOp,
  type FoldWorkingPlane,
  type SheetPoint,
} from '../../document/foldSequenceDocument';
import type { FoldCompoundAnalysis } from '../../engine/foldEngineCompoundWire';
import type {
  FoldSwivelSite,
  FoldSwivelSites,
  FoldSwivelSitesOp,
  FoldVertexAnalysed,
} from '../../engine/foldEngineSquashWire';
import type { FoldEngineOutcome } from '../../engine/foldEngineWire';
import type { FoldPick, FoldPickIndex } from '../../canvas/foldPicking';
import type { FoldToolState } from '../foldToolState';
import {
  middleOf,
  swivelKindsLanding,
  swivelTargetOf,
  vertexChosenOp,
  type FoldVertexTaken,
} from './vertexStep';

/** A line offered, by Fold's edge id, and a sheet point inside it: what names it to the engine. */
export interface FoldSwivelReachLine {
  id: number;
  at: SheetPoint;
}

/** The id of a target named by two points: no line of the paper has it. */
export const SWIVEL_THROUGH = -1;

/** A target named by the two points clicked, by their sheet points. */
export interface FoldSwivelReachThrough {
  id: typeof SWIVEL_THROUGH;
  through: readonly [SheetPoint, SheetPoint];
}

export type FoldSwivelReachTarget = FoldSwivelReachLine | FoldSwivelReachThrough;

/** What is asked: the line that moves, the folder's way, and the lines it may land on. */
export interface FoldSwivelReachAsk {
  plane?: FoldWorkingPlane;
  /** The line that moves: any crease or edge. */
  line: FoldSwivelReachLine;
  /** The way the folder would fold it, when it lands that way. */
  direction: FoldDirection;
  /**
   * The kind preferred where it lands: open when absent, as the canvas asks
   * it, since a kind is chosen only once the swivel is previewed.
   */
  kind?: FoldSwivelKind;
  /** Every line a click can take as the target, or the line through the two points clicked. */
  targets: readonly FoldSwivelReachTarget[];
}

/** A swivel that lands some way: the line that moves and the line it lands on, by id, as it will be folded. */
export interface FoldSwivelLanding {
  line: number;
  target: number;
  /** Valley, then mountain, as the viewer sees them: whether it lands that way at a site of its own, of the kind asked. */
  directions: readonly [boolean, boolean];
  /** Open, then inside: whether it lands that kind either way at its site. */
  kinds?: readonly [boolean, boolean];
  /** The op as it will be folded: at its site, the folder's way and kind. */
  op: FoldVertexOp;
  /** What the engine said of that op: what its preview draws. */
  answer: FoldVertexAnalysed;
}

export interface FoldSwivelReach {
  /** Every pair that lands, targets in the order asked. */
  landings: FoldSwivelLanding[];
}

/** The compound question, for one op on the state asked about. */
export type FoldSwivelAsk = (op: FoldVertexOp) => FoldEngineOutcome<FoldCompoundAnalysis>;

/** Where one line can swivel onto each target (`swivel_sites`), on the state asked about: each line once. */
export type FoldSwivelSitesAsk = (ops: readonly FoldSwivelSitesOp[]) => FoldSwivelSites;

/** No choice made yet. */
const UNCHOSEN: FoldVertexTaken = { squashTarget: null, emergent: null, order: 0 };

function vertexAnswer(reply: FoldEngineOutcome<FoldCompoundAnalysis>): FoldVertexAnalysed | null {
  return reply.status === 'ok' &&
    reply.family === 'vertex' &&
    reply.analysis.kind === 'swivel-by-edge'
    ? reply
    : null;
}

/** A site described: the op as it will be folded, and what the engine said of it. */
interface FoldSwivelDescribed {
  op: FoldVertexOp;
  answer: FoldVertexAnalysed;
  /** The answer to the op as first asked: which ways and kinds land there. */
  first: FoldVertexAnalysed;
}

/** One site, described: as it will be folded, whether or not it lands. */
function describedOf(ask: FoldSwivelAsk, op: FoldVertexOp): FoldSwivelDescribed | null {
  const first = vertexAnswer(ask(op));
  if (!first) return null;
  const chosen = vertexChosenOp(op, first, UNCHOSEN);
  if (!chosen) return null;
  const answer = chosen.again ? vertexAnswer(ask(chosen.op)) : first;
  return answer ? { op: chosen.op, answer, first } : null;
}

function targetOf(target: FoldSwivelReachTarget): FoldSwivelTarget {
  return 'through' in target
    ? { via: 'free', through: [target.through[0], target.through[1]] }
    : { via: 'crease', at: target.at };
}

/** A line's sites described so far, by index: shared by every target on the line. */
type FoldSwivelDescribedSites = Map<number, FoldSwivelDescribed | null>;

/**
 * Where a line lands on one target, as it will be folded (module docs):
 * at the first site that lands the folder's way on it, else the first that
 * lands the other, and whether it lands each way at any site — valley, then
 * mountain. Null when it lands at none. `onto` is, per site, which ways lay
 * the line on this target.
 */
function landingAt(
  ask: FoldSwivelAsk,
  sitesOp: FoldSwivelSitesOp,
  sites: readonly FoldSwivelSite[],
  onto: readonly (readonly [boolean, boolean])[],
  way: 0 | 1,
  described: FoldSwivelDescribedSites
): { described: FoldSwivelDescribed; directions: [boolean, boolean] } | null {
  const describe = (k: number): FoldSwivelDescribed | null => {
    const site = sites[k];
    if (!site) return null;
    if (!described.has(k)) described.set(k, describedOf(ask, { ...sitesOp, fold: site.fold }));
    return described.get(k) ?? null;
  };
  const firstLanding = (w: 0 | 1) =>
    sites.findIndex((_, k) => onto[k]?.[w] === true && describe(k)?.first.directions?.[w] === true);
  const mine = firstLanding(way);
  const other = firstLanding(way === 0 ? 1 : 0);
  const at = describe(mine >= 0 ? mine : other);
  if (!at) return null;
  return {
    described: at,
    directions: way === 0 ? [mine >= 0, other >= 0] : [other >= 0, mine >= 0],
  };
}

/**
 * The op a landing on one target folds, onto another on the same line: the
 * same swivel, its target named by the line clicked.
 */
function onTarget(op: FoldVertexOp, target: FoldSwivelTarget): FoldVertexOp {
  return op.kind === 'swivel' && 'target' in op ? { ...op, target } : op;
}

/** Every target asked, what lands some way kept (see the module docs). */
export function swivelReach(
  ask: FoldSwivelAsk,
  sitesOf: FoldSwivelSitesAsk,
  request: FoldSwivelReachAsk
): FoldSwivelReach {
  const { line, direction, kind = 'open' } = request;
  const way = direction === 'valley' ? 0 : 1;
  const targets = request.targets.filter((target) => target.id !== line.id);
  const sitesOps = targets.map((target): FoldSwivelSitesOp => ({
    ...workingPlaneFields(request.plane),
    kind: 'swivel',
    via: 'edge',
    edge: line.at,
    target: targetOf(target),
    direction,
    ...(kind === 'inside' ? { swivel: 'inside' as const } : {}),
    lineOntoLine: true,
  }));
  const found: FoldSwivelSites =
    sitesOps.length > 0 ? sitesOf(sitesOps) : { line: [], sites: [], onto: [] };
  // Each line's sites described at most once, for every target on it.
  const describedOn = new Map<number, FoldSwivelDescribedSites>();
  const landings: FoldSwivelLanding[] = [];
  targets.forEach((target, k) => {
    const on = found.line[k];
    const sitesOp = sitesOps[k];
    if (on === null || on === undefined || !sitesOp) return;
    let sitesDescribed = describedOn.get(on);
    if (!sitesDescribed) {
      sitesDescribed = new Map();
      describedOn.set(on, sitesDescribed);
    }
    const sites = found.sites[on] ?? [];
    const landed = landingAt(ask, sitesOp, sites, found.onto[k] ?? [], way, sitesDescribed);
    if (!landed) return;
    const { described, directions } = landed;
    const kinds = swivelKindsLanding(described.first);
    landings.push({
      line: line.id,
      target: target.id,
      directions,
      ...(kinds ? { kinds } : {}),
      op: onTarget(described.op, sitesOp.target),
      answer: described.answer,
    });
  });
  return { landings };
}

// ---------------------------------------------------------------------------
// What the canvas asks, and how it reads the answer

/**
 * What a swivel's clicks so far ask: the line that moves, and every line
 * either pane offers, each once by its edge id — or, for a target named by
 * two points, the line through them once both are clicked. Null before the
 * line that moves, for a target by two points before both are in, and for
 * a swivel by its valley and mountain.
 */
export function swivelReachAsk(
  index: FoldPickIndex,
  tools: Pick<FoldToolState, 'tool' | 'swivelInput' | 'swivelTarget' | 'picks' | 'vertexDirection'>
): FoldSwivelReachAsk | null {
  if (tools.tool !== 'swivel' || tools.swivelInput === 'valley-mountain') return null;
  const [moving, ...onto] = tools.picks;
  if (moving?.kind !== 'segment') return null;
  const line = { id: moving.edge, at: middleOf(moving) };
  const asked = {
    ...workingPlaneFields(moving.placed),
    line,
    direction: tools.vertexDirection,
  };
  if (tools.swivelTarget === 'points') {
    const target = onto.length === 2 ? swivelTargetOf(tools, onto) : null;
    return target?.via === 'free'
      ? { ...asked, targets: [{ id: SWIVEL_THROUGH, through: target.through }] }
      : null;
  }
  const targets = new Map<number, FoldSwivelReachLine>();
  for (const segment of [...index.folded.segments, ...index.creasePattern.segments]) {
    // This reach catalog resolves physical edges by midpoint. Crease marks
    // instead locate a line by their stretch (the normal Locate line path).
    if (segment.creaseMark || segment.edge === moving.edge) continue;
    if (!targets.has(segment.edge))
      targets.set(segment.edge, { id: segment.edge, at: middleOf(segment) });
  }
  return { ...asked, targets: [...targets.values()] };
}

/** A swivel's reach, as the canvas and the window read it. */
export interface FoldSwivelReachView {
  /** Asked, and not answered yet: nothing is offered meanwhile. */
  status: 'asking' | 'ready';
  /** The lines that land on some line, by edge id: the one that moves, or none. */
  lines: ReadonlySet<number>;
  /** Per line that lands, the lines it lands on, by edge id, each as it will be folded. */
  targets: ReadonlyMap<number, ReadonlyMap<number, FoldSwivelLanding>>;
}

export const SWIVEL_REACH_ASKING: FoldSwivelReachView = {
  status: 'asking',
  lines: new Set(),
  targets: new Map(),
};

export function swivelReachView(reach: FoldSwivelReach): FoldSwivelReachView {
  const targets = new Map<number, Map<number, FoldSwivelLanding>>();
  for (const landing of reach.landings) {
    let lines = targets.get(landing.line);
    if (!lines) {
      lines = new Map();
      targets.set(landing.line, lines);
    }
    lines.set(landing.target, landing);
  }
  return { status: 'ready', lines: new Set(targets.keys()), targets };
}

/** The line that moves lands on nothing: the window says so, and a click picks another line. */
export function swivelReachesNothing(reach: FoldSwivelReachView | null): boolean {
  return reach?.status === 'ready' && reach.lines.size === 0;
}

/**
 * Which lines a swivel's next click is offered, by edge id: once the line
 * that moves is clicked, the lines it lands on — none while the worker is
 * asked. Null when its reach decides nothing: before that click, after the
 * target, and for a target named by two points.
 */
export function swivelOffered(
  reach: FoldSwivelReachView | null,
  picks: readonly FoldPick[]
): ((line: number) => boolean) | null {
  const [moving] = picks;
  if (!reach || picks.length !== 1 || moving?.kind !== 'segment') return null;
  const lines = reach.targets.get(moving.edge);
  return (target) => lines?.has(target) === true;
}

/** The swivel a line and a target make, as it will be folded, when they land; null otherwise, or while asking. */
export function swivelLanding(
  reach: FoldSwivelReachView | null,
  line: number | null,
  target: number | null
): FoldSwivelLanding | null {
  if (!reach || line === null || target === null) return null;
  return reach.targets.get(line)?.get(target) ?? null;
}

/** The landing the swivel's clicks name, once its line and target are clicked. */
export function swivelPickedLanding(
  reach: FoldSwivelReachView | null,
  picks: readonly FoldPick[]
): FoldSwivelLanding | null {
  const [moving, target, second] = picks;
  const id =
    target?.kind === 'segment'
      ? target.edge
      : target?.kind === 'point' && second?.kind === 'point'
        ? SWIVEL_THROUGH
        : null;
  return swivelLanding(reach, moving?.kind === 'segment' ? moving.edge : null, id);
}

/**
 * Where the swivel the clicks name meets: the sheet point on its folded
 * edge, as the reach found it (the op's `fold`). Null once the reach has
 * answered and the line lands nowhere on its target; undefined while it is
 * asked, or with nothing asked.
 */
export function swivelSiteOf(
  reach: FoldSwivelReachView | null,
  picks: readonly FoldPick[]
): SheetPoint | null | undefined {
  if (reach?.status !== 'ready') return undefined;
  const op = swivelPickedLanding(reach, picks)?.op;
  return op && op.kind === 'swivel' && 'fold' in op ? op.fold : null;
}
