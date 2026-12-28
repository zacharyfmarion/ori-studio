import { useEffect, useMemo, useState } from 'react';
import type { FoldDocument as SimulatorFoldDocument } from '@treemaker/origami-simulator';
import type { CpSheetRegion } from '../../cp-workspace/sheets/cpSheetRegions';
import type { CpSheetIndexState } from '../../cp-workspace/sheets/useCpSheetIndexState';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { storeSimulationFold } from '../../store/workspaceStore/diagramCapture';
import type { WorkspaceState } from '../../store/workspaceStore/types';
import { cpDocumentOf } from '../document/cpDocumentAsset';
import { isCpDocumentAsset, stepById, type DiagramCpScope } from '../document/diagramDocument';
import type { KnownCreases } from './captureCreases';
import { stepLinkStatus, stepSheet } from './linkStatus';
import type { PoseController } from './poseController';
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
   * - `no-pattern`: no crease pattern is open in Edit to build it from;
   * - `missing`: its sheet is not in Edit's crease pattern any more;
   * - `none`: the sheet has no model the simulator can fold, or the pattern
   *   could not be read, or a step's own has no such sheet.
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

/** A step's own pattern as Pose keeps it open: the diagram's asset `id`, read through the step's controller. */
export interface OwnSimulatorPattern {
  id: string;
  on: PoseController['onOwnPattern'];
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

/** A step's own pattern, and where its sheets are, as `useEditSheetIndexState` says of Edit's. */
function useOwnSheets(own: OwnSimulatorPattern | null): {
  document: OristudioCpDocumentSnapshot | null;
  sheets: CpSheetIndexState;
} {
  const document = useWorkspaceStore((state) => {
    const asset = own ? state.diagram?.assets[own.id] : undefined;
    return isCpDocumentAsset(asset) ? cpDocumentOf(asset) : null;
  });
  const [read, setRead] = useState<{
    document: OristudioCpDocumentSnapshot;
    index: CpSheetIndex | null;
  } | null>(null);
  const on = own?.on;
  useEffect(() => {
    if (!on || !document) return undefined;
    let live = true;
    const settle = (index: CpSheetIndex | null) => {
      if (live) setRead({ document, index });
    };
    on((pattern) => pattern.sheets()).then(settle, () => settle(null));
    return () => {
      live = false;
    };
  }, [on, document]);
  const sheets = useMemo((): CpSheetIndexState => {
    if (!document) return { status: 'failed' };
    if (read?.document !== document) return { status: 'pending' };
    return read.index ? { status: 'ready', index: read.index } : { status: 'failed' };
  }, [document, read]);
  return { document, sheets };
}

/**
 * {@link SimulatedModel} of a step, built again whenever its pattern's sheets
 * are: from Edit's pattern, or from the step's `own`, which nothing in Edit —
 * its pattern, its engine, what it does with aux lines — has a part in.
 */
export function useSimulatedModel({
  stepId,
  scope,
  known,
  own = null,
}: {
  stepId: string;
  scope: DiagramCpScope;
  /** What the step remembers of its creases: its sheet is found wherever it is now. */
  known: KnownCreases;
  own?: OwnSimulatorPattern | null;
}): SimulatedModel {
  const ofStep = useOwnSheets(own);
  const ofEdit = useEditSheetIndexState(own === null);
  const sheets = own ? ofStep.sheets : ofEdit;
  const index = sheets.status === 'ready' ? sheets.index : null;
  const editDocument = useEditPatternDocument();
  const document = own ? ofStep.document : editDocument;
  const { fingerprint, drawn } = known;
  const sheet = useMemo(
    // Undefined while the index is not ready; null when the sheet is gone.
    () => (index ? stepSheet(scope, { fingerprint, drawn }, document, index) : undefined),
    [index, scope, fingerprint, drawn, document]
  );
  // A step's own pattern has its aux lines drawn on its paper, never folded in it.
  const facets = useEditAuxLinesAreFacets() && own === null;
  const meshedLines = useWorkspaceStore((state) =>
    facets ? meshedLinesOf(state, stepId) : undefined
  );
  const stale = useMemo(
    () =>
      index !== null &&
      stepLinkStatus(scope, { fingerprint, drawn }, document, index, meshedLines) === 'stale',
    [index, scope, fingerprint, drawn, document, meshedLines]
  );
  const on = own?.on;
  const [model, setModel] = useState<{
    sheet: CpSheetRegion;
    fold: SimulatorFoldDocument | null;
  } | null>(null);
  useEffect(() => {
    if (!sheet) return undefined;
    let live = true;
    const store = { get: useWorkspaceStore.getState, set: useWorkspaceStore.setState };
    const built = on
      ? on((pattern) => pattern.simulationFold(sheet)).catch(() => null)
      : storeSimulationFold(store, sheet);
    void built.then((fold) => {
      if (live) setModel({ sheet, fold: fold as unknown as SimulatorFoldDocument | null });
    });
    return () => {
      live = false;
    };
  }, [sheet, on]);
  const fold = sheet && model?.sheet === sheet ? model.fold : undefined;

  const status: SimulatedModel['status'] =
    sheets.status === 'no-pattern'
      ? 'no-pattern'
      : sheets.status === 'failed'
        ? 'none'
        : sheet === null
          ? own
            ? 'none'
            : 'missing'
          : fold === undefined
            ? 'building'
            : fold === null
              ? 'none'
              : 'built';
  return { status, fold: fold ?? null, stale };
}
