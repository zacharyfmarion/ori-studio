import { useMemo } from 'react';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { useFoldSessionState } from '../session/useFoldSession';
import { useFoldTools } from '../tools/foldToolState';
import { useFoldInsertAsks } from './foldInsertAsker';
import {
  foldBuiltOp,
  foldCommitPlacement,
  foldInsertRefoldCount,
  foldPlacementAt,
  type FoldPlacement,
} from './foldInsertPlacement';
import type { FoldInsertBlocked, FoldInsertWindowView } from './foldInsertWindow';
import {
  cancelFoldInsert,
  confirmFoldInsert,
  replaceFoldInsert,
  useFoldInsertAsk,
} from './useFoldInsertAsk';
import { useFoldInsertTarget } from './useFoldInsertTarget';

/**
 * Insert as every Fold surface reads it (`implementation-plans/fold-insert-step.md`):
 * the tool window (its blocked notice, its busy commit, what it asks), the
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
   * Where any step committed after the step on screen goes: what the Step
   * pane says with no step being folded (D8).
   */
  here: FoldPlacement;
}

/**
 * The one binding of the session and the stores for Insert: where a commit
 * goes and why it cannot, the insert under way and whether one is, how many
 * steps it folds again, what it asks and where, and its answers — Insert
 * anyway, Replace and Cancel.
 *
 * `busy` is the store's `foldInsertBusy`: true from the moment `insertStep`
 * starts until it returns, the wait for the replay and the landing of its
 * step included, while `insert` is still idle. Ask it, and only it, whether
 * an insert is under way; `insert.status` says which phase it is in.
 */
export function useFoldInsert(): FoldInsertBinding {
  const target = useFoldInsertTarget();
  const sequence = useFoldSessionState((snapshot) => snapshot.sequence);
  const readOnly = useFoldSessionState((snapshot) => snapshot.readOnly);
  const built = useFoldSessionState(foldBuiltOp);
  const insert = useFoldSessionState((snapshot) => snapshot.insert);
  const ask = useFoldInsertAsk();
  const asker = useFoldInsertAsks();
  const tool = useFoldTools((state) => state.tool);
  const rebuild = useFoldTools((state) => state.rebuild);
  const busy = useWorkspaceStore((state) => state.foldInsertBusy);

  const placement = useMemo(
    () => foldPlacementAt(target, readOnly, { tool, rebuild }, built),
    [target, readOnly, tool, rebuild, built]
  );
  const here = useMemo(
    () => foldCommitPlacement({ rebuilding: false, readOnly, target }),
    [readOnly, target]
  );
  const blocked = useMemo(
    (): FoldInsertBlocked | null =>
      placement?.placement === 'blocked' ? { reason: placement.reason } : null,
    [placement]
  );
  const total = useMemo(() => foldInsertRefoldCount(sequence, target), [sequence, target]);

  return useMemo(
    () => ({
      placement,
      here,
      blocked,
      insert,
      busy,
      total,
      ask,
      asker,
      confirm: confirmFoldInsert,
      replace: replaceFoldInsert,
      cancel: cancelFoldInsert,
    }),
    [placement, here, blocked, insert, busy, total, ask, asker]
  );
}
