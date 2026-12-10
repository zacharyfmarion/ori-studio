/**
 * Taking a tool in hand through the gate the rail shows
 * (`implementation-plans/fold-3d-folds.md`, D6, "Unavailable on a 3D state"):
 * on a 3D state, a tool that needs flat paper is greyed out on the rail, and
 * a key to it does nothing and says why, in the rail's words. The tool in
 * hand stays as it was.
 *
 * Keys reach the tools without the rail (`useFoldCanvasShortcuts`), so the
 * gate is here, where the rail's and the canvas's `selectTool` both go
 * through it, rather than in the rail alone.
 *
 * A tool already in hand when a 3D state lands on screen (a strip card, an
 * undo, a file opened) is put down ({@link foldPlacedToolDrop},
 * `useFoldPlacedToolDrop`), so no tool that needs flat paper is ever in hand
 * on one.
 *
 * The same gate keeps the tools held for one step that can never go in part
 * way (`foldToolOnlyAtTip`) out of hand at a step that is not the active
 * path's tip (`implementation-plans/fold-insert-step.md`, D7), as the rail
 * greys them out there — and Repeat, where no precrease comes at or before
 * that step to repeat (`selectFoldRepeatOffered`).
 */
import type { TFunction } from 'i18next';
import { toast } from 'sonner';
import i18n from '../../i18n';
import { foldSession } from '../../store/workspaceStore/foldSession';
import {
  foldToolOnlyAtTip,
  selectFoldRepeatOffered,
  type FoldBlockedReason,
} from '../insert/foldInsertPlacement';
import {
  foldBlockedNotice,
  foldNotAtTipHint,
  foldToolNotAtTipHint,
} from '../insert/foldInsertWords';
import { selectFoldCursorAtTip } from '../session/foldSessionState';
import {
  foldToolLabel,
  foldToolPlacedBlock,
  isOneStepTool,
  worksOnPlacedState,
  type FoldToolId,
} from '../tools/foldToolCatalog';
import { locatesFoldThatStands, type FoldToolState, type FoldTools } from '../tools/foldToolState';
import { foldCursorPlaced } from './placed/foldNodePlaced';

export interface FoldToolGateOptions {
  /** Whether the step on screen is 3D; by default, as the session holds it now. */
  placed?: boolean;
  /** Whether the step on screen is the active path's tip; by default, as the session holds it now. */
  atTip?: boolean;
  /**
   * Whether Repeat has a precrease to repeat into the path at a step that is
   * not the tip (`selectFoldRepeatOffered`); by default, as the session
   * holds it now.
   */
  repeatOffered?: boolean;
  t?: TFunction;
  /** Say why a tool was not taken in hand; a toast by default, as a refused Fold menu verb says it. */
  refused?: (why: string) => void;
}

/**
 * Take `tool` in hand, or say why the step on screen cannot take it (D6), or
 * why the fold located cannot: Precrease along the crease of a fold that
 * stands, which is made already (`locatesFoldThatStands`, read from
 * `tools.store` when it is handed); or why a step that can never go in part
 * way cannot be added here, at a step that is not the tip (D7) — nor a
 * Repeat with no precrease to repeat — but the tool in hand to rebuild a
 * saved step in place. Whether it was taken.
 */
export function selectFoldTool(
  tools: Pick<FoldTools, 'selectTool'> & { store?: FoldTools['store'] },
  tool: FoldToolId,
  {
    placed = foldCursorPlaced(foldSession().store.getState()),
    atTip,
    repeatOffered,
    t = i18n.t.bind(i18n),
    refused = (why) => void toast.info(why),
  }: FoldToolGateOptions = {}
): boolean {
  const state = tools.store?.getState();
  const made = tool === 'precrease' && state !== undefined && locatesFoldThatStands(state);
  // Read only for a tool that may need the tip, from the session as it is now unless handed.
  const awayFromTip = (): string | null => {
    if (!(foldToolOnlyAtTip(tool) || tool === 'repeat') || state?.rebuild?.tool === tool)
      return null;
    const now = () => foldSession().store.getState();
    if (atTip ?? selectFoldCursorAtTip(now())) return null;
    // Repeat alone asks whether there is a precrease to repeat.
    const offered = tool === 'repeat' && (repeatOffered ?? selectFoldRepeatOffered(now()));
    return foldToolNotAtTipHint(t, tool, offered);
  };
  const why =
    foldToolPlacedBlock(t, tool, placed) ??
    (made ? t('tools:fold.window.creaseMade', 'The crease is made already') : null) ??
    awayFromTip();
  if (why !== null) {
    refused(why);
    return false;
  }
  tools.selectTool(tool);
  return true;
}

/**
 * Say why a step done at once — a turn from its key — cannot be added from
 * the step on screen (`FoldBlockedReason`, D7), as a key to a tool greyed
 * out says why: a toast by default. Said too for a commit the session turned
 * down as `not-at-tip` once it had folded, a redo having put a step back
 * after the step on screen meanwhile.
 */
export function refuseFoldStep(
  reason: FoldBlockedReason,
  { t = i18n.t.bind(i18n), refused = (why) => void toast.info(why) }: FoldToolGateOptions = {}
): void {
  refused(
    reason === 'not_insertable' ? foldNotAtTipHint(t) : foldBlockedNotice(t, reason, false).text
  );
}

/**
 * The tool to put in hand in place of the one there, once a 3D state has
 * landed on screen (`placed`), or null to keep it (D6): a tool that needs
 * flat paper goes down. A tool held for one step that needs it (Adjust order,
 * Collapse) gives back the tool it was taken up from, as Escape would, when
 * that one works on a 3D state; any other tool gives way to Valley. Rotate
 * and the sequence tools, Unfold to step and Repeat, work on a 3D state and
 * stay in hand (`implementation-plans/fold-3d-repeat.md`, R1).
 */
export function foldPlacedToolDrop(
  state: Pick<FoldToolState, 'tool' | 'resume'>,
  placed: boolean
): FoldToolId | null {
  if (!placed || worksOnPlacedState(state.tool)) return null;
  const { resume } = state;
  return isOneStepTool(state.tool) && !isOneStepTool(resume) && worksOnPlacedState(resume)
    ? resume
    : 'valley';
}

/** What a toast says when a tool is put down for a 3D state: which tool, and why. */
export function foldPlacedToolDropped(t: TFunction, tool: FoldToolId): string {
  return t('tools:fold.placed.putDown', '{{tool}} needs flat paper, so it was put down.', {
    tool: foldToolLabel(t, tool),
  });
}
