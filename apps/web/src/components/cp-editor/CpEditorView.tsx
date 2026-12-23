import { useCallback, useEffect, useMemo, useState } from 'react';
import { useCpEditor } from '../../cp-editor/CpEditorContext';
import type { PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import { CpCanvasBar } from '../../cp-workspace/editing/CpCanvasBar';
import { CpEditingSurface } from '../../cp-workspace/editing/CpEditingSurface';
import { useCpCanvasView } from '../../cp-workspace/editing/useCpCanvasView';
import type { CpEditingSession } from '../../cp-workspace/editing/useCpEditingSession';
import type { CpPatternContextMenu } from '../../cp-workspace/editing/useCpPatternContextMenu';
import { cpCamera } from '../../cp-workspace/renderer/cpCameraRegistry';
import { CpContextToolPanel } from '../panels/CpContextToolPanel';
import styles from './CpEditorView.module.css';

export interface CpEditorViewProps extends Pick<PrivateCpEditor, 'showIn'> {
  session: CpEditingSession;
  menu: CpPatternContextMenu;
  /** Held outside, where a key or a menu opens its window too. */
  creaseAngleOpen: boolean;
  onCreaseAngleOpenChange: (open: boolean) => void;
}

/** The pattern of the editor it is in, drawn on with `session`'s tool, and what floats over it: the bar and the tool's window. */
export function CpEditorView({
  session,
  menu,
  showIn,
  creaseAngleOpen,
  onCreaseAngleOpenChange,
}: CpEditorViewProps) {
  const { tool, measure, input, cancel, cancelOnCanvas } = session;
  const [pane, setPane] = useState<HTMLElement | null>(null);
  const boundaryRef = useMemo(() => ({ current: pane }), [pane]);
  const view = useCpCanvasView();
  const selection = useCpEditor((state) => state.selection);
  useEffect(
    () => showIn({ frameModelBounds: (bounds) => cpCamera()?.frameModelBounds(bounds) }),
    [showIn]
  );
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
        creaseAngleOpen={creaseAngleOpen}
        onCreaseAngleOpenChange={onCreaseAngleOpenChange}
        boundaryRef={boundaryRef}
      />
      {tool.activeCommand && (
        <CpContextToolPanel
          container={pane}
          inside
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
