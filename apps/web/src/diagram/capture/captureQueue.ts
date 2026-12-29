import { toast } from 'sonner';
import i18n from '../../i18n';
import {
  layerOrderOffline,
  layerOrderReloadAction,
} from '../../layer-order/engine/layerOrderLoadFailure';
import {
  openLayerOrderResolveBatch,
  type LayerOrderResolveBatch,
} from '../../layer-order/host/hostEngineGateway';
import { requestConfirmation } from '../../store/commandDialogStore';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { editPattern, watchEditPattern } from '../../store/workspaceStore/diagramPatternSources';
import {
  foldsCreases,
  type DiagramCaptureOutcome,
  type DiagramCaptureRequest,
} from '../../store/workspaceStore/diagramCapture';
import {
  isEditLink,
  ownsPattern,
  stepById,
  stepsOf,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramStep,
  type DiagramStyle,
} from '../document/diagramDocument';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { DiagramCaptureVia } from '../../analytics';
import { refreshDiagramFoldStep } from '../fold/foldStepActions';
import { knownCreasesOf } from './captureCreases';
import { diagramLinkStatus } from './diagramLinks';
import { linkedSourceOf, refreshKind, type DiagramLinkContext } from './linkStatus';
import { createPatternEngine, type PatternEngine } from './ownedPatternSession';
import { layerOrderOf, patternOf, sayCaptureOutcome, trackCapture } from './stepCaptureActions';
import { followSheetHold } from './stepHold';
import { selectedRefreshKind } from './stepPaperFaces';
import { beginStepsRun, stepsRunIsGoing, type StepsRun, type StepsRunLanding } from './stepsRun';
import { nextTask } from './stepViewWalk';
import { linkContextNow } from './useLinkStatus';

/** The label Refresh all's one undo entry carries. */
const REFRESH_ALL_LABEL = 'Refresh out-of-date steps';
/** The label the one undo entry of a refresh of the selected steps carries. */
const REFRESH_SELECTED_LABEL = 'Refresh pictures';

const store = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };

/** A Refresh: the steps it may refresh, and what its undo entry and its captures are recorded as. */
interface Refresh {
  /** The steps it looks at, of the diagram as it is once its sheets are known: every step for Refresh all. */
  readonly among: (steps: readonly DiagramStep[]) => readonly DiagramStep[];
  /** What it does for each of them. */
  readonly kindOf: typeof refreshKind;
  readonly label: string;
  readonly via: Extract<DiagramCaptureVia, 'refresh_all' | 'refresh_selected'>;
}

/**
 * Refresh all out-of-date steps (D4): every step whose pattern changed, linked
 * or its own — and every step linked to a Fold step whose sequence changed
 * (plan D17) — captured again one at a time ({@link captureSteps}), as one
 * undo entry for the whole run. It asks first when a redo branch would be
 * lost.
 *
 * Never on open, and never on its own: only when asked. Resolves how many
 * steps were refreshed.
 */
export function refreshAllDiagramSteps(): Promise<number> {
  return refreshSteps({
    among: (steps) => steps,
    kindOf: refreshKind,
    label: REFRESH_ALL_LABEL,
    via: 'refresh_all',
  });
}

/**
 * Refresh the out-of-date steps among `stepIds` — the selected steps'
 * Refresh (`implementation-plans/diagram-batch-step-actions.md`), which takes
 * those that keep no faces on the paper too (`selectedRefreshKind`): Refresh
 * all's run over those steps alone, with its progress, its Stop, its one undo
 * entry and its one toast. A step folded part way in the simulator, which
 * only Pose captures again (D19), is left as Refresh all leaves it; count
 * those apart with `useDiagramCardLinks`' `poseAgain`. One run at a time:
 * while one is going, nothing. Resolves how many steps were refreshed.
 */
export function refreshDiagramSteps(stepIds: Iterable<string>): Promise<number> {
  const wanted = new Set(stepIds);
  return refreshSteps({
    among: (steps) => steps.filter((step) => wanted.has(step.id)),
    kindOf: selectedRefreshKind,
    label: REFRESH_SELECTED_LABEL,
    via: 'refresh_selected',
  });
}

