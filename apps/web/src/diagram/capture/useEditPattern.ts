/**
 * Edit's pattern as the Diagram's views follow it: what they show of a link
 * changes as the pattern does. Work done on a press asks `editPattern`
 * (`store/workspaceStore/diagramPatternSources.ts`) instead, once.
 */
import type { HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { selectCpAuxLinesAreFacets } from '../../store/workspaceStore/cpSimulationAuxLines';
import type { WorkspaceState } from '../../store/workspaceStore/types';

export {
  useCpSheetIndex as useEditSheetIndex,
  useCpSheetIndexState as useEditSheetIndexState,
} from '../../cp-workspace/sheets/useCpSheetIndexState';

/** The pattern open in Edit; null with none. */
export function editPatternDocument(state: WorkspaceState): OristudioCpDocumentSnapshot | null {
  return state.oristudioCpDocument?.document ?? null;
}

/** Whether a pattern is open in Edit at all. */
export function editPatternOpen(state: WorkspaceState): boolean {
  return state.oristudioCpDocument !== null;
}

/** {@link editPatternDocument}, as it changes. */
export function useEditPatternDocument(): OristudioCpDocumentSnapshot | null {
  return useWorkspaceStore(editPatternDocument);
}

/** {@link editPatternOpen}: drawn again only as a pattern opens or closes, not at each edit. */
export function useEditPatternOpen(): boolean {
  return useWorkspaceStore(editPatternOpen);
}

/** The spot picked on each of its sheets. */
export function useEditHeldSpots(): readonly HeldSpotEntry[] {
  return useWorkspaceStore((state) => state.oristudioCpHeldSpots);
}

/** Whether its aux lines are built into the simulated paper as facets, rather than drawn on it. */
export function useEditAuxLinesAreFacets(): boolean {
  return useWorkspaceStore(selectCpAuxLinesAreFacets);
}
