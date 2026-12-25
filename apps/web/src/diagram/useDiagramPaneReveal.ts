import { useEffect } from 'react';
import { runAfterPointerGesture } from '../lib/pointerGesture';
import { isCoarsePointerSurface } from '../platform/pointerSurface';
import { useLayoutStore } from '../store/layoutStore';
import { selectionPaneReveal } from '../store/sidePaneReveal';
import { useWorkspaceStore } from '../store/workspaceStore';
import {
  activeAnchorPick,
  isDiagramAnnotating,
  layersSelectionId,
  pagesLayersStepId,
} from '../store/workspaceStore/diagramState';
import type { WorkspaceState } from '../store/workspaceStore/types';

export const DIAGRAM_STEP_PANE_ID = 'diagram-step';
export const DIAGRAM_PAGE_PANE_ID = 'diagram-page';
export const DIAGRAM_LAYERS_PANE_ID = 'diagram-layers';

type DiagramPaneId =
  typeof DIAGRAM_STEP_PANE_ID | typeof DIAGRAM_PAGE_PANE_ID | typeof DIAGRAM_LAYERS_PANE_ID;

/**
 * Bring the Step or Page tab forward (D13), as the Edit workspace brings its
 * Properties forward (`selectionPaneReveal`): on a fine pointer only — on
 * touch the panes are a modal drawer, which a selection never opens — and
 * after the gesture that asked, since activating a tab reflows its group;
 * then only while `wanted` still says so.
 */
export function revealDiagramPane(id: DiagramPaneId, wanted: () => boolean = () => true): void {
  if (isCoarsePointerSurface()) return;
  const docked = useLayoutStore.getState().dockviewApi?.getPanel(id);
  if (!docked || docked.api.isVisible) return;
  runAfterPointerGesture(() => {
    const panel = useLayoutStore.getState().dockviewApi?.getPanel(id);
    if (!panel || panel.api.isVisible || !wanted()) return;
    useLayoutStore.getState().activatePanel(id);
  });
}

/**
 * What the Layers pane shows selected, by a key that changes with it: a mark
 * or a frame on the step open in Annotate; in the Pages view, a step and the
 * part of it selected (`pagesLayersStepId`) — another part is another
 * selection, as another mark is. Null while it shows none.
 */
function layersSubject(state: WorkspaceState): string | null {
  const layer = layersSelectionId(state);
  if (layer !== null) return layer;
  const stepId = pagesLayersStepId(state);
  return stepId === null ? null : `${stepId}:${state.diagramPagesPart ?? ''}`;
}

/** Whether Layers stays in front in Annotate with nothing selected: what was went from there (`diagramKeepsLayers`). */
const keepsLayers = (state: WorkspaceState): boolean =>
  state.diagramKeepsLayers && isDiagramAnnotating(state);

/** Whether Layers shows something selected, which keeps Step back when its step is selected with it. */
const layerSelected = () => layersSubject(useWorkspaceStore.getState()) !== null;

/**
 * Bring the Step or Page tab forward because the reader asked for it (Edit
 * page setup): from any workspace, which switches to the Diagram, and on
 * touch in the drawer, which a reveal never opens. After the gesture that
 * asked, as a reveal is.
 */
export function showDiagramPane(id: DiagramPaneId): void {
  runAfterPointerGesture(() => useLayoutStore.getState().activatePanel(id));
}

/**
 * What Layers is brought forward for: a layer selected, unless it was
 * selected to pick its anchor on the canvas — the Step pane's Pick selects
 * the frame to arm the pick there (Zach's review of #436), and the pane whose
 * Pick was pressed stays on top with it pressed. Layers' own Pick is pressed
 * with Layers on top.
 */
const layerToReveal = () => {
  const state = useWorkspaceStore.getState();
  return layersSubject(state) !== null && activeAnchorPick(state) === null;
};

/**
 * Layers, brought forward by a mark selected — or an enlarged step's frame
 * (Revision 2), or in the Pages view a step or a part of it — and giving its
 * tab back when it is let go, as Edit's Properties is.
 */
const layers = selectionPaneReveal(DIAGRAM_LAYERS_PANE_ID, layerToReveal);

/**
 * The reveal rules, on transitions only, so a tab the user picks stays until
 * the next one: switching to Pages brings Page forward and back to Steps
 * brings Step; selecting a different step brings Step, unless Layers shows it
 * selected — a mark on it in Annotate, or in the Pages view the step itself,
 * whose placement Layers holds; selecting a different mark, or on the pages a
 * different step or part, brings Layers, and letting it go gives back the tab
 * Layers covered — unless the user changed the tab since, as Edit's
 * Properties does. A mark deleted, cut or let go in the list is not let go of
 * so: Layers stays in front of the rest, until the canvas is pressed or
 * Escape lets go of it. A step opened from the pages, which takes it from Layers,
 * brings Step, as a step opened from the Steps view has it. Mounted by the
 * Diagram panel, which is mounted whichever tab is on top of the side column.
 */
export function useDiagramPaneReveal(): void {
  useEffect(() => {
    const initial = useWorkspaceStore.getState();
    let view = initial.diagramView;
    let selected = initial.diagramSelectedStepId;
    let detail = initial.diagramDetail;
    let layer = layersSubject(initial);
    let kept = keepsLayers(initial);
    return useWorkspaceStore.subscribe((state) => {
      const nextLayer = layersSubject(state);
      const nextKept = keepsLayers(state);
      const opened = detail === null && state.diagramDetail !== null;
      detail = state.diagramDetail;
      if (state.diagramView !== view) {
        view = state.diagramView;
        selected = state.diagramSelectedStepId;
        layer = nextLayer;
        kept = nextKept;
        revealDiagramPane(view === 'pages' ? DIAGRAM_PAGE_PANE_ID : DIAGRAM_STEP_PANE_ID);
        return;
      }
      if (state.diagramSelectedStepId !== selected) {
        selected = state.diagramSelectedStepId;
        // Not when the same gesture selects a mark or a frame there: a Go to verb in Layers keeps Layers.
        if (selected !== null) revealDiagramPane(DIAGRAM_STEP_PANE_ID, () => !layerSelected());
      }
      if (nextLayer === layer && nextKept === kept) return;
      layer = nextLayer;
      kept = nextKept;
      if (layer !== null) layers.reveal();
      else if (opened && selected !== null)
        revealDiagramPane(DIAGRAM_STEP_PANE_ID, () => !layerSelected());
      else if (!kept) layers.restore();
    });
  }, []);
}

/** Tests only. */
export const resetDiagramPaneRevealForTests = layers.reset;
