import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramCpRender, DiagramStep } from '../document/diagramDocument';
import {
  cpStep,
  fixedPicture,
  foldStepStep,
  referencesStep,
} from '../document/diagramSteps.fixtures';
import { pageOfFold, type PaperMap } from './poseCarry';
import { simulatorShapeOf } from './simulatedShape';
import { readStepView, stepViewNow } from './stepViewModels';

/** A page each step's stored faces read as; a step whose picture keeps none reads as none. */
const PAGE: PaperMap = {
  faces: [
    {
      ring: [
        [0, 0],
        [1, 0],
        [0, 1],
      ],
      map: [
        [1, 0],
        [0, 1],
      ],
    },
  ],
  width: 1,
  height: 1,
};
vi.mock('./poseCarry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./poseCarry')>()),
  flatPageOf: (step: DiagramStep) =>
    step.picture?.kind === 'scene' && step.picture.paperFaces !== undefined ? PAGE : 'no-faces',
}));
const spatial = vi.hoisted(() => ({ spatialPaperMapOf: vi.fn() }));
vi.mock('./spatialPoseCarry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./spatialPoseCarry')>()),
  ...spatial,
}));
const open = vi.hoisted(() => ({ openLinkedPoseOf: vi.fn(), openSimulatorOf: vi.fn() }));
vi.mock('./openLinkedPose', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./openLinkedPose')>()),
  ...open,
}));
const monitoring = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../monitoring')>()),
  ...monitoring,
}));
// How each step's link stands as a press reads it: not told, unless a test says.
const links = vi.hoisted(() => ({ linkStatusNow: vi.fn() }));
vi.mock('./useLinkStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./useLinkStatus')>()),
  ...links,
}));

/** The sheet every step's scope chooses, in whatever pattern it is read from. */
const SHEET = vi.hoisted(() => ({ id: 7 }));
vi.mock('./captureCreases', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./captureCreases')>()),
  chooseStepCreases: () => ({ status: 'found', creases: { sheet: SHEET } }),
}));

const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 90, foldCase: 1 };
const SPATIAL: DiagramCpRender = {
  mode: 'folded-3d',
  camera: { yaw: 0, pitch: -0.5, zoom: 1 },
  side: 'front',
};
const PATTERN: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
const SIMULATED = {
  mode: 'simulated',
  foldPercent: 50,
  view: { yaw: 0, pitch: 0, zoom: 1 },
} as const satisfies DiagramCpRender;
/** The positions a simulated step keeps of its model: one node, where the sheet has it. */
const SHAPE = { sheet: 'sk1:sheet', state: 'ss1:AAAAAA==', settled: true };

/** A linked step in `render`, its picture keeping its faces on the paper unless `faces` is false. */
function linked(render: DiagramCpRender, faces = true): DiagramStep {
  const step = cpStep('s', render);
  return faces && step.picture?.kind === 'scene'
    ? { ...step, picture: { ...step.picture, paperFaces: '[]' } }
    : step;
}

beforeEach(() => {
  vi.clearAllMocks();
  open.openLinkedPoseOf.mockReturnValue(null);
  open.openSimulatorOf.mockReturnValue(null);
  links.linkStatusNow.mockReturnValue('unknown');
});

