import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Mat3 } from '@treemaker/origami-simulator';
import type { DiagramTurnModelInput } from '../../analytics';
import { registerCanvasSessionEnder } from '../../cp-workspace/canvasObjects/canvasSessions';
import { announceUprightSet } from '../../lib/uprightFeedback';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import type { SimulatorViewHandle } from '../../simulator/simulatorViewRegistry';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { loadFold } from '../../workspaces/foldGateway';
import {
  buildDiagramLinkedPoseActions,
  type DiagramLinkedPoseAction,
} from '../actions/diagramLinkedPoseActions';
import { sameCamera, type DiagramPoseSpatialView } from '../capture/poseController';
import { settledTask } from '../capture/settledTask';
import { queueStepPoseEdit } from '../capture/stepPoseQueue';
import { registerWaitingOrbit } from '../capture/waitingOrbit';
import {
  useSpatialSpreadAmount,
  type SpatialSpreadAmount,
  type SpatialSpreadCommit,
} from '../capture/useSpatialSpreadAmount';
import {
  stepById,
  type DiagramFoldStepSource,
  type DiagramStep,
} from '../document/diagramDocument';
import type { FoldStep3dView } from './foldStep3dView';
import {
  orbitDiagramFoldStep,
  poseDiagramFoldStep3d,
  spreadDiagramFoldStep3d,
} from './foldStepActions';

/**
 * Pose for a Diagram step showing a Fold step's 3D state (plan "Downstream",
 * D8, D17), as a linked pattern's 3D picture has it: its live view
 * (`DiagramPose3dView`) draws the state Fold's session holds, an orbit
 * captures the camera once the view rests with no drag held (one undo step
 * per drag, however often it pauses: `settledTask`), a new press stops a
 * capture still running, and the toolbar's verbs — the other side, Set
 * Upright, Spread Layers and Reset Pose — each capture it again from the
 * state. Turn Model puts Fold's rings up on its model, which turn it
 * from the state's default view (`rest`), each turn resting as an orbit does.
 * Its spread's Amount is the Step pane's slider, captured when it is let go.
 * None changes the link's status: a pose is not an edit upstream.
 *
 * What the live view draws is read from the Fold session while Pose shows the
 * step (`readFoldStep3dView`, Fold's code, through the gateway), with the
 * state's default view, so Reset is held while the step is there already.
 *
 * Null for a step that is not a Fold step shown in 3D.
 */
export interface FoldStep3dPose {
  /** The 3D state the live view draws; null until it is read, or when it cannot be. */
  spatial: DiagramPoseSpatialView | null;
  /**
   * The pose Turn Model measures a turn from (`poseTurn.ts`, L6): the orient
   * of the state's default view, the table Fold shows it on; absent while the
   * state is not read, or when that view has none.
   */
  rest: Mat3 | undefined;
  /** Turn Model's rings are up in the live view and its angles take a turn: on, on a step that can change. */
  turnModel: boolean;
  /** The toolbar's verbs, Show as left out: it is at the top of the pane. */
  actions: DiagramLinkedPoseAction[];
  /** The live view moved, Turn Model's rings or fields having turned the model into it (`turned`) or not. */
  onCamera: (camera: FoldedFigureCamera, turned?: DiagramTurnModelInput) => void;
  /** A drag of the live view began or let go: no capture starts while one is held. */
  onOrbitGesture: (active: boolean) => void;
  registerLiveView: (view: SimulatorViewHandle) => () => void;
  /** Its spread's Amount while its layers are spread; null otherwise. */
  spatialAmount: SpatialSpreadAmount | null;
}

type Spatial3dSource = DiagramFoldStepSource & {
  render: Extract<DiagramFoldStepSource['render'], { mode: 'folded-3d' }>;
};

function spatialSourceOf(step: DiagramStep | null): Spatial3dSource | null {
  const source = step && !step.unknown && step.source?.kind === 'fold-step' ? step.source : null;
  return source?.render.mode === 'folded-3d' ? (source as Spatial3dSource) : null;
}

/** Which state the live view draws: a pose leaves it as it is. */
function viewKey(stepId: string, source: DiagramFoldStepSource): string {
  return JSON.stringify([
    stepId,
    source.sequence,
    source.step,
    source.through ?? null,
    source.moment,
    source.path,
    source.state,
  ]);
}

