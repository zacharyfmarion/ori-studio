/**
 * Where a step's sheet is now, for a verb pressed on it: Open in Edit frames
 * it, Open in References opens on it. Found as its link status finds it
 * (`sourceSheet`), from the sheet index already built — a card that shows its
 * status has one — so a press never waits on it.
 */
import { peekCpSheetIndex } from '../../cp-workspace/sheets/cpSheetIndex';
import type { CpSheetRegion } from '../../cp-workspace/sheets/cpSheetRegions';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  ownsPattern,
  type DiagramCpSource,
  type DiagramReferencesSource,
} from '../document/diagramDocument';
import { sourceSheet } from './linkStatus';

/**
 * The step's sheet where it is now in Edit's pattern, or null: gone, the sheet
 * index not built yet, or a step that owns its pattern, which has none there.
 */
export function stepSheetNow(
  source: DiagramCpSource | DiagramReferencesSource
): CpSheetRegion | null {
  if (ownsPattern(source)) return null;
  const document = useWorkspaceStore.getState().oristudioCpDocument?.document ?? null;
  return sourceSheet(source, document, peekCpSheetIndex(document));
}
