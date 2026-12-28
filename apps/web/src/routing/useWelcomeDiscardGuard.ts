import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router-dom';
import i18n from '../i18n';
import { requestConfirmation } from '../store/commandDialogStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { leavingHold, type LeavingMove } from './leavingHold';
import { rendersStartScreen } from './startupHome';

/** What a move that is held up has to settle first, in this order. */
interface HeldMove {
  /** The window that is open, and how the move leaves it. */
  readonly window: LeavingMove | null;
  /** The project, which the start screen clears. */
  readonly project: boolean;
}

async function mayLeave({ window, project }: HeldMove): Promise<boolean> {
  const hold = window && leavingHold();
  if (hold && !(await hold.release(window))) return false;
  if (!project) return true;
  return requestConfirmation({
    title: i18n.t('dialogs:closeGuard.title', 'Discard unsaved changes?'),
    message: i18n.t(
      'dialogs:closeGuard.startScreen',
      'Your current project has unsaved changes. Return to the start screen and discard them?'
    ),
    confirmLabel: i18n.t('dialogs:closeGuard.discard', 'Discard'),
    tone: 'danger',
  });
}

/**
 * The app's one route blocker.
 *
 * It guards against abandoning unsaved changes when returning to the start screen:
 * navigation to any path that renders it is held while the project is dirty and
 * prompts to discard; proceeding lets {@link WelcomeRoute} clear the dirty flag on
 * arrival. Workspace↔workspace navigation is not held for the project — those
 * documents persist in the store, so nothing is lost.
 *
 * A window that is open has its say first (`leavingHold`): on the way to any other
 * page, and on the browser's Back out of the window.
 */
export function useWelcomeDiscardGuard(): void {
  const dirty = useWorkspaceStore((state) => state.dirty);
  const held = useRef<HeldMove | null>(null);
  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => {
    const away = currentLocation.pathname !== nextLocation.pathname;
    const move = away ? 'away' : historyAction === 'POP' ? 'back' : null;
    const next: HeldMove = {
      window: move && leavingHold()?.holds(move) ? move : null,
      project: dirty && away && rendersStartScreen(nextLocation.pathname),
    };
    if (!next.window && !next.project) return false;
    held.current = next;
    return true;
  });

  useEffect(() => {
    if (blocker.state !== 'blocked' || !held.current) return;
    let cancelled = false;
    void mayLeave(held.current).then((confirmed) => {
      if (cancelled) return;
      if (confirmed) blocker.proceed();
      else blocker.reset();
    });
    return () => {
      cancelled = true;
    };
  }, [blocker]);
}