describe('a step’s end of a carry, as far as it can be had with no fold', () => {
  it('reads a crease pattern from its render, and a flat fold from the faces its picture keeps', () => {
    expect(stepViewNow(linked(PATTERN), 'source')).toEqual({
      status: 'read',
      end: { render: PATTERN, model: { mode: 'crease-pattern' } },
    });
    expect(stepViewNow(linked(FLAT), 'target')).toEqual({
      status: 'read',
      end: { render: FLAT, model: { mode: 'folded-flat', page: PAGE } },
    });
  });

  it('reads a flat fold keeping no faces on a press when it is a linked step open in Pose, and asks any other for a Refresh', () => {
    expect(stepViewNow(linked(FLAT, false), 'target')).toEqual({ status: 'on-press' });
    expect(stepViewNow(linked(FLAT, false), 'source')).toEqual({ status: 'needs-refresh' });
    const fold = foldStepStep('f', { render: FLAT });
    for (const role of ['source', 'target'] as const)
      expect(stepViewNow(fold, role)).toEqual({ status: 'needs-refresh' });
  });

  it('replays a Fold step’s 3D state, and folds a linked one on a press unless Pose draws the step it has open', () => {
    expect(stepViewNow(foldStepStep('f', { render: SPATIAL }), 'source')).toEqual({
      status: 'replay',
    });
    expect(stepViewNow(linked(SPATIAL), 'source')).toEqual({ status: 'on-press' });
    // No live view yet, or none ever: Apply is not held waiting for one, the press folds it.
    expect(stepViewNow(linked(SPATIAL), 'target')).toEqual({ status: 'on-press' });
    const model = { stand: 'in' };
    const open = { model, aux: null } as never;
    spatial.spatialPaperMapOf.mockReturnValueOnce({ map: 'of the paper' });
    expect(stepViewNow(linked(SPATIAL), 'target', { open, link: 'current' })).toEqual({
      status: 'read',
      end: { render: SPATIAL, model: { mode: 'folded-3d', spatial: { map: 'of the paper' } } },
    });
    expect(spatial.spatialPaperMapOf).toHaveBeenCalledWith(model);
    spatial.spatialPaperMapOf.mockReturnValueOnce(null);
    expect(stepViewNow(linked(SPATIAL), 'target', { open, link: 'current' })).toEqual({
      status: 'unread',
    });
  });

  it('holds the step a view is copied onto while its link is out of date, or gone, and leaves an untold one to the press', () => {
    const stale = { open: null, link: 'stale' } as const;
    // Its picture is not of what Apply would pose: a Refresh first, flat or in 3D, linked or a Fold step.
    expect(stepViewNow(linked(FLAT), 'target', stale)).toEqual({ status: 'needs-refresh' });
    expect(stepViewNow(linked(SPATIAL), 'target', stale)).toEqual({ status: 'needs-refresh' });
    const open = { model: {}, aux: null } as never;
    expect(stepViewNow(linked(SPATIAL), 'target', { open, link: 'stale' })).toEqual({
      status: 'needs-refresh',
    });
    expect(spatial.spatialPaperMapOf).not.toHaveBeenCalled();
    const fold3d = foldStepStep('f', { render: SPATIAL });
    expect(stepViewNow(fold3d, 'target', stale)).toEqual({ status: 'needs-refresh' });
    // A crease pattern's view is its turn, whatever its creases are now.
    expect(stepViewNow(linked(PATTERN), 'target', stale)).toMatchObject({ status: 'read' });
    // Nothing to pose it from: held, whatever it shows.
    for (const render of [PATTERN, FLAT, SPATIAL])
      expect(stepViewNow(linked(render), 'target', { open: null, link: 'missing' })).toEqual({
        status: 'unread',
      });
    // Not told yet (no pattern open, or Fold not replaying it): read as it is, the press finds out.
    const unknown = { open: null, link: 'unknown' } as const;
    expect(stepViewNow(linked(FLAT), 'target', unknown)).toMatchObject({ status: 'read' });
    expect(stepViewNow(linked(SPATIAL), 'target', unknown)).toEqual({ status: 'on-press' });
    expect(stepViewNow(fold3d, 'target', unknown)).toEqual({ status: 'replay' });
  });

  it('reads a flat fold kept as a picture alone on a press when it is a linked step open in Pose, and copies no view from one', () => {
    const image = { kind: 'asset', assetId: 'a', paperScale: 100, key: 'k' } as const;
    for (const picture of [fixedPicture(), image]) {
      const step = cpStep('s', FLAT, picture);
      expect(stepViewNow(step, 'target')).toEqual({ status: 'on-press' });
      expect(stepViewNow(step, 'source')).toEqual({ status: 'unread' });
      // A Fold step's Refresh keeps it as it is: nothing to read it by.
      const fold = foldStepStep('f', { render: FLAT }, picture);
      expect(stepViewNow(fold, 'target')).toEqual({ status: 'unread' });
    }
  });

  it('reads a simulated step on a press, from the positions it keeps, or at 0% from its flat sheet', () => {
    for (const role of ['source', 'target'] as const) {
      expect(stepViewNow(linked({ ...SIMULATED, shape: SHAPE }), role)).toEqual({
        status: 'on-press',
      });
      expect(stepViewNow(linked({ ...SIMULATED, foldPercent: 0 }), role)).toEqual({
        status: 'on-press',
      });
      // Saved with no positions, folded part way: only Pose has its model.
      expect(stepViewNow(linked(SIMULATED), role)).toEqual({ status: 'needs-pose' });
    }
    // Pose's simulator up on it has it, whatever the step keeps and however its link stands.
    const live = { open: null, link: 'stale' } as const;
    expect(stepViewNow(linked(SIMULATED), 'target', { ...live, simulating: true })).toEqual({
      status: 'on-press',
    });
    expect(stepViewNow(linked(SIMULATED), 'target', live)).toEqual({ status: 'needs-pose' });
  });

  it('has nothing to read on a step with no folded view of its own', () => {
    expect(stepViewNow(referencesStep('r'), 'source')).toEqual({ status: 'unread' });
    expect(stepViewNow({ ...linked(PATTERN), unknown: {} }, 'source')).toEqual({
      status: 'unread',
    });
  });
});

