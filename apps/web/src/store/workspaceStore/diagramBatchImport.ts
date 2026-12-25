import i18n from '../../i18n';
import { useWorkspaceStore } from '../workspaceStore';
import type { WorkspaceState } from './types';
import { diagramAddAnchor } from './diagramState';
import {
  isPictureAsset,
  type DiagramAddAnchor,
  type DiagramStep,
  type KnownDiagramAsset,
} from '../../diagram/document/diagramDocument';

export interface ImportTarget {
  loadId: number;
  diagram: WorkspaceState['diagram'];
  /** Where the steps land (`diagramAddAnchor`): read when the import was asked for. */
  anchor: DiagramAddAnchor;
}
export interface ImportGroup {
  steps: DiagramStep[];
  assets?: KnownDiagramAsset[];
}
/** Said when what the import was prepared against is no longer there to publish into. */
const destinationChanged = () =>
  i18n.t(
    'panels:diagram.import.destinationChanged',
    'The diagram changed while importing. Start the import again.'
  );
export function importTarget(): ImportTarget {
  const s = useWorkspaceStore.getState();
  return { loadId: s.diagramLoadId, diagram: s.diagram, anchor: diagramAddAnchor(s) };
}

/**
 * The import's only publication point: one undo step of the Diagram's, and
 * nothing of Edit's. `foldLines` is whether its steps have their fold lines
 * drawn, null as other new steps do. How many steps it added.
 */
export function commitDiagramImport(
  groups: readonly ImportGroup[],
  target: ImportTarget,
  foldLines: boolean | null = null
): number {
  const store = useWorkspaceStore.getState();
  const { loadId, diagram, anchor } = target;
  if (store.diagramLoadId !== loadId || store.diagram !== diagram)
    throw new Error(destinationChanged());
  if (!groups.length) return 0;
  const steps = groups.flatMap((group) => group.steps);
  const assets = groups.flatMap((group) => group.assets ?? []);
  // Pictures alone land as uploads do, the last of them selected.
  const uploads = groups.every(
    ({ steps: [step, ...more], assets: pictures }) =>
      step?.source?.kind === 'upload' && more.length === 0 && pictures?.length === 1
  );
  const landed = uploads
    ? store.addDiagramPictures(assets.filter(isPictureAsset), { loadId, anchor })?.stepIds
    : store.landDiagramImport(steps, assets, anchor, foldLines);
  if (!landed) throw new Error(destinationChanged());
  return landed.length;
}