/** A Refresh ({@link refreshAllDiagramSteps}) of the steps `refresh` names. */
async function refreshSteps({ among, kindOf, label, via }: Refresh): Promise<number> {
  if (stepsRunIsGoing()) return 0;
  const state = useWorkspaceStore.getState();
  if (!state.diagram || state.diagramReadOnly) return 0;
  const loadId = state.diagramLoadId;
  const sheets = await editSheetsFor(among(stepsOf(state.diagram)));
  // Asked again while the sheets were indexed: the run that came first goes on alone.
  if (stepsRunIsGoing()) return 0;
  const current = useWorkspaceStore.getState().diagram;
  const stale = current
    ? ownPatternsFirst(current, outOfDate(among(stepsOf(current)), current.style, sheets, kindOf))
    : [];
  if (stale.length === 0) return 0;
  if (useWorkspaceStore.getState().diagramHistory.future.length > 0) {
    const t = i18n.t;
    const confirmed = await requestConfirmation({
      title: t('dialogs:diagram.refreshAllTitle', 'Refresh {{total}} steps?', {
        total: stale.length,
      }),
      message: t(
        'dialogs:diagram.refreshAllMessage',
        'Refreshing them is one change you can undo, but what you undid before it can no longer be redone.'
      ),
      confirmLabel: t('dialogs:diagram.refreshAllConfirm', 'Refresh'),
      cancelLabel: t('dialogs:common.cancel', 'Cancel'),
    });
    if (!confirmed || useWorkspaceStore.getState().diagramLoadId !== loadId) return 0;
  }
  const run = beginStepsRun('refresh', label, stale.length);
  if (!run) return 0;
  let captured: StepsCaptured;
  try {
    captured = await captureSteps(run, stale, {
      ask: (_step, source) => ({
        render: source.render,
        kind: 'diagram-refresh',
        // To the face its sheet holds now, keeping the step's turn, side and layer order (`stepHold.ts`).
        hold: followSheetHold(source),
      }),
      askFold: async (step, landing) => {
        const outcome = await refreshDiagramFoldStep(step.id, landing);
        return outcome?.status === 'captured' && outcome.changed;
      },
      captured: (outcome, asked) => trackCapture(outcome, asked, via),
    });
  } finally {
    run.end();
  }
  if (!run.stands()) return 0;
  sayRefreshedAll(captured);
  sayLayerOrderLostSteps(captured.lost);
  return captured.changed.length;
}

/**
 * Edit's sheets, indexed, for the steps among `steps` that are linked to them;
 * null with none that is: a step with its own pattern never waits for Edit's
 * engine.
 */
export async function editSheetsFor(steps: readonly DiagramStep[]): Promise<CpSheetIndex | null> {
  const pattern = steps.some((step) => isEditLink(step.source)) ? editPattern(store) : null;
  return pattern ? pattern.whileAlive(pattern.sheets()).catch(() => null) : null;
}

/** What a run captures its steps as, asked step by step as it comes to each: a step may have changed since it began. */
export interface StepCaptures {
  /** How a step of a crease pattern, Edit's or its own, is captured; null leaves it as it is. */
  readonly ask: (
    step: DiagramStep,
    source: DiagramCpSource
  ) => Pick<
    DiagramCaptureRequest,
    'render' | 'kind' | 'hold' | 'light' | 'viewApplied' | 'remembered'
  > | null;
  /** Capture a step of a Fold step, saying what the user needs told: whether its picture changed. */
  readonly askFold: (step: DiagramStep, landing: StepsRunLanding) => Promise<boolean>;
  /** Told what each capture of a crease pattern came to, the render it was asked in, and its step. */
  readonly captured?: (
    outcome: DiagramCaptureOutcome,
    asked: DiagramCpRender,
    stepId: string
  ) => void;
}

/** What a run's captures came to, beyond what each one said for itself. */
export interface StepsCaptured {
  /** The steps whose picture changed. */
  readonly changed: string[];
  /** How many keep their picture because their layer order needs a look (D10): their constraints, or an order chosen with none. */
  readonly kept: { constraints: number; chosen: number };
  /** How many were left as they were for want of a host engine: one the browser did not load (offline), or one that stopped. */
  readonly lost: { load: number; other: number };
}

/**
 * Capture `stepIds` again, one at a time, for a run: a Refresh, or a view
 * given to them (`applyViewToSteps.ts`).
 *
 * - It yields between steps, so the Diagram stays responsive and each card
 *   updates as its picture lands.
 * - The steps that own their patterns fold one after another on one engine:
 *   nothing of theirs waits for Edit, or ends with its engine. Ask for them
 *   first ({@link ownPatternsFirst}).
 * - It waits while Edit is the active workspace before a step of Edit's
 *   pattern: the pattern being edited is the one being captured, and both
 *   fold on one kernel. Edit's engine lost, the steps of its pattern are left
 *   as they are. A Fold step folds nothing, and does neither.
 * - A Stop on any of its folds ends it, as the run's own does.
 * - A step's layer order is restored on one host engine worker for the run
 *   (H7). One the browser did not load (offline) is asked once: the steps
 *   after it whose captures would ask it for theirs are counted, not folded;
 *   the others go on, a constrained one drawn without its fold with them.
 */
