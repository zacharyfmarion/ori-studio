import { useEffect, useImperativeHandle, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { FileUp } from 'lucide-react';
import { ANALYTICS_EVENTS, track } from '../../analytics';
import type { CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import type { CpEditingSession } from '../../cp-workspace/editing/useCpEditingSession';
import { activeCpToolGlyph } from '../../cp-workspace/toolCatalog/activeCpTool';
import { CpToolGlyph } from '../../cp-workspace/toolCatalog/cpToolGlyph';
import { CpToolPickerSheet } from '../../cp-workspace/toolCatalog/CpToolPickerSheet';
import { offersInPatternEditor } from '../../cp-workspace/toolCatalog/patternEditorTools';
import { useIsPhoneLayout } from '../../platform/phoneLayout';
import { useIsCoarsePointerSurface } from '../../platform/pointerSurface';
import { CanvasHistoryPills } from '../CanvasHistoryPills';
import { CanvasPillLane } from '../CanvasPillLane';
import { ErrorBoundary } from '../errors/ErrorBoundary';
import { CpViewControlsPanel } from '../panels/CpViewControlsPanel';
import { Button } from '../ui/Button';
import { useFloatingLayer } from '../ui/modalLayer';
import { ToolsTriggerButton } from '../ui/tools/ToolsTriggerButton';
import { useToolPickerSheet } from '../ui/tools/useToolPickerSheet';
import { ViewSheet } from '../ui/ViewSheet';
import { ViewTriggerButton } from '../ui/ViewTriggerButton';
import type { CpEditorFiles } from './useCpEditorFiles';
import { usePrivateCpEditor } from './usePrivateCpEditor';
import styles from './CpEditorPills.module.css';

export interface CpEditorPillsHandle {
  /** Close the sheet that is open, as Escape does. False when there is none. */
  closeSheet(): boolean;
}

/**
 * The pills over the window's pattern, on touch, and the sheets they open:
 * Edit's, for the pattern of this opening.
 */
export function CpEditorPills({
  ref,
  opening,
  files,
  session,
  editable,
  onFocusLost,
}: {
  ref: Ref<CpEditorPillsHandle>;
  opening: CpEditorOpening;
  files: CpEditorFiles;
  session: CpEditingSession;
  /** There is a pattern to work on. Until then only Undo and Redo are there, and do nothing. */
  editable: boolean;
  /** A pill or a sheet went with the focus on it. */
  onFocusLost: () => void;
}) {
  const { t } = useTranslation();
  const { editor, request } = opening;
  const undoable = usePrivateCpEditor(editor, ({ past }) => past.length > 0);
  const redoable = usePrivateCpEditor(editor, ({ future }) => future.length > 0);
  const touch = useIsCoarsePointerSurface();
  const phone = useIsPhoneLayout();
  const layer = useFloatingLayer();
  const view = useToolPickerSheet({
    available: touch && editable,
    onOpened: () =>
      track(ANALYTICS_EVENTS.viewDrawerOpened, {
        workspace: request.surface,
        pane: 'cp-view-controls',
        surface: 'pattern-editor',
      }),
  });

  const tools = useToolPickerSheet({
    available: phone && editable,
    onOpened: () => track(ANALYTICS_EVENTS.cpToolPickerOpened, { surface: 'pattern-editor' }),
  });
  const { toolState, lineColor } = session.tool;
  const inHand = activeCpToolGlyph(toolState.activeActionId, toolState.activeOperationId);

  useImperativeHandle(ref, () => ({
    closeSheet: () => {
      const open = [tools, view].find((sheet) => sheet.open);
      open?.close();
      return open !== undefined;
    },
  }));

  // On the way out of each of these, once what went with it is off the page.
  useEffect(
    () => () => {
      if (document.activeElement === document.body) onFocusLost();
    },
    [touch, phone, editable, tools.open, view.open, onFocusLost]
  );

  return (
    <>
      <CanvasPillLane>
        <CanvasHistoryPills
          undo={{
            label: t('common:capability.undo', 'Undo'),
            enabled: editable && undoable,
            run: () => void editor.undo(),
          }}
          redo={{
            label: t('common:capability.redo', 'Redo'),
            enabled: editable && redoable,
            run: () => void editor.redo(),
          }}
        />
        {editable && phone && (
          <ToolsTriggerButton
            label={t('tools:cpToolPicker.trigger', 'Tools')}
            glyph={
              inHand && (
                <CpToolGlyph
                  action={inHand.action}
                  glyphOperationId={inHand.glyphOperationId}
                  size={16}
                  compact
                />
              )
            }
            open={tools.open}
            pickerId={tools.pickerId}
            onOpen={tools.openPicker}
            triggerRef={tools.triggerRef}
          />
        )}
        {editable && (
          <ViewTriggerButton
            label={t('common:viewDrawer.open', 'View')}
            open={view.open}
            sheetId={view.pickerId}
            onOpen={view.openPicker}
            triggerRef={view.triggerRef}
          />
        )}
      </CanvasPillLane>
      {tools.open &&
        layer &&
        createPortal(
          <CpToolPickerSheet
            pickerId={tools.pickerId}
            close={tools.close}
            offers={offersInPatternEditor}
            activeActionId={toolState.activeActionId}
            activeOperationId={toolState.activeOperationId}
            activeLineColor={lineColor}
            onSelectAction={session.pickTool}
          />,
          layer
        )}
      {view.open &&
        layer &&
        createPortal(
          <ViewSheet
            sheetId={view.pickerId}
            title={t('common:viewDrawer.title', 'View options')}
            closeLabel={t('common:viewDrawer.close', 'Close view options')}
            close={view.close}
          >
            <ErrorBoundary surface="drawer:pattern-editor-view" variant="pane">
              <CpViewControlsPanel
                foldabilityRows={false}
                firstRow={
                  <div className={styles.import}>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-disabled={files.ready ? undefined : true}
                      onClick={() => {
                        if (!files.ready) return;
                        // First: a browser opens its picker only inside the press.
                        files.browse();
                        view.close();
                      }}
                    >
                      <FileUp size={14} aria-hidden="true" />
                      {t('panels:fold.actions.importCp', 'Import CP…')}
                    </Button>
                  </div>
                }
              />
            </ErrorBoundary>
          </ViewSheet>,
          layer
        )}
    </>
  );
}
