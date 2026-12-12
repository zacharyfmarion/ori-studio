import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { SimulatorViewportHandle } from '../../simulator/SimulatorViewport';
import type { CssSize, SimulatorGesture } from '../../simulator/tools/types';
import {
  useSimulatorToolActions,
  type SimulatorToolActions,
} from '../../simulator/useSimulatorToolActions';
import {
  simulatorToolsRuntime,
  useSimulatorToolBinding,
  useViewportToolHooks,
  type SimulatorTools,
} from '../../simulator/useSimulatorTools';
import type { SimulatorRuntime } from '../../simulator/useSimulatorRuntime';
import { createPoseToolState } from './poseToolState';

export interface UseDiagramSimulatedHandOptions {
  /** The step open in Pose: what its pins belong to. */
  stepId: string;
  /** Pose's runtime: the model the tools act on, and the calls they make. */
  runtime: SimulatorRuntime;
  /** Pose's viewport: its half of a gesture (`useViewportToolHooks`). */
  viewportRef: RefObject<SimulatorViewportHandle | null>;
  /** The tools act only while Pose's simulator is ready: not loading, not outdated. */
  ready: boolean;
  /**
   * The hands changed the paper, once the worker has said so: a pin edit
   * (Clear Pins too), a pull let go and kept, or Spring Back. Pose commits
   * each as one undo step at the rest it leads to. Read when it happens, so
   * it need not be stable.
   */
  commitAtRest: () => void;
  /** A pull left the hand: let go, abandoned, or cancelled. Read when it happens. */
  onPullEnd: () => void;
}

export interface DiagramSimulatedHand {
  /**
   * The bound tools: the canvas's `toolInput` and `highlights`, the view of
   * the tool in hand, the pins and the pose, the verbs and keys, and
   * `adoptRestored` for what a restore put back.
   */
  tools: SimulatorTools;
  /** Their descriptors: the rail, the phone's picker, the tool window, the menu's rows. */
  actions: SimulatorToolActions;
  /** Whether a pull is in the hand now: pressed, and not yet let go or abandoned. */
  pulling: () => boolean;
}

/**
 * The simulator's tools on a step shown as Simulated in Pose
 * (`implementation-plans/diagram-pose-simulator-tools.md`): Simulate's
 * binding over Pose's own port, composed as `SimulatorPanel` composes it.
 *
 * What is Pose's here: the pins and pose a load restored are adopted, never
 * sent again (`pinsOnLoad: 'restored'`), so a held shape stays held; Spring
 * Back is the Pose bar's, so the tool window leaves it out
 * (`springBackOnBar`), while Clear pins stays in the window, as Simulate has
 * it; and every hand change goes to `commitAtRest`, which is how the step
 * keeps what the hands did. The fold taking a pose back is not one: it is a
 * fold move, saved as Pose is left. A pull is tracked from its press to its
 * let-go, at the gesture, so Pose never captures under the pointer.
 */
export function useDiagramSimulatedHand({
  stepId,
  runtime,
  viewportRef,
  ready,
  commitAtRest,
  onPullEnd,
}: UseDiagramSimulatedHandOptions): DiagramSimulatedHand {
  // One port per view: each step's view is its own, keyed by the step.
  const [state] = useState(createPoseToolState);
  const viewportTools = useViewportToolHooks(viewportRef);
  const bound = useSimulatorToolBinding({
    runtime: simulatorToolsRuntime(runtime),
    ready,
    state,
    scope: stepId,
    surface: 'diagram-pose',
    pinsOnLoad: 'restored',
    ...viewportTools,
    onHandChange: (change) => {
      if (change.kind !== 'pose-ended') commitAtRest();
    },
  });
  const actions = useSimulatorToolActions(bound, { springBackOnBar: true });

  const onPullEndRef = useRef(onPullEnd);
  useEffect(() => {
    onPullEndRef.current = onPullEnd;
  });
  const pullingRef = useRef(false);
  // A model going down takes any pull with it, whether or not its end reaches the canvas.
  useEffect(() => {
    if (!ready) pullingRef.current = false;
  }, [ready]);
  const { runGesture: runBound, toolInput: boundInput } = bound;
  // Every gesture still goes to the binding; this only watches a pull come and go.
  const runGesture = useCallback(
    (gesture: SimulatorGesture, surface: CssSize) => {
      const ends =
        gesture.kind === 'pull' &&
        (gesture.phase === 'end' || gesture.phase === 'cancel') &&
        pullingRef.current;
      if (gesture.kind === 'pull' && gesture.phase === 'begin') pullingRef.current = true;
      if (ends) pullingRef.current = false;
      runBound(gesture, surface);
      if (ends) onPullEndRef.current();
    },
    [runBound]
  );
  const toolInput = useMemo(
    () => ({ ...boundInput, onGesture: runGesture }),
    [boundInput, runGesture]
  );
  const pulling = useCallback(() => pullingRef.current, []);

  return { tools: { ...bound, toolInput, runGesture }, actions, pulling };
}
