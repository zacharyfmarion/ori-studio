/**
 * Pose's tool state: the simulator tools' port (`simulator/tools/toolState.ts`)
 * for a step shown as Simulated in Pose
 * (`implementation-plans/diagram-pose-simulator-tools.md`, "Pose's port").
 *
 * - The tool in hand is the diagram slice's `diagramPoseSimulatorTool`, so
 *   picking Pin in Pose leaves Simulate's tool alone, and the slice says when
 *   it goes back to Orbit.
 * - The options (Select through all layers) are Simulate's device preference:
 *   one setting, two surfaces.
 * - The pins live here, with the open step. The step's stored shape is their
 *   durable record; these mirror what the worker holds, so they need no other
 *   home.
 */
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { WorkspaceState } from '../../store/workspaceStore/types';
import { EMPTY_PIN_SET, type PinSet } from '../../simulator/tools/pinSet';
import type { SimulatorToolSnapshot, SimulatorToolState } from '../../simulator/tools/toolState';

/** What Pose's pins are scoped to: the step open in Pose, by id. */
export type PoseToolScope = string;

/**
 * A port for one host's life: its own pins, and the snapshot as one object
 * until the tool in hand or the options change, as the binding needs.
 */
export function createPoseToolState(): SimulatorToolState<PoseToolScope> {
  let snapshot: SimulatorToolSnapshot | null = null;
  let pins: { scope: PoseToolScope; faces: PinSet } | null = null;
  const listeners = new Set<() => void>();

  const snapshotOf = (state: WorkspaceState): SimulatorToolSnapshot => {
    if (
      snapshot?.activeToolId !== state.diagramPoseSimulatorTool ||
      snapshot.options !== state.simulatorToolOptions
    ) {
      snapshot = {
        activeToolId: state.diagramPoseSimulatorTool,
        options: state.simulatorToolOptions,
      };
    }
    return snapshot;
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      // Only what the snapshot reads: the store changes for everything else.
      const unsubscribe = useWorkspaceStore.subscribe((state, previous) => {
        if (
          state.diagramPoseSimulatorTool !== previous.diagramPoseSimulatorTool ||
          state.simulatorToolOptions !== previous.simulatorToolOptions
        )
          listener();
      });
      return () => {
        listeners.delete(listener);
        unsubscribe();
      };
    },
    getSnapshot: () => snapshotOf(useWorkspaceStore.getState()),
    getPins: (scope) => (pins?.scope === scope ? pins.faces : EMPTY_PIN_SET),
    setPins(scope, faces) {
      pins = { scope, faces };
      for (const listener of [...listeners]) listener();
    },
    setActiveTool: (id) => useWorkspaceStore.getState().setDiagramPoseSimulatorTool(id),
    setOption: (id, value) => useWorkspaceStore.getState().setSimulatorToolOption(id, value),
  };
}
