import { useEffect, useMemo, useState } from 'react';
import type { FoldDocument as SimulatorFoldDocument } from '@treemaker/origami-simulator';
import type { CpSheetRegion } from '../../cp-workspace/sheets/cpSheetRegions';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { storeSimulationFold } from '../../store/workspaceStore/diagramCapture';
import type { WorkspaceState } from '../../store/workspaceStore/types';
import { stepById, type DiagramCpScope } from '../document/diagramDocument';
import type { KnownCreases } from './captureCreases';
import { stepLinkStatus, stepSheet } from './linkStatus';
import {
  useEditAuxLinesAreFacets,
  useEditPatternDocument,
  useEditSheetIndexState,
} from './useEditPattern';

/**
 * The model Pose's simulator folds for a step, built as its 0% picture is
 * (`DiagramPattern.simulationFold`), so 0% there and headless are one picture.
 */
export interface SimulatedModel {
  /**
   * - `building`: its sheet is being looked for, or meshed;
   * - `built`: `fold` is it;
   * - `no-pattern`: no crease pattern is open to build it from;
   * - `missing`: its sheet is not in the crease pattern any more;
   * - `none`: the sheet has no model the simulator can fold, or the pattern
   *   could not be read.
   */
  status: 'building' | 'built' | 'no-pattern' | 'missing' | 'none';
  /** Set only while `built`. */
  fold: SimulatorFoldDocument | null;
  /**
   * Its mesh changed since the step was posed — its creases, or with aux
   * lines as facets any line of its sheet: a refused shape is then the
   * pattern's doing, and folding afresh is what brings the step up to date.
   */
  stale: boolean;
}

/**
 * The fingerprint of every line the step's sheet held when it was captured.
 * With the pattern's aux lines built into the simulated paper as facets, an
 * aux line moved since then moved the mesh the step was posed on
 * (`stepLinkStatus`).
 */
function meshedLinesOf(state: WorkspaceState, stepId: string): string | undefined {
  if (!state.diagram) return undefined;
  const source = stepById(state.diagram, stepId)?.source;
  return source?.kind === 'cp' ? source.drawnFingerprint : undefined;
}

/** {@link SimulatedModel} of a step, built again whenever its pattern's sheets are. */
export function useSimulatedModel({
  stepId,
  scope,
  known,
}: {
  stepId: string;
  scope: DiagramCpScope;
  /** What the step remembers of its creases: its sheet is found wherever it is now. */
  known: KnownCreases;
}): SimulatedModel {
  const sheets = useEditSheetIndexState(true);
  const index = sheets.status === 'ready' ? sheets.index : null;
  const document = useEditPatternDocument();
  const { fingerprint, drawn } = known;
  const sheet = useMemo(
    // Undefined while the index is not ready; null when the sheet is gone.
    () => (index ? stepSheet(scope, { fingerprint, drawn }, document, index) : undefined),
    [index, scope, fingerprint, drawn, document]
  );
  const facets = useEditAuxLinesAreFacets();
  const meshedLines = useWorkspaceStore((state) =>
    facets ? meshedLinesOf(state, stepId) : undefined
  );
  const stale = useMemo(
    () =>
      index !== null &&
      stepLinkStatus(scope, { fingerprint, drawn }, document, index, meshedLines) === 'stale',
    [index, scope, fingerprint, drawn, document, meshedLines]
  );
  const [model, setModel] = useState<{
    sheet: CpSheetRegion;
    fold: SimulatorFoldDocument | null;
  } | null>(null);
  useEffect(() => {
    if (!sheet) return undefined;
    let live = true;
    const store = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };
    void storeSimulationFold(store, sheet).then((fold) => {
      if (live) setModel({ sheet, fold: fold as unknown as SimulatorFoldDocument | null });
    });
    return () => {
      live = false;
    };
  }, [sheet]);
  const fold = sheet && model?.sheet === sheet ? model.fold : undefined;

  const status: SimulatedModel['status'] =
    sheets.status === 'no-pattern'
      ? 'no-pattern'
      : sheets.status === 'failed'
        ? 'none'
        : sheet === null
          ? 'missing'
          : fold === undefined
            ? 'building'
            : fold === null
              ? 'none'
              : 'built';
  return { status, fold: fold ?? null, stale };
}