export async function captureSteps(
  run: StepsRun,
  stepIds: readonly string[],
  { ask, askFold, captured }: StepCaptures
): Promise<StepsCaptured> {
  const came: StepsCaptured = {
    changed: [],
    kept: { constraints: 0, chosen: 0 },
    lost: { load: 0, other: 0 },
  };
  let editLost = false;
  const unwatch = watchEditPattern({
    engineLost: () => {
      editLost = true;
    },
  });
  // One for the steps that own their patterns, ended before a wait for Edit: one after that starts another.
  let ownPatterns: PatternEngine | null = null;
  const endOwnPatterns = async () => {
    const ended = ownPatterns;
    ownPatterns = null;
    await ended?.close();
  };
  // One host engine worker for every step that asks it something: a layer
  // order restored (H7), or the order a fold moved to another face keeps
  // (`captureHold.ts`). Opened by the first such ask, once its step has done
  // waiting for Edit, and ended with the run.
  let layerOrders: LayerOrderResolveBatch | null = null;
  const runLayerOrders: LayerOrderResolveBatch = {
    resolve: (...asked) => (layerOrders ??= openLayerOrderResolveBatch()).resolve(...asked),
    close: () => layerOrders?.close(),
  };
  const changed = (stepId: string) => {
    came.changed.push(stepId);
    run.recorded();
  };

  /** Capture one step, or leave it; false ends the run. */
  const captureOne = async (stepId: string): Promise<boolean> => {
    const linked = stepNow(stepId);
    if (linked?.source?.kind === 'fold-step') {
      // Captured from Fold's replay: no kernel to share with Edit, and no fold to stop.
      if (await askFold(linked, run.landing())) changed(stepId);
      return true;
    }
    if (isEditLink(linked?.source)) {
      await endOwnPatterns();
      await whileEditIsActive(() => run.signal.aborted || editLost);
    }
    if (run.signal.aborted) return false;
    const step = stepNow(stepId);
    if (step?.source?.kind !== 'cp') return true;
    if (editLost && isEditLink(step.source)) return true;
    const asked = ask(step, step.source);
    if (!asked) return true;
    // The browser did not load the host engine for an earlier step (offline): a constrained step
    // that would be folded is counted, not folded and asked again for the same answer. A crash may
    // be one record's, so after one the steps go on being tried.
    if (came.lost.load > 0 && step.source.layerOrder !== undefined && foldsCreases(asked)) {
      came.lost.load += 1;
      return true;
    }
    run.capturing(stepId);
    const outcome = await useWorkspaceStore
      .getState()
      .captureDiagramStep(stepId, {
        ...patternOf(step.source),
        ...(ownsPattern(step.source) ? { engine: (ownPatterns ??= createPatternEngine()) } : {}),
        ...run.landing(),
        scope: step.source.scope,
        known: knownCreasesOf(step.source),
        ...layerOrderOf(step.source),
        layerOrders: runLayerOrders,
        ...asked,
      })
      .finally(() => run.capturing(null));
    captured?.(outcome, asked.render, stepId);
    switch (outcome.status) {
      case 'captured':
        if (outcome.changed) changed(stepId);
        return true;
      case 'needs-attention':
        // Flagged in the run's one entry too, and said with the rest at the end.
        if (outcome.changed) run.recorded();
        if (outcome.attention.count === 0) came.kept.chosen += 1;
        else came.kept.constraints += 1;
        return true;
      case 'layer-order-lost':
        if (outcome.offline) came.lost.load += 1;
        else came.lost.other += 1;
        return true;
      case 'stopped':
        return false;
      case 'discarded':
        return true;
      default:
        sayCaptureOutcome(outcome);
        return true;
    }
  };

  run.left(stepIds.length);
  try {
    for (const [index, stepId] of stepIds.entries()) {
      await nextTask();
      if (run.signal.aborted || !(await captureOne(stepId))) break;
      run.left(stepIds.length - index - 1);
    }
  } finally {
    runLayerOrders.close();
    void endOwnPatterns();
    unwatch();
  }
  return came;
}

/** A step as it is now; null once it is gone. */
function stepNow(stepId: string): DiagramStep | null {
  const { diagram } = useWorkspaceStore.getState();
  return diagram ? stepById(diagram, stepId) : null;
}

/**
 * The steps a run left as they were because the host engine was not there,
 * counted: one toast for those the browser did not load it for, with
 * Reload, the only retry there is (`layerOrderReloadAction`; offline, to
 * reconnect first), and one, neutral, for those it stopped or did not start
 * for, which may be a defect.
 */
