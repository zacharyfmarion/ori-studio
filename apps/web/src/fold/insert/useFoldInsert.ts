import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { useFoldPath } from '../sequence/useFoldPath';
import { useFoldSessionState } from '../session/useFoldSession';
import { useFoldTools } from '../tools/foldToolState';
import {
  foldBuiltOp,
  foldCommitPlacement,
  foldInsertNumberOf,
  foldInsertRefoldCount,
  foldPlacementAt,
  foldWindowCommitOp,
  type FoldPlacement,
} from './foldInsertPlacement';
import type { FoldInsertBlocked, FoldInsertWindowView } from './foldInsertWindow';
import { foldInsertReviewText } from './foldInsertWords';
import { useFoldInsertTarget } from './useFoldInsertTarget';

/**
 * Insert as every Fold surface reads it (`implementation-plans/fold-insert-step.md`):
 * the tool window (its blocked notice, its busy commit, its review), the
 * strip's cards and the Step pane's sentence, from one binding of the
 * session and the stores, so none of them can say another thing than the
 * others.
 */
export interface FoldInsertBinding extends FoldInsertWindowView {
  /**
   * Where a commit of the step being folded goes from the step on screen
   * (`foldPlacementAt`): after the path's tip, in before the next step, in
   * place of the saved step a tool rebuilds — or nowhere, and why. Null where
   * the tool in hand makes no step (the Divide line). The canvas's commit
   * reads the same, with `foldPlacementOf`, when it runs.
   */
  placement: FoldPlacement | null;
  /**
   * Where a precrease committed after the step on screen goes: what the Step
   * pane says with no step being folded.
   */
  precrease: FoldPlacement;
}

const PRECREASE = { kind: 'precrease' } as const;

const confirm = (): void => void foldSession().confirmInsert();
const cancel = (): boolean => foldSession().cancelInsert();

/** Go to last step: the cursor onto the active path's tip, where any step can be made. */
export const foldGoToLastStep = (): void => {
  const { activePath } = foldSession().store.getState();
  useWorkspaceStore.getState().moveFoldCursor(activePath.at(-1) ?? null);
};

/**
 * The one binding of the session and the stores for Insert: where a commit
 * goes and why it cannot, the insert under way and whether one is, how many
 * steps it folds again, what its review says, and its two answers — Insert
 * anyway and Cancel.
 *
 * `busy` is the store's `foldInsertBusy`: true from the moment `insertStep`
 * starts until it returns, the wait for the replay and the landing of its
 * step included, while `insert` is still idle. Ask it, and only it, whether
 * an insert is under way; `insert.status` says which phase it is in.
 */
export function useFoldInsert(): FoldInsertBinding {
  const { t, i18n } = useTranslation();
  const target = useFoldInsertTarget();
  const sequence = useFoldSessionState((snapshot) => snapshot.sequence);
  const readOnly = useFoldSessionState((snapshot) => snapshot.readOnly);
  const built = useFoldSessionState(foldBuiltOp);
  const insert = useFoldSessionState((snapshot) => snapshot.insert);
  // The path, numbered as the strip numbers it: read only while a review asks.
  const { entries } = useFoldPath(insert.status === 'review');
  const tool = useFoldTools((state) => state.tool);
  const rebuild = useFoldTools((state) => state.rebuild);
  const busy = useWorkspaceStore((state) => state.foldInsertBusy);
  const language = i18n.language;

  const placement = useMemo(
    () => foldPlacementAt(target, readOnly, { tool, rebuild }, built),
    [target, readOnly, tool, rebuild, built]
  );
  const precrease = useMemo(
    () => foldCommitPlacement({ op: PRECREASE, rebuilding: false, readOnly, target }),
    [readOnly, target]
  );
  const blocked = useMemo((): FoldInsertBlocked | null => {
    const op = foldWindowCommitOp(tool, built);
    if (placement?.placement !== 'blocked' || !op) return null;
    return {
      reason: placement.reason,
      kind: op.kind,
      toTip: placement.reason === 'not_insertable' ? foldGoToLastStep : null,
    };
  }, [placement, built, tool]);
  const total = useMemo(() => foldInsertRefoldCount(sequence, target), [sequence, target]);
  // The review's step numbers are the steps' once the insert is written.
  const review = useMemo(() => {
    if (insert.status !== 'review' || !insert.report) return null;
    return foldInsertReviewText(t, {
      report: insert.report,
      numberOf: foldInsertNumberOf(entries, insert.after),
      language,
      repeat: insert.op.kind === 'repeat',
    });
  }, [t, insert, entries, language]);

  return useMemo(
    () => ({ placement, precrease, blocked, insert, busy, total, review, confirm, cancel }),
    [placement, precrease, blocked, insert, busy, total, review]
  );
}
