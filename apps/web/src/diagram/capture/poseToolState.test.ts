import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { createPoseToolState } from './poseToolState';

beforeEach(() => {
  useWorkspaceStore.setState({
    diagramPoseSimulatorTool: 'orbit',
    simulatorActiveToolId: 'orbit',
    simulatorToolOptions: { pinThroughLayers: true },
  });
});

describe('createPoseToolState', () => {
  it('reads Pose’s tool and Simulate’s options as one object until either changes', () => {
    const port = createPoseToolState();
    const first = port.getSnapshot();
    expect(first).toEqual({ activeToolId: 'orbit', options: { pinThroughLayers: true } });

    // Nothing the tools read: the same object, so a subscriber does not render.
    useWorkspaceStore.setState({ selectedSegmentId: 3 });
    port.setPins('step-1', [2]);
    expect(port.getSnapshot()).toBe(first);

    // Pose's tool is the diagram slice's, and Simulate's stays where it was.
    port.setActiveTool('pin');
    const picked = port.getSnapshot();
    expect(picked).not.toBe(first);
    expect(picked.activeToolId).toBe('pin');
    expect(useWorkspaceStore.getState().diagramPoseSimulatorTool).toBe('pin');
    expect(useWorkspaceStore.getState().simulatorActiveToolId).toBe('orbit');

    // One preference on two surfaces: Select through all layers is Simulate's.
    port.setOption('pinThroughLayers', false);
    expect(port.getSnapshot().options.pinThroughLayers).toBe(false);
    expect(useWorkspaceStore.getState().simulatorToolOptions.pinThroughLayers).toBe(false);
  });

  it('keeps the open step’s pins, as the same array until they change', () => {
    const port = createPoseToolState();
    expect(port.getPins('step-1')).toEqual([]);
    port.setPins('step-1', [3, 4]);
    const pins = port.getPins('step-1');
    expect(pins).toEqual([3, 4]);
    expect(port.getPins('step-1')).toBe(pins);
    // Another step has none here: the view is the step's alone.
    expect(port.getPins('step-2')).toEqual([]);
    // Nothing in the workspace store: Simulate's pins are its own.
    expect(useWorkspaceStore.getState().simulatorPins.bySource).toEqual({});
    // A second host starts with none.
    expect(createPoseToolState().getPins('step-1')).toEqual([]);
  });

  it('tells a subscriber about its pins and what the snapshot reads, until it unsubscribes', () => {
    const port = createPoseToolState();
    const listener = vi.fn();
    const unsubscribe = port.subscribe(listener);
    port.setPins('step-1', [1]);
    expect(listener).toHaveBeenCalledTimes(1);
    useWorkspaceStore.getState().setDiagramPoseSimulatorTool('pull');
    expect(listener).toHaveBeenCalledTimes(2);
    useWorkspaceStore.getState().setSimulatorToolOption('pinThroughLayers', false);
    expect(listener).toHaveBeenCalledTimes(3);
    // A change the tools do not read.
    useWorkspaceStore.setState({ selectedSegmentId: 4 });
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
    port.setPins('step-1', [2]);
    useWorkspaceStore.getState().setDiagramPoseSimulatorTool('pin');
    expect(listener).toHaveBeenCalledTimes(3);
  });
});
