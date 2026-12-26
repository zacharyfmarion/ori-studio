import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { CameraUniforms } from '@treemaker/origami-simulator';
import {
  trackSimulatorPinnedFoldMoved,
  trackSimulatorPinRemoved,
  trackSimulatorPinsCleared,
  trackSimulatorPinsEdited,
  trackSimulatorSolverRecovered,
  trackSimulatorToolOptionChanged,
  trackSimulatorToolSelected,
  type SimulatorPinsClearSource,
  type SimulatorToolOptionSource,
  type SimulatorToolSelectSource,
} from '../analytics';
import { reportError } from '../monitoring';
import { SIMULATE_TOOL_STATE } from './simulateToolState';
import type { SimulatorToolVerbs } from './tools/actions';
import { RESTING_SIMULATOR_TOOL, simulatorTool } from './tools/catalog';
import { pickQueryFor, pinIntentFor, pullIntentFor } from './tools/intents';
import {
  applyPinPick,
  EMPTY_PIN_SET,
  pinPickOutcome,
  pinSetOf,
  pinSetsEqual,
  type PinSet,
} from './tools/pinSet';
import type {
  CssSize,
  SimulatorGesture,
  SimulatorIntent,
  SimulatorToolDefinition,
  SimulatorToolId,
  SimulatorToolNotice,
  SimulatorToolOptionId,
  SimulatorToolsView,
} from './tools/types';
import type {
  SimulatorHandChange,
  SimulatorToolState,
  SimulatorToolSurface,
} from './tools/toolState';
import { EMPTY_HIGHLIGHTS, faceTriangles, type SimulatorHighlights } from './canvas2dFrame';
import { classifySimulatorCallFailure, simulatorBackendTag } from './simulatorCallFailure';
import type { SimulatorPickQuery } from './pickQuery';
import type { SimulatorViewportHandle, SimulatorViewportToolInput } from './SimulatorViewport';
import type {
  SimulatorFrameView,
  SimulatorModelView,
  SimulatorRuntime,
} from './useSimulatorRuntime';
import type { SimulatorToolShortcutHandlers } from './useSimulatorShortcuts';
import { useSimulatorPull } from './useSimulatorPull';

/** The runtime calls the tools make. */
export interface SimulatorToolsRuntime {
  model: SimulatorModelView | null;
  gpuActive: boolean;
  pickFaces: SimulatorRuntime['pickFaces'];
  setPinnedFaces: SimulatorRuntime['setPinnedFaces'];
  setEmphasizedFaces: SimulatorRuntime['setEmphasizedFaces'];
  beginPull: SimulatorRuntime['beginPull'];
  movePull: SimulatorRuntime['movePull'];
  endPull: SimulatorRuntime['endPull'];
  releasePose: SimulatorRuntime['releasePose'];
}

/** What every host hands the tools: its runtime, and its canvas's half of a gesture. */
export interface SimulatorToolHostOptions {
  runtime: SimulatorToolsRuntime;
  /** Tools act only on a simulation that is ready. */
  ready: boolean;
  /** The canvas-2D path's own pick, from the frame it drew; null without one. */
  pickDrawn: (query: SimulatorPickQuery) => number[] | null;
  /** The camera of the canvas-2D path's last frame, for a pull; null without one. */
  drawnCamera: () => CameraUniforms | null;
  /** Abandon a gesture in flight on the canvas. True when there was one. */
  cancelGesture: () => boolean;
}

export interface UseSimulatorToolsOptions extends SimulatorToolHostOptions {
  /** The fold revision, which pins are scoped to. */
  revision: number;
  /** Which source is simulated: a segment, or the whole pattern. */
  sourceKey: string;
}

