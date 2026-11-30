/**
 * Taking a tool in hand through the gate the rail shows
 * (`implementation-plans/fold-3d-folds.md`, D6, "Unavailable on a 3D state"):
 * on a 3D state, a tool that needs flat paper is greyed out on the rail, and
 * a key to it does nothing and says why, in the rail's words. The tool in
 * hand stays as it was.
 *
 * Keys reach the tools without the rail (`useFoldCanvasShortcuts`), so the
 * gate is here, where the rail's and the canvas's `selectTool` both go
 * through it, rather than in the rail alone.
 */
import type { TFunction } from 'i18next';
import { toast } from 'sonner';
import i18n from '../../i18n';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { foldToolPlacedBlock, type FoldToolId } from '../tools/foldToolCatalog';
import type { FoldTools } from '../tools/foldToolState';
import { foldCursorPlaced } from './placed/foldNodePlaced';

export interface FoldToolGateOptions {
  /** Whether the step on screen is 3D; by default, as the session holds it now. */
  placed?: boolean;
  t?: TFunction;
  /** Say why a tool was not taken in hand; a toast by default, as a refused Fold menu verb says it. */
  refused?: (why: string) => void;
}

/** Take `tool` in hand, or say why the step on screen cannot take it (D6). Whether it was taken. */
export function selectFoldTool(
  tools: Pick<FoldTools, 'selectTool'>,
  tool: FoldToolId,
  {
    placed = foldCursorPlaced(foldSession().store.getState()),
    t = i18n.t.bind(i18n),
    refused = (why) => void toast.info(why),
  }: FoldToolGateOptions = {}
): boolean {
  const why = foldToolPlacedBlock(t, tool, placed);
  if (why !== null) {
    refused(why);
    return false;
  }
  tools.selectTool(tool);
  return true;
}
