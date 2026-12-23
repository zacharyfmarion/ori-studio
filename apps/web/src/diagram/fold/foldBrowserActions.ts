/**
 * The ways Fold steps become Diagram steps (plan D17), bound to the store:
 * the Diagram's From Fold… — the Fold browser, opened for where its steps go
 * (D2's insertion rule, as From References… is) — and Fold's own Send to
 * Diagram, which sends the step on screen, or the active path up to it, to
 * the end of the diagram. Both capture through the Fold session's replay
 * (`pullFoldTargets`) and land as one undo step in the diagram; both make a
 * precrease and its mirror image one step while Merge symmetric precreases
 * is on (`foldPrecreaseMerge.ts`, the setting the browser remembers). The
 * session and the capture are Fold's code (`foldGateway`), loaded by the
 * pull.
 *
 * Store-bound, React-free.
 */
import { toast } from 'sonner';
import { trackDiagramStepAdded, trackDiagramTurnAdded } from '../../analytics';
import { trackFoldStepSentToDiagram, type FoldSentToDiagramVia } from '../../analytics/trackFoldIo';
import { foldStepTree, pathBetween, pathTo } from '../../fold/document/foldStepTree';
import {
  isFoldTurnOp,
  isLockedStep,
  type FoldSequenceDocument,
  type FoldStepNode,
} from '../../fold/document/foldSequenceDocument';
import { isTurnStep } from '../../fold/sequence/foldSequencePath';
import i18n from '../../i18n';
import { useLayoutStore } from '../../store/layoutStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { diagramAddAnchor, diagramFillAnchor } from '../../store/workspaceStore/diagramState';
import { shownFoldSequence } from '../../store/workspaceStore/foldState';
import { loadFold } from '../../workspaces/foldGateway';
import {
  anchorTakesCard,
  DEFAULT_DIAGRAM_STYLE,
  isTurn,
  stepIndex,
  type DiagramPullAnchor,
  type SentDiagramEntry,
} from '../document/diagramDocument';
import { formatStepRuns } from '../../lib/stepNumberList';
import { mergedPullTargets } from './foldPrecreaseMerge';
import type { FoldPullStepTarget, FoldPullTarget } from './foldPull';
import type { FoldMergedRun } from './foldStepMerge';
import { foldTurnTarget, picturesItsTurn } from './foldTurnTarget';

/**
 * From Fold… for the diagram, by the insertion rule: an empty selected step
 * takes the first step, the rest after it; after the last of several selected (D7).
 */
export function openFoldBrowser(): void {
  const store = useWorkspaceStore.getState();
  const { stepId: selected, fills } = diagramAddAnchor(store);
  if (selected === null || !store.diagram || stepIndex(store.diagram, selected) < 0) {
    store.openDiagramFoldBrowser({ kind: 'end' });
    return;
  }
  const fill: DiagramPullAnchor = { kind: 'fill', stepId: selected };
  store.openDiagramFoldBrowser(
    fills && anchorTakesCard(store.diagram, fill) ? fill : { kind: 'after', stepId: selected }
  );
}

/** From Fold… on an empty step, as From References… fills it (`fillStepFromReferences`). */
export function fillStepFromFold(stepId: string): void {
  const store = useWorkspaceStore.getState();
  store.selectDiagramStep(stepId);
  store.openDiagramFoldBrowser(diagramFillAnchor(store, stepId));
}

/** Whether the project has a Fold sequence with a step to pull: what From Fold… is offered on. */
export function hasFoldSteps(state: Parameters<typeof shownFoldSequence>[0]): boolean {
  return (shownFoldSequence(state)?.document.steps.length ?? 0) > 0;
}

/**
 * Add `targets` of the shown Fold sequence where `anchor` says, as one undo
 * step: each captured from Fold's replay, the steps that could not be left
 * out and said so, and those whose layers could not be spread added unspread,
 * their spread kept, and said so. `opening` names the Fold browser opening it was pressed in.
 * How many entries it added.
 */