export interface UseSimulatorToolBindingOptions<Scope> extends SimulatorToolHostOptions {
  /**
   * Where the tool in hand, the options and the pins are kept. Stable for the
   * life of the host: a new one re-subscribes.
   */
  state: SimulatorToolState<Scope>;
  /**
   * What the pins belong to now. A model is bound to the scope current when it
   * arrives, so a scope that changes before its model lands never has its pins
   * read against the model still on screen. Compared by nothing: a new object
   * each render is fine.
   */
  scope: Scope;
  /** Which host this is, as the tools' analytics events say it. */
  surface: SimulatorToolSurface;
  /**
   * What the hand did to the paper, once the worker has answered; see
   * {@link SimulatorHandChange}. Read when the answer arrives, so it need not
   * be stable.
   */
  onHandChange?: (change: SimulatorHandChange) => void;
  /**
   * Where a new model's pins come from.
   * - `'scope'`, the default (Simulate): the pins its scope holds in the port,
   *   sent to the worker if there are any.
   * - `'restored'` (Pose): the pins and pose its load restored
   *   (`model.restored`), or none when it restored nothing or the shape no
   *   longer fits. They are adopted as {@link SimulatorTools.adoptRestored}
   *   adopts them, so the port's pins from before the load are replaced,
   *   never sent.
   */
  pinsOnLoad?: 'scope' | 'restored';
}

/** What a restore put back on the paper: `SimulatorShapeRestore` when it fitted. */
export interface SimulatorRestoredHand {
  pins: readonly number[];
  posed: boolean;
}

const NOTHING_RESTORED: SimulatorRestoredHand = { pins: EMPTY_PIN_SET, posed: false };

export interface SimulatorTools {
  view: SimulatorToolsView;
  tool: SimulatorToolDefinition;
  /** The faces pinned on the model on screen. */
  pinned: PinSet;
  /** Whether the canvas takes tool input: a model is loaded and ready. */
  enabled: boolean;
  /** What the viewport needs to run the tool in hand. */
  toolInput: SimulatorViewportToolInput;
  /**
   * The pinned faces' tint and the pin a row of the window points at, for the
   * canvas-2D path; the worker draws its own.
   */
  highlights: SimulatorHighlights;
  verbs: SimulatorToolVerbs;
  shortcuts: SimulatorToolShortcutHandlers;
  /** Hand a canvas gesture to the tool in hand: a finished box or click, a step of a pull. */
  runGesture: (gesture: SimulatorGesture, surface: CssSize) => void;
  /** Every solver frame, for the notices that read the simulation. */
  observeFrame: (frame: SimulatorFrameView) => void;
  /**
   * Take what a restore put back (`restoreShape`'s answer) as what the paper
   * holds: its pins go in the port, and the paper counts as posed or not, at
   * once. The worker already has them, so nothing is sent, no hand change is
   * reported and nothing is tracked; the next pin edit sends the whole set as
   * usual. A pick aimed before it whose turn or answer comes after it is
   * dropped: the paper it was aimed at is gone. `{ pins: [], posed: false }`
   * adopts nothing, as Reset and Fold Again need. For the model on screen;
   * nothing without one.
   */
  adoptRestored: (restored: SimulatorRestoredHand) => void;
}

/**
 * Above this strain in a settled frame with pins set, the window says the pins
 * are pulling against each other.
 *
 * Settled frames only, because a fold's transients are no evidence: the bird
 * base peaks at 0.11 folding with nothing pinned and at 0.14 with one face
 * pinned, and settles at 0 both times. Pins that hold faces on both sides of a
 * crease the fold needs settle it at 0.087 to 0.107; the plan's spike settled
 * the kabuto at 0.064 under an ordinary pin and 0.226 over-constrained.
 */
export const PIN_STRAIN_NOTICE_THRESHOLD = 0.08;
/** A settled frame under this takes the notice down, so it cannot flicker at the line. */
const PIN_STRAIN_NOTICE_CLEAR = 0.06;

/** How far the fold target has to move from where it was when the pins changed. */
const PINNED_FOLD_MOVE_PERCENT = 1;

/** Each option as the analytics event names it: the tool it belongs to, and itself. */
const OPTION_EVENT: Record<
  SimulatorToolOptionId,
  { tool: SimulatorToolId; option: 'through-layers' }
> = {
  pinThroughLayers: { tool: 'pin', option: 'through-layers' },
};

/**
 * The model on screen and the scope it was loaded for: in Simulate, the fold
 * revision and the source.
 *
 * Paired because they change at different moments: a segment switch changes
 * the source at once and the model only when its load lands. Reading the new
 * source's pins against the old model would pin the wrong faces on it.
 */
interface BoundModel<Scope> {
  model: SimulatorModelView;
  scope: Scope;
}

/**
 * The notices after one solver frame, or the same array when nothing changed
 * so the caller can skip a render it does not need. Only `reset` is news: an
 * `arrest` keeps the fold where it is, and the strain that caused it raises
 * the strain notice on its own once the model settles.
 */
