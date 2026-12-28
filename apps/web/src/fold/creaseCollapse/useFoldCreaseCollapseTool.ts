import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trackFoldRefused, type FoldStepCollapseHold } from '../../analytics';
import { reportError } from '../../monitoring';
import type { Point } from '../../lib/geometry';
import type {
  FoldCollapseHoldHit,
  FoldHit,
  FoldHitRadii,
  FoldPaneId,
  FoldPickIndex,
} from '../canvas/foldPicking';
import type { FoldPlacedMap } from '../canvas/placed/foldPlacedMap';
import type { FoldToolStep } from '../canvas/useFoldToolPreview';
import type { FoldCollapseOp, FoldCollapseTo, SheetPoint } from '../document/foldSequenceDocument';
import type {
  FoldCollapseFinding,
  FoldCollapseOpened,
  FoldCollapseVertexRule,
} from '../engine/foldEngineIoWire';
import {
  flatSceneOf,
  type FoldEngineRefused,
  type FoldPlacedScene,
  type FoldScene,
} from '../engine/foldEngineWire';
import type { FoldOrderResolution } from '../orders/useFoldOrderResolution';
import { foldStepInputKey } from '../session/foldSessionEngine';
import { FOLD_SCENE_QUERY } from '../session/foldStateQueries';
import { useFoldStateQuery, type FoldSessionSurface } from '../session/useFoldSession';
import { foldToolInputKey, foldTools, type FoldToolState } from '../tools/foldToolState';
import type { FoldCollapseMode, FoldCollapseStart } from './creaseCollapseHistory';
import {
  collapseHoldHit,
  collapseHoldKind,
  collapseHoldPieces,
  type FoldCollapseHoldPieces,
} from './creaseCollapseHold';
import {
  collapseClicked,
  collapseExistingHit,
  collapseModeOn,
  collapseNewHit,
  collapsePaperCreased,
} from './creaseCollapseInput';
import { collapsePieceIndex, type FoldCollapsePieceIndex } from './creaseCollapsePieces';
import {
  collapseHoldHitPlaced,
  collapseHoldPiecesPlaced,
  collapsePlanePieceIndex,
  type FoldCollapseHoldPlaced,
} from './creaseCollapsePlaced';
import {
  collapseFolds,
  collapsePicksKey,
  collapseStretches,
  picksOn,
  type FoldCollapsePick,
} from './creaseCollapsePicks';
import { collapseSnapTargets, type FoldCollapseSnapTargets } from './creaseCollapseSnap';
import {
  MIN_FEATURE,
  collapseNewLinesKey,
  collapseNewLists,
  type FoldCollapseNewLine,
  type FoldCollapseStretch,
} from './creaseCollapseStretches';
import type {
  FoldCreaseCollapseProblem,
  FoldCreaseCollapseWindowView,
  FoldCreaseCollapseWindowVerbs,
} from './creaseCollapseToolWindow';

/** How long the tool waits after a click before it asks the engine: a run of clicks asks once, for the last. */
export const CREASE_COLLAPSE_DELAY_MS = 120;

/** No refusal, no marks: one array each, so the marks drawn from them stay the same between renders. */
const NO_POINTS: readonly SheetPoint[] = [];
const NO_FINDINGS: readonly FoldCollapseFinding[] = [];

/**
 * The folded pane while it shows the Collapse previewed in 3D, as Collapse
 * reads it (`implementation-plans/fold-collapse-fold-angles.md`, D8): the
 * picture's map at the frame the 3D pane settled on — null until it settles —
 * and its scene.
 */
export interface FoldCollapsePlacedView {
  map: FoldPlacedMap | null;
  scene: FoldPlacedScene | null;
}

/** A held flat Collapse's order on screen: its import handle, and one listed order per component (`collapseChoice`). */
export interface FoldCollapseOrderShown {
  readonly import: number;
  readonly choice: readonly number[];
}

