/** What the Diagram hears from Edit, and is told of its pattern, through the one module that reads it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  endOpenCanvasSessions,
  resetCanvasSessionEndersForTests,
} from '../../cp-workspace/canvasObjects/canvasSessions';
import type { HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import type { CpSheetRegion } from '../../cp-workspace/sheets/cpSheetRegions';
import { CaptureEngineLostError } from '../../diagram/capture/engineLoss';
import { editPatternDocument, editPatternOpen } from '../../diagram/capture/useEditPattern';
import { SIMULATED_FOLD_EDGE_ANGLE } from '../../diagram/pictures/diagramPaperStyle';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import type { FoldDocument } from '../../engine/types';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { useWorkspaceStore } from '../workspaceStore';
import {
  editLinkContext,
  editLinkContextNow,
  editPattern,
  SIMULATED_FRAME_PX,
  simulatedStillsFrom,
  watchEditPattern,
} from './diagramPatternSources';

const engines = vi.hoisted(() => ({ listeners: new Set<(loss: { engine: string }) => void>() }));
vi.mock('../../engines/engineHost', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../engines/engineHost')>()),
  onEngineLost: (listener: (loss: { engine: string }) => void) => {
    engines.listeners.add(listener);
    return () => engines.listeners.delete(listener);
  },
}));
const sheets = vi.hoisted(() => ({ ensureCpSheetIndex: vi.fn() }));
vi.mock('../../cp-workspace/sheets/cpSheetIndex', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../cp-workspace/sheets/cpSheetIndex')>()),
  ...sheets,
}));
const lose = (engine: string) => {
  for (const listener of [...engines.listeners]) listener({ engine });
};

const simulator = vi.hoisted(() => ({ flatScene: vi.fn(), shapeScene: vi.fn(), held: 0 }));
vi.mock('./simulatorRuntime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./simulatorRuntime')>()),
  retainSimulatorClient: () => {
    simulator.held += 1;
    return { flatScene: simulator.flatScene, shapeScene: simulator.shapeScene };
  },
  releaseSimulatorClient: () => {
    simulator.held -= 1;
  },
}));

const state = () => useWorkspaceStore.getState();
const document = createStarterOristudioCpDocument();
const EDIT = { handle: 1, document, geometry: null } as unknown as OristudioCpDocumentState;

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  resetCanvasSessionEndersForTests();
  engines.listeners.clear();
});

describe('watching Edit’s pattern', () => {
  it('tells an undo, another pattern and a lost engine apart, until it is let go', () => {
    const heard: string[] = [];
    const unwatch = watchEditPattern({
      historyMoved: () => heard.push('history'),
      documentReplaced: () => heard.push('replaced'),
      engineLost: () => heard.push('engine'),
    });
    endOpenCanvasSessions('history');
    endOpenCanvasSessions('document-replaced');
    lose('oristudio-bp');
    lose('oristudio-cp');
    expect(heard).toEqual(['history', 'replaced', 'engine']);

    unwatch();
    endOpenCanvasSessions('history');
    lose('oristudio-cp');
    expect(heard).toHaveLength(3);
  });
});

describe('work on Edit’s pattern', () => {
  // A call on a dead worker never settles, so nothing else would end what waits on one.
  const dead = new Promise<never>(() => {});
  const pattern = () => {
    useWorkspaceStore.setState({ oristudioCpDocument: EDIT });
    return editPattern({ get: useWorkspaceStore.getState, set: useWorkspaceStore.setState })!;
  };
  const ended = (work: Promise<unknown>) => {
    const end = vi.fn();
    work.then(end, end);
    return end;
  };

  it('gives up a call when its engine is lost, and only then', async () => {
    const end = ended(pattern().whileAlive(dead));
    lose('oristudio-bp');
    await Promise.resolve();
    expect(end).not.toHaveBeenCalled();
    lose('oristudio-cp');
    await vi.waitFor(() => expect(end).toHaveBeenCalledWith(expect.any(CaptureEngineLostError)));
  });

  it('gives up a fold when its engine is lost, and only then', async () => {
    let running: number | undefined;
    const end = ended(
      pattern().runFold('diagram-capture', (_runtime, _stop, _controls, runId) => {
        running = runId;
        return dead;
      })
    );
    expect(state().oristudioCpFoldRuns[running!]).toMatchObject({ kind: 'diagram-capture' });
    lose('oristudio-bp');
    await Promise.resolve();
    expect(end).not.toHaveBeenCalled();
    lose('oristudio-cp');
    await vi.waitFor(() => expect(end).toHaveBeenCalledWith(expect.any(CaptureEngineLostError)));
  });
});

describe('Edit’s pattern as it stands', () => {
  it('is its document and the spots picked on its sheets', () => {
    const spots: readonly HeldSpotEntry[] = [{ sheet: { x: 0, y: 0 } } as unknown as HeldSpotEntry];
    useWorkspaceStore.setState({ oristudioCpDocument: EDIT, oristudioCpHeldSpots: [...spots] });
    const now = editLinkContextNow({ get: state });
    expect(now.document).toBe(document);
    expect(now.heldSpots).toEqual(spots);
    expect(editPatternDocument(state())).toBe(document);
    expect(editPatternOpen(state())).toBe(true);
  });

  it('is waited for where its sheets have not been read, but not past the end of its engine', async () => {
    useWorkspaceStore.setState({ oristudioCpDocument: EDIT });
    const index = {};
    sheets.ensureCpSheetIndex.mockResolvedValueOnce(index);
    expect(await editLinkContext({ get: state })).toMatchObject({ document, sheets: index });
    expect(sheets.ensureCpSheetIndex).toHaveBeenCalledWith(document);

    sheets.ensureCpSheetIndex.mockRejectedValueOnce(new Error('sheets that do not read'));
    expect(await editLinkContext({ get: state })).toMatchObject({ document, sheets: null });

    sheets.ensureCpSheetIndex.mockReturnValueOnce(new Promise(() => {}));
    const waiting = editLinkContext({ get: state });
    lose('oristudio-cp');
    expect(await waiting).toMatchObject({ document, sheets: null });
  });

  it('is no document and no sheets with none open', () => {
    useWorkspaceStore.setState({ oristudioCpDocument: null });
    expect(editLinkContextNow({ get: state })).toMatchObject({ document: null, sheets: null });
    expect(editPatternDocument(state())).toBeNull();
    expect(editPatternOpen(state())).toBe(false);
  });
});

describe('a sheet as the simulator draws it outside Pose', () => {
  const fold = { file_spec: 1.1 } as unknown as FoldDocument;
  const sheet = { id: 'sheet' } as unknown as CpSheetRegion;
  const view = { yaw: 0.8, pitch: -0.9, zoom: 1.4 };
  // Each picture is the one Pose saves: a fold is an edge only once folded to the angle.
  const framed = {
    view,
    size: SIMULATED_FRAME_PX,
    style: DEFAULT_PAPER_STYLE,
    markHidden: true,
    foldEdgeAngle: SIMULATED_FOLD_EDGE_ANGLE,
  };

  it('draws the flat sheet’s folds as Pose does, the worker held only for the call', async () => {
    const scene = {};
    simulator.flatScene.mockResolvedValueOnce(scene);
    const { simulateFlat } = simulatedStillsFrom(async () => fold);
    await expect(simulateFlat(sheet, view, DEFAULT_PAPER_STYLE)).resolves.toBe(scene);
    expect(simulator.flatScene).toHaveBeenCalledWith(fold, framed);
    expect(simulator.held).toBe(0);
  });

  it('draws the folds of a shape a step saved as Pose does, for Copy view from', async () => {
    const scene = {};
    simulator.shapeScene.mockResolvedValueOnce(scene);
    const shape = { positions: new Float32Array(3) } as unknown as Parameters<
      ReturnType<typeof simulatedStillsFrom>['simulateShape']
    >[1];
    // The step's folded layer order rides along with the angle.
    const foldedOrder = {} as Parameters<
      ReturnType<typeof simulatedStillsFrom>['simulateShape']
    >[4];
    const { simulateShape } = simulatedStillsFrom(async () => fold);
    await expect(simulateShape(sheet, shape, view, DEFAULT_PAPER_STYLE, foldedOrder)).resolves.toBe(
      scene
    );
    expect(simulator.shapeScene).toHaveBeenCalledWith(fold, shape, { ...framed, foldedOrder });
    expect(simulator.held).toBe(0);
  });
});