export function nextPinNotices(
  current: readonly SimulatorToolNotice[],
  frame: Pick<SimulatorFrameView, 'recovered' | 'maxStrain' | 'converged'>
): readonly SimulatorToolNotice[] {
  let next = current;
  if (frame.recovered === 'reset' && !next.includes('recovered')) next = [...next, 'recovered'];
  if (!frame.converged) return next;
  if (frame.maxStrain > PIN_STRAIN_NOTICE_THRESHOLD) {
    if (!next.includes('strained')) next = [...next, 'strained'];
  } else if (frame.maxStrain < PIN_STRAIN_NOTICE_CLEAR && next.includes('strained')) {
    next = next.filter((notice) => notice !== 'strained');
  }
  return next;
}

/** The calls the tools make, out of a host's runtime. */
export function simulatorToolsRuntime(runtime: SimulatorRuntime): SimulatorToolsRuntime {
  return {
    model: runtime.model,
    gpuActive: runtime.gpuActive,
    pickFaces: runtime.pickFaces,
    setPinnedFaces: runtime.setPinnedFaces,
    setEmphasizedFaces: runtime.setEmphasizedFaces,
    beginPull: runtime.beginPull,
    movePull: runtime.movePull,
    endPull: runtime.endPull,
    releasePose: runtime.releasePose,
  };
}

/**
 * The viewport's half of a tool gesture, through a host's ref to it: read when
 * a tool calls, so a viewport mounted after the tools still answers.
 */
export function useViewportToolHooks(
  viewportRef: RefObject<SimulatorViewportHandle | null>
): Pick<SimulatorToolHostOptions, 'pickDrawn' | 'drawnCamera' | 'cancelGesture'> {
  return useMemo(
    () => ({
      pickDrawn: (query) => viewportRef.current?.pickDrawnFaces(query) ?? null,
      drawnCamera: () => viewportRef.current?.drawnCamera() ?? null,
      cancelGesture: () => viewportRef.current?.cancelToolGesture() ?? false,
    }),
    [viewportRef]
  );
}

/**
 * The Simulate workspace's tools: the binding over the workspace slice, with
 * pins scoped to the fold revision and the source simulated.
 */
export function useSimulatorTools(options: UseSimulatorToolsOptions): SimulatorTools {
  const { revision, sourceKey, ...host } = options;
  return useSimulatorToolBinding({
    ...host,
    state: SIMULATE_TOOL_STATE,
    scope: { revision, sourceKey },
    surface: 'simulate',
  });
}

/**
 * The simulator's tools, bound: the one place a tool has effects.
 *
 * Everything under `tools/` decides; this acts. It reads and writes the host's
 * tool state through its port (`tools/toolState.ts`), puts picks and pins to
 * the worker, keeps the worker's pins in step with the host's, says what went
 * wrong, and tells the host what the hand did once the worker has answered. A
 * panel composes what it returns and holds no tool logic of its own.
 *
 * **Pins.** The host holds the set the user asked for, per scope. The worker
 * holds the set it applied, per model. An effect keeps them in step: a new
 * model is sent its scope's pins (or adopts the ones its load restored; see
 * `pinsOnLoad`), and an edit is sent to the model on screen. When the worker
 * rejects a set, the host goes back to the last set the worker acknowledged,
 * so the tint never shows pins the paper does not have. A restore runs the
 * other way: the worker already holds its pins, and `adoptRestored` tells the
 * host.
 */
