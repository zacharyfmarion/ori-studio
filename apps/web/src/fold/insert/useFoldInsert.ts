import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import type { FoldOp } from '../document/foldSequenceDocument';
import { useFoldPath } from '../sequence/useFoldPath';
import type { FoldSessionSnapshot } from '../session/foldSessionState';
import { useFoldSessionState } from '../session/useFoldSession';
import { foldTools, useFoldTools } from '../tools/foldToolState';
import type { FoldKindChoice } from '../tools/reverse/reverseToolWindow';
import {
  foldInsertNumberOf,
  foldInsertRefoldCount,
  foldPlacementAt,
  foldPrecreaseRow,
  type FoldInsertChoice,
  type FoldPlacement,
} from './foldInsertPlacement';
import { foldInsertChoice, type FoldInsertWindowView } from './foldInsertWindow';
import { foldInsertReviewText } from './foldInsertWords';
import { useFoldInsertTarget } from './useFoldInsertTarget';

/**
 * Insert as every Fold surface reads it (`implementation-plans/fold-insert-step.md`):
 * the tool window (its row, its busy commit, its review), the strip's cards
 * and the Step pane's sentence, from one binding of the session and the
 * stores, so none of them can say another thing than the others.
 */
export interface FoldInsertBinding extends FoldInsertWindowView {
  /**
   * Where a commit of the step being folded goes from the step on screen
   * (`foldPlacementAt`): after the path's tip, in before the next step, on a
   * new branch, or in place of the saved step a tool rebuilds. The canvas's
   * commit reads the same, with `foldPlacementOf`, when it runs.
   */
  placement: FoldPlacement;
  /**
   * The Insert | New branch row for a precrease committed after the step on
   * screen — the folder's choice, remembered for the session (D1) — or null
   * where a precrease can go only one way: at the path's tip, under a locked
   * step, on a read-only sequence. The Precrease tool's window shows it; the
   * Step pane says what it chose with no fold in hand.
   */
  choice: FoldKindChoice<FoldInsertChoice> | null;
}

const confirm = (): void => void foldSession().confirmInsert();
const cancel = (): boolean => foldSession().cancelInsert();

/** The kind of the step the session is folding: what a placement is of. */
function builtKind(snapshot: FoldSessionSnapshot): FoldOp['kind'] | null {
  return snapshot.pending.status === 'idle' ? null : snapshot.pending.request.op.kind;
}

/**
 * The one binding of the session and the stores for Insert: where a commit
 * goes, the Insert | New branch row, the insert under way and whether one
 * is, how many steps it folds again, what its review says, and its two
 * answers — Insert anyway and Cancel.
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
  const kind = useFoldSessionState(builtKind);
  const insert = useFoldSessionState((snapshot) => snapshot.insert);
  // The path, numbered as the strip numbers it: read only while a review asks.
  const { entries } = useFoldPath(insert.status === 'review');
  const tool = useFoldTools((state) => state.tool);
  const rebuild = useFoldTools((state) => state.rebuild);
  const chosen = useFoldTools((state) => state.insertPlacement);
  const busy = useWorkspaceStore((state) => state.foldInsertBusy);
  const language = i18n.language;

  const placement = useMemo(
    () =>
      foldPlacementAt(
        target,
        readOnly,
        { tool, rebuild, insertPlacement: chosen },
        kind ? { kind } : null
      ),
    [target, readOnly, tool, rebuild, chosen, kind]
  );
  const choice = useMemo(() => {
    const value = foldPrecreaseRow({ readOnly, target, chosen });
    return value ? foldInsertChoice(t, value, foldTools().setInsertPlacement) : null;
  }, [t, readOnly, target, chosen]);
  const total = useMemo(() => foldInsertRefoldCount(sequence, target), [sequence, target]);
  // The review's step numbers are the steps' once the insert is written.
  const review = useMemo(() => {
    if (insert.status !== 'review' || !insert.report) return null;
    return foldInsertReviewText(t, {
      report: insert.report,
      numberOf: foldInsertNumberOf(entries, insert.after),
      language,
    });
  }, [t, insert, entries, language]);

  return useMemo(
    () => ({ placement, choice, insert, busy, total, review, confirm, cancel }),
    [placement, choice, insert, busy, total, review]
  );
}
