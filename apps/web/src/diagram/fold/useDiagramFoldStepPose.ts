import { registerCanvasSessionEnder } from '../../cp-workspace/canvasObjects/canvasSessions';
import { useFoldSpreadCamera } from './useFoldSpreadCamera';
import type { SimulatorViewHandle } from '../../simulator/simulatorViewRegistry';
import { useFoldSpreadView } from './useFoldSpreadView';
import { setDiagramFoldPresentation } from './foldStepActions';
import type { ConnectedSpreadView } from '../../layer-spread/view';
import type { SpreadPresentation } from '../../layer-spread/presentation';
import { type FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { Mat3 } from '@treemaker/origami-simulator';
import type { DiagramTurnModelInput } from '../../analytics';
import type { LayerSpreadOptions } from '../../cp-workspace/folded/foldedLayerSpread';
import {
  spreadSliderEdit,
  spreadValuesHold,
  type LayerSpreadDrag,
  type SpreadSlider,
} from '../../cp-workspace/folded/layerSpreadControls';
import {
  withSpreadField,
  type LayerSpreadEdit,
} from '../../cp-workspace/folded/layerSpreadSettings';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { loadedFold, loadFold } from '../../workspaces/foldGateway';
import {
  buildDiagramLinkedPoseActions,
  buildDiagramSpreadControls,
  type DiagramLinkedPoseAction,
  type DiagramLinkedPoseState,
} from '../actions/diagramLinkedPoseActions';
import { withCarriedAnnotations } from '../annotate/annotationCarry';
import {
  spreadFailedOf,
  type DiagramFoldStepSource,
  type DiagramScenePicture,
  type DiagramStep,
} from '../document/diagramDocument';
import type { CapturedPicture } from '../capture/captureFolded';
import type { FoldStepCaptureInput } from './foldStepCapture';
import { spreadDiagramFoldStep, turnDiagramFoldStepTo } from './foldStepActions';
import { storedTurnOf, type DiagramStepTurn } from '../capture/stepTurn';
import { useEqualOpeningUpdate, type EqualOpeningUpdate } from '../capture/useEqualOpeningUpdate';
import { useFoldStep3dPose } from './useFoldStep3dPose';
import type { DiagramPoseSpatialView } from '../capture/poseController';
import type { SpatialSpreadAmount } from '../capture/useSpatialSpreadAmount';

/**
 * Pose for a Diagram step linked to a Fold step (plan D17), beyond the
 * toolbar's turns: its flat fold's layers spread (Phase 13) — Spread Layers
 * on or off, its kind and values, the rows the linked pattern's Pose section
 * lays out — and its turn to any angle. Each is a capture from the step's
 * Fold state (`foldStepActions.ts`), one undo step, and none changes the
 * link's status: a pose is not an edit upstream.
 *
 * A slider's drag shows the picture before it is committed, as a linked
 * pattern's does: the states the picture is made from are read once from the
 * Fold session as the drag starts, and each move draws the picture again
 * from them with no call to the engine; the drag's end captures it. The Step
 * pane, which has the sliders, and the step detail, which shows the picture,
 * each call this; the drag and what it is drawn from are shared between them.
 * Reading them is Fold's code (`foldGateway`), loaded as the first drag
 * starts: until it has been read there is nothing to draw from.
 *
 * Null for a step that is not a Fold step's.
 */
export interface DiagramFoldStepPose {
  /**
   * The toolbar's verbs for a picture its live view turns: a flat fold seen
   * in perspective, or a 3D state (`useFoldStep3dPose`); null for any other.
   */
  viewActions: DiagramLinkedPoseAction[] | null;
  registerLiveView: (view: SimulatorViewHandle) => () => void;
  /** A 3D state's live view, once read from the Fold session; null for any other picture. */
  spatial: DiagramPoseSpatialView | null;
  /** A 3D state's default view's orient, which Turn Model turns the model from (`useFoldStep3dPose`). */
  rest: Mat3 | undefined;
  /** Turn Model's rings are up on a 3D state's live view, and its angles take a turn. */
  turnModel: boolean;
  /** A 3D state's spread Amount while its layers are spread; null otherwise. */
  spatialAmount: SpatialSpreadAmount | null;
  connected: ConnectedSpreadView | null;
  connectedPreparing: boolean;
  connectedSpread: import('@oristudio/layer-spread').ConnectedSpread | null;
  setPresentation: (kind: SpreadPresentation['kind']) => Promise<void>;
  presentationHeld: boolean;
  /**
   * Update, for a flat picture's Default spread saved before the shared scale;
   * null for any other. A 3D picture has none here: its gain is measured on
   * its view, which only the open Pose holds (`useFoldStep3dPose`).
   */
  equalOpening: EqualOpeningUpdate | null;
  /** The live view moved; `turned` says what of Turn Model's turned the model into it, for its count. */
  onCamera: (camera: FoldedFigureCamera, turned?: DiagramTurnModelInput) => void;
  /** A drag of a 3D state's live view began or let go: no orbit is captured while one is held. */
  onOrbitGesture: (active: boolean) => void;
  onReveal: (reveal: [number, number]) => void;
  /** Spread Layers, the pose verb: absent unless the step shows a flat fold. */
  spreadToggle: DiagramLinkedPoseAction | undefined;
  /** The spread's kind and values while the layers are spread; null while they are not. */
  spread: LayerSpreadDrag | null;
  /**
   * Its crease pattern's or flat fold's turn, for the Rotation slider: a drag
   * drawn from the states read for it, committed once; null for a step drawn
   * any other way.
   */
  turn: DiagramStepTurn | null;
  /** The step as a slider's drag shows it, for the detail to show in its place; null when nothing is previewed. */
  preview: DiagramStep | null;
}

/** A spread slider's drag in progress. */
interface FoldSpreadDrag {
  kind: 'spread';
  stepId: string;
  /** Which picture the drag is of: a new capture of the step ends it. */
  key: string;
  /** Each slider dragged and where to, the newest last: the step's spread with each applied is what it shows. */
  slides: Map<SpreadSlider | 'reveal', LayerSpreadEdit>;
  /** The spread shown. */
  spread: LayerSpreadOptions;
  /** The picture drawn with it; null until what it is drawn from is read. */
  picture: DiagramScenePicture | null;
}

/** A drag of the Rotation slider in progress. */
interface FoldTurnDrag {
  kind: 'turn';
  stepId: string;
  /** Which picture the drag is of: a new capture of the step ends it. */
  key: string;
  /** The turn shown, as the slider shows it: (−180°, 180°]. */
  turn: number;
  /** The picture drawn at it; null until what it is drawn from is read, or for a Default spread's live view. */
  picture: DiagramScenePicture | null;
}

/** The drag in progress, if any: one at a time, wherever its slider is. */
type FoldDrag = FoldSpreadDrag | FoldTurnDrag;

let drag: FoldDrag | null = null;
const listeners = new Set<() => void>();
/** A flat fold's perspective captures as it always did: its view's drags are not followed. */
const noGesture = () => {};
let endSession: (() => void) | null = null;
/** What each step's picture is drawn from, by {@link pictureKey}: read once a drag starts. */
const inputs = new Map<string, FoldStepCaptureInput | 'reading'>();

function publish(next: FoldDrag | null): void {
  drag = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  endSession ??= registerCanvasSessionEnder(() => publish(null));
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      endSession?.();
      endSession = null;
      drag = null;
    }
  };
}