/** Collapse while it is in hand: its window, what the canvas previews and draws, and its clicks. */
export interface FoldCreaseCollapseTool {
  view: FoldCreaseCollapseWindowView;
  verbs: FoldCreaseCollapseWindowVerbs;
  /** The `collapse` op of the order shown, as the session previews and commits it; null while none lands. */
  step: FoldToolStep | null;
  /**
   * Its next step is on its way: creases are set, and their answer or the op
   * of the order shown is still being asked. Meanwhile the session keeps the
   * Collapse it last previewed on the panes (`useFoldToolPreview`), flat or
   * 3D, rather than drop to the step on screen between two clicks.
   */
  coming: boolean;
  /** The layer order review the window's chooser reads (`FoldOrderChooser`): Enter asks it when there are several. */
  resolution: FoldOrderResolution | null;
  /**
   * The order on screen as the engine names it — the held Collapse and one
   * listed order per component — while there is another to choose in its
   * place, listed or left out: what Edit layer order… opens the Layer order
   * dialog on (`useFoldCreaseCollapseConstraints`). Null while no Collapse is
   * held, where the creases set stack one way only, and in 3D, where a
   * Collapse has its one order.
   */
  orderShown: FoldCollapseOrderShown | null;
  /** How many layer orders the creases set land in; 1 while one or none. */
  orders: number;
  /** The creases set. */
  picks: readonly FoldCollapsePick[];
  /** The new lines drawn, on the sheet. */
  lines: readonly FoldCollapseNewLine[];
  /** Set creases the paper has, or draw new ones: always New on paper with none (`collapseModeOn`). */
  mode: FoldCollapseMode;
  /** The letter in hand. */
  to: FoldCollapseTo;
  /** The angle in hand, in degrees: 180 folds flat. */
  angle: number;
  /** Crease through all layers. */
  throughAll: boolean;
  /** A new line's start while its end is placed; null for none, and while a layer order is chosen. */
  start: FoldCollapseStart | null;
  /**
   * The pieces of the step on screen and the lines drawn, indexed on both
   * panes through the flat paper shown; while the Collapse previewed lands in
   * 3D, through the step on screen's own paper, which the Collapse folds.
   * Null until both scenes are in.
   */
  index: FoldCollapsePieceIndex | null;
  /**
   * The folded pane while it shows the Collapse previewed in 3D; null while it
   * draws the flat paper `index` is read through. In 3D, its picks are read
   * on the plane under the pointer (`hitTest`'s `plane`,
   * `creaseCollapsePlaced.ts`), and what Collapse draws there is placed
   * through `map`; the crease pattern goes on as ever.
   */
  placed: FoldCollapsePlacedView | null;
  /**
   * The vertices a refusal marks, as Edit's foldability check marks them
   * (`collapseProblem`): its points and segments in sheet coordinates.
   */
  findings: readonly FoldCollapseFinding[];
  /** The points a refusal names that no finding marks, in sheet coordinates: a dot each. */
  marked: readonly SheetPoint[];
  /**
   * What the Collapse holds still, read on the scene shown
   * (`creaseCollapseHold`): the paper that moves as one, the piece held and
   * the face under the point held. Null until the step this answer builds
   * lands, and so is shown: never read on a picture landed for other creases.
   */
  held: FoldCollapseHoldPieces | null;
  /** The same, read on the Collapse previewed in 3D through `placed.map` (`collapseHoldPiecesPlaced`); null on flat paper. */
  heldPlaced: FoldCollapseHoldPlaced | null;
  /** The Hold still pin is pressed: a click on either pane picks the paper that holds still. */
  pinning: boolean;
  /** What the Collapse holds still, as `fold step added` names it (`hold`). */
  hold: FoldStepCollapseHold;
  /**
   * What a pointer at `at` on a pane is over: the piece a click would set, or
   * in New mode where it would put an end — snapped within `radii` unless
   * `free` (Option, or the Free point latch); with the Hold still pin
   * pressed, the paper a click holds still. Nothing while an order is chosen.
   * On the folded pane of a 3D preview, `plane` is the index of the plane
   * under the pointer (`foldPlacedHitTest`), whose pieces it reads; there New
   * mode places no end, as lines are drawn on flat paper.
   */
  hitTest: (
    pane: FoldPaneId,
    at: Point,
    radii: FoldHitRadii,
    free: boolean,
    plane?: FoldPickIndex | null
  ) => FoldHit;
  /** A click on what `hitTest` found. */
  pick: (hit: FoldHit) => void;
}

/** The engine's answer for one set of creases. */
type Opened =
  | { key: string; status: 'opened'; opened: FoldCollapseOpened }
  | { key: string; status: 'refused'; refused: FoldEngineRefused }
  | { key: string; status: 'failed' };

