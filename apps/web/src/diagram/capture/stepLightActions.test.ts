import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DiagramCaptureOutcome } from '../../store/workspaceStore/diagramCapture';
import { folded3dSceneStyleKey } from '../../paper3d/folded3dScene';
import {
  createDiagram,
  insertSteps,
  type DiagramCpRender,
  type DiagramStep,
} from '../document/diagramDocument';
import { cpStep, foldStepStep, scenePicture, stepsIn } from '../document/diagramSteps.fixtures';
import { diagramPaperStyle } from '../pictures/diagramPaperStyle';
import { commitStepLight, stepLightHost, trackStepLight } from './stepLightActions';

const hosts = vi.hoisted(() => ({
  relight: vi.fn(),
  simulatedRelightNow: vi.fn(),
  relightDiagramFoldStep: vi.fn(),
  stepCaptureOver: vi.fn(async () => undefined),
  sayCaptureOutcome: vi.fn(),
  trackDiagramPicturePosed: vi.fn(),
}));
vi.mock('./openLinkedPose', () => ({
  openLinkedPoseOf: () => ({ relight: hosts.relight }),
  simulatedRelightNow: hosts.simulatedRelightNow,
}));
vi.mock('../fold/foldStepActions', () => ({
  relightDiagramFoldStep: hosts.relightDiagramFoldStep,
}));
vi.mock('./poseController', () => ({ stepCaptureOver: hosts.stepCaptureOver }));
vi.mock('./stepCaptureActions', () => ({ sayCaptureOutcome: hosts.sayCaptureOutcome }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  trackDiagramPicturePosed: hosts.trackDiagramPicturePosed,
}));

const FOLDED_3D: DiagramCpRender = {
  mode: 'folded-3d',
  camera: { yaw: 0, pitch: 0, zoom: 1 },
  side: 'front',
};
const SIMULATED: DiagramCpRender = {
  mode: 'simulated',
  foldPercent: 60,
  view: { yaw: 0, pitch: 0, zoom: 1 },
};
const LIGHT = { enabled: true, azimuth: 0, elevation: 90 };
const initialState = useWorkspaceStore.getInitialState();
const state = () => useWorkspaceStore.getState();

/** A 3D picture drawn in the built-in Diagram style's light, as a step that follows it has. */
const inDiagramLight = () => ({
  ...scenePicture(),
  styleKey: folded3dSceneStyleKey(diagramPaperStyle(createDiagram({ newId: () => 'd' }).style)),
});

function open(...steps: DiagramStep[]): void {
  const diagram = insertSteps(createDiagram({ newId: () => 'diagram-1' }), steps, 0);
  useWorkspaceStore.setState({ diagram });
}

const captured = { status: 'captured' } as DiagramCaptureOutcome;

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.setState(initialState, true);
});

describe('stepLightHost (diagram-step-light D6)', () => {
  it('names what shows a step lit in Pose, and nothing for a step never drawn lit', () => {
    expect(stepLightHost(cpStep('a', FOLDED_3D))).toBe('linked-3d');
    expect(stepLightHost(cpStep('b', SIMULATED))).toBe('simulated');
    expect(stepLightHost(foldStepStep('c', { render: FOLDED_3D }))).toBe('fold-3d');
    expect(stepLightHost(cpStep('d'))).toBeNull();
    expect(
      stepLightHost(
        cpStep('e', { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 })
      )
    ).toBeNull();
    expect(stepLightHost(foldStepStep('f'))).toBeNull();
    // A newer build's step is never captured here.
    expect(stepLightHost({ ...cpStep('g', FOLDED_3D), unknown: { id: 'g' } })).toBeNull();
    expect(stepLightHost(null)).toBeNull();
  });
});

