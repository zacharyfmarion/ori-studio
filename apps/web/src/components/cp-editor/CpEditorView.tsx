import { useEffect, useRef, useState } from 'react';
import { CpCanvasBar } from '../../cp-workspace/editing/CpCanvasBar';
import { CpEditingSurface } from '../../cp-workspace/editing/CpEditingSurface';
import { useCpCanvasView } from '../../cp-workspace/editing/useCpCanvasView';
import type { CpEditingSession } from '../../cp-workspace/editing/useCpEditingSession';
import type { CpPatternContextMenu } from '../../cp-workspace/editing/useCpPatternContextMenu';
import { cpCamera } from '../../cp-workspace/renderer/cpCameraRegistry';
import type { PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import styles from './CpEditorView.module.css';

export interface CpEditorViewProps extends Pick<PrivateCpEditor, 'showIn'> {
  session: CpEditingSession;
  menu: CpPatternContextMenu;
}

/** The pattern of the editor it is in, drawn on with `session`'s tool, and the bar over it. */
export function CpEditorView({ session, menu, showIn }: CpEditorViewProps) {
  const pane = useRef<HTMLDivElement>(null);
  const view = useCpCanvasView();
  const [creaseAngleOpen, setCreaseAngleOpen] = useState(false);
  useEffect(
    () => showIn({ frameModelBounds: (bounds) => cpCamera()?.frameModelBounds(bounds) }),
    [showIn]
  );

  return (
    <div ref={pane} className={styles.view}>
      <CpEditingSurface session={session} view={view} menu={menu} extras={null} />
      <CpCanvasBar
        session={session}
        view={view}
        creaseAngleOpen={creaseAngleOpen}
        onCreaseAngleOpenChange={setCreaseAngleOpen}
        boundaryRef={pane}
      />
    </div>
  );
}