/** One listed order per component, from the order's place in the ‹ n of m ›: the last component steps fastest. */
export function collapseChoice(components: readonly { orders: number }[], index: number): number[] {
  let rest = index;
  const choice = components.map(() => 0);
  for (let k = components.length - 1; k >= 0; k -= 1) {
    const size = Math.max(1, components[k]!.orders);
    choice[k] = rest % size;
    rest = Math.floor(rest / size);
  }
  return choice;
}

/** Why the creases set do not fold, and where the panes mark it. */
export interface FoldCreaseCollapseRefused {
  problem: FoldCreaseCollapseProblem;
  /**
   * The vertices it marks, as Edit's foldability check marks them: Edit's own
   * entries, then each vertex the refusal names that none of them covers,
   * read as one (plan D4).
   */
  findings: FoldCollapseFinding[];
  /** The sheet points it names that no finding marks: a dot each. */
  points: SheetPoint[];
}

/** The shape core's own vertex refusal draws, as Edit names the rule (plan D4). */
const RULE_OF: Readonly<Record<FoldCollapseVertexRule, string>> = {
  ends: 'NumberOfFolds',
  maekawa: 'Maekawa',
  kawasaki: 'Angles',
};

/**
 * How many folds leave `at`, as Edit counts a vertex's: one for a fold that
 * ends there, two for one running through it.
 */
function foldsMeeting(folds: readonly FoldCollapseStretch[], [x, y]: SheetPoint): number {
  let count = 0;
  for (const { a, b } of folds) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (length <= MIN_FEATURE) continue;
    if (Math.abs((x - a[0]) * dy - (y - a[1]) * dx) / length > MIN_FEATURE) continue;
    const along = ((x - a[0]) * dx + (y - a[1]) * dy) / length;
    if (along < -MIN_FEATURE || along > length + MIN_FEATURE) continue;
    count += along <= MIN_FEATURE || along >= length - MIN_FEATURE ? 1 : 2;
  }
  return count;
}

/**
 * Why a refusal says the creases do not fold, as the window words it, and
 * what the panes mark: the vertices as Edit's foldability check marks them
 * (`implementation-plans/fold-collapse-foldability-markers.md`), and a dot
 * at each point a refusal names that no vertex marks.
 *
 * The engine's own check at a vertex or the import refuses; what Edit marks
 * among the vertices the Collapse touches comes beside that refusal
 * (`findings`, plan D1, D2). A vertex the refusal names that Edit does not
 * mark is marked as Edit would, by the refusal's rule, if any: else its ✕.
 *
 * Where every vertex marked is a fold ending alone — one fold there, of
 * `folds`, the stretches that fold once the Collapse does — the window says
 * a crease ends inside the paper: a new one's when each is an end of a new
 * crease (`newEnds`, the folded new lines' ends as the request merged them).
 * A fold ending on another (a T) is a vertex like any other. With nothing of
 * Edit's, the engine's rule says which.
 *
 * Folded short of flat, Edit's 3D gate refuses
 * (`implementation-plans/fold-collapse-fold-angles.md`, D9, D10): Edit's 3D
 * marks at the vertices the Collapse touches go with it, and each point the
 * gate names that none covers — a vertex, or a face — is Edit's ✕. A vertex
 * the gate refuses by the flat rules is worded as a flat refusal; one that
 * does not close, or any Edit marks, as one that does not close up; the paper
 * passing through itself, or any other shape it cannot take, by what it is.
 * No layer order in 3D is a sentence, with what Edit marks beside it.
 */
