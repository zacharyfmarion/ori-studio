import { useCallback, useEffect, useMemo, useState } from 'react';
import { useCpEditor } from '../../cp-editor/CpEditorContext';
import type { PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import { CpCanvasBar } from '../../cp-workspace/editing/CpCanvasBar';
import { CpEditingSurface } from '../../cp-workspace/editing/CpEditingSurface';
import { useCpCanvasView } from '../../cp-workspace/editing/useCpCanvasView';
import type { CpEditingSession } from '../../cp-workspace/editing/useCpEditingSession';
import type { CpPatternContextMenu } from '../../cp-workspace/editing/useCpPatternContextMenu';
import { cpCamera } from '../../cp-workspace/renderer/cpCameraRegistry';
import { offersInPatternEditor } from '../../cp-workspace/toolCatalog/patternEditorTools';
import { useCpFavoriteToolbarGroup } from '../../cp-workspace/toolCatalog/useCpFavoriteToolbarGroup';
import { useIsPhoneLayout } from '../../platform/phoneLayout';
import { useIsCoarsePointerSurface } from '../../platform/pointerSurface';
import { CpContextToolPanel } from '../panels/CpContextToolPanel';
import { cpEditorInset } from './cpEditorInset';
import styles from './CpEditorView.module.css';

export interface CpEditorViewProps extends Pick<PrivateCpEditor, 'showIn'> {
  session: CpEditingSession;
  menu: CpPatternContextMenu;
  /** False once its engine has stopped: the windows over it are in a layer of their own, above what says so. */
  editable: boolean;
  /** Held outside, where a key or a menu opens its window too. */
  creaseAngleOpen: boolean;
  onCreaseAngleOpenChange: (open: boolean) => void;
}

/** The pattern of the editor it is in, drawn on with `session`'s tool, and what floats over it: the bar and the tool's window. */
export function CpEditorView({
  session,
  menu,
  showIn,
  editable,
  creaseAngleOpen,
  onCreaseAngleOpenChange,
}: CpEditorViewProps) {
  const { tool, measure, input, cancel, cancelOnCanvas } = session;
  const [pane, setPane] = useState<HTMLElement | null>(null);
  const boundaryRef = useMemo(() => ({ current: pane }), [pane]);
  const view = useCpCanvasView();
  const selection = useCpEditor((state) => state.selection);
  const touch = useIsCoarsePointerSurface();
  useEffect(
    () =>
      showIn({
        // The open list can be over most of a small screen: a finding goes where it can be seen.
        frameModelBounds: (bounds) =>
          cpCamera()?.frameModelBounds(bounds, touch && pane ? cpEditorInset(pane) : undefined),
      }),
    [showIn, touch, pane]
  );
  const phone = useIsPhoneLayout();
  // There is no rail on a phone: its bar has the starred tools, as Edit's does.
  const favorites = useCpFavoriteToolbarGroup({
    enabled: phone,
    offers: offersInPatternEditor,
    activeActionId: tool.toolState.activeActionId,
    activeOperationId: tool.toolState.activeOperationId,
    onSelectAction: session.pickTool,
  });
  const cancelInput = useCallback(() => {
    cancel();
    cancelOnCanvas();
  }, [cancel, cancelOnCanvas]);

  return (
    <div ref={setPane} className={styles.view}>
      <CpEditingSurface session={session} view={view} menu={menu} extras={null} />
      <CpCanvasBar
        session={session}
        view={view}
        groups={favorites ? [favorites] : undefined}
        phoneViewControls="collapsed"
        creaseAngleOpen={editable && creaseAngleOpen}
        onCreaseAngleOpenChange={onCreaseAngleOpenChange}
        boundaryRef={boundaryRef}
      />
      {editable && tool.activeCommand && (
        <CpContextToolPanel
          container={pane}
          inside
          // At its full height it covers the pills of a phone on its side.
          height={phone ? 'capped' : 'default'}
          action={tool.activeAction}
          command={tool.activeCommand}
          options={tool.options}
          setOptions={tool.setOptions}
          activeLineColor={tool.lineColor}
          selection={selection}
          {...measure.window}
          {...input.window}
          onCancelInput={tool.inputPending ? cancelInput : undefined}
        />
      )}
    </div>
  );
}
