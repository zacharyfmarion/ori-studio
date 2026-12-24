/** What the editor's window answers Edit's keys and the menus' commands with (`registerModalShortcuts`). */
import { useMemo, type RefObject } from 'react';
import type { MenuActionId } from '../../commands/menuActions';
import { runCpMenuCommand } from '../../cp-editor/cpEditorVerbs';
import type { PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import i18n from '../../i18n';
import type { ModalShortcuts } from '../../keyboard/dialogShortcuts';
import {
  getWorkspaceCapabilities,
  type WorkspaceCapabilities,
  type WorkspaceCapabilityId,
} from '../../lib/workspaceCapabilities';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { isPatternRow, workspaceCapabilityInput } from '../../store/workspaceStore/capabilities';
import type { CpEditorDeskHandle } from './CpEditorDesk';
import { patternIsEditable } from './usePrivateCpEditor';

/** Commands of those menus that the window has not: they ask Edit's images, another workspace, or a tree. */
const NOT_IN_WINDOW = [
  'edit.cut',
  'cp.exactSolve',
  'cp.analyzeReferences',
  'edit.selectByIndex',
] as const satisfies readonly WorkspaceCapabilityId[];

/** The rows of the Edit and Crease Pattern menus, for the pattern `editor` has open. */
function patternRows(editor: PrivateCpEditor): WorkspaceCapabilities {
  const state = editor.getState();
  const { lines, points, circles } = state.selection;
  const rows = getWorkspaceCapabilities(
    {
      ...workspaceCapabilityInput(useWorkspaceStore.getState()),
      activeEditingContext: 'crease-pattern',
      status: 'ready',
      hasEditableCreasePattern: patternIsEditable(state),
      oristudioCpSelectedLineCount: lines.length,
      oristudioCpSelectedPointCount: points.length,
      oristudioCpSelectedCircleCount: circles.length,
      historyPastCount: state.past.length,
      historyFutureCount: state.future.length,
      // A tool of the workspace behind, which holds that workspace's Undo and not this one.
      toolHistory: undefined,
    },
    i18n.t.bind(i18n)
  );
  for (const id of NOT_IN_WINDOW) rows[id] = { ...rows[id], visible: false, enabled: false };
  return rows;
}

/** One object for the opening. It reads the editor and `desk`, what the window draws with, as they are when it is asked. */
export function useCpEditorShortcuts(
  editor: PrivateCpEditor,
  desk: RefObject<CpEditorDeskHandle | null>
): ModalShortcuts {
  return useMemo(() => cpEditorShortcuts(editor, desk), [editor, desk]);
}

function cpEditorShortcuts(
  editor: PrivateCpEditor,
  desk: RefObject<CpEditorDeskHandle | null>
): ModalShortcuts {
  const capabilities = () => patternRows(editor);
  return {
    capabilities,
    cpAction: (id) => desk.current?.cpAction(id),
    viewport: (id) => desk.current?.viewport(id) ?? false,
    command: (id: MenuActionId) => {
      const screen = desk.current;
      if (!screen) return null;
      // A key comes here whatever its row says, and would run what the menu greys out.
      if (isPatternRow(id) && !capabilities()[id as WorkspaceCapabilityId]?.enabled) {
        return Promise.resolve(false);
      }
      return runCpMenuCommand(id, editor, screen);
    },
    subscribe: (onChange) => {
      /** What the rows are made of: the state changes far more often than they do. */
      const made = () => {
        const { selection, past, future, ...state } = editor.getState();
        return JSON.stringify([
          patternIsEditable(state),
          selection.lines.length > 0,
          selection.points.length > 0,
          selection.circles.length > 0,
          past.length > 0,
          future.length > 0,
          useWorkspaceStore.getState().clipboard?.kind,
        ]);
      };
      let last = made();
      const look = () => {
        const next = made();
        if (next === last) return;
        last = next;
        onChange();
      };
      const leaveEditor = editor.subscribe(look);
      const leaveClipboard = useWorkspaceStore.subscribe(look);
      return () => {
        leaveEditor();
        leaveClipboard();
      };
    },
  };
}