export async function pullFromFold(
  targets: readonly FoldPullTarget[],
  anchor: DiagramPullAnchor,
  { via, opening }: { via: FoldSentToDiagramVia; opening?: number }
): Promise<number> {
  const store = useWorkspaceStore.getState();
  const shown = shownFoldSequence(store);
  if (!shown || targets.length === 0 || store.diagramReadOnly) return 0;
  const loadId = store.diagramLoadId;
  const t = i18n.t.bind(i18n);
  const fold = await loadFold();
  // A 3D step is drawn in the diagram's light: the one it has, or a new one's.
  const style = store.diagram?.style ?? DEFAULT_DIAGRAM_STYLE;
  const { sent, failed, spreadFailed, placed } = await fold.pullFoldTargets(
    fold.foldSession(),
    shown.document.id,
    targets,
    {
      t,
      style,
    }
  );
  if (failed > placed.length) {
    toast.error(
      t('toasts:diagram.fold.someFailed', {
        count: failed - placed.length,
        defaultValue_one: 'A step couldn’t be captured from Fold, so it was left out.',
        defaultValue_other:
          '{{count}} steps couldn’t be captured from Fold, so they were left out.',
      })
    );
  }
  if (placed.length > 0) sayPlacedLeftOut(shown.document, placed);
  if (spreadFailed > 0) {
    toast.message(
      t('toasts:diagram.fold.someSpreadFailed', {
        count: spreadFailed,
        defaultValue_one:
          'A step’s layers couldn’t be spread by Default, so it shows them unspread. Try Affine or Depth instead.',
        defaultValue_other:
          '{{count}} steps’ layers couldn’t be spread by Default, so they show them unspread. Try Affine or Depth instead.',
      })
    );
  }
  const pulled = useWorkspaceStore.getState().pullFoldDiagramSteps(sent, anchor, {
    loadId,
    label: 'Add steps from Fold',
    ...(opening !== undefined ? { opening } : {}),
  });
  if (!pulled) return 0;
  const added = pulled.stepIds.length + pulled.turnIds.length;
  trackFoldStepSentToDiagram(
    via,
    added > 1 ? 'many' : 'one',
    {
      option: useSettingsStore.getState().diagramFoldMergePrecreases ? 'on' : 'off',
      // A run captured as one step: one that could not be is left out, and merged nothing.
      merged: sent.some(
        (entry) =>
          !('kind' in entry) &&
          entry.source.kind === 'fold-step' &&
          entry.source.through !== undefined
      )
        ? 'some'
        : 'none',
      mergedFolds: mergedRunsOf(shown.document, sent).some((run) =>
        run.some((node) => isLockedStep(node) || !UNFOLDING.has(node.op.kind))
      )
        ? 'some'
        : 'none',
    },
    // Whether any step it added shows a 3D state in 3D: whether 3D steps reach the Diagram.
    sent.some(
      (entry) =>
        !('kind' in entry) &&
        entry.source.kind === 'fold-step' &&
        entry.source.render.mode === 'folded-3d'
    )
      ? 'some'
      : 'none'
  );
  trackPulledEntries(pulled, anchor);
  return added;
}

/**
 * A Fold step's number as Fold's strip numbers it on its path
 * (`foldPathEntries`): each step that folds, from 1; a turn takes none.
 */
function foldStepNumber(document: FoldSequenceDocument, stepId: string): number | null {
  const path = pathTo(foldStepTree(document.steps), stepId);
  if (!path) return null;
  return path.filter((node) => !isTurnStep(node)).length;
}

/** A target's steps by Fold's numbers: its step's, or each of a run drawn as one, its first step to its last. */
function foldTargetNumbers(document: FoldSequenceDocument, target: FoldPullStepTarget): number[] {
  const first = foldStepNumber(document, target.step);
  if (first === null) return [];
  const last =
    target.through === undefined ? first : (foldStepNumber(document, target.through) ?? first);
  return Array.from({ length: Math.max(1, last - first + 1) }, (_, index) => first + index);
}

/**
 * Name the steps a pull left out because their paper stands up out of flat
 * where the Diagram cannot picture it: a merged step through a 3D state
 * (`PLACED`), each run whole ("Steps 3–5"). By their numbers in Fold, so the
 * reader can find them there and add them one by one.
 */
function sayPlacedLeftOut(
  document: FoldSequenceDocument,
  targets: readonly FoldPullStepTarget[]
): void {
  const t = i18n.t.bind(i18n);
  const numbers = [...new Set(targets.flatMap((target) => foldTargetNumbers(document, target)))];
  const steps = formatStepRuns(numbers, i18n.language);
  toast.error(
    t('toasts:diagram.fold.placedLeftOut', {
      count: Math.max(1, numbers.length),
      steps,
      defaultValue_one:
        'Step {{steps}} stands up out of flat, which a merged step can’t picture yet, so it was left out.',
      defaultValue_other:
        'Steps {{steps}} stand up out of flat, which a merged step can’t picture yet, so they were left out.',
    })
  );
}

/**
 * Count each step and turn a pull made in the Diagram's own funnels, as a
 * References pull does: a step it filled was there already, and is not added.
 */