describe('commitStepLight (diagram-step-light D3, D7)', () => {
  it('gives a light its picture is drawn in already as the light alone, with no capture', async () => {
    open(cpStep('step-1', FOLDED_3D, inDiagramLight()));
    const diagramLight = diagramPaperStyle(state().diagram!.style).light;
    await commitStepLight('step-1', { ...diagramLight });
    expect(stepsIn(state().diagram!)[0]!.light).toEqual(diagramLight);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change light');
    expect(hosts.relight).not.toHaveBeenCalled();
  });

  it('captures a linked 3D step in the light by its open Pose, and says what came of it', async () => {
    open(cpStep('step-1', FOLDED_3D, inDiagramLight()));
    hosts.relight.mockResolvedValue(captured);
    await commitStepLight('step-1', LIGHT);
    expect(hosts.relight).toHaveBeenCalledExactlyOnceWith(LIGHT);
    expect(hosts.sayCaptureOutcome).toHaveBeenCalledWith(captured);
  });

  it('captures a Simulated step by its live simulator, and a Fold step by Fold’s state', async () => {
    // Drawn in a light of its own, which Diagram takes back.
    const ownLight = {
      ...scenePicture(),
      styleKey: folded3dSceneStyleKey({
        ...diagramPaperStyle({ preset: 'diagram' }),
        light: LIGHT,
      }),
    };
    open(cpStep('sim', SIMULATED, inDiagramLight()), {
      ...foldStepStep('fold', { render: FOLDED_3D }, ownLight),
      light: LIGHT,
    });
    hosts.simulatedRelightNow.mockReturnValue(Promise.resolve());
    hosts.relightDiagramFoldStep.mockResolvedValue({ status: 'captured' });
    await commitStepLight('sim', LIGHT);
    expect(hosts.simulatedRelightNow).toHaveBeenCalledExactlyOnceWith('sim', LIGHT);
    await commitStepLight('fold', null);
    expect(hosts.relightDiagramFoldStep).toHaveBeenCalledExactlyOnceWith('fold', null);
  });

  it('runs only the newest of the lights asked while one is being captured', async () => {
    open(cpStep('step-1', FOLDED_3D, inDiagramLight()));
    let finish!: () => void;
    hosts.relight.mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve(captured)))
    );
    hosts.relight.mockResolvedValue(captured);
    const first = commitStepLight('step-1', LIGHT);
    await Promise.resolve();
    const second = commitStepLight('step-1', { ...LIGHT, azimuth: 30 });
    const third = commitStepLight('step-1', { ...LIGHT, azimuth: 60 });
    finish();
    await Promise.all([first, second, third]);
    expect(hosts.relight.mock.calls.map(([light]) => light)).toEqual([
      LIGHT,
      { ...LIGHT, azimuth: 60 },
    ]);
  });

  it('waits for another capture holding the step, then gives its light', async () => {
    open(cpStep('step-1', FOLDED_3D, inDiagramLight()));
    hosts.relight.mockResolvedValueOnce({ status: 'busy' }).mockResolvedValue(captured);
    await commitStepLight('step-1', LIGHT);
    expect(hosts.stepCaptureOver).toHaveBeenCalledExactlyOnceWith('step-1');
    expect(hosts.relight.mock.calls).toEqual([[LIGHT], [LIGHT]]);
    // A busy capture is no outcome to tell.
    expect(hosts.sayCaptureOutcome).toHaveBeenCalledOnce();
  });

  it('does nothing for a step not shown lit', async () => {
    open(cpStep('step-1'));
    await commitStepLight('step-1', LIGHT);
    expect(hosts.relight).not.toHaveBeenCalled();
    expect(stepsIn(state().diagram!)[0]!.light).toBeUndefined();
  });
});

describe('trackStepLight (diagram-step-light D11)', () => {
  it('counts the choice as a pose of the picture kind, and never the light’s angles', () => {
    trackStepLight('custom', 'linked-3d');
    trackStepLight('off', 'fold-3d');
    trackStepLight('diagram', 'simulated');
    expect(hosts.trackDiagramPicturePosed.mock.calls).toEqual([
      ['light_custom', '3d'],
      ['light_off', '3d'],
      ['light_diagram', 'simulated'],
    ]);
  });
});