describe('a step’s end of a carry, read on a press', () => {
  it('reads a linked flat fold keeping no faces from the fold Pose holds, at the step’s turn', async () => {
    const fold: PaperMap = { ...PAGE };
    const flatFold = vi.fn(async () => fold);
    open.openLinkedPoseOf.mockReturnValue({ flatFold, spatial: null });
    const read = await readStepView(linked(FLAT, false), 'target');
    expect(flatFold).toHaveBeenCalledOnce();
    expect(read).toEqual({
      status: 'read',
      end: { render: FLAT, model: { mode: 'folded-flat', page: pageOfFold(fold, 90) } },
    });
  });

  /** Where a simulated step's paper is, as the simulator reads it. */
  const PAPER = { positions: Float32Array.of(1, 2, 3), width: 40, height: 30 };
  const readPaper = (render: DiagramCpRender) => ({
    status: 'read',
    end: { render, model: { mode: 'simulated', paper: PAPER } },
  });

  it('reads a simulated step open in Pose from the model its simulator shows, whatever the step keeps', async () => {
    expect(await readStepView(linked(SIMULATED), 'target')).toEqual({ status: 'needs-pose' });
    open.openSimulatorOf.mockReturnValue({ state: 'ready', readPaper: async () => PAPER });
    expect(await readStepView(linked(SIMULATED), 'target')).toEqual(readPaper(SIMULATED));
    expect(open.openSimulatorOf).toHaveBeenCalledWith('s');
    // Up, with no model yet, or none any more.
    open.openSimulatorOf.mockReturnValue({ state: 'loading', readPaper: async () => null });
    expect(await readStepView(linked(SIMULATED), 'target')).toEqual({ status: 'unread' });
  });

  it('puts a simulated step’s model back in the positions it keeps, once for each pattern it is read from', async () => {
    let document = {};
    const simulatePaper = vi.fn(
      async (..._asked: unknown[]): Promise<typeof PAPER | 'mismatch'> => PAPER
    );
    open.openLinkedPoseOf.mockReturnValue({
      simulatorPattern: {
        on: (read: (pattern: object) => unknown) =>
          read({
            document,
            sheets: async () => [],
            whileAlive: (answer: unknown) => answer,
            simulatePaper,
          }),
      },
    });
    const kept = { ...SIMULATED, shape: SHAPE };
    const step = linked(kept);
    expect(await readStepView(step, 'source')).toEqual(readPaper(kept));
    expect(simulatePaper.mock.calls).toEqual([[SHEET, simulatorShapeOf(SHAPE)]]);
    expect(await readStepView(step, 'target')).toEqual(readPaper(kept));
    expect(simulatePaper).toHaveBeenCalledOnce();
    // Its pattern redrawn: read again, and its positions are another mesh's.
    document = {};
    simulatePaper.mockResolvedValue('mismatch');
    for (const role of ['source', 'target'] as const)
      expect(await readStepView(step, role)).toEqual({ status: 'needs-pose' });
    expect(simulatePaper).toHaveBeenCalledTimes(2);
    // At 0% with none kept, its sheet as it lies.
    simulatePaper.mockResolvedValue(PAPER);
    const flat = { ...SIMULATED, foldPercent: 0 };
    expect(await readStepView(linked(flat), 'source')).toEqual(readPaper(flat));
    expect(simulatePaper).toHaveBeenLastCalledWith(SHEET, null);
  });

  it('is unread when Pose holds no fold, and reports a read that failed', async () => {
    expect(await readStepView(linked(FLAT, false), 'target')).toEqual({ status: 'unread' });
    const broken = new Error('no fold');
    open.openLinkedPoseOf.mockReturnValue({
      flatFold: vi.fn(async () => {
        throw broken;
      }),
      spatial: null,
    });
    expect(await readStepView(linked(FLAT, false), 'target')).toEqual({ status: 'unread' });
    expect(monitoring.reportError).toHaveBeenCalledWith(broken, {
      surface: 'diagram-copy-view',
      handled: true,
    });
  });

  it('reads what needs no fold as it is, with nothing held', async () => {
    expect(await readStepView(linked(PATTERN), 'source')).toEqual({
      status: 'read',
      end: { render: PATTERN, model: { mode: 'crease-pattern' } },
    });
    expect(open.openLinkedPoseOf).not.toHaveBeenCalled();
  });

  it('reads a linked flat fold kept as a picture alone from the fold Pose holds', async () => {
    const flatFold = vi.fn(async () => PAGE);
    open.openLinkedPoseOf.mockReturnValue({ flatFold, spatial: null });
    expect(await readStepView(cpStep('s', FLAT, fixedPicture()), 'target')).toEqual({
      status: 'read',
      end: { render: FLAT, model: { mode: 'folded-flat', page: pageOfFold(PAGE, 90) } },
    });
    expect(flatFold).toHaveBeenCalledOnce();
  });

  it('reads a linked 3D step from Pose’s live view, and folds it when there is none: unread with no pattern to fold', async () => {
    const model = { stand: 'in' };
    open.openLinkedPoseOf.mockReturnValue({ spatial: { model, aux: null } });
    spatial.spatialPaperMapOf.mockReturnValueOnce({ map: 'of the paper' });
    expect(await readStepView(linked(SPATIAL), 'target')).toEqual({
      status: 'read',
      end: { render: SPATIAL, model: { mode: 'folded-3d', spatial: { map: 'of the paper' } } },
    });
    // No live view, and no pattern open in Edit to fold it from: never left waiting.
    open.openLinkedPoseOf.mockReturnValue(null);
    expect(await readStepView(linked(SPATIAL), 'target')).toEqual({ status: 'unread' });
    expect(monitoring.reportError).not.toHaveBeenCalled();
  });

  it('holds the step a view is copied onto by its link as it stands at the press, and only that step', async () => {
    const flatFold = vi.fn(async () => PAGE);
    open.openLinkedPoseOf.mockReturnValue({ flatFold, spatial: null });
    links.linkStatusNow.mockReturnValue('stale');
    expect(await readStepView(linked(FLAT, false), 'target')).toEqual({
      status: 'needs-refresh',
    });
    expect(flatFold).not.toHaveBeenCalled();
    links.linkStatusNow.mockReturnValue('missing');
    expect(await readStepView(linked(FLAT), 'target')).toEqual({ status: 'unread' });
    // The step copied from shows the view it was posed in, however its link stands.
    expect(await readStepView(linked(FLAT), 'source')).toMatchObject({ status: 'read' });
    expect(links.linkStatusNow).toHaveBeenCalledTimes(2);
  });
});