function trackPulledEntries(
  pulled: { stepIds: readonly string[]; turnIds: readonly string[] },
  anchor: DiagramPullAnchor
): void {
  for (const stepId of pulled.stepIds) {
    if (anchor.kind === 'end' || stepId !== anchor.stepId) trackDiagramStepAdded('fold', 'fold');
  }
  const entries = useWorkspaceStore.getState().diagram?.steps ?? [];
  for (const turnId of pulled.turnIds) {
    const turn = entries.find((entry) => entry.id === turnId);
    if (turn && isTurn(turn)) trackDiagramTurnAdded(turn.kind, 'fold');
  }
}

/** What Send to Diagram sends from Fold: the step on screen, or the active path from the first step to it. */
export type FoldSendToDiagramScope = 'step' | 'path';

/** A Fold node as a pull target: a turn as the pull adds one (`foldTurnTarget`), anything else as the state before it with its marks. */
function targetOf(node: FoldStepNode): FoldPullTarget {
  if (!isLockedStep(node) && isFoldTurnOp(node.op)) return foldTurnTarget(node.id, node.op);
  return { kind: 'step', step: node.id, moment: 'before' };
}

/**
 * What Send to Diagram sends for the step on screen: that step alone, or
 * every step from the first to it — then Finished, the state it leaves, when
 * the steps fold at all and the last does not picture it already (a 3D
 * turn's, `picturesItsTurn`). Nothing for the flat sheet.
 */
export function foldSendTargets(
  path: readonly FoldStepNode[],
  scope: FoldSendToDiagramScope
): FoldPullTarget[] {
  const last = path.at(-1);
  if (!last) return [];
  if (scope === 'step') return [targetOf(last)];
  const targets = path.map(targetOf);
  return targets.some((target) => target.kind === 'step') && !picturesItsTurn(last)
    ? [...targets, { kind: 'step', step: last.id, moment: 'after' }]
    : targets;
}

/** The steps a merged run is made of that only crease: precreases, and a Repeat of them. */
const UNFOLDING = new Set(['precrease', 'repeat']);

/** The runs of Fold steps `sent` draws as one step each, as `document`'s steps. */
function mergedRunsOf(
  document: FoldSequenceDocument,
  sent: readonly SentDiagramEntry[]
): FoldStepNode[][] {
  const tree = foldStepTree(document.steps);
  return sent.flatMap((entry) => {
    if ('kind' in entry || entry.source.kind !== 'fold-step' || entry.source.through === undefined)
      return [];
    const run = pathBetween(tree, entry.source.step, entry.source.through);
    return run ? [run] : [];
  });
}

/** The runs Merge symmetric steps draws as one along `path`, told by the Fold session while it is held. */
async function pathMerges(
  sequence: string,
  path: readonly FoldStepNode[]
): Promise<FoldMergedRun[]> {
  const fold = await loadFold();
  const session = fold.foldSession();
  const release = session.retain();
  try {
    return await fold.foldPathMerges(session, sequence, path);
  } finally {
    release();
  }
}

/**
 * Fold's Send to Diagram: the step on screen — or the path to it — added at
 * the end of the diagram, which is made if the project has none, as one undo
 * step there. Says what it did, with the way to the Diagram. Whether
 * anything was sent.
 */
export async function sendFoldStepsToDiagram(scope: FoldSendToDiagramScope): Promise<boolean> {
  const store = useWorkspaceStore.getState();
  const t = i18n.t.bind(i18n);
  if (store.diagramReadOnly) {
    toast.error(
      t(
        'toasts:diagram.capture.readOnly',
        'This diagram was made with a newer Ori Studio and opens read-only.'
      )
    );
    return false;
  }
  const shown = shownFoldSequence(store);
  const cursor = store.foldReader?.cursor ?? null;
  const path =
    shown && cursor !== null ? (pathTo(foldStepTree(shown.document.steps), cursor) ?? []) : [];
  const targets = foldSendTargets(path, scope);
  if (!shown || targets.length === 0) {
    toast.error(t('common:capability.foldNoSteps', 'Fold a step first'));
    return false;
  }
  // The path, with Merge symmetric steps as the From Fold… browser last left it: mirror images and Repeats merged,
  // turned copies apart. One step sends that step alone.
  const merging = scope === 'path' && useSettingsStore.getState().diagramFoldMergePrecreases;
  const sent = merging
    ? mergedPullTargets(targets, await pathMerges(shown.document.id, path))
    : targets;
  const added = await pullFromFold(sent, { kind: 'end' }, { via: 'fold' });
  if (added === 0) return false;
  toast.success(
    t('toasts:diagram.fold.sent', {
      count: added,
      defaultValue_one: 'Added a step to the Diagram',
      defaultValue_other: 'Added {{count}} steps to the Diagram',
    }),
    {
      action: {
        label: t('toasts:diagram.fold.openDiagram', 'Open Diagram'),
        onClick: () => useLayoutStore.getState().activateWorkspace('diagram'),
      },
    }
  );
  return true;
}