export function sayLayerOrderLostSteps(lost: StepsCaptured['lost']): void {
  const t = i18n.t;
  if (lost.load > 0) {
    toast.error(
      layerOrderOffline()
        ? t('toasts:diagram.refreshAllLayerOrderLostLoadOffline', {
            count: lost.load,
            defaultValue_one:
              'Layer order couldn’t load while offline, so 1 step wasn’t changed. Reconnect, then reload Ori Studio to try again.',
            defaultValue_other:
              'Layer order couldn’t load while offline, so {{count}} steps weren’t changed. Reconnect, then reload Ori Studio to try again.',
          })
        : t('toasts:diagram.refreshAllLayerOrderLostLoadReload', {
            count: lost.load,
            defaultValue_one:
              'Layer order couldn’t load, so 1 step wasn’t changed. Reload Ori Studio to try again.',
            defaultValue_other:
              'Layer order couldn’t load, so {{count}} steps weren’t changed. Reload Ori Studio to try again.',
          }),
      { action: layerOrderReloadAction(t) }
    );
  }
  if (lost.other > 0) {
    toast.error(
      t('toasts:diagram.refreshAllLayerOrderLost', {
        count: lost.other,
        defaultValue_one: 'Layer order stopped unexpectedly, so 1 step wasn’t changed.',
        defaultValue_other: 'Layer order stopped unexpectedly, so {{count}} steps weren’t changed.',
      })
    );
  }
}

/**
 * The steps of a run whose layer order kept their picture (D10), counted:
 * each says why in the Step pane. Null for none.
 */
export function keptForLayerOrder(kept: StepsCaptured['kept']): string | null {
  const t = i18n.t;
  const flagged = kept.constraints + kept.chosen;
  if (flagged === 0) return null;
  return kept.constraints === 0
    ? t('toasts:diagram.refreshAllChosenOrderKept', {
        count: kept.chosen,
        defaultValue_one: '1 step’s chosen layer order needs attention, so it keeps its picture.',
        defaultValue_other:
          '{{count}} steps’ chosen layer orders need attention, so they keep their pictures.',
      })
    : t('toasts:diagram.refreshAllLayerOrderKept', {
        count: flagged,
        defaultValue_one: '1 step’s layer constraints need attention, so it keeps its picture.',
        defaultValue_other:
          '{{count}} steps’ layer constraints need attention, so they keep their pictures.',
      });
}

/**
 * What Refresh all came to, in one toast: the steps it refreshed, and the
 * steps whose layer order kept their picture ({@link keptForLayerOrder}) —
 * never a toast a step.
 */
function sayRefreshedAll({ changed, kept }: StepsCaptured): void {
  const t = i18n.t;
  const refreshed = changed.length;
  const description = keptForLayerOrder(kept);
  if (refreshed > 0) {
    const title = t('toasts:diagram.refreshedAll', {
      count: refreshed,
      defaultValue_one: 'Refreshed 1 step',
      defaultValue_other: 'Refreshed {{count}} steps',
    });
    if (description) toast.success(title, { description });
    else toast.success(title);
  } else if (description) {
    toast.message(description);
  }
}

/** The steps a Refresh captures again, in order: those `kindOf` says it does. */
function outOfDate(
  steps: readonly DiagramStep[],
  style: DiagramStyle,
  sheets: CpSheetIndex | null,
  kindOf: typeof refreshKind
): string[] {
  const now = linkContextNow();
  const context: DiagramLinkContext = { ...now, cp: { ...now.cp, sheets } };
  return steps
    .filter((step) => {
      const source = linkedSourceOf(step);
      // A References step is never refreshed (D6); folded part way in the
      // simulator (`pose`), only Pose can capture it again (D19).
      return (
        (source?.kind === 'cp' || source?.kind === 'fold-step') &&
        kindOf(step, diagramLinkStatus(source, context), style) === 'refresh'
      );
    })
    .map((step) => step.id);
}

/** `stepIds` with the steps that own their patterns ahead of the ones that may wait for Edit, each in order. */
export function ownPatternsFirst(diagram: DiagramDocument, stepIds: readonly string[]): string[] {
  const own = (stepId: string) => ownsPattern(stepById(diagram, stepId)?.source);
  return [...stepIds.filter(own), ...stepIds.filter((stepId) => !own(stepId))];
}

/** Resolve once Edit is not the active workspace, or the run is cancelled. */
function whileEditIsActive(cancelled: () => boolean): Promise<void> {
  if (useLayoutStore.getState().activeWorkspace !== 'edit') return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => {
      if (cancelled() || useLayoutStore.getState().activeWorkspace !== 'edit') {
        unsubscribe();
        clearInterval(poll);
        resolve();
      }
    };
    const unsubscribe = useLayoutStore.subscribe(check);
    // Cancellation does not move the layout store; look for it now and then.
    const poll = setInterval(check, 500);
  });
}