export function useSimulatorToolBinding<Scope>(
  options: UseSimulatorToolBindingOptions<Scope>
): SimulatorTools {
  const { t } = useTranslation();
  const { runtime, ready, state, scope } = options;

  // Wrapped rather than passed as they are, so a port whose methods use `this`
  // works, and keyed on the port alone, so a render subscribes nothing new.
  const subscribe = useCallback((listener: () => void) => state.subscribe(listener), [state]);
  const readSnapshot = useCallback(() => state.getSnapshot(), [state]);
  const { activeToolId, options: toolOptions } = useSyncExternalStore(subscribe, readSnapshot);

  // Bound when a model arrives, to the scope current at that moment; see
  // `BoundModel`. Derived during render, React's pattern for state that follows
  // a prop, so no render ever sees a model paired with another scope.
  const [bound, setBound] = useState<BoundModel<Scope> | null>(null);
  if ((bound?.model ?? null) !== runtime.model) {
    setBound(runtime.model ? { model: runtime.model, scope } : null);
  }

  const readPinned = useCallback(
    () => (bound ? state.getPins(bound.scope) : EMPTY_PIN_SET),
    [state, bound]
  );
  const pinned = useSyncExternalStore(subscribe, readPinned);
  const [notices, setNotices] = useState<readonly SimulatorToolNotice[]>([]);
  const pull = useSimulatorPull({
    runtime,
    model: bound?.model ?? null,
    ready,
    pinnedCount: pinned.length,
    drawnCamera: options.drawnCamera,
    surface: options.surface,
    onHandChange: options.onHandChange,
  });
  const { run: runPull, springBack, posed, adoptPosed, observeFrame: observePullFrame } = pull;

  // Notices describe the pins they were raised for, so a new set or a new model
  // starts without any.
  const [noticesFor, setNoticesFor] = useState<{
    pinned: PinSet;
    model: SimulatorModelView | null;
  }>({
    pinned,
    model: runtime.model,
  });
  if (noticesFor.pinned !== pinned || noticesFor.model !== runtime.model) {
    setNoticesFor({ pinned, model: runtime.model });
    if (notices.length > 0) setNotices([]);
  }

  // The pin a row of the window points at, drawn over every layer so a face
  // pinned under others can be found. Dropped the moment it is no longer
  // pinned: a row removed under the pointer never says the pointer left it.
  const [emphasized, setEmphasized] = useState<number | null>(null);
  if (emphasized !== null && !pinned.includes(emphasized)) setEmphasized(null);

  // What the callbacks below read. Assigned in an effect rather than during
  // render, which React may discard.
  const live = useRef({ options, bound, activeToolId, toolOptions, pinned, notices, t });
  useEffect(() => {
    live.current = { options, bound, activeToolId, toolOptions, pinned, notices, t };
  });

  // The worker's copy. `faces` is the set it last acknowledged for `model`, or
  // the set a restore put there (`adopt`).
  const heldRef = useRef<{ model: SimulatorModelView; faces: PinSet } | null>(null);
  // The model the worker last dropped unknown ids for, so it is reported once.
  const droppedForRef = useRef<SimulatorModelView | null>(null);
  const { setPinnedFaces, setEmphasizedFaces, gpuActive } = runtime;

  // What the frames have said, for the events that read them: where the fold
  // target was when the pins last changed, and which recoveries this model has
  // already reported.
  const framesRef = useRef<{
    pins: PinSet | null;
    lastFold: number | null;
    baseline: number | null;
    moved: boolean;
    model: SimulatorModelView | null;
    recovered: Set<string>;
  }>({
    pins: null,
    lastFold: null,
    baseline: null,
    moved: false,
    model: null,
    recovered: new Set(),
  });

  // Adoptions so far, so a pick aimed before one is dropped after it.
  const adoptionsRef = useRef(0);
  // The set last adopted, until the pins are next edited: no edit of the
  // user's, so the fold moving under it is not reported.
  const adoptedRef = useRef<PinSet | null>(null);

  const adopt = useCallback(
    (binding: BoundModel<Scope>, restored: SimulatorRestoredHand) => {
      const faces = pinSetOf(restored.pins);
      heldRef.current = { model: binding.model, faces };
      adoptionsRef.current += 1;
      adoptedRef.current = faces;
      framesRef.current.moved = true;
      const port = live.current.options.state;
      if (!pinSetsEqual(port.getPins(binding.scope), faces)) port.setPins(binding.scope, faces);
      adoptPosed(restored.posed);
    },
    [adoptPosed]
  );

  const pinsOnLoad = options.pinsOnLoad ?? 'scope';
  useEffect(() => {
    if (!bound) return;
    // The port has moved on since this render (an adoption, say), so the render
    // that shows its pins runs this again; acting now would send stale ones.
    if (state.getPins(bound.scope) !== pinned) return;
    const { model } = bound;
    const held = heldRef.current;
    if (held?.model === model) {
      if (pinSetsEqual(held.faces, pinned)) return;
    } else if (pinsOnLoad === 'restored') {
      // The new session holds what its load restored and nothing else; the
      // port's pins are from before it.
      const { restored } = model;
      adopt(bound, restored && restored !== 'mismatch' ? restored : NOTHING_RESTORED);
      return;
    } else if (pinned.length === 0) {
      // A new session starts with nothing pinned, so there is nothing to send.
      heldRef.current = { model, faces: EMPTY_PIN_SET };
      return;
    }
    const faces = pinned;
    setPinnedFaces(faces, model).then(
      (outcome) => {
        // Null: the model was replaced before this reached it. The next model
        // is sent its own source's pins when it binds.
        if (outcome === null) return;
        heldRef.current = { model, faces };
        // Ids this model does not have. The rest of the set applied, so the user
        // has nothing to act on; but a pin that names a face its model lacks
        // means ids crossed models somewhere, which is a bug worth seeing once.
        if (outcome.dropped > 0 && droppedForRef.current !== model) {
          droppedForRef.current = model;
          reportError(new Error('simulator pins named faces the model does not have'), {
            surface: 'simulator:pins',
            handled: true,
            tags: { backend: simulatorBackendTag(gpuActive), reason: 'unknown_face' },
          });
        }
        live.current.options.onHandChange?.({ kind: 'pins', faces });
      },
      (error: unknown) => {
        if (classifySimulatorCallFailure(error) === 'unexpected') {
          // The translator as of now: this settles long after the render.
          const { t } = live.current;
          toast.error(
            t('toasts:simulatorPins.updateFailed', "Couldn't pin those faces. Try again.")
          );
          reportError(error, {
            surface: 'simulator:pins',
            tags: { backend: simulatorBackendTag(gpuActive) },
          });
        }
        // Back to what the paper actually has, unless a newer set has already
        // replaced the one that failed: that one is on its way.
        if (!pinSetsEqual(state.getPins(bound.scope), faces)) return;
        const kept = heldRef.current?.model === model ? heldRef.current.faces : EMPTY_PIN_SET;
        state.setPins(bound.scope, kept);
      }
    );
  }, [bound, pinned, setPinnedFaces, gpuActive, state, pinsOnLoad, adopt]);

  const adoptRestored = useCallback(
    (restored: SimulatorRestoredHand) => {
      const binding = live.current.bound;
      if (binding) adopt(binding, restored);
    },
    [adopt]
  );

  // The worker's emphasis, for the GPU path; the canvas-2D path reads
  // `highlights`. A new model's renderer starts with none.
  const emphasisSentRef = useRef<{ model: SimulatorModelView; face: number | null } | null>(null);
  useEffect(() => {
    if (!bound || !gpuActive) return;
    const { model } = bound;
    const sent = emphasisSentRef.current;
    if ((sent?.model === model ? sent.face : null) === emphasized) return;
    emphasisSentRef.current = { model, face: emphasized };
    setEmphasizedFaces(emphasized === null ? [] : [emphasized], model).catch((error: unknown) => {
      // Nothing for the user to act on: the pin is still listed, and still pinned.
      if (classifySimulatorCallFailure(error) !== 'unexpected') return;
      reportError(error, {
        surface: 'simulator:pins',
        tags: { backend: simulatorBackendTag(true), reason: 'emphasis' },
      });
    });
  }, [bound, gpuActive, emphasized, setEmphasizedFaces]);

  // Picks run one at a time, so they apply in the order they were made even
  // when an earlier one is slower to answer.
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const executeIntent = useCallback(
    async (
      intent: SimulatorIntent,
      binding: BoundModel<Scope>,
      adoptions: number
    ): Promise<void> => {
      // The gesture was made on the picture of `binding`'s model. If another
      // has replaced it since, or a restore has moved its paper, the region no
      // longer means what was aimed at.
      const aimedElsewhere = () =>
        live.current.bound !== binding || adoptionsRef.current !== adoptions;
      if (aimedElsewhere()) return;
      const { options: current, t } = live.current;
      if (!current.ready) return;
      switch (intent.kind) {
        case 'pick-faces': {
          const query = pickQueryFor(intent);
          const onGpu = current.runtime.gpuActive;
          let picked: number[] | null;
          try {
            picked = onGpu ? await current.runtime.pickFaces(query) : current.pickDrawn(query);
          } catch (error) {
            if (classifySimulatorCallFailure(error) === 'unexpected') {
              toast.error(
                t(
                  'toasts:simulatorPins.pickFailed',
                  "Couldn't tell which faces are there. Try again."
                )
              );
              reportError(error, {
                surface: 'simulator:pick',
                tags: { backend: simulatorBackendTag(onGpu) },
              });
            }
            return;
          }
          // No frame to answer from, or a session gone while it was asked.
          if (picked === null) return;
          // And the paper may have been replaced while the worker answered.
          if (aimedElsewhere()) return;
          const before = current.state.getPins(binding.scope);
          const after = applyPinPick(before, picked, intent.mode);
          if (!pinSetsEqual(before, after)) {
            adoptedRef.current = null;
            current.state.setPins(binding.scope, after);
          }
          trackSimulatorPinsEdited({
            surface: current.surface,
            gesture: intent.gesture,
            mode: intent.mode,
            depth: intent.reach,
            outcome: pinPickOutcome(before, after, picked),
            pinnedCount: after.length,
          });
          return;
        }
      }
    },
    []
  );

  const runIntent = useCallback(
    (intent: SimulatorIntent) => {
      // Bound now, at the gesture, rather than when its turn in the queue comes.
      const binding = live.current.bound;
      if (!binding) return;
      const adoptions = adoptionsRef.current;
      const next = queueRef.current.then(() => executeIntent(intent, binding, adoptions));
      queueRef.current = next.catch(() => undefined);
    },
    [executeIntent]
  );

  const runGesture = useCallback(
    (gesture: SimulatorGesture, surface: CssSize) => {
      const { activeToolId: toolId, toolOptions: currentOptions } = live.current;
      const tool = simulatorTool(toolId);
      switch (tool.input) {
        case 'pick-faces':
          if (gesture.kind !== 'pull') runIntent(pinIntentFor(gesture, currentOptions, surface));
          return;
        case 'pull':
          if (gesture.kind === 'pull') runPull(pullIntentFor(gesture, surface));
          return;
        case 'orbit':
          // Orbit turns the camera in the viewport and finishes no gesture.
          return;
      }
    },
    [runIntent, runPull]
  );

  const selectTool = useCallback((id: SimulatorToolId, source: SimulatorToolSelectSource) => {
    const { state: tools, cancelGesture, surface } = live.current.options;
    if (tools.getSnapshot().activeToolId === id) return;
    // A box half drawn under one tool means nothing to the next.
    cancelGesture();
    tools.setActiveTool(id);
    trackSimulatorToolSelected({ surface, tool: id, source });
  }, []);

  const clearPins = useCallback((source: SimulatorPinsClearSource) => {
    const { bound: binding, options: current } = live.current;
    const before = binding ? current.state.getPins(binding.scope) : EMPTY_PIN_SET;
    if (!binding || before.length === 0) return;
    adoptedRef.current = null;
    current.state.setPins(binding.scope, EMPTY_PIN_SET);
    trackSimulatorPinsCleared({ surface: current.surface, source, pinnedCount: before.length });
  }, []);

  const removePin = useCallback((face: number) => {
    const { bound: binding, options: current } = live.current;
    if (!binding) return;
    const before = current.state.getPins(binding.scope);
    if (!before.includes(face)) return;
    const after = before.filter((pinnedFace) => pinnedFace !== face);
    current.state.setPins(binding.scope, after);
    trackSimulatorPinRemoved({ surface: current.surface, pinnedCount: after.length });
  }, []);

  // Each row says only for itself, so leaving one row never takes the emphasis
  // from another the pointer or the focus has already moved to.
  const emphasizePin = useCallback((face: number, on: boolean) => {
    setEmphasized((current) => (on ? face : current === face ? null : current));
  }, []);

  const setOption = useCallback(
    (id: SimulatorToolOptionId, value: boolean, source: SimulatorToolOptionSource) => {
      const { state: tools, surface } = live.current.options;
      if (tools.getSnapshot().options[id] === value) return;
      tools.setOption(id, value);
      trackSimulatorToolOptionChanged({ surface, ...OPTION_EVENT[id], value, source });
    },
    []
  );

  const exitTool = useCallback((): boolean => {
    if (live.current.options.cancelGesture()) return true;
    if (live.current.activeToolId === RESTING_SIMULATOR_TOOL) return false;
    selectTool(RESTING_SIMULATOR_TOOL, 'escape');
    return true;
  }, [selectTool]);

  // Called once per solver frame, so it compares before it sets: a frame that
  // changes nothing must not cost the panel a render.
  const observeFrame = useCallback(
    (frame: SimulatorFrameView) => {
      observePullFrame(frame);
      const { pinned: current, notices: shown, bound: binding, options: host } = live.current;
      const seen = framesRef.current;

      // Once per load per action, pinned or not: the guard used to act silently.
      const model = binding?.model ?? null;
      if (seen.model !== model) {
        seen.model = model;
        seen.recovered = new Set();
      }
      const recovered = frame.recovered ?? null;
      if (recovered && !seen.recovered.has(recovered)) {
        seen.recovered.add(recovered);
        trackSimulatorSolverRecovered({
          surface: host.surface,
          action: recovered,
          pinned: current.length > 0,
        });
      }

      // The first move of the fold target after a pin edit, once per pin set.
      if (seen.pins !== current) {
        seen.pins = current;
        seen.baseline = seen.lastFold;
        // A set the host adopted is no edit: nothing under it is news.
        const adopted = adoptedRef.current;
        seen.moved = adopted !== null && pinSetsEqual(adopted, current);
      }
      seen.lastFold = frame.foldPercent;
      if (
        current.length > 0 &&
        !seen.moved &&
        seen.baseline !== null &&
        Math.abs(frame.foldPercent - seen.baseline) >= PINNED_FOLD_MOVE_PERCENT
      ) {
        seen.moved = true;
        trackSimulatorPinnedFoldMoved({
          surface: host.surface,
          direction: frame.foldPercent > seen.baseline ? 'fold' : 'unfold',
          pinnedCount: current.length,
        });
      }

      if (current.length === 0) return;
      const next = nextPinNotices(shown, frame);
      if (next === shown) return;
      live.current.notices = next;
      setNotices(next);
    },
    [observePullFrame]
  );

  const verbs = useMemo<SimulatorToolVerbs>(
    () => ({ selectTool, clearPins, removePin, emphasizePin, setOption, springBack }),
    [selectTool, clearPins, removePin, emphasizePin, setOption, springBack]
  );

  const shortcuts = useMemo<SimulatorToolShortcutHandlers>(
    () => ({
      selectTool: (tool, source) => selectTool(tool, source),
      exitTool,
      clearPins: (source) => clearPins(source),
      togglePinThroughLayers: (source) =>
        setOption('pinThroughLayers', !live.current.toolOptions.pinThroughLayers, source),
      springBack: (source) => springBack(source),
    }),
    [selectTool, exitTool, clearPins, setOption, springBack]
  );

  const view = useMemo<SimulatorToolsView>(
    () => ({ activeToolId, pinned, options: toolOptions, notices, posed }),
    [activeToolId, pinned, toolOptions, notices, posed]
  );

  const tool = simulatorTool(activeToolId);
  const enabled = ready && bound !== null;
  // Pull pulls against the pins: with none, the cursor says so before a press.
  const refused = tool.input === 'pull' && pinned.length === 0;
  const toolInput = useMemo<SimulatorViewportToolInput>(
    () => ({ mode: tool.input, cursor: tool.cursor, enabled, refused, onGesture: runGesture }),
    [tool, enabled, refused, runGesture]
  );
  const boundModel = bound?.model ?? null;
  // Apart, so pointing at a row keeps the pinned set's identity: the canvas-2D
  // framing takes its anchor again whenever that changes.
  const pinnedTriangles = useMemo(() => faceTriangles(boundModel, pinned), [boundModel, pinned]);
  const emphasizedTriangles = useMemo(
    () => faceTriangles(boundModel, emphasized === null ? [] : [emphasized]),
    [boundModel, emphasized]
  );
  const highlights = useMemo<SimulatorHighlights>(
    () => ({
      ...EMPTY_HIGHLIGHTS,
      pinned: pinnedTriangles,
      emphasized: emphasizedTriangles,
    }),
    [pinnedTriangles, emphasizedTriangles]
  );

  return {
    view,
    tool,
    pinned,
    enabled,
    toolInput,
    highlights,
    verbs,
    shortcuts,
    runGesture,
    observeFrame,
    adoptRestored,
  };
}
