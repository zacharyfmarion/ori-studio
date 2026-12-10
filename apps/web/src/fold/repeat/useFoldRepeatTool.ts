import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRenderLoopGuard } from '../../hooks/useRenderLoopGuard';
import type { Point } from '../../lib/geometry';
import { trackFoldRefused, trackFoldStepAdded } from '../../analytics';
import { trackFoldRepeatRebuilt } from '../../analytics/trackFold';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import type { FoldPaneId, FoldPickIndex } from '../canvas/foldPicking';
import type { FoldPlacedMap } from '../canvas/placed/foldPlacedMap';
import type { FoldToolStep } from '../canvas/useFoldToolPreview';
import { canonicalJson } from '../document/foldDigest';
import {
  foldStepLandsAtTurnView,
  type FoldModelLine,
  type FoldRepeatOp,
} from '../document/foldSequenceDocument';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import { foldSearchTicket, type FoldSearchTicket } from '../engine/foldSearch';
import {
  foldAddedPlacement,
  foldPlacementOf,
  foldRepeatsPartWay,
} from '../insert/foldInsertPlacement';
import { runFoldInsert } from '../insert/foldInsertRun';
import { foldGoToLastStep } from '../insert/useFoldInsert';
import { foldStepInputKey } from '../session/foldSessionEngine';
import { FOLD_SCENE_QUERY } from '../session/foldStateQueries';
import { foldDefaultEye } from '../sequence/foldSeenSides';
import type { FoldSessionSurface } from '../session/useFoldSession';
import { useFoldSessionState } from '../session/useFoldSession';
import { useFoldPath } from '../sequence/useFoldPath';
import { axiomLineOfPicks } from '../tools/foldStepBuilder';
import { foldTools, type FoldToolState } from '../tools/foldToolState';
import { repeatAxisAt } from './repeatCanvas';
import { repeatAxisAtPlaced } from './repeatCanvasPlaced';
import {
  drawnAxisSource,
  drawnOnCreasePattern,
  drawnRepeatAxis,
  nearestRepeatAxis,
  repeatDrawnLines,
  sheetOfFlatModel,
  type RepeatAxiomRoots,
  type RepeatAxisSource,
  type RepeatDrawnLine,
} from './repeatDrawn';
import type { RepeatSide, RepeatSymmetry } from './repeatGeometry';
import { flatSceneOf, isPlacedFoldState } from '../engine/foldEngineWire';
import { repeatPaper } from './repeatPaper';
import type { RepeatPrepared, RepeatRequest, RepeatSourceStep } from './repeatPreparation';
import { repeatRange, sameRepeatLine } from './repeatRange';
import {
  axisState,
  axisStateView,
  createRepeatPreparedStore,
  type RepeatAxisState,
  type RepeatPreparedStore,
} from './repeatPrepared';
import type {
  FoldRepeatPhase,
  FoldRepeatWindowVerbs,
  FoldRepeatWindowView,
} from './repeatToolWindow';
import type { RepeatStop } from './repeatWords';

/** The source changed, or the worker failed: not a refusal, and not counted as one. */
const UNAVAILABLE: RepeatStop = { code: 'repeat_unavailable' };

/** The range's starting state has no verified axis: Repeat's own refusal, counted as the axes come back. */
const NO_AXIS: RepeatStop = { code: 'repeat_axis' };

/**
 * How long Repeat waits, after its range or axis changes, before it prepares
 * the repeat: a run of changes — the axis stepped through, a range picked —
 * prepares once, for the last.
 */
export const REPEAT_PREPARE_DELAY_MS = 250;

/** Repeat while it is in hand: its window, what the canvas previews, and what Enter and Escape do. */
export interface FoldRepeatTool {
  view: FoldRepeatWindowView;
  verbs: FoldRepeatWindowVerbs;
  /**
   * The repeat the session previews for the tool, keyed as any tool's step:
   * what the canvas shows, and the creases it adds. Null while none is.
   */
  step: FoldToolStep | null;
  /**
   * What the canvas draws of the axes (`repeatOverlay`): every verified one,
   * by its sheet line, the one taken and the one under the pointer (-1 for
   * none), and a drawn line that is no verified axis, while its refusal is
   * shown. Null while there are no axes.
   */
  marks: {
    axes: readonly RepeatSymmetry['sheet'][];
    taken: number;
    hovered: number;
    refused: readonly number[];
    drawn: RepeatDrawnLine | null;
  } | null;
  /**
   * The verified axis drawn under a point of a pane, within `radius`
   * (`repeatAxisAt`, `repeatAxisAtPlaced`); -1 for none, and while none may be
   * taken. Null where the folded pane's picture is not read yet while a 3D
   * state is on screen — a 3D picture's frame not settled, a flat one's index
   * on its way — which holds the axis hovered for the hover alone
   * (`repeatAxisHit`).
   */
  axisAt: (pane: FoldPaneId, at: Point, radius: number) => number | null;
  /**
   * A 3D state is on screen: the picture the folded pane shows, or the step
   * on screen, whose preview may land flat. Only then are the axes read where
   * nothing is indexed — across the crease pattern, and the axis hovered held
   * while the folded pane's picture is put there. On a model flat throughout,
   * Repeat reads and draws nothing without an index, as it always has
   * (`implementation-plans/fold-3d-repeat.md`: "What a flat-only user sees:
   * nothing new").
   */
  placedOnScreen: boolean;
  /**
   * Enter, and the window's commit: add the repeat previewed, take the layer
   * order shown, or — once a preparation was stopped — prepare it again.
   * Whether it did anything.
   */
  primary: () => boolean;
  /**
   * Escape's rung, and the window's Cancel: stop a preparation under way; go
   * back from a layer order being chosen; let go of a line being drawn; else
   * put Repeat down. Always true while it is in hand.
   */
  cancel: () => boolean;
  /** Step through a source operation's matching layer orders, while one is being chosen. Whether there was one. */
  stepChoice: (delta: number) => boolean;
  /** A source operation's layer order is being chosen: the arrows step it. */
  choosing: boolean;
}

