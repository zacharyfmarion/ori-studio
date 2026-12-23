import {
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import type { CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import type { CpCommandScreen } from '../../cp-editor/cpEditorVerbs';
import {
  handleCpShortcutAction,
  handleCpViewportShortcut,
} from '../../cp-workspace/editing/cpEditingShortcuts';
import { useCpEditingSession } from '../../cp-workspace/editing/useCpEditingSession';
import { useCpPatternContextMenu } from '../../cp-workspace/editing/useCpPatternContextMenu';
import { cpSurfaceGestures } from '../../cp-workspace/gestures/cpSurfaceGestures';
import { cpCamera } from '../../cp-workspace/renderer/cpCameraRegistry';
import { offersInPatternEditor } from '../../cp-workspace/toolCatalog/patternEditorTools';
import type { ModalShortcuts } from '../../keyboard/dialogShortcuts';
import type { Point } from '../../lib/geometry';
import {
  cpActionByOperation,
  type OristudioCpActionDefinition,
} from '../../lib/oristudioCpActions';
import { patternEditorToolMemory } from '../../store/workspaceStore/cpToolMemory';
import { CpToolRail } from '../panels/CpToolRail';
import { ToolRailLayout } from '../ui/ToolRailLayout';
import { copyFromPattern, pasteIntoPattern } from './cpEditorClipboard';
import { CpEditorPills, type CpEditorPillsHandle } from './CpEditorPills';
import { CpEditorStage } from './CpEditorStage';
import { CpEditorView } from './CpEditorView';
import type { CpEditorFiles } from './useCpEditorFiles';
import { usePatternEditable } from './usePrivateCpEditor';
import styles from './CpEditorDesk.module.css';

/** What the window's keys and menus ask of what it draws with. */
export interface CpEditorDeskHandle
  extends CpCommandScreen, Pick<ModalShortcuts, 'cpAction' | 'viewport'> {
  /** Escape: take back one thing. False when there is nothing to take back, and no press under way on the canvas. */
  takeBack(): boolean;
  /** Close the sheet that is open over it, on touch. False when there is none. */
  closeSheet(): boolean;
}

/** Nothing here is pinned, and nothing but the pattern lies on the canvas. */
const NO_PINS: readonly Point[] = [];
const nothing = () => {};

/**
 * What the window draws with: Edit's tools, on the pattern of the editor it is
 * in. Apart from the window, which a pointer moved over the canvas would
 * otherwise render again. `children` float over the pattern.
 */
export function CpEditorDesk({
  ref,
  opening,
  files,
  children,
}: {
  ref: Ref<CpEditorDeskHandle>;
  opening: CpEditorOpening;
  files: CpEditorFiles;
  children?: ReactNode;
}) {
  const { editor } = opening;
  const stage = useRef<HTMLDivElement>(null);
  const pills = useRef<CpEditorPillsHandle>(null);
  const focusStage = useCallback(() => stage.current?.focus({ preventScroll: true }), []);
  const session = useCpEditingSession({
    memory: patternEditorToolMemory,
    patternTool: null,
    pinnedVertices: NO_PINS,
    swapsLineColor: true,
    releaseCanvasObjects: nothing,
    commitWebSide: nothing,
  });
  const menu = useCpPatternContextMenu({
    surface: 'pattern-editor',
    pasteAt: useCallback((at: Point) => void pasteIntoPattern(editor, at), [editor]),
    returnFocusTo: useCallback(() => stage.current, []),
  });
  const [creaseAngleOpen, setCreaseAngleOpen] = useState(false);
  // The rail is there from the start, and does nothing until there is a pattern to draw on.
  const editable = usePatternEditable(editor);

  useImperativeHandle(ref, () => {
    const pickTool = (action: OristudioCpActionDefinition | undefined): boolean => {
      if (!editable || !action || !offersInPatternEditor(action.id)) return false;
      session.pickTool(action, true);
      return true;
    };
    const takeBack = () => {
      const tookBack = session.cancel();
      return session.cancelOnCanvas() || tookBack || cpSurfaceGestures.contactCount() > 0;
    };
    return {
      takeBack,
      closeSheet: () => pills.current?.closeSheet() ?? false,
      cpAction: (id) => handleCpShortcutAction(id, { pickTool, folding: null }),
      viewport: (id) =>
        handleCpViewportShortcut(id, {
          camera: cpCamera(),
          togglePanTool: () => editable && session.togglePanTool(),
          cancel: takeBack,
          deleteFirst: session.measure.dropLast,
          proposal: session.input.proposal,
          simulateSelection: null,
          openContextMenu: () => editable && menu.openFromKeyboard(stage.current),
        }),
      pickTool: (operation) => pickTool(cpActionByOperation(operation)),
      openSurface: (surface) => {
        if (!editable || surface !== 'crease-angle') return false;
        setCreaseAngleOpen(true);
        return true;
      },
      copy: () => copyFromPattern(editor),
      paste: () => pasteIntoPattern(editor),
    };
  });

  return (
    <ToolRailLayout
      rail={
        <CpToolRail
          offers={offersInPatternEditor}
          editable={editable}
          activeActionId={session.tool.toolState.activeActionId}
          activeOperationId={session.tool.toolState.activeOperationId}
          activeLineColor={session.tool.lineColor}
          onSelectAction={session.pickTool}
        />
      }
    >
      <div className={styles.desk}>
        <CpEditorPills
          ref={pills}
          opening={opening}
          files={files}
          session={session}
          editable={editable}
          onFocusLost={focusStage}
        />
        <CpEditorStage
          ref={stage}
          opening={opening}
          files={files}
          pattern={
            <CpEditorView
              session={session}
              menu={menu}
              showIn={editor.showIn}
              editable={editable}
              creaseAngleOpen={creaseAngleOpen}
              onCreaseAngleOpenChange={setCreaseAngleOpen}
            />
          }
        >
          {children}
        </CpEditorStage>
      </div>
    </ToolRailLayout>
  );
}