export function useFoldStep3dPose(step: DiagramStep | null, live: boolean): FoldStep3dPose | null {
  const { t } = useTranslation();
  const source = spatialSourceOf(step);
  const id = source ? step!.id : null;
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const turnModelOn = useWorkspaceStore((state) => state.diagramPoseTurnModel);
  const busy = useWorkspaceStore(
    (state) => id !== null && Object.hasOwn(state.diagramCaptures, id)
  );
  // Marks a newer build made could not turn with the paper.
  const blocked =
    readOnly || !!step?.annotations.some((annotation) => annotation.unknown !== undefined);
  const key = source && id ? viewKey(id, source) : null;

  const [read, setRead] = useState<{ key: string; value: FoldStep3dView | null } | null>(null);
  useEffect(() => {
    if (!live || !key || !source) return;
    let current = true;
    void loadFold()
      .then(async (fold) => {
        const session = fold.foldSession();
        const release = session.retain();
        try {
          const value = await fold.readFoldStep3dView(session, source, t);
          if (current) setRead({ key, value });
        } finally {
          release();
        }
      })
      .catch(() => {
        if (current) setRead({ key, value: null });
      });
    return () => {
      current = false;
    };
    // A pose leaves the state as it is: only the key says which one the view draws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, live, t]);
  const held = key && read?.key === key ? read.value : null;

  const [view, setView] = useState<SimulatorViewHandle | null>(null);
  const registerLiveView = useCallback((next: SimulatorViewHandle) => {
    setView(next);
    return () => setView((was) => (was === next ? null : was));
  }, []);

  // An orbit, captured once the view rests with no drag held: the newest wins, a press stops a capture running,
  // and a verb or an undo drops one waiting. With it, what turned the model into it, for its count.
  const queue = useMemo(() => {
    const loadId = useWorkspaceStore.getState().diagramLoadId;
    return settledTask<{ camera: FoldedFigureCamera; turned?: DiagramTurnModelInput }>(
      async ({ camera, turned }, current, signal) => {
        if (!id) return;
        await queueStepPoseEdit(id, 'orbit', async (queued) => {
          const state = useWorkspaceStore.getState();
          const stored = state.diagram ? stepById(state.diagram, id)?.source : null;
          if (
            current() &&
            queued() &&
            state.diagramLoadId === loadId &&
            stored?.kind === 'fold-step' &&
            stored.render.mode === 'folded-3d'
          ) {
            await orbitDiagramFoldStep(id, camera, () => current() && queued(), signal, turned);
          }
        });
      }
    );
  }, [id]);
  useEffect(() => {
    if (!live) return;
    const off = registerCanvasSessionEnder(() => queue.cancel());
    // A verb pressed beside the view (Copy view from's Apply) drops it as the toolbar's do.
    const offOrbit = id ? registerWaitingOrbit(id, () => queue.cancel()) : null;
    return () => {
      off();
      offOrbit?.();
      void queue.flush();
    };
  }, [queue, live, id]);

  const stored = source?.render.camera ?? null;
  const onCamera = useCallback(
    (camera: FoldedFigureCamera, turned?: DiagramTurnModelInput) => {
      if (!live || blocked || !stored) return;
      if (sameCamera(camera, stored)) {
        queue.cancel();
        return;
      }
      queue.offer(turned ? { camera, turned } : { camera });
    },
    [live, blocked, stored, queue]
  );
  const onOrbitGesture = useCallback(
    (active: boolean) => (active ? queue.hold() : queue.release()),
    [queue]
  );

  const render = source?.render ?? null;
  const actions = useMemo((): DiagramLinkedPoseAction[] => {
    if (!id || !render) return [];
    const built = buildDiagramLinkedPoseActions(
      {
        render,
        readOnly: blocked,
        busy,
        solutions: null,
        seeThrough: false,
        liveView: !!view,
        turnModel: turnModelOn,
      },
      {
        t,
        // Said and counted as every surface's Set Upright is: the view itself does neither.
        setUpright: () => {
          if (!view) return;
          view.setUpright();
          announceUprightSet(t);
        },
        setTurnModel: (on) => useWorkspaceStore.getState().setDiagramPoseTurnModel(on),
        pose: (verb) => {
          queue.cancel();
          if (verb === 'turn-over' || verb === 'reset' || verb === 'spread-layers') {
            void poseDiagramFoldStep3d(id, verb);
          }
        },
      }
    ).filter((action) => !action.id.startsWith('show-'));
    // At the state's default view from the front already: Reset has nowhere to go.
    const home = held?.home ?? null;
    const atHome = home !== null && render.side === 'front' && sameCamera(render.camera, home);
    return built.map((action) =>
      action.id === 'reset' && atHome && !action.disabled
        ? {
            ...action,
            disabled: true,
            waiting: false,
            hint: t('panels:diagram.pose.resetHint', 'Already in its starting pose'),
            run: () => undefined,
          }
        : action
    );
  }, [id, render, blocked, busy, view, turnModelOn, t, queue, held]);

  // The Amount slider's let-go, behind any capture of the step, as the toolbar's verbs are.
  const controller = useMemo(
    (): SpatialSpreadCommit | null =>
      id
        ? {
            run: (request) =>
              queueStepPoseEdit(id, 'spread-amount', async () => {
                if (request.verb === 'spread-amount')
                  await spreadDiagramFoldStep3d(id, request.amount);
              }),
          }
        : null,
    [id]
  );
  const spatialAmount = useSpatialSpreadAmount(key, render, controller, blocked || busy);

  return useMemo(
    () =>
      source
        ? {
            spatial: held?.view ?? null,
            rest: held?.home.orient,
            turnModel: turnModelOn && !blocked,
            actions,
            onCamera,
            onOrbitGesture,
            registerLiveView,
            spatialAmount,
          }
        : null,
    [
      source,
      held,
      turnModelOn,
      blocked,
      actions,
      onCamera,
      onOrbitGesture,
      registerLiveView,
      spatialAmount,
    ]
  );
}