export function collapseProblem(
  refused: FoldEngineRefused,
  newEnds: readonly SheetPoint[] = [],
  folds: readonly FoldCollapseStretch[] = []
): FoldCreaseCollapseRefused {
  const body = refused.refusal as {
    code: string;
    rule?: unknown;
    list?: unknown;
    point?: unknown;
    points?: unknown;
    findings?: unknown;
    /** The 3D gate's own code, refusing a Collapse folded short of flat (`import_not_foldable_3d`). */
    reason?: unknown;
    /** Why no layer order was found in 3D (`import_3d_no_order`). */
    why?: unknown;
  };
  const point = (value: unknown): SheetPoint | null =>
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number'
      ? [value[0], value[1]]
      : null;
  const points = [
    point(body.point),
    ...(Array.isArray(body.points) ? body.points.map(point) : []),
  ].filter((p): p is SheetPoint => p !== null);
  const onNew = ([x, y]: SheetPoint) =>
    newEnds.some((end) => Math.hypot(end[0] - x, end[1] - y) <= MIN_FEATURE);
  // What Edit's check marks beside the refusal: nothing beside one before the pattern is derived.
  const edits = Array.isArray(body.findings)
    ? body.findings.filter(
        (finding): finding is FoldCollapseFinding =>
          typeof finding === 'object' && finding !== null && 'kind' in finding
      )
    : [];
  const unmarked = points.filter(
    ([x, y]) => !edits.some(({ point: at }) => at && Math.hypot(at.x - x, at.y - y) <= MIN_FEATURE)
  );
  // Edit's marks, then each vertex the refusal names that Edit does not mark, by its rule, if any: else its ✕.
  const marked = (rule: string | undefined): FoldCollapseFinding[] => [
    ...edits,
    ...unmarked.map(([x, y], k) => ({
      id: `${body.code}-${k + 1}`,
      kind: body.code,
      severity: 'error',
      point: { x, y },
      ...(rule ? { rule } : {}),
    })),
  ];
  const ending = (findings: readonly FoldCollapseFinding[]): FoldCreaseCollapseProblem | null => {
    const ends = findings.flatMap(({ rule, point: at }): SheetPoint[] =>
      rule === 'NumberOfFolds' && at ? [[at.x, at.y]] : []
    );
    const alone =
      ends.length > 0 &&
      ends.length === findings.length &&
      ends.every((at) => foldsMeeting(folds, at) === 1);
    return !alone ? null : ends.every(onNew) ? 'new-ends' : 'ends';
  };
  switch (body.code) {
    case 'collapse_not_flat_at_vertex': {
      const rule = typeof body.rule === 'string' ? body.rule : '';
      const findings = marked(RULE_OF[rule as FoldCollapseVertexRule]);
      if (edits.length > 0) return { problem: ending(findings) ?? 'vertex', findings, points: [] };
      if (rule !== 'ends') return { problem: 'vertex', findings, points: [] };
      const at = points[0];
      return { problem: at && onNew(at) ? 'new-ends' : 'ends', findings, points: [] };
    }
    case 'import_not_flat_foldable': {
      const findings = marked(undefined);
      return { problem: ending(findings) ?? 'vertex', findings, points: [] };
    }
    case 'import_ambiguous_overlap':
      return { problem: 'other', findings: marked(undefined), points: [] };
    case 'import_not_foldable_3d': {
      const findings = marked(undefined);
      // A vertex whose folds are all flat, by the flat rules (D15 leaves out only those it does not touch).
      if (body.reason === 'flat_foldability')
        return { problem: ending(findings) ?? 'vertex', findings, points: [] };
      const closure =
        edits.length > 0 ||
        body.reason === 'vertex_closure' ||
        body.reason === 'vertex_indeterminate';
      const problem = closure ? 'closure' : body.reason === 'local_crossing' ? 'crossing' : 'shape';
      return { problem, findings, points: [] };
    }
    // The layers decide: what Edit marks is drawn beside the dots.
    case 'import_no_order':
      return { problem: 'order', findings: edits, points: unmarked };
    case 'import_3d_no_order':
      return {
        problem: body.why === 'gave_up' ? 'order-3d-slow' : 'order-3d',
        findings: edits,
        points: unmarked,
      };
    // Neither is ever asked for by the tool, whose lines merge and re-letter one another.
    case 'collapse_new_line_on_line':
      return { problem: 'on-line', findings: edits, points: unmarked };
    case 'collapse_crease_twice':
      return {
        problem: body.list === 'creases' ? 'other' : 'twice',
        findings: edits,
        points: unmarked,
      };
    default:
      return { problem: 'other', findings: edits, points: unmarked };
  }
}

