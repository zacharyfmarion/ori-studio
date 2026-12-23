import { requestConfirmation } from '../store/commandDialogStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { flushPendingEdits } from './pendingEdits';

const drafts = new Set<() => boolean>();

/**
 * Tell the question of a draft that is not in the project until it is landed,
 * such as an open editor's. `isChanged` is asked while the page closes, so it
 * has to answer at once. Returns the unregister.
 */
export function registerUnsavedDraft(isChanged: () => boolean): () => void {
  drafts.add(isChanged);
  return () => void drafts.delete(isChanged);
}

/**
 * Whether the active project, or a draft that is open over it, has changes that
 * would be lost.
 *
 * One predicate for one question. Three places need to know this — the window
 * close guard, the browser `beforeunload`, and the update chip — and if they
 * disagree, exactly one of them silently discards someone's work.
 *
 * Pending drafts are committed first, so text typed into a field that has not
 * committed yet counts as unsaved work too.
 */
export function hasUnsavedWork(): boolean {
  flushPendingEdits();
  return useWorkspaceStore.getState().dirty || [...drafts].some((isChanged) => isChanged());
}

export type DiscardConfirmationCopy = {
  title: string;
  message: string;
  confirmLabel: string;
};

/**
 * Ask before throwing away unsaved changes. Resolves true when it is safe to
 * proceed — including when there was nothing to lose, so callers need no
 * separate dirtiness branch.
 *
 * The copy is passed in rather than owned here because the two callers are
 * asking different questions ("close the app?" vs "restart into the update?"),
 * and translation happens at the call site where `t` is in scope.
 */
export async function confirmDiscardUnsavedWork(copy: DiscardConfirmationCopy): Promise<boolean> {
  if (!hasUnsavedWork()) return true;
  return requestConfirmation({
    title: copy.title,
    message: copy.message,
    confirmLabel: copy.confirmLabel,
    tone: 'danger',
  });
}
