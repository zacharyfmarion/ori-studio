import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useStore } from 'zustand';
import { useFoldSessionState } from '../session/useFoldSession';
import type { FoldTools } from '../tools/foldToolState';
import { foldPlacedToolDrop, foldPlacedToolDropped } from './foldToolGate';
import { foldCursorLandedPlaced } from './placed/foldNodePlaced';

/**
 * Puts down a tool that needs flat paper once a 3D state has landed on screen
 * (`implementation-plans/fold-3d-folds.md`, D6, "Unavailable on a 3D state"),
 * and says which tool and why: the rail greys it out there, and its window's
 * clicks could never fold. However the step on screen turned 3D (a strip
 * card, an undo, a file opened) and however the tool came to hand, none that
 * needs flat paper stays in hand on a 3D state. A step flat again takes every
 * tool back from the rail.
 *
 * Its own step is the exception to the toast: a Collapse short of flat lands
 * 3D while `committing` (the canvas verbs' commit, `useFoldCanvasVerbs`),
 * before that commit puts it down as it puts a flat one down. It goes down
 * all the same, with no word: nothing happened the folder did not ask for.
 * (The tools that need flat paper, Collapse and Adjust order, are both held
 * for one step, so a commit of the canvas's puts down any of them it made.)
 */
export function useFoldPlacedToolDrop(tools: FoldTools, committing: () => boolean): void {
  const { t } = useTranslation();
  const placed = useFoldSessionState(foldCursorLandedPlaced);
  const tool = useStore(tools.store, (state) => state.tool);
  useEffect(() => {
    const next = foldPlacedToolDrop(tools.store.getState(), placed);
    if (next === null) return;
    tools.selectTool(next);
    if (!committing()) toast.info(foldPlacedToolDropped(t, tool));
  }, [tools, placed, tool, t, committing]);
}
