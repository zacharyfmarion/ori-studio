import { activeFoldLineMode, locatesFoldThatStands } from '../tools/foldToolState';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { foldRailGroups, type FoldRailGroup } from '../tools/foldRailGroups';
import type { FoldReadOnlyReason } from '../tools/foldToolCatalog';
import { foldTools, useFoldTools } from '../tools/foldToolState';
import { selectFoldRepeatOffered } from '../insert/foldInsertPlacement';
import { selectFoldCursorAtTip } from '../session/foldSessionState';
import { useFoldCursor, useFoldSessionState } from '../session/useFoldSession';
import { withFoldCanvasVerbs } from './foldCanvasCommands';
import { selectFoldTool } from './foldToolGate';
import { foldCursorPlaced } from './placed/foldNodePlaced';

/**
 * Why nothing can change from the step on screen, or null while something
 * can: a newer build's sequence (D7), or a step locked behind one (D6).
 */
export function useFoldReadOnly(): FoldReadOnlyReason | null {
  const readOnly = useFoldSessionState((snapshot) => snapshot.readOnly);
  const cursor = useFoldCursor();
  if (readOnly) return 'newer';
  return cursor.status === 'locked' ? 'locked' : null;
}

/**
 * The rail's groups (`foldRailGroups`) for every surface that shows the Fold
 * tools — the rail down the panel's side, and the phone's tool sheet on the
 * canvas's bar — bound to the tools and, for a turn, to the canvas's session
 * verbs: a turn is made once the canvas is up (`withFoldCanvasVerbs`).
 */
export function useFoldRailGroups(): readonly FoldRailGroup[] {
  const { t } = useTranslation();
  const tool = useFoldTools((state) => state.tool);
  const lineMode = useFoldTools(activeFoldLineMode);
  const swivelInput = useFoldTools((state) => state.swivelInput);
  const squashHinge = useFoldTools((state) => state.squashHinge);
  const lineTaken = useFoldTools((state) => state.takenLine !== undefined);
  const readOnly = useFoldReadOnly();
  const atSheet = useFoldSessionState((snapshot) => snapshot.cursor === null);
  // Anywhere but the path's tip, the verbs whose step can never go in part way are greyed out (D7),
  // and Repeat where it has no precrease to repeat.
  const atTip = useFoldSessionState(selectFoldCursorAtTip);
  const repeatOffered = useFoldSessionState(selectFoldRepeatOffered);
  const rebuilding = useFoldTools((state) => state.rebuild?.tool ?? null);
  // A 3D step greys out the tools that need flat paper; a step flat again brings them back (D6).
  const placed = useFoldSessionState(foldCursorPlaced);
  // A fold that stands, located: Precrease is greyed out, its crease made already.
  const standing = useFoldTools(locatesFoldThatStands);
  return useMemo(() => {
    const tools = foldTools();
    return foldRailGroups(
      t,
      {
        tool,
        lineMode,
        construction: { swivelInput, squashHinge, lineTaken },
        readOnly,
        atSheet,
        placed,
        standing,
        atTip,
        repeatOffered,
        rebuilding,
      },
      {
        selectTool: (id) => {
          selectFoldTool(tools, id, { placed, atTip, repeatOffered, t });
        },
        selectLineMode: (id) => tools.selectLineMode(id),
        // A turn is a step: it goes through the canvas's session verbs, which
        // are there only while a canvas is.
        turn: (turn) => withFoldCanvasVerbs((verbs) => verbs.turn(turn)),
      }
    );
  }, [
    t,
    tool,
    lineMode,
    swivelInput,
    squashHinge,
    lineTaken,
    readOnly,
    atSheet,
    placed,
    standing,
    atTip,
    repeatOffered,
    rebuilding,
  ]);
}