/** Which picture a Fold step shows: its state and moment — and a run's last step — which a pose leaves as they are. */
function pictureKey(stepId: string, source: DiagramFoldStepSource): string {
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

/** A captured picture as a scene a preview shows; null for none, or one kept as a drawing. */
function scenePictureOf(captured: CapturedPicture | null): DiagramScenePicture | null {
  return captured?.kind === 'picture' && captured.picture.kind === 'scene'
    ? captured.picture
    : null;
}

/**
 * The picture `source` would show with `spread`, from what it is drawn from;
 * null when that is not read yet. The picture alone, as every preview draws
 * it: the step's marks are laid once, by the capture the drag's end makes.
 */
function drawWith(
  key: string,
  source: DiagramFoldStepSource,
  spread: LayerSpreadOptions
): DiagramScenePicture | null {
  if (spread.kind === 'connected') return null;
  const input = inputs.get(key);
  // An input is only ever read once Fold's code has loaded (`readInput`).
  const fold = loadedFold();
  // A state that went 3D since is not drawn flat: the drag's end captures it in 3D.
  if (
    !fold ||
    !input ||
    input === 'reading' ||
    source.render.mode !== 'folded-flat' ||
    input.picture.shown.spatial
  )
    return null;
  return scenePictureOf(fold.foldStepCapturedPicture(input.picture, { ...source.render, spread }));
}

/**
 * The picture `source` would show turned to `turn`, from what it is drawn
 * from, the picture alone as {@link drawWith}'s: null when that is not read
 * yet, for a state that went 3D since, or for a Default spread, whose live
 * view turns itself.
 */
function drawTurned(
  key: string,
  source: DiagramFoldStepSource,
  turn: number
): DiagramScenePicture | null {
  const { render } = source;
  if (render.mode !== 'crease-pattern' && render.mode !== 'folded-flat') return null;
  if (render.mode === 'folded-flat' && render.spread?.kind === 'connected') return null;
  const input = inputs.get(key);
  const fold = loadedFold();
  if (!fold || !input || input === 'reading') return null;
  return scenePictureOf(
    fold.foldStepCapturedPicture(input.picture, { ...render, rotationDeg: storedTurnOf(turn) })
  );
}

/**
 * Commit the drag of `key`'s picture: each slider's newest value, captured
 * once the captures before it land, so none is refused as busy. The preview
 * comes down once it has landed, unless a newer drag began meanwhile.
 */
function commitDrag(key: string, stepId: string): void {
  const ended = drag?.key === key && drag.kind === 'spread' ? drag : null;
  if (!ended) return;
  const edits = [...ended.slides.values()];
  // Enqueue now, so document/history guards refer to the gesture's document.
  void Promise.all(edits.map((edit) => spreadDiagramFoldStep(stepId, edit))).finally(() => {
    if (drag === ended) publish(null);
  });
}

/** How many steps' pictures are kept to draw drags from: the few a session poses. */
const INPUTS_KEPT = 8;

/** Read what the step's picture is drawn from, once, and draw the drag again with it when it comes. */
function readInput(key: string, source: DiagramFoldStepSource, t: TFunction): void {
  if (inputs.has(key)) return;
  // The oldest let go first: a Map keeps the order its keys came in.
  if (inputs.size >= INPUTS_KEPT) inputs.delete(inputs.keys().next().value!);
  inputs.set(key, 'reading');
  void loadFold()
    .then((fold) => {
      const session = fold.foldSession();
      const release = session.retain();
      return fold.readFoldStepCapture(session, source, t).finally(release);
    })
    .then((read) => {
      if (read.status !== 'ready') {
        inputs.delete(key);
        return;
      }
      inputs.set(key, read.input);
      if (drag?.key === key) {
        publish(
          drag.kind === 'spread'
            ? { ...drag, picture: drawWith(key, source, drag.spread) }
            : { ...drag, picture: drawTurned(key, source, drag.turn) }
        );
      }
    })
    .catch(() => inputs.delete(key));
}

/** The step's Fold source, if it is a Fold step's and this build may pose it. */
function foldSource(step: DiagramStep | null): DiagramFoldStepSource | null {
  return step && !step.unknown && step.source?.kind === 'fold-step' ? step.source : null;
}

export function useDiagramFoldStepPose(
  step: DiagramStep | null,
  live = false
): DiagramFoldStepPose | null {
  const { t } = useTranslation();
  const camera = useFoldSpreadCamera(step, live);
  const spatial3d = useFoldStep3dPose(step, live);
  const source = foldSource(step);
  // Layers its Default spread could not take: no live view to solve for again, only the picture it keeps.
  const spreadFailed = spreadFailedOf(step?.picture);
  const {
    view: connected,
    preparing,
    solved,
  } = useFoldSpreadView(spreadFailed ? null : source, live);
  const stepId = source ? step!.id : null;
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const busy = useWorkspaceStore(
    (state) => stepId !== null && Object.hasOwn(state.diagramCaptures, stepId)
  );
  const blockingCapture = useWorkspaceStore(
    (state) => stepId !== null && state.diagramCaptures[stepId]?.blocksPose === true
  );
  const connectedPreparing = live && (blockingCapture || preparing);
  const assets = useWorkspaceStore((state) => state.diagram?.assets);
  const dragged = useSyncExternalStore(subscribe, () => drag);
  const unknownMarks =
    step?.annotations.some((annotation) => annotation.unknown !== undefined) ?? false;
  const key = source && stepId ? pictureKey(stepId, source) : null;
  // A drag of this picture: one of another step, or of this step before a
  // capture changed what it shows, is not this one's.
  const ours = dragged && dragged.key === key ? dragged : null;

  const poseState = useMemo(
    (): DiagramLinkedPoseState | null =>
      source
        ? {
            render: source.render,
            readOnly,
            busy,
            solutions: null,
            // A flat fold drawn see-through has no layers to spread.
            seeThrough: source.render.mode === 'folded-flat' && step?.picture?.kind === 'fixed',
            spreadFailed,
          }
        : null,
    [source, readOnly, busy, step?.picture?.kind, spreadFailed]
  );

  const annotationsHint = t(
    'panels:diagram.pose.annotationsHint',
    'Its annotations were made with a newer Ori Studio, which could not turn with it'
  );
  const spreadToggle = useMemo((): DiagramLinkedPoseAction | undefined => {
    if (!poseState || stepId === null || poseState.render.mode !== 'folded-flat') return undefined;
    const toggle = buildDiagramLinkedPoseActions(poseState, {
      t,
      pose: () => void spreadDiagramFoldStep(stepId, { verb: 'spread-layers' }),
    }).find((action) => action.id === 'spread-layers');
    // Marks a newer build made could not go with the paper.
    return toggle && unknownMarks
      ? { ...toggle, disabled: true, waiting: false, hint: annotationsHint }
      : toggle;
  }, [poseState, stepId, t, unknownMarks, annotationsHint]);

  const spread = useMemo((): LayerSpreadDrag | null => {
    if (!poseState || !source || stepId === null || key === null) return null;
    const controls = buildDiagramSpreadControls(
      poseState,
      ours?.kind === 'spread' ? ours.spread : null,
      {
        t,
        kind: (kind) => void spreadDiagramFoldStep(stepId, { verb: 'spread-kind', kind }),
        direction: (toward) =>
          void spreadDiagramFoldStep(stepId, { verb: 'spread-direction', toward }),
        keep: (keep) => void spreadDiagramFoldStep(stepId, { verb: 'spread-keep', keep }),
      }
    );
    if (!controls) return null;
    const held = spreadValuesHold(controls).disabled || unknownMarks;
    return {
      ...controls,
      ...(unknownMarks ? { disabled: true, hint: annotationsHint } : {}),
      start: () => {
        if (held) return false;
        // Default already has its prepared live renderer; only legacy previews need this snapshot.
        if (controls.spread.kind !== 'connected') readInput(key, source, t);
        return true;
      },
      preview: (slider, value) => {
        const stored = source.render.mode === 'folded-flat' ? source.render.spread : undefined;
        if (held || !stored) return;
        if (stored.kind !== 'connected') readInput(key, source, t);
        const slides = new Map(drag?.key === key && drag.kind === 'spread' ? drag.slides : []);
        slides.delete(slider);
        slides.set(slider, spreadSliderEdit(slider, stored.kind, value));
        const shown = [...slides.values()].reduce(withSpreadField, stored);
        publish({
          kind: 'spread',
          stepId,
          key,
          slides,
          spread: shown,
          picture: drawWith(key, source, shown),
        });
      },
      previewReveal: (reveal) => {
        const stored = source.render.mode === 'folded-flat' ? source.render.spread : undefined;
        if (held || stored?.kind !== 'connected') return;
        const slides = new Map(drag?.key === key && drag.kind === 'spread' ? drag.slides : []);
        slides.delete('reveal');
        slides.set('reveal', { verb: 'spread-reveal', reveal });
        const shown = [...slides.values()].reduce(withSpreadField, stored);
        publish({ kind: 'spread', stepId, key, slides, spread: shown, picture: null });
      },
      commit: () => commitDrag(key, stepId),
    };
  }, [poseState, source, stepId, key, ours, t, unknownMarks, annotationsHint]);

  const preview = useMemo((): DiagramStep | null => {
    if (!step || !source || !ours?.picture) return null;
    if (ours.kind === 'turn') {
      if (source.render.mode !== 'crease-pattern' && source.render.mode !== 'folded-flat')
        return null;
      const render = { ...source.render, rotationDeg: storedTurnOf(ours.turn) };
      // Its marks on the paper they lie on, as they will be once the turn is committed.
      return withCarriedAnnotations(
        step,
        { ...step, source: { ...source, render }, picture: ours.picture },
        assets ?? {}
      );
    }
    if (source.render.mode !== 'folded-flat') return null;
    const shown: DiagramStep = {
      ...step,
      source: { ...source, render: { ...source.render, spread: ours.spread } },
      picture: ours.picture,
    };
    // Its marks on the paper they lie on, as they will be once it is captured.
    return withCarriedAnnotations(step, shown, assets ?? {});
  }, [step, source, ours, assets]);

  const flat = source?.render.mode === 'folded-flat' ? source.render : null;
  const { cancelCamera } = camera;
  const setPresentation = useCallback(
    (kind: SpreadPresentation['kind']) => {
      cancelCamera();
      if (!stepId || readOnly || unknownMarks) return Promise.resolve();
      return setDiagramFoldPresentation(stepId, kind);
    },
    [stepId, readOnly, unknownMarks, cancelCamera]
  );
  // A 3D state's view is its own; a flat fold's perspective the spread camera's.
  const onCamera = spatial3d ? spatial3d.onCamera : camera.onCamera;
  const onOrbitGesture = spatial3d ? spatial3d.onOrbitGesture : noGesture;
  const registerLiveView = spatial3d ? spatial3d.registerLiveView : camera.registerLiveView;
  const viewActions = camera.actions ?? spatial3d?.actions ?? null;
  const spatialView = spatial3d?.spatial ?? null;
  const spatialAmount = spatial3d?.spatialAmount ?? null;
  const rest = spatial3d?.rest;
  const turnModel = spatial3d?.turnModel ?? false;
  const onReveal = useCallback(
    (reveal: [number, number]) => {
      if (!spread || !spread.start()) return;
      spread.previewReveal(reveal);
      spread.commit();
    },
    [spread]
  );
  const connectedSpread =
    ours?.kind === 'spread' && ours.spread.kind === 'connected'
      ? ours.spread
      : flat?.spread?.kind === 'connected'
        ? flat.spread
        : null;
  const applyEqualOpening = useCallback(
    (amount: number) => {
      if (stepId === null || readOnly || unknownMarks) return Promise.resolve(false);
      return spreadDiagramFoldStep(stepId, { verb: 'spread-equal-opening', amount });
    },
    [stepId, readOnly, unknownMarks]
  );
  // Measured from the open Pose's solve, which the Step pane beside it does not hold itself.
  const equalOpening = useEqualOpeningUpdate(
    source?.render.mode === 'folded-flat' ? source.render : null,
    solved,
    { blocked: readOnly || unknownMarks || spreadFailed, busy },
    applyEqualOpening
  );

  const turn = useMemo((): DiagramStepTurn | null => {
    if (!source || stepId === null || key === null) return null;
    if (source.render.mode !== 'crease-pattern' && source.render.mode !== 'folded-flat')
      return null;
    const held = readOnly || unknownMarks;
    const connectedFlat =
      source.render.mode === 'folded-flat' && source.render.spread?.kind === 'connected';
    const ended = () => {
      if (drag?.key === key && drag.kind === 'turn') publish(null);
    };
    return {
      held,
      preview: (degrees) => {
        if (held) return;
        // A Default spread has its prepared live renderer; anything else is drawn from the states read once.
        if (!connectedFlat) readInput(key, source, t);
        publish({
          kind: 'turn',
          stepId,
          key,
          turn: degrees,
          picture: drawTurned(key, source, degrees),
        });
      },
      commit: async (degrees, turnedBy) => {
        if (held) return;
        const asked = drag;
        await turnDiagramFoldStepTo(stepId, degrees, turnedBy);
        // Down once it has landed, unless a newer drag began meanwhile.
        if (drag === asked) ended();
      },
      cancel: ended,
      previewed: ours?.kind === 'turn' ? ours.turn : null,
      // A Fold step holds no fold to read: its stops are its picture's.
      measured: null,
    };
  }, [source, stepId, key, readOnly, unknownMarks, t, ours]);

  return useMemo(
    () =>
      source
        ? {
            viewActions,
            registerLiveView,
            spatial: spatialView,
            rest,
            turnModel,
            spatialAmount,
            connected,
            connectedPreparing,
            connectedSpread,
            setPresentation,
            presentationHeld: readOnly || unknownMarks || spreadFailed,
            equalOpening,
            onCamera,
            onOrbitGesture,
            onReveal,
            spreadToggle,
            spread,
            turn,
            preview,
          }
        : null,
    [
      viewActions,
      registerLiveView,
      spatialView,
      rest,
      turnModel,
      spatialAmount,
      connected,
      connectedPreparing,
      connectedSpread,
      setPresentation,
      equalOpening,
      onCamera,
      onOrbitGesture,
      onReveal,
      source,
      spreadToggle,
      spread,
      turn,
      readOnly,
      unknownMarks,
      spreadFailed,
      preview,
    ]
  );
}