/**
 * Collapse, the tool (`implementation-plans/fold-collapse-existing-creases.md`,
 * `implementation-plans/fold-collapse-new-creases.md`): while it is in hand,
 * a click on either pane sets a crease of the step on screen, or draws a new
 * one by its two ends (`creaseCollapseInput`), each click or line a step of
 * Collapse's own history (`FoldTools.editCollapse`). The engine collapses
 * what is set a moment after the last change (`collapseOpen`, held under an
 * import handle): its ‹ n of m ›, and the `collapse` op of the order shown
 * (`collapseOp`), which the session previews as any step — so the folded
 * pane shows the paper collapsed as soon as it lands (`useFoldStateView`),
 * and lines go on being drawn on that. While the next answer is asked after a
 * change, the panes keep the Collapse landed last (`coming`); what it holds
 * still is read only on its own landing. Several orders are reviewed with the
 * order chooser before the step is added, and nothing is drawn meanwhile. A
 * refusal names where the creases do not fold.
 *
 * The orders are those that keep the layers of paper that did not move
 * (`implementation-plans/fold-keep-still-layers.md`), so most Collapses have
 * one and are added without asking; where no order keeps them, every order
 * is listed. Edit layer order… offers the ones left out (`orderShown`).
 *
 * What holds still (`implementation-plans/fold-collapse-hold-still.md`): the
 * paper under the point picked with the window's Hold still pin, or with
 * none the paper that leaves the most of the sheet where it was. Picking it
 * is one step of Collapse's history, and asks the engine again as a crease
 * set does; the answer says which paper moves as one, and which is held.
 *
 * `shown` is the flat paper the folded pane draws, and `placed` that pane
 * while it is 3D: a Collapse folded short of flat previews in 3D
 * (`implementation-plans/fold-collapse-fold-angles.md`). The crease pattern
 * goes on setting creases on it, read through the step on screen's paper;
 * the folded pane reads the plane under the pointer as the 3D pane's picks
 * do (D8, `creaseCollapsePlaced.ts`).
 *
 * Null while another tool is in hand.
 */
