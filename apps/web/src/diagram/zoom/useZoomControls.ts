import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { trackDiagramEnlargementChanged } from '../../analytics';
import { useIsPhoneLayout } from '../../platform/phoneLayout';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { activeAnchorPick } from '../../store/workspaceStore/diagramState';
import { editTogether, onSeveral } from '../annotate/annotationActions';
import { ZOOM_SCALE } from '../annotate/annotationModel';
import { applyAnnotationEdit } from '../annotate/applyAnnotationEdit';
import {
  isLockedStep,
  type DiagramAsset,
  type DiagramStep,
  type DiagramZoomEdge,
  type DiagramZoomShape,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { usePrintedZoom } from '../pages/printedFrames';
import { areaStatus, stepsToUpdate } from './areaStatus';
import { anchorPickable } from './zoomAnchor';
import {
  areaStepOf,
  areaSubtitle,
  buildAnchorActions,
  buildAreaActions,
  buildFrameActions,
  frameSubtitle,
  stepsEnlargedFrom,
  zoomReadout,
  type ZoomAction,
} from './zoomActions';
import { paperSilhouette } from './zoomEdge';
import { runEnlargedUpdate } from './updateEnlargedToast';
import { setFrameAnchor, setFrameEdge, setFrameScale, setFrameShape } from './zoomFrames';
import {
  withZoomAnchor,
  withZoomEdge,
  withZoomScale,
  withZoomShape,
  zoomEdgeOf,
  zoomShapeOf,
  ZOOM_FRAME_ID,
} from './zoomModel';

/** What an enlargement's controls are for: enlarge areas on their step, one or several, or an enlarged step's own frame. */
export type ZoomControlsTarget =
  { kind: 'area'; areas: readonly KnownDiagramAnnotation[] } | { kind: 'frame' };

const NO_ASSETS: Readonly<Record<string, DiagramAsset>> = {};
const NO_AREAS: readonly KnownDiagramAnnotation[] = [];

/**
 * An enlargement's controls (Revision 2, Controls), bound to the store: an
 * area's or a frame's Shape, Size and Edge, its Anchor row and its verbs,
 * each change one undo step — an area's through its step's marks, a frame's
 * through `zoomFrames.ts` — and what its row says of it. A change is counted
 * (`diagram enlargement changed`). The Layers pane binds an area or a frame
 * with it; Annotate's Step pane binds the step's frame with it too, for its
 * Size and Anchor (`DiagramStepEnlarged`), so the two panes cannot drift.
 * Several areas share their Shape, Size and Edge; the anchor, the steps
 * enlarged from it and what is said of them are one area's.
 */
export function useZoomControls(step: DiagramStep, target: ZoomControlsTarget) {
  const { t } = useTranslation();
  const diagram = useWorkspaceStore((state) => state.diagram);
  const assets = diagram?.assets ?? NO_ASSETS;
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const loadId = useWorkspaceStore((state) => state.diagramLoadId);
  const areas = target.kind === 'area' ? target.areas : NO_AREAS;
  const area = areas.length === 1 ? areas[0]! : null;
  /** The one area, or the frame; null for several areas. */
  const targetId = target.kind === 'frame' ? ZOOM_FRAME_ID : (area?.id ?? null);
  const picking = useWorkspaceStore((state) => {
    const pick = activeAnchorPick(state);
    return targetId !== null && pick?.stepId === step.id && pick.target === targetId;
  });
  const editable = !readOnly && !isLockedStep(step) && step.picture !== null;
  // A phone's Annotate shows no canvas (`DiagramStepDetail`), so there is nothing to Pick on.
  const canvas = !useIsPhoneLayout();
  const on = target.kind;
  const stepId = step.id;
  const zoom = step.zoom;

  const looks: readonly ZoomLook[] =
    on === 'area'
      ? areas.map((each) => zoomLook(zoomShapeOf(each), each.edge, each.scale))
      : [zoomLook(zoom?.shape ?? 'circle', zoom?.edge, zoom?.scale)];
  const picked = on === 'area' ? area?.anchor !== undefined : zoom?.imprint?.picked === true;
  // Update folds the faces older steps lack before it captures: it waits, visibly, until it has.
  const [updating, setUpdating] = useState(false);
  // What a frame prints at, as the pages lay its step out (Z4); an area's steps each print their own.
  const printed = usePrintedZoom(target.kind === 'frame' ? step.id : null);

  const verbs = useMemo(() => {
    const store = () => useWorkspaceStore.getState();
    const areaIds = areas.map(({ id }) => id);
    /** The areas as one undo step called `label`; several are counted here, together. */
    const changeAreas = (
      label: string,
      edit: (area: KnownDiagramAnnotation) => KnownDiagramAnnotation
    ) =>
      applyAnnotationEdit(
        store(),
        stepId,
        {
          label,
          edit: editTogether(areaIds, (list) =>
            list.map((each) => (each.kind === 'zoom' ? edit(each) : each))
          ),
          ...onSeveral('style', areaIds),
        },
        { loadId, via: 'pane' }
      );
    /** The frame as one undo step called `label`. */
    const changeFrame = (
      label: string,
      edit: Parameters<ReturnType<typeof store>['editDiagramStepZoom']>[2]
    ) => store().editDiagramStepZoom(stepId, label, edit, { loadId });
    /** Whether a change is one area's or the frame's, with an event of its own. */
    const alone = targetId !== null;
    /** The Size of each from what it is, null for Fill. */
    const changeScale = (scaleOf: (scale: number | null) => number | null) => {
      const changed =
        on === 'area'
          ? changeAreas('Change enlarge area', (each) =>
              withZoomScale(each, scaleOf(each.scale ?? null))
            )
          : changeFrame('Change enlarged frame', (document) =>
              setFrameScale(document, stepId, scaleOf(zoom?.scale ?? null))
            );
      if (!changed || !alone) return;
      const next = scaleOf((on === 'area' ? area?.scale : zoom?.scale) ?? null);
      trackDiagramEnlargementChanged(
        on,
        'size',
        next === null ? 'fill' : 'fixed',
        next ?? undefined
      );
    };
    return {
      setShape: (next: DiagramZoomShape) => {
        const changed =
          on === 'area'
            ? changeAreas('Change enlarge area', (each) => withZoomShape(each, next))
            : changeFrame('Change enlarged frame', (document) =>
                setFrameShape(document, stepId, next, document.assets)
              );
        if (changed && alone) trackDiagramEnlargementChanged(on, 'shape', next);
      },
      /** Fill, or a fixed Size: the one each has, or the least. */
      setFixed: (fixed: boolean) =>
        changeScale((scale) => (fixed ? (scale ?? ZOOM_SCALE.min) : null)),
      /** Each fixed Size, from what it is. */
      setTimes: (timesOf: (scale: number) => number) =>
        changeScale((scale) => timesOf(scale ?? ZOOM_SCALE.min)),
      setEdge: (next: DiagramZoomEdge | null) => {
        const changed =
          on === 'area'
            ? changeAreas('Change enlarge area', (each) => withZoomEdge(each, next))
            : changeFrame('Change enlarged frame', (document) =>
                setFrameEdge(document, stepId, next)
              );
        if (changed && alone && next !== null) trackDiagramEnlargementChanged(on, 'edge', next);
      },
      pick: () => {
        if (targetId === null) return;
        if (picking) {
          store().setDiagramAnchorPick(null);
          return;
        }
        // The canvas picks round the area or frame selected (`activeAnchorPick`): Layers' row is, and
        // Annotate's Step pane, which has the frame's Pick with no row, selects it here. Armed first, so
        // the selection arrives with its pick, which keeps it (`pickPutDown`) and keeps Layers back.
        store().setDiagramAnchorPick({ stepId, target: targetId });
        store().selectDiagramAnnotation(targetId);
      },
      resetAnchor: () => {
        store().setDiagramAnchorPick(null);
        const changed =
          on === 'area'
            ? changeAreas('Reset anchor', (each) => withZoomAnchor(each, null))
            : changeFrame('Reset anchor', (document) => setFrameAnchor(document, stepId, null));
        if (changed) trackDiagramEnlargementChanged(on, 'anchor', 'auto');
      },
      update: () => {
        if (targetId === null) return;
        setUpdating(true);
        // Update All over this area: it says what it placed (`runEnlargedUpdate`).
        void runEnlargedUpdate({ areaIds: [targetId] }, t).finally(() => setUpdating(false));
      },
      goTo: (id: string) => store().selectDiagramStep(id),
      goToArea: (id: string) => {
        store().selectDiagramStep(id);
        if (zoom) store().selectDiagramAnnotation(zoom.from);
      },
    };
  }, [on, stepId, areas, area, targetId, loadId, picking, zoom, t]);

  const enlargedOn = useMemo(
    () => (diagram && area ? stepsEnlargedFrom(diagram, area.id) : []),
    [diagram, area]
  );
  // What Update All places again (review fix 4): the steps enlarged from the area that are out of date.
  const outOfDate = useMemo(
    () => (diagram && area ? stepsToUpdate(diagram, [area.id]).length : 0),
    [diagram, area]
  );
  const areaStep = useMemo(
    () => (diagram && on === 'frame' ? areaStepOf(diagram, stepId) : null),
    [diagram, on, stepId]
  );
  const fromArea = useMemo(
    () => (diagram && on === 'frame' ? areaStatus(diagram, stepId) : null),
    [diagram, on, stepId]
  );

  const actions: ZoomAction[] = useMemo(
    () =>
      targetId === null
        ? []
        : on === 'area'
          ? buildAreaActions(
              { steps: enlargedOn, outOfDate, readOnly, updating },
              { t, update: verbs.update, goTo: verbs.goTo }
            )
          : buildFrameActions({ areaStep }, { t, goTo: verbs.goToArea }),
    [targetId, on, enlargedOn, outOfDate, areaStep, readOnly, updating, t, verbs]
  );
  const anchorActions = useMemo(
    () =>
      buildAnchorActions(
        { picked, picking, readOnly: !editable, canvas },
        { t, pick: verbs.pick, reset: verbs.resetAnchor }
      ),
    [picked, picking, editable, canvas, t, verbs]
  );

  return {
    on,
    editable,
    /** The controls are several areas' together: no read-out, anchor or verbs. */
    several: targetId === null,
    /** How each is drawn: every area, or the frame alone. */
    looks,
    /** What a frame prints at against its area, once the pages are laid out; null for an area. */
    readout: zoomReadout(printed),
    /** Cut needs the picture's paper outline: an upload or a fixed picture has none, and always draws whole. */
    cutAvailable: paperSilhouette(step, assets) !== null,
    /** The Anchor row: shown on a flat fold's step, whose faces can be picked; never on a crease pattern or a picture with none. */
    anchorShown: targetId !== null && anchorPickable(step),
    picked,
    picking,
    anchorActions,
    actions,
    /** The row's subtitle: where an area was enlarged, or where a frame came from. */
    subtitle: on === 'area' ? areaSubtitle(t, enlargedOn) : frameSubtitle(t, fromArea),
    ...verbs,
  };
}

/** How an area or a frame is drawn, as its rows read it. */
interface ZoomLook {
  shape: DiagramZoomShape;
  /** The Edge it draws: the one chosen, or its shape's own. */
  edge: DiagramZoomEdge;
  /** A fixed Size, or null for Fill. */
  scale: number | null;
}

function zoomLook(
  shape: DiagramZoomShape,
  edge: DiagramZoomEdge | undefined,
  scale: number | undefined
): ZoomLook {
  return { shape, edge: zoomEdgeOf(shape, edge), scale: scale ?? null };
}

/** An enlargement's controls, bound: what the rows that draw them read (`DiagramZoomRows`). */
export type ZoomControls = ReturnType<typeof useZoomControls>;

/** The subtitle of an area's row in the list, from the diagram as it is. */
export function useAreaSubtitle(area: KnownDiagramAnnotation | null): string | null {
  const { t } = useTranslation();
  const diagram = useWorkspaceStore((state) => state.diagram);
  return useMemo(
    () => (diagram && area ? areaSubtitle(t, stepsEnlargedFrom(diagram, area.id)) : null),
    [diagram, area, t]
  );
}