/**
 * A 3D picture on the folded pane (`implementation-plans/fold-3d-repeat.md`
 * §6): its map at the frame the camera settled on (null until it settles),
 * which the axes are drawn and found through, and the state it shows —
 * Repeat's own landed preview, or the step on screen — which a line drawn on
 * it is made on.
 */
export interface FoldRepeatPlaced {
  map: FoldPlacedMap | null;
  state: FoldEngineStateHandle | null;
}

/** The sheet's span, for how near a drawn line must be to an axis to offer it (`nearestRepeatAxis`). */
function spanOf(sheet: readonly (readonly [number, number])[] | undefined): number {
  if (!sheet || sheet.length === 0) return 1;
  const xs = sheet.map(([x]) => x);
  const ys = sheet.map(([, y]) => y);
  return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/**
 * Repeat, the tool (plans `fold-sequence-tools`, `repeat-axis`,
 * `repeat-range-end`): the range from the first step chosen through the last
 * — by default the step on screen, or the range a Repeat on screen repeated —
 * added after the step on screen (`repeatRange`), the verified symmetry axes
 * of the state before it — asked of the worker once per state, each a line
 * on the sheet that repeats on the other side or behind — each prepared up
 * front, one after another (`repeatPrepared`), and the one taken: the axis
 * last chosen or drawn while its repeat lands, else the first that lands. An
 * axis whose repeat is refused is offered disabled, with why; with none
 * landing, the first is taken and its refusal said.
 *
 * It previews as every tool does, from the moment it is in hand: once the
 * range and the axis settle (`REPEAT_PREPARE_DELAY_MS`) it prepares the
 * repeat in the worker — a search with its time limit
 * (`REPEAT_PREPARATION_MS`), which Escape stops — and previews it, its step
 * (`step`) the canvas's to show. Whatever changes the range or the axis lets
 * go of it and prepares anew; an axis under the pointer (`hoverAxis`) is
 * previewed in the taken one's place until the pointer leaves it. A source
 * operation with several matching layer orders is chosen with the order
 * chooser; Enter adds the repeat: one numbered step, an entry per operation,
 * or a saved repeat updated in place.
 *
 * At a step that is not the path's tip the repeat goes in before the next
 * step (`implementation-plans/fold-insert-step.md`, D7), which only a repeat
 * of precreases can: its range then holds precreases alone, it goes in as
 * one numbered step, and the later steps fold again on top of it
 * (`runFoldInsert`). With no precrease to repeat, the window says so, with
 * Go to last step.
 *
 * An axis may be drawn on either pane with the line modes (`repeatDrawn`):
 * taken when it is one of the verified axes, and refused when it is not, the
 * nearest axis offered in its place. `index` is what the folded pane picks
 * on — the step on screen, or on a 3D state the plane the first pick fixed.
 * `placed`, while the folded pane is 3D, is its picture: the axes are found
 * on its paper as drawn, and an axiom's roots are those of the first pick's
 * plane in the state it shows. Null while another tool is in hand.
 */
export function useFoldRepeatTool(
  session: FoldSessionSurface,
  tools: FoldToolState,
  index: FoldPickIndex | null,
  placed: FoldRepeatPlaced | null = null
): FoldRepeatTool | null {
  const active = tools.tool === 'repeat';
  const { entries, cursor, cursorId } = useFoldPath(active);
  const loadId = useFoldSessionState((snapshot) => (active ? snapshot.loadId : 0));
  const sequenceId = useFoldSessionState((snapshot) =>
    active ? (snapshot.sequence?.id ?? null) : null
  );
  const readOnly = session.readOnly || session.cursor.status === 'locked';
  // A rebuild runs from the saved repeat's parent: elsewhere it is let go, and the tool adds a step.
  const rebuild = tools.rebuild?.tool === 'repeat' ? tools.rebuild : null;
  const rebuilding = rebuild !== null && rebuild.parent === cursorId;
  // Anywhere but the path's tip the repeat goes in before the next step, which only a repeat of
  // precreases can (D7): its range holds precreases alone, and it goes in as one step. A rebuild
  // replaces the saved step it rebuilds, whatever follows it.
  const partWay = active && !rebuilding && cursor < entries.length - 1;
  const individual = tools.repeatIndividual && !partWay;
  const range = useMemo(
    () =>
      active ? repeatRange(entries, cursor, tools.repeatFirst, tools.repeatLast, partWay) : null,
    [active, entries, cursor, tools.repeatFirst, tools.repeatLast, partWay]
  );
  const parent = active ? (entries[cursor]?.session ?? null) : null;
  // The paper it folds, as its step added and its refusals say it (R19): read by the effects through the ref.
  const paper = range ? repeatPaper(entries, range, cursor) : 'flat';
  const paperNow = useRef(paper);
  useEffect(() => {
    paperNow.current = paper;
  });
  const base = range?.baseline.session.state ?? null;
  const baseKey = base ? `${base.generation}:${base.id}` : null;
  useEffect(() => {
    if (active && rebuild && rebuild.parent !== cursorId) foldTools().dropRebuild();
  }, [active, rebuild, cursorId]);

  // --- The verified axes of the range's starting state: once per state.
  const [found, setFound] = useState<{
    key: string;
    axes: readonly RepeatSymmetry[] | null;
  } | null>(null);
  const { withState } = session;
  useEffect(() => {
    if (!active || !base || baseKey === null) return undefined;
    let current = true;
    void withState(base, (engine, state) => engine.repeatAxes(state)).then(
      (answer) => {
        if (!current) return;
        const axes = answer.status === 'answered' ? answer.value : null;
        setFound({ key: baseKey, axes });
        // No matching pair of sides: Repeat refused, for this range.
        if (axes?.length === 0) trackFoldRefused('repeat_axis', 'repeat', paperNow.current);
      },
      () => {
        if (current) setFound({ key: baseKey, axes: null });
      }
    );
    return () => {
      current = false;
    };
    // The state is read through its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, withState, baseKey]);
  /** Undefined while they are asked; null when they could not be. */
  const axes = found && found.key === baseKey ? found.axes : undefined;

  // --- Every listed axis prepared up front (`repeatPrepared`): which land, and which are refused.
  const rangeKey =
    active && range && parent
      ? [
          loadId,
          sequenceId,
          cursorId,
          parent.path,
          range.first.id,
          range.last.id,
          baseKey,
          rebuilding ? rebuild!.id : '',
        ].join('|')
      : null;
  const contextOf = (line: FoldModelLine | null | undefined) =>
    rangeKey === null ? null : `${rangeKey}|${line ? canonicalJson(line) : ''}`;
  const [store] = useState<RepeatPreparedStore>(createRepeatPreparedStore);
  /** Bumped as each preparation settles: what it says of its axis is read again. */
  const [, setSettled] = useState(0);
  const states: RepeatAxisState[] = (axes ?? []).map((each) =>
    axisState(store, contextOf(each.sheet))
  );
  // The one remembered first, then the list's order.
  const remembered =
    axes && tools.repeatAxis
      ? axes.findIndex((each) => sameRepeatLine(each.sheet, tools.repeatAxis!))
      : -1;
  const order = axes
    ? [...(remembered >= 0 ? [remembered] : []), ...axes.keys()].filter(
        (k, at, all) => all.indexOf(k) === at
      )
    : [];
  // The axis taken: the remembered one while its repeat lands, else the first that lands — one still being
  // prepared until it is known — and with none landing, the first, its refusal said.
  const axis = order.find((k) => states[k]!.kind !== 'refused') ?? order[0] ?? -1;
  // The axis under the pointer, previewed in the taken one's place while it is there: one that is not refused.
  const [hover, setHover] = useState<{ key: string | null; axis: number } | null>(null);
  const hovered =
    hover &&
    hover.key === baseKey &&
    axes &&
    hover.axis < axes.length &&
    states[hover.axis]!.kind !== 'refused'
      ? hover.axis
      : -1;
  const shown = hovered >= 0 ? hovered : axis;
  const axisLine = axes && shown >= 0 ? axes[shown]!.sheet : null;

  // --- A line drawn with the line modes: taken when it is an axis, shown refused when not.
  const { lineMode, picks } = tools;
  const axiomLine = useMemo(
    () => (active ? axiomLineOfPicks(lineMode, picks) : null),
    [active, lineMode, picks]
  );
  const onCreasePattern = drawnOnCreasePattern(picks);
  // An axiom's roots: on the crease pattern, the flat sheet's; on the folded pane, the step on screen's. On a 3D
  // picture, those of the plane of the first pick's face (`on`), in the state the picture shows, where the picks
  // were made: in that plane's frame, the frame its index draws in (`repeatDrawnLines`).
  const on = onCreasePattern ? null : (picks[0]?.placed?.on ?? null);
  const rootsFrom = onCreasePattern
    ? (entries[0]?.session.state ?? null)
    : on
      ? (placed?.state ?? session.cursor.state ?? null)
      : (session.cursor.state ?? null);
  const rootsKey =
    axiomLine && rootsFrom
      ? `${rootsFrom.generation}:${rootsFrom.id}|${onCreasePattern}|${on ? on.join(',') : ''}|${canonicalJson(axiomLine)}`
      : null;
  const [asked, setAsked] = useState<{ key: string; roots: RepeatAxiomRoots } | null>(null);
  useEffect(() => {
    if (!axiomLine || !rootsFrom || rootsKey === null || asked?.key === rootsKey) return undefined;
    let current = true;
    const flat = onCreasePattern;
    void withState(rootsFrom, async (engine, state) => {
      if (on) {
        const { candidates } = await engine.axiomRoots(state, axiomLine, null, on);
        return {
          lines:
            candidates.status === 'ok'
              ? candidates.candidates.map((candidate) => candidate.line)
              : [],
          sheetOfModel: null,
        };
      }
      const [candidates, scene] = await Promise.all([
        engine.axiomCandidates(state, axiomLine),
        flat ? engine.scene(state) : null,
      ]);
      // Repeat reads flat paper only (plan D6): a 3D state's scene maps no sheet.
      const flatScene = flatSceneOf(scene);
      return {
        lines:
          candidates.status === 'ok'
            ? candidates.candidates.map((candidate) => candidate.line)
            : [],
        sheetOfModel: flatScene ? sheetOfFlatModel(flatScene) : null,
      };
    }).then(
      (answer) => {
        if (current && answer.status === 'answered')
          setAsked({ key: rootsKey, roots: answer.value });
      },
      () => {}
    );
    return () => {
      current = false;
    };
    // The state and the line are read through the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withState, rootsKey]);
  const roots = asked && asked.key === rootsKey ? asked.roots : null;
  const drawn = useMemo(
    () => (active ? repeatDrawnLines(lineMode, picks, index, roots) : null),
    // The index is read for the picks it was made on: a new one alone draws no new line.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, lineMode, picks, roots]
  );
  const drawnAxis = drawn && axes ? drawnRepeatAxis(axes, drawn) : -1;
  // An axis whose repeat is refused is not taken drawn either: offered disabled, it is no choice.
  const drawnRefused = drawnAxis >= 0 && states[drawnAxis]?.kind === 'refused';
  useEffect(() => {
    if (!drawn || !axes) return;
    if (drawnAxis >= 0 && !drawnRefused) {
      foldTools().setRepeatAxis(axes[drawnAxis]!.sheet, drawnAxisSource(drawn[0]!));
      foldTools().clear();
    } else {
      trackFoldRefused('repeat_axis_drawn', 'repeat', paperNow.current);
    }
  }, [drawn, axes, drawnAxis, drawnRefused]);
  const refused = drawn && axes && (drawnAxis < 0 || drawnRefused) ? drawn : null;

  // --- What was prepared, for the range and axis it was prepared for.
  const context = contextOf(axisLine);
  const [result, setResult] = useState<RepeatPrepared | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RepeatStop | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [selections, setSelections] = useState<Record<number, string>>({});
  /** The preparation the worker is running, until it answers: what Stop and Escape cancel there. */
  const [searching, setSearching] = useState<FoldSearchTicket | null>(null);
  /** Stopped, or backed out of an order choice: nothing is prepared again until something changes, or Enter asks. */
  const [stopped, setStopped] = useState(false);
  /** The repeat last handed to the session to preview. */
  const [previewed, setPreviewed] = useState<FoldRepeatOp | null>(null);
  const guard = useRenderLoopGuard('useFoldRepeatTool');
  const [preparedFor, setPreparedFor] = useState(context);
  if (preparedFor !== context) {
    // Another range, axis or step on screen: nothing prepared for it yet.
    setPreparedFor(guard(context));
    setResult(null);
    setBusy(false);
    setError(null);
    setChoice(null);
    setSelections({});
    setSearching(null);
    setStopped(false);
    setPreviewed(null);
  }
  const ticket = useRef(0);
  const search = useRef<FoldSearchTicket | null>(null);
  /** The session's pending step is this tool's preview. */
  const owns = useRef(false);
  const { cancelSearch, cancel: cancelPreview } = session;
  /** Stop the preparation in the worker: it lets go of every state it landed, and its answer is dropped. */
  const stopSearch = useCallback(() => {
    if (search.current) cancelSearch(search.current);
    search.current = null;
  }, [cancelSearch]);
  const letGo = useCallback(() => {
    ticket.current += 1;
    stopSearch();
    if (owns.current) cancelPreview();
    owns.current = false;
  }, [stopSearch, cancelPreview]);
  // Whatever changes what is repeated — or puts Repeat down — lets go of what was prepared for it.
  useEffect(() => letGo, [context, letGo]);

  /** Nothing prepared, nothing previewed: the step on screen on the canvas again. */
  const reset = () => {
    letGo();
    setResult(null);
    setBusy(false);
    setError(null);
    setChoice(null);
    setSelections({});
    setSearching(null);
    setStopped(false);
    setPreviewed(null);
  };

  const show = async (op: FoldRepeatOp, run: number) => {
    owns.current = true;
    setPreviewed(op);
    const preview = await session.preview(op);
    if (ticket.current !== run) return;
    if (preview.status === 'refused') {
      setError({ code: preview.refused.refusal.code, refusal: preview.refused.refusal });
      trackFoldRefused(preview.refused.refusal.code, 'repeat', paper);
    } else if (preview.status !== 'landed' && preview.status !== 'superseded') {
      setError(UNAVAILABLE);
    }
  };

  /** A source operation's matching layer order `index`, previewed after the operations before it. */
  const showCandidate = async (
    prepared: Extract<RepeatPrepared, { status: 'choice' }>,
    index: number
  ) => {
    const run = ++ticket.current;
    setBusy(true);
    setError(null);
    const selected = (index + prepared.candidates.length) % prepared.candidates.length;
    setChoice(selected);
    try {
      await show(
        { ...prepared.prefix, steps: [...prepared.prefix.steps, prepared.candidates[selected]!] },
        run
      );
    } catch {
      if (ticket.current === run) setError(UNAVAILABLE);
    } finally {
      if (ticket.current === run) setBusy(false);
    }
  };

  /** The range's operations, each with the states before and after it; null while any is not landed, or the engine restarted. */
  const sourceSteps = (): RepeatSourceStep[] | null => {
    if (!range || !parent?.state) return null;
    const generation = parent.state.generation;
    const steps: RepeatSourceStep[] = [];
    for (let at = range.start; at <= range.end; at++) {
      const entry = entries[at]!;
      const before = entries[at - 1]?.session.state;
      const after = entry.session.state;
      if (
        !entry.id ||
        !entry.node?.op ||
        !after ||
        !before ||
        before.generation !== generation ||
        after.generation !== generation
      )
        return null;
      steps.push({
        id: entry.id,
        op: entry.node.op,
        choices: entry.node.choices,
        before: before.id,
        after: after.id,
        // A step that laid the model flat off the table moved its frame: the preparation undoes it (R11).
        ...(entry.session.rebase ? { rebase: entry.session.rebase } : {}),
      });
    }
    return steps;
  };

  /**
   * Prepare the repeat across `line` in the worker, as a search `ticket`
   * stops; with no order chosen (`accepted` empty), kept by its context and
   * joined while it runs. Null while the source cannot be read.
   */
  const preparation = (line: FoldModelLine, accepted: Record<number, string>) => {
    const steps = sourceSteps();
    const revision = range?.last.session.path;
    if (!steps || !range || !parent?.state || !parent.path || !cursorId || !revision) return null;
    // The parent's card camera, which a mirrored fold that lays the model flat reads its `up` by (R8): from the
    // scene the canvas asked for, at the turn view where a 3D turn landed it (L28), as its card is drawn. A flat
    // parent has none to send; the worker looks straight down its view.
    const shown = session.peek(parent.state, FOLD_SCENE_QUERY);
    const eye = shown
      ? foldDefaultEye(shown.value, foldStepLandsAtTurnView(entries[cursor]?.node))
      : null;
    const request: RepeatRequest = {
      parent: parent.state.id,
      // The source is the range, first through last; its revision, the last step's path, says when it changed.
      source: { first: range.first.id!, last: range.last.id!, revision },
      steps,
      axis: line,
      selections: accepted,
      baseline: range.baseline.id,
      ...(eye ? { eye } : {}),
    };
    const state = parent.state;
    const ask = (ticket: FoldSearchTicket) =>
      withState(state, (engine, at) =>
        engine.prepareRepeat({ ...request, parent: at }, ticket)
      ).then((answer) => (answer.status === 'answered' ? answer.value : undefined));
    const ctx = Object.keys(accepted).length === 0 ? contextOf(line) : null;
    if (ctx === null) {
      const ticket = foldSearchTicket();
      return {
        ticket,
        answer: ask(ticket).then(
          (value) => value ?? null,
          () => null
        ),
      };
    }
    const joined = store.running(ctx);
    if (joined) return joined;
    const ticket = foldSearchTicket();
    return store.start(
      ctx,
      ticket,
      () => ask(ticket),
      () => setSettled((n) => n + 1)
    );
  };

  /** What a repeat prepared shows: the repeat, its first layer order, or the operations before the one it stopped at. */
  const present = async (prepared: RepeatPrepared, run: number) => {
    // Refusals are counted by their closed code as they are shown; `repeat_unavailable` is not one.
    if (prepared.status === 'blocked') trackFoldRefused(prepared.code, 'repeat', paper);
    if (prepared.status === 'ready') await show(prepared.op, run);
    else if (prepared.status === 'choice') await showCandidate(prepared, 0);
    else if (prepared.prefix?.steps.length) await show(prepared.prefix, run);
  };

  const prepare = async (accepted = selections) => {
    if (!range || !parent?.state || !parent.path || !cursorId || !axes || shown < 0 || readOnly)
      return;
    letGo();
    const run = ticket.current;
    setBusy(true);
    setError(null);
    setStopped(false);
    setChoice(null);
    setPreviewed(null);
    // Prepared before for this very range and axis — up front, or an axis hovered then left — and nothing chosen since: shown again.
    const preparedBefore =
      context !== null && Object.keys(accepted).length === 0 ? store.get(context) : undefined;
    if (preparedBefore) {
      setResult(preparedBefore);
      try {
        await present(preparedBefore, run);
      } catch {
        if (ticket.current === run) setError(UNAVAILABLE);
      } finally {
        if (ticket.current === run) setBusy(false);
      }
      return;
    }
    const job = preparation(axes[shown]!.sheet, accepted);
    if (!job) {
      setBusy(false);
      setError(UNAVAILABLE);
      return;
    }
    // One with an order chosen is this run's own, stopped with it; one kept by its context is the
    // store's, which other axes' turns may share: let go of when the axis changes, stopped by Escape.
    const own = Object.keys(accepted).length > 0;
    if (own) search.current = job.ticket;
    setSearching(job.ticket);
    try {
      const answered = await job.answer;
      if (search.current === job.ticket) search.current = null;
      if (ticket.current !== run) return;
      setSearching(null);
      if (!answered) {
        setError(UNAVAILABLE);
        return;
      }
      setResult(answered);
      await present(answered, run);
    } catch {
      // A preparation stopped here (`stop`, `letGo`) rejects as cancelled, its run already superseded.
      if (ticket.current === run) setError(UNAVAILABLE);
    } finally {
      if (search.current === job.ticket) search.current = null;
      if (ticket.current === run) {
        setSearching(null);
        setBusy(false);
      }
    }
  };

  // --- Each listed axis prepared in turn, the remembered one first, one at a time: none prepared twice,
  // and none while the folder stopped a preparation. Another range stops the ones still running.
  useEffect(() => {
    store.stopOthers((each) => rangeKey !== null && each.startsWith(`${rangeKey}|`), cancelSearch);
  }, [store, rangeKey, cancelSearch]);
  const probeable = active && !readOnly && !stopped && rangeKey !== null && (axes?.length ?? 0) > 0;
  const nextProbe =
    probeable && !store.busy()
      ? order.find(
          (k) => states[k]!.kind === 'unknown' && !store.failed(contextOf(axes![k]!.sheet)!)
        )
      : undefined;
  const probeLine = nextProbe === undefined ? null : axes![nextProbe]!.sheet;
  const probeKey = contextOf(probeLine);
  const probeNow = useRef<(line: FoldModelLine) => void>(() => {});
  useEffect(() => {
    probeNow.current = (line) => void preparation(line, {});
  });
  useEffect(() => {
    if (probeLine) probeNow.current(probeLine);
    // The line is read through its context.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [probeKey]);

  /** Back from a layer order being chosen: nothing prepared, and nothing prepared again until something changes. */
  const backFromOrder = () => {
    reset();
    setStopped(true);
  };

  const acceptChoice = () => {
    if (result?.status !== 'choice' || choice === null || busy || error) return;
    const next = { ...selections, [result.step]: result.candidates[choice]!.expect };
    setSelections(next);
    void prepare(next);
  };

  /** Put Repeat down, the tool it was taken up from back in hand: back to the saved repeat a rebuild began from. */
  const putDown = () => {
    const now = foldTools().store.getState().rebuild;
    letGo();
    foldTools().putDown();
    if (now?.tool === 'repeat' && foldSession().store.getState().cursor === now.parent) {
      useWorkspaceStore.getState().moveFoldCursor(now.id);
    }
  };

  /** Where a commit of `op` goes from the step on screen, as the session and the tools stand now. */
  const placementNow = (op: FoldRepeatOp) =>
    foldPlacementOf(foldSession().store.getState(), foldTools().store.getState(), op);

  const commit = async () => {
    if (busy || error || result?.status !== 'ready' || !range || !cursorId || !parent?.path) return;
    const op = result.op;
    if (op.source.first !== range.first.id || op.source.last !== range.last.id) return;
    const now = foldSession().store.getState();
    if (
      now.cursor !== cursorId ||
      now.loadId !== loadId ||
      now.nodes.get(cursorId)?.path !== parent.path
    )
      return;
    const pending = now.pending;
    if (pending.status !== 'landed' || canonicalJson(pending.request.op) !== canonicalJson(op))
      return;
    // Where the repeat goes on the path, read before the commit moves the cursor onto it: after the
    // tip; in before the next step, for a repeat of precreases (D7); or nowhere, which the window says.
    const placed = placementNow(op).placement;
    if (placed === 'blocked') return;
    const placement = foldAddedPlacement(now);
    // An axis under the pointer is the one previewed, and so the one added: taken, as a click takes it.
    const source: RepeatAxisSource =
      hovered >= 0 && hovered !== axis ? 'listed' : tools.repeatAxisSource;
    const side: RepeatSide = op.side === 'behind' ? 'behind' : 'same';
    if (hovered >= 0 && axes?.[hovered]) foldTools().setRepeatAxis(axes[hovered]!.sheet, source);
    setBusy(true);
    let done: boolean;
    if (rebuilding && rebuild) {
      done = useWorkspaceStore
        .getState()
        .updateFoldRepeat(rebuild.id, rebuild.expected, op, op.steps.at(-1)!.expect, loadId);
    } else if (placed === 'insert') {
      // The later steps fold again on top of it, and the session asks before it writes when one
      // of them folds otherwise (D3). Cancelled, the preview stays, as a fold's insert leaves it.
      const outcome = await runFoldInsert(
        {
          store: foldSession().store,
          insertStep: (step, choices) => session.insertStep(step, choices),
          cancelInsert: () => session.cancelInsert(),
        },
        foldTools().store,
        op
      );
      if (outcome.status === 'cancelled') {
        setBusy(false);
        return;
      }
      done = outcome.status === 'inserted';
    } else if (individual) {
      done = useWorkspaceStore.getState().commitFoldSteps(cursorId, op.steps, loadId) !== null;
    } else {
      done = (await session.commitStep(op)).status === 'committed';
    }
    setBusy(false);
    if (!done) {
      setError(UNAVAILABLE);
      return;
    }
    // An update in place is no step added, as an Unfold's rebuild is not.
    if (rebuilding) trackFoldRepeatRebuilt();
    else
      trackFoldStepAdded(
        'repeat',
        {
          repeat: {
            mode: individual ? 'individual' : 'grouped',
            count: op.steps.length,
            axisSource: source,
            side,
            rangeEnd: range.last.id === cursorId ? 'current' : 'earlier',
            paper,
          },
        },
        placement
      );
    putDown();
  };

  // --- Prepared as soon as the range and the axis settle, as every tool previews from its first choice.
  const settled = active && range !== null && (axes?.length ?? 0) > 0 && shown >= 0 && !readOnly;
  const due =
    settled && result === null && error === null && !stopped && searching === null && !busy;
  const prepareNow = useRef(prepare);
  useEffect(() => {
    prepareNow.current = prepare;
  });
  useEffect(() => {
    if (!due || context === null) return undefined;
    // One prepared before shows at once; a new one waits for the range and axis to settle.
    const timer = setTimeout(
      () => void prepareNow.current(),
      store.get(context) || store.running(context) ? 0 : REPEAT_PREPARE_DELAY_MS
    );
    return () => clearTimeout(timer);
  }, [store, due, context]);

  const step = useMemo<FoldToolStep | null>(
    () => (previewed ? { op: previewed, key: foldStepInputKey({ op: previewed }) } : null),
    [previewed]
  );

  if (!active) return null;

  const choosing = result?.status === 'choice' && choice !== null;
  let phase: FoldRepeatPhase;
  if (!range) {
    // Part way, no precrease to repeat: the window says why, with Go to last step.
    const noPrecrease =
      partWay && !foldRepeatsPartWay(entries.slice(1, cursor + 1).map((entry) => entry.node?.op));
    phase = {
      kind: 'unavailable',
      why: cursor < 1 ? 'sheet' : noPrecrease ? 'part-way' : 'waiting',
    };
  } else if (axes === undefined) phase = { kind: 'loading' };
  else if (axes === null) phase = { kind: 'failed', stop: UNAVAILABLE };
  else if (axes.length === 0) phase = { kind: 'failed', stop: NO_AXIS };
  else if (searching || due) phase = { kind: 'preparing' };
  else if (result?.status === 'choice') {
    phase = {
      kind: 'choosing',
      step: result.step,
      count: result.candidates.length,
      index: choice,
      waiting: busy,
      failed: error !== null,
    };
  } else if (error) phase = { kind: 'failed', stop: error };
  else if (result?.status === 'blocked')
    phase = { kind: 'blocked', step: result.step, stop: result };
  else if (result?.status === 'ready') phase = { kind: 'ready', busy };
  else if (stopped) phase = { kind: 'stopped' };
  else phase = { kind: 'preparing' };
  // A line may be drawn on whatever the canvas shows, but not while an order is chosen or a repeat is added.
  const drawing =
    !readOnly && (axes?.length ?? 0) > 0 && !choosing && !(phase.kind === 'ready' && phase.busy);

  const stepChoice = (delta: number): boolean => {
    if (result?.status !== 'choice' || choice === null) return false;
    if (!busy) void showCandidate(result, choice + delta);
    return true;
  };

  // An axis whose repeat is refused is no choice: not taken, not previewed.
  const isRefused = (k: number) => states[k]?.kind === 'refused';
  const setAxis = (index: number) => {
    const taken = axes?.[index];
    if (!taken || isRefused(index)) return;
    foldTools().setRepeatAxis(taken.sheet, 'listed');
    setHover(null);
    // A refused line drawn gives way to the axis taken.
    if (tools.picks.length > 0) foldTools().clear();
  };
  // While an axis cannot be taken — an order chosen, the repeat added — the one hovered stays as it is.
  const hoverAxis = (index: number | null) => {
    if (!drawing) return;
    const next = index !== null && index >= 0 && !isRefused(index) ? index : -1;
    if (next !== hovered) setHover(next >= 0 ? { key: baseKey, axis: next } : null);
  };
  const sheetOutline = range?.baseline.session.summary?.sheet ?? null;
  // The picture the folded pane shows is 3D, or the step on screen is: its preview may land flat.
  const placedOnScreen =
    placed !== null || (parent?.summary ? isPlacedFoldState(parent.summary) : false);
  const axisLines = (axes ?? []).map((each) => each.sheet);
  const refusedAxes = (axes ?? []).flatMap((_, k) => (isRefused(k) ? [k] : []));
  const axisViews = states.map(axisStateView);
  // The axis nearest a refused line, when one is near and is a choice.
  const nearest = refused
    ? nearestRepeatAxis(axes ?? [], refused, spanOf(sheetOutline ?? undefined))
    : -1;

  return {
    view: {
      range: range
        ? {
            entries,
            starts: range.starts,
            first: range.first.id!,
            ends: range.ends,
            last: range.last.id!,
            count: range.count,
          }
        : null,
      axes: axes === undefined ? null : (axes ?? []),
      // The axes are named as the folded pane shows them: the step on screen, in its view.
      foldedView: parent?.summary?.view ?? null,
      states: axisViews,
      axis,
      hovered,
      side: shown >= 0 && axes?.[shown] ? axes[shown]!.side : null,
      individual,
      rebuilding,
      partWay,
      phase,
      drawing,
      drawn: refused
        ? {
            nearest: nearest >= 0 && !isRefused(nearest) ? nearest : -1,
            line: refused.length > 0,
            ...(drawnRefused ? { refused: axisViews[drawnAxis]! } : {}),
          }
        : null,
    },
    verbs: {
      setFirst: (id) => foldTools().setRepeatFirst(id),
      setLast: (id) => foldTools().setRepeatLast(id),
      setAxis,
      hoverAxis,
      setIndividual: (individual) => foldTools().setRepeatIndividual(individual),
      stepOrder: (delta) => void stepChoice(delta),
      acceptOrder: acceptChoice,
      backFromOrder,
      toLastStep: foldGoToLastStep,
    },
    step,
    marks:
      axes && axes.length > 0
        ? {
            axes: axisLines,
            taken: axis,
            hovered,
            refused: refusedAxes,
            drawn: refused?.[0] ?? null,
          }
        : null,
    // The refused axes are drawn, dimmer, but never under the pointer. On the crease pattern, the sheet's: no index
    // is needed while a 3D state is on screen. On a 3D picture, the axis drawn nearest the pointer on its paper, in
    // the pane's frame. Where the folded pane's picture is not read yet — the hovered axis's own preview just put in
    // its place — null while a 3D state is on screen; a model flat throughout reads nothing without an index.
    axisAt: (pane, at, radius) => {
      if (!drawing || !sheetOutline) return -1;
      const offered = (k: number) => !isRefused(k);
      if (pane === 'crease-pattern') {
        return index || placedOnScreen
          ? repeatAxisAt(index, sheetOutline, axisLines, pane, at, radius, offered)
          : -1;
      }
      if (placed)
        return placed.map ? repeatAxisAtPlaced(placed.map, axisLines, at, radius, offered) : null;
      if (index) return repeatAxisAt(index, sheetOutline, axisLines, pane, at, radius, offered);
      return placedOnScreen ? null : -1;
    },
    placedOnScreen,
    primary: () => {
      if (readOnly) return false;
      if (searching) return true;
      if (result?.status === 'choice') {
        if (choice !== null) acceptChoice();
        else void showCandidate(result, 0);
        return true;
      }
      if (result?.status === 'ready') {
        // Nowhere to add it from the step on screen (D7): Enter adds nothing, and the window says why.
        if (placementNow(result.op).placement === 'blocked') return false;
        void commit();
        return true;
      }
      // Stopped: Enter, as the window's Repeat, asks for the repeat again.
      if (!stopped || !settled || busy) return false;
      void prepare();
      return true;
    },
    cancel: () => {
      // A preparation under way, or about to start (`due`, shown as preparing): stopped, the setup kept —
      // and the axes still being prepared up front with it.
      if (search.current || due || searching) {
        reset();
        store.stopOthers(() => false, cancelSearch);
        setStopped(true);
        return true;
      }
      if (choosing) {
        backFromOrder();
        return true;
      }
      if (tools.picks.length > 0) {
        foldTools().clear();
        return true;
      }
      putDown();
      return true;
    },
    stepChoice,
    choosing,
  };
}
