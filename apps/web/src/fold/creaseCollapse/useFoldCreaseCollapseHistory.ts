import { useEffect } from 'react';
import { registerToolHistory, toolHistoryChanged } from '../../workspaces/toolHistory';
import type { FoldTools } from '../tools/foldToolState';
import { collapseHistoryAnswer } from './creaseCollapseHistory';

/**
 * Collapse's own Undo and Redo, ahead of the Fold sequence's
 * (`implementation-plans/fold-collapse-new-creases.md`, "Undo and Esc"):
 * while Collapse holds anything, Undo and Redo step through its clicks and
 * lines and never reach the document, whose step back would change the step
 * the work was done on and drop it. Registered for the Fold workspace while
 * the canvas is up (`workspaces/toolHistory.ts`), and the answers said again
 * whenever they change, so the menus and the touch pills offer Undo and Redo
 * as Collapse can take them.
 */
export function useFoldCreaseCollapseHistory(tools: FoldTools): void {
  useEffect(() => {
    const answers = () => {
      const state = tools.store.getState();
      return `${collapseHistoryAnswer(state, 'undo')}|${collapseHistoryAnswer(state, 'redo')}`;
    };
    const unregister = registerToolHistory('fold', {
      answer: (verb) => collapseHistoryAnswer(tools.store.getState(), verb),
      run: (verb) => {
        if (verb === 'undo') tools.undoCollapse();
        else tools.redoCollapse();
      },
      // The document steps back past Collapse's first edit: what Collapse
      // could redo is older than that step, so Redo is the document's again.
      passed: (verb) => {
        if (verb === 'undo') tools.forgetCollapseRedo();
      },
    });
    let said = answers();
    const unsubscribe = tools.store.subscribe(() => {
      const now = answers();
      if (now === said) return;
      said = now;
      toolHistoryChanged();
    });
    return () => {
      unsubscribe();
      unregister();
    };
  }, [tools]);
}
