import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { trackDiagramMarkStyled } from '../../analytics';
import { useIsPhoneLayout } from '../../platform/phoneLayout';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { activeAnchorPick } from '../../store/workspaceStore/diagramState';
import { editTogether, onSeveral } from '../annotate/annotationActions';
import { xrayDepthOf, withXRayDepth } from '../annotate/annotationModel';
import { depthBucket } from '../annotate/annotationEventKind';
import { applyAnnotationEdit } from '../annotate/applyAnnotationEdit';
import type { NumberOfMark } from '../annotate/sharedValue';
import {
  isLockedStep,
  stepNumber,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { buildAnchorActions } from '../zoom/zoomActions';
import { anchorPickable } from '../zoom/zoomAnchor';
import { withZoomAnchor } from '../zoom/zoomModel';
import { xrayDepthMax, xrayStepsIn } from './xrayLayers';
import { useXRayStanding } from './useXRayStanding';

/**
 * An x-ray's rows in the Layers pane (Revision 3), bound to the store: its
 * Depth — from one to the steps its window peels (18g), with a notice when it
 * asks for more, as a Refresh, a refold or a moved window can leave it — and
 * its Point row, where peeling starts, each change one undo step, "Change
 * X-ray", counted as the mark's own option (`diagram mark styled`), never an
 * enlargement's. On a picture with no layers the rows are held, saying why
 * (R3-18b A). Several x-rays share the Depth, each held to what its own
 * window peels; the notices and the Point are one window's.
 */
export function useXRayControls(step: DiagramStep, xrays: readonly KnownDiagramAnnotation[]) {
  const { t } = useTranslation();
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const loadId = useWorkspaceStore((state) => state.diagramLoadId);
  const number =
    useWorkspaceStore((state) => (state.diagram ? stepNumber(state.diagram, step.id) : null)) ?? 0;
  const only = xrays.length === 1 ? xrays[0]! : null;
  const onlyId = only?.id ?? null;
  const picking = useWorkspaceStore((state) => {
    const pick = activeAnchorPick(state);
    return onlyId !== null && pick?.stepId === step.id && pick.target === onlyId;
  });
  const standing = useXRayStanding(step);
  // Its step's faces being fetched, as it was laid or pasted there: it waits for them, saying nothing meanwhile.
  const fetching = useWorkspaceStore((state) =>
    Object.hasOwn(state.diagramPaperFacesFetching, step.id)
  );
  const stepId = step.id;
  // The steps each window peels as it draws them: none to count on a picture without layers.
  const peeled = useMemo(
    () => new Map(xrays.map((xray) => [xray.id, xrayStepsIn(step, xray)])),
    [step, xrays]
  );
  const steps = (onlyId !== null ? peeled.get(onlyId) : null) ?? null;
  const ready =
    standing.kind === 'ready' && xrays.every(({ id }) => (peeled.get(id) ?? null) !== null);
  const editable = !readOnly && !isLockedStep(step) && step.picture !== null;
  const depth = only ? xrayDepthOf(only) : 0;
  const picked = only?.anchor !== undefined;
  /**
   * The deepest one's stepper goes: the steps its window peels — or the depth asked for, where that is deeper, kept as
   * it was asked (it draws at the deepest, and takes more again where the window moves to more layers), so the field
   * left as it stands never rewrites it.
   */
  const deepest = (xray: KnownDiagramAnnotation) => {
    const own = peeled.get(xray.id) ?? null;
    return Math.max(ready && own !== null ? xrayDepthMax(own) : 1, xrayDepthOf(xray));
  };

  const verbs = useMemo(() => {
    const store = () => useWorkspaceStore.getState();
    const ids = xrays.map(({ id }) => id);
    const change = (edit: (each: KnownDiagramAnnotation) => KnownDiagramAnnotation) =>
      applyAnnotationEdit(
        store(),
        stepId,
        {
          label: 'Change X-ray',
          edit: editTogether(ids, (list) =>
            list.map((each) => (each.kind === 'x-ray' ? edit(each) : each))
          ),
          ...onSeveral('style', ids),
        },
        { loadId, via: 'pane' }
      );
    return {
      setDepth: (depthFor: NumberOfMark) => {
        const changed = change((each) => withXRayDepth(each, depthFor(each)));
        if (changed && only)
          trackDiagramMarkStyled(
            'x_ray',
            'depth',
            depthBucket(withXRayDepth(only, depthFor(only)).depth!)
          );
      },
      pick: () => {
        if (onlyId !== null)
          store().setDiagramAnchorPick(picking ? null : { stepId, target: onlyId });
      },
      resetAnchor: () => {
        store().setDiagramAnchorPick(null);
        if (change((each) => withZoomAnchor(each, null)))
          trackDiagramMarkStyled('x_ray', 'anchor', 'auto');
      },
    };
  }, [stepId, xrays, only, onlyId, loadId, picking]);

  // A phone's Annotate shows no canvas, so there is no point to Pick there, as for an enlargement (`useZoomControls`).
  const canvas = !useIsPhoneLayout();
  const anchorActions = useMemo(
    () =>
      buildAnchorActions(
        { picked, picking, readOnly: !editable || !ready, canvas, on: 'x-ray' },
        { t, pick: verbs.pick, reset: verbs.resetAnchor }
      ),
    [picked, picking, editable, ready, canvas, t, verbs]
  );

  // Why its rows are held: a picture with no layers, or one that needs a Refresh for its faces (R3-18b A) — never while
  // they are being fetched, which ends with them, or with a Refresh to say when the fold no longer draws its picture.
  const why =
    ready || (standing.kind === 'fetch' && fetching)
      ? null
      : standing.kind === 'none'
        ? t('panels:diagram.annotations.xRayNoLayers', 'This picture has no layers to x-ray')
        : t('panels:diagram.annotate.xRayRefresh', 'Refresh step {{number}} to x-ray it', {
            number,
          });

  return {
    editable: editable && ready,
    /** The deepest the stepper goes: the deepest any of them does. */
    max: Math.max(...xrays.map(deepest)),
    /** A Depth held to the deepest its own window goes. */
    held: (deep: number, xray: KnownDiagramAnnotation) => Math.min(deepest(xray), deep),
    /** Its window has nothing to take away — one layer in it, or no paper: what its notice says (review of 18e, 18g). */
    empty: ready && steps === 0,
    /** The steps its window peels when it asks for more: what its notice says; null when it does not. */
    fewer: ready && steps !== null && steps > 0 && depth > steps ? steps : null,
    /** Why its rows are held, where they are. */
    why,
    /** The Anchor row: on a flat fold with its faces, whose points can be picked; one x-ray's. */
    anchorShown: only !== null && anchorPickable(step),
    picked,
    anchorActions,
    ...verbs,
  };
}