export function useFoldCreaseCollapseTool(
  session: FoldSessionSurface,
  tools: FoldToolState,
  shown: FoldScene | null,
  placed: FoldCollapsePlacedView | null = null
): FoldCreaseCollapseTool | null {
  const active = tools.tool === 'collapse';
  const handle = active ? session.cursor.state : null;
  const stateKey = handle ? `${handle.generation}:${handle.id}` : null;
  // A Collapse changes flat paper's own creases (plan D6): a 3D state has no pieces.
  const parent = flatSceneOf(useFoldStateQuery(handle, FOLD_SCENE_QUERY));
  const lines = tools.collapseLines;
  // The paper the folded pane draws flat, which its picks read; none while it is 3D.
  const isPlaced = placed !== null;
  const folded = isPlaced ? null : shown;
  // The layers a click through all of them sets: the paper shown, or on a 3D preview the step's own.
  const layers = folded ?? (isPlaced ? parent : null);
  const index = useMemo(
    () => (active && parent && layers ? collapsePieceIndex(parent, layers, lines) : null),
    [active, parent, layers, lines]
  );
  // On a 3D preview, the pieces as each plane under the pointer reads them: built the first time
  // that plane's index is asked about, at the frame the picture settled on.
  const placedMap = placed?.map ?? null;
  const placedScene = placed?.scene ?? null;
  const onPlane = useMemo(() => {
    if (!active || !parent || !placedMap) return null;
    const built = new WeakMap<FoldPickIndex, FoldCollapsePieceIndex>();
    return (plane: FoldPickIndex): FoldCollapsePieceIndex => {
      let found = built.get(plane);
      if (!found) {
        found = collapsePlanePieceIndex(parent, plane, placedMap, lines);
        built.set(plane, found);
      }
      return found;
    };
  }, [active, parent, placedMap, lines]);

  // A pick the step on screen has no piece for any more is let go, and one
  // ending partway along a piece is cut back (`picksOn`). Clicks heal what
  // they change themselves; this catches the rest.
  const picks = tools.collapsePicks;
  useEffect(() => {
    if (!index) return;
    const kept = picksOn(picks, index.pieces);
    if (kept !== picks) foldTools().setCollapsePicks(kept);
  }, [index, picks]);

  // A start on the folded pane was placed on the figure shown: when another
  // comes on screen — a Collapse landing, or taken back — it is let go.
  const shownWas = useRef(shown);
  useEffect(() => {
    if (shownWas.current === shown) return;
    shownWas.current = shown;
    if (foldTools().store.getState().collapseStart?.pane === 'folded')
      foldTools().placeCollapseStart(null);
  }, [shown]);

  // --- The engine's answer for the creases set, lines drawn and point held, asked a moment after the last change.
  const holding = picks.length > 0 || lines.length > 0;
  const hold = tools.collapseHold;
  const holdKey = hold ? `${hold[0]},${hold[1]}` : '';
  const heldKey = `${collapsePicksKey(picks)}#${collapseNewLinesKey(lines)}#${holdKey}`;
  const key = stateKey !== null && holding ? `${stateKey}|${heldKey}` : null;
  const named = useMemo(
    () => ({ creases: collapseStretches(picks), ...collapseNewLists(lines) }),
    [picks, lines]
  );
  const [opened, setOpened] = useState<Opened | null>(null);
  const held = useRef<number | null>(null);
  const { withState } = session;
  const release = useCallback(
    (importHandle: number | null) => {
      if (importHandle === null || !handle) return;
      void withState(handle, (engine) => engine.releaseImports([importHandle])).catch(
        (error: unknown) => reportError(error, { surface: 'fold:collapse-release' })
      );
    },
    [withState, handle]
  );
  useEffect(() => {
    if (key === null || !handle) {
      release(held.current);
      held.current = null;
      setOpened(null);
      return undefined;
    }
    let current = true;
    const timer = setTimeout(() => {
      void withState(handle, (engine, state) =>
        engine.collapseOpen(state, named, undefined, hold, true)
      ).then(
        (answer) => {
          const outcome = answer.status === 'answered' ? answer.value : null;
          if (!current) {
            if (outcome?.status === 'ok') release(outcome.import);
            return;
          }
          release(held.current);
          held.current = outcome?.status === 'ok' ? outcome.import : null;
          setOpened(
            outcome === null
              ? { key, status: 'failed' }
              : outcome.status === 'ok'
                ? { key, status: 'opened', opened: outcome }
                : { key, status: 'refused', refused: outcome }
          );
        },
        (error: unknown) => {
          reportError(error, { surface: 'fold:collapse-open' });
          if (current) setOpened({ key, status: 'failed' });
        }
      );
    }, CREASE_COLLAPSE_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // What is asked for is read through its key: an equal set must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, withState, release]);
  // Let the last one go when the tool is put down, or the canvas goes.
  useEffect(() => () => release(held.current), [release]);
  const answer = opened && opened.key === key ? opened : null;
  // Read once per answer: the canvas's marks are memoised on its findings and points, and the folded pane's picture on those.
  const refused = useMemo(
    () =>
      answer?.status === 'refused'
        ? collapseProblem(
            answer.refused,
            named.newCreases.flatMap((crease) => [crease.a, crease.b]),
            index ? collapseFolds(index.pieces, picks) : []
          )
        : null,
    [answer, named, index, picks]
  );

  // A refusal shown is counted once, by its code.
  const counted = useRef<string | null>(null);
  useEffect(() => {
    if (answer?.status !== 'refused' || counted.current === answer.key) return;
    counted.current = answer.key;
    trackFoldRefused(answer.refused.refusal.code, 'collapse');
  }, [answer]);

  // --- The order shown, and its op.
  const live = answer?.status === 'opened' ? answer.opened : null;
  const count = live ? Math.min(Number.MAX_SAFE_INTEGER, live.count.orders) : 0;
  const [order, setOrder] = useState<{ key: string; index: number; reviewing: boolean }>({
    key: '',
    index: 0,
    reviewing: false,
  });
  const nav = order.key === key ? order : { key: key ?? '', index: 0, reviewing: false };
  // The op of the order shown; null once asked for when none came back, which ends the wait for it.
  const [built, setBuilt] = useState<{ key: string; op: FoldCollapseOp | null } | null>(null);
  const opKey = live && key ? `${key}|${nav.index}` : null;
  useEffect(() => {
    if (!live || opKey === null || !handle) return undefined;
    let current = true;
    const choice = collapseChoice(live.components, nav.index);
    void withState(handle, (engine) => engine.collapseOp(live.import, choice)).then(
      (reply) => {
        if (!current) return;
        const ok = reply.status === 'answered' && reply.value.status === 'ok';
        setBuilt({ key: opKey, op: ok ? reply.value.op : null });
      },
      (error: unknown) => {
        reportError(error, { surface: 'fold:collapse-op' });
        if (current) setBuilt({ key: opKey, op: null });
      }
    );
    return () => {
      current = false;
    };
    // The import is read through the key it was opened for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opKey, withState]);
  const several = live !== null && (count > 1 || !live.count.exact);
  const orderShown = useMemo<FoldCollapseOrderShown | null>(
    () =>
      live && key !== null && live.spatial === undefined && (several || live.others === true)
        ? { import: live.import, choice: collapseChoice(live.components, nav.index) }
        : null,
    [live, key, several, nav.index]
  );
  const builtHere = built && built.key === opKey ? built : null;
  const op = builtHere?.op ?? null;
  const opFailed = builtHere !== null && op === null;
  const step = useMemo<FoldToolStep | null>(
    () => (op ? { op, key: foldStepInputKey({ op }) } : null),
    [op]
  );
  // The creases set changed, or the order shown: until its answer and its op are in, the next step is on its way.
  const coming = key !== null && builtHere === null && (answer === null || live !== null);

  // What it holds still, read on the scene shown once this answer's own step has landed there:
  // flat, or in 3D through the picture's map once its frame settles. Until then the panes show
  // the Collapse previewed before (`coming`), whose paper this answer does not name.
  const { pending } = session;
  const landedHere =
    step !== null && pending.status === 'landed' && foldStepInputKey(pending.request) === step.key;
  const liveHeld = live?.held ?? null;
  const shownHeld = landedHere ? liveHeld : null;
  const heldPieces = useMemo(
    () => (shownHeld && folded ? collapseHoldPieces(folded, shownHeld) : null),
    [shownHeld, folded]
  );
  const heldPlaced = useMemo(
    () =>
      shownHeld && placedMap && placedScene
        ? collapseHoldPiecesPlaced(placedMap, placedScene, shownHeld)
        : null,
    [shownHeld, placedMap, placedScene]
  );

  const inputKey = foldToolInputKey(tools);
  const resolution = useMemo<FoldOrderResolution | null>(() => {
    if (!active || key === null || !live) return null;
    const move = (next: Partial<typeof nav>) => setOrder({ ...nav, key, ...next });
    return {
      key,
      inputKey,
      active: nav.reviewing,
      required: several,
      waiting: step === null && !opFailed,
      searching: false,
      searched: false,
      failed: opFailed,
      index: nav.index,
      count,
      exact: live.count.exact,
      canSearch: false,
      step: (delta) => {
        if (!nav.reviewing || count < 1) return;
        move({ index: (((nav.index + delta) % count) + count) % count });
      },
      search: () => {},
      stop: () => {},
      back: () => move({ reviewing: false }),
      resume: () => move({ reviewing: true }),
    };
    // `nav` is read through its fields.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key, live, inputKey, nav.index, nav.reviewing, count, several, step, opFailed]);

  // While an order is chosen nothing is drawn, as nothing is picked: a start placed is let go, and the pin.
  const reviewing = active && nav.reviewing;
  useEffect(() => {
    if (!reviewing) return;
    const fold = foldTools();
    const state = fold.store.getState();
    if (state.collapseStart !== null) fold.placeCollapseStart(null);
    if (state.collapsePinning) fold.setCollapsePinning(false);
  }, [reviewing]);

  const setTo = useCallback((to: FoldCollapseTo) => foldTools().setCollapseTo(to), []);
  const setAngle = useCallback((angle: number) => foldTools().setCollapseAngle(angle), []);
  const setMode = useCallback((mode: FoldCollapseMode) => foldTools().setCollapseMode(mode), []);
  const setThroughAll = useCallback(
    (throughAll: boolean) => foldTools().setCollapseThroughAll(throughAll),
    []
  );
  const setPinning = useCallback((pinning: boolean) => foldTools().setCollapsePinning(pinning), []);

  // Snap targets, built once per index the first time an end is placed on it.
  const targets = useRef<{
    index: FoldCollapsePieceIndex;
    targets: FoldCollapseSnapTargets;
  } | null>(null);
  const hitTest = useCallback(
    (
      pane: FoldPaneId,
      at: Point,
      radii: FoldHitRadii,
      free: boolean,
      plane: FoldPickIndex | null = null
    ): FoldHit => {
      const none: FoldHit = { pane, at, pick: null };
      if (!index || reviewing) return none;
      // A 3D preview's folded pane: the plane under the pointer reads its own pieces, once the
      // picture has settled and that plane's index is in.
      const inPlane = pane === 'folded' && isPlaced;
      const state = foldTools().store.getState();
      // The Hold still pin pressed: the paper under the pointer, on either pane; off it, nothing.
      if (state.collapsePinning) {
        let paper: FoldCollapseHoldHit | null = null;
        if (!isPlaced) paper = collapseHoldHit(folded ?? index.parent, heldPieces, pane, at);
        else if (placedMap && (plane || !inPlane))
          paper = collapseHoldHitPlaced(placedMap, heldPlaced, pane, at, plane);
        // Before the picture settles, the crease pattern's paper is the step on screen's: no piece lit yet.
        else if (!inPlane) paper = collapseHoldHit(index.parent, null, pane, at);
        return paper ? { ...none, collapseHold: paper } : none;
      }
      const read = !inPlane ? index : plane && onPlane ? onPlane(plane) : null;
      if (!read) return none;
      if (collapseModeOn(state.collapseMode, index) === 'existing')
        return collapseExistingHit(read, pane, at, radii.line, state.collapseThroughAll);
      // A new line's ends are placed on flat paper: the crease pattern, or a flat folded pane.
      if (inPlane) return none;
      if (targets.current?.index !== index)
        targets.current = { index, targets: collapseSnapTargets(index) };
      return collapseNewHit(
        targets.current.targets,
        state.collapseStart,
        pane,
        at,
        radii,
        free || !state.freeLineSnap
      );
    },
    [index, reviewing, folded, isPlaced, placedMap, onPlane, heldPieces, heldPlaced]
  );
  const pick = useCallback(
    (hit: FoldHit) => {
      if (!index || reviewing) return;
      const fold = foldTools();
      const state = fold.store.getState();
      // With the pin pressed a click holds the paper under it still, and the pin comes up;
      // off the paper it does nothing, and the pin stays pressed.
      if (state.collapsePinning) {
        if (hit.collapseHold) fold.holdCollapseAt(hit.collapseHold.sheet);
        return;
      }
      const click = collapseClicked(state, index, hit);
      if (click.kind === 'edit') fold.editCollapse(click.edit);
      else if (click.kind === 'refused') fold.refuseCollapseLine(click.reason);
      // A click that draws nothing still takes back a line's refusal: it was the last one's.
      else fold.placeCollapseStart(click.kind === 'start' ? click.start : state.collapseStart);
    },
    [index, reviewing]
  );

  if (!active) return null;
  const status: FoldCreaseCollapseWindowView['status'] = !holding
    ? 'empty'
    : answer === null
      ? 'working'
      : answer.status === 'failed'
        ? 'failed'
        : answer.status === 'refused'
          ? 'refused'
          : step
            ? 'landed'
            : opFailed
              ? 'failed'
              : 'working';
  const start = reviewing ? null : tools.collapseStart;
  const pinning = !reviewing && tools.collapsePinning;
  // On paper with no crease of its own, such as the flat sheet, the clicks are New's.
  const mode = collapseModeOn(tools.collapseMode, index);
  return {
    view: {
      mode,
      creased: index === null || collapsePaperCreased(index),
      to: tools.collapseTo,
      angle: tools.collapseAngle,
      throughAll: tools.collapseThroughAll,
      creases: picks.length + lines.length,
      starting: start !== null,
      status,
      problem: refused?.problem ?? null,
      findings: refused?.findings ?? NO_FINDINGS,
      refusedLine: tools.collapseRefused,
      orders: live ? count : null,
      spatial: live?.spatial !== undefined,
      pinning,
    },
    verbs: { setTo, setAngle, setMode, setThroughAll, setPinning },
    step,
    coming,
    resolution,
    orderShown,
    orders: Math.max(1, count),
    picks,
    lines,
    mode,
    to: tools.collapseTo,
    angle: tools.collapseAngle,
    throughAll: tools.collapseThroughAll,
    start,
    index,
    placed,
    findings: refused?.findings ?? NO_FINDINGS,
    marked: refused?.points ?? NO_POINTS,
    held: heldPieces,
    heldPlaced,
    pinning,
    hold: collapseHoldKind(hold, liveHeld),
    hitTest,
    pick,
  };
}
