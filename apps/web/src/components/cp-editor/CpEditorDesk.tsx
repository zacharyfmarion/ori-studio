import { useCallback, useRef, type ReactNode } from 'react';
import type { CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import { useCpEditingSession } from '../../cp-workspace/editing/useCpEditingSession';
import { useCpPatternContextMenu } from '../../cp-workspace/editing/useCpPatternContextMenu';
import type { Point } from '../../lib/geometry';
import { patternEditorToolMemory } from '../../store/workspaceStore/cpToolMemory';
import { pasteIntoPattern } from './cpEditorClipboard';
import { CpEditorStage } from './CpEditorStage';
import { CpEditorView } from './CpEditorView';
import type { CpEditorFiles } from './useCpEditorFiles';

/** Nothing here is pinned, and nothing but the pattern lies on the canvas. */
const NO_PINS: readonly Point[] = [];
const nothing = () => {};

/**
 * What the window draws with: Edit's tools, on the pattern of the editor it is
 * in. Apart from the window, which a pointer moved over the canvas would
 * otherwise render again. `children` float over the pattern.
 */
export function CpEditorDesk({
  opening,
  files,
  children,
}: {
  opening: CpEditorOpening;
  files: CpEditorFiles;
  children?: ReactNode;
}) {
  const { editor } = opening;
  const stage = useRef<HTMLDivElement>(null);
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

  return (
    <CpEditorStage
      ref={stage}
      opening={opening}
      files={files}
      pattern={<CpEditorView session={session} menu={menu} showIn={editor.showIn} />}
    >
      {children}
    </CpEditorStage>
  );
}
