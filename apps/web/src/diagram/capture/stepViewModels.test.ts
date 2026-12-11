import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramCpRender, DiagramStep } from '../document/diagramDocument';
import { cpStep, foldStepStep, referencesStep } from '../document/diagramSteps.fixtures';
import type { PaperMap } from './poseCarry';
import { pageAtTurn, readStepView, stepViewNow } from './stepViewModels';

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
const open = vi.hoisted(() => ({ openLinkedPoseOf: vi.fn() }));
vi.mock('./openLinkedPose', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./openLinkedPose')>()),
  ...open,
}));
const monitoring = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../monitoring')>()),
  ...monitoring,
}));

const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 90, foldCase: 1 };
const SPATIAL: DiagramCpRender = {
  mode: 'folded-3d',
  camera: { yaw: 0, pitch: -0.5, zoom: 1 },
  side: 'front',
};
const PATTERN: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };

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
});

describe('a fold’s page at a turn', () => {
  it('turns each face’s map clockwise on the page, and leaves a face with none', () => {
    const fold: PaperMap = {
      faces: [...PAGE.faces, { ring: [], map: null }],
      width: 1,
      height: 1,
    };
    const page = pageAtTurn(fold, 90);
    const [first, second] = page.faces;
    expect(first!.map!.flat().map((value) => Math.round(value))).toEqual([0, -1, 1, 0]);
    expect(first!.ring).toBe(PAGE.faces[0]!.ring);
    expect(second!.map).toBeNull();
    expect(page.width).toBe(1);
    const whole = pageAtTurn(fold, 360).faces[0]!.map!.flat();
    whole.forEach((value, index) => expect(value).toBeCloseTo([1, 0, 0, 1][index]!));
  });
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

  it('reads a flat fold keeping no faces on a press when it is a linked step open in Pose, and asks a Fold step for a Refresh', () => {
    expect(stepViewNow(linked(FLAT, false), 'source')).toEqual({ status: 'unread' });
    expect(stepViewNow(linked(FLAT, false), 'target')).toEqual({ status: 'on-press' });
    const fold = foldStepStep('f', { render: FLAT });
    expect(stepViewNow(fold, 'target')).toEqual({ status: 'needs-refresh' });
  });

  it('replays a Fold step’s 3D state, folds a linked 3D source on a press, and waits for Pose’s own fold of the step it has open', () => {
    expect(stepViewNow(foldStepStep('f', { render: SPATIAL }), 'source')).toEqual({
      status: 'replay',
    });
    expect(stepViewNow(linked(SPATIAL), 'source')).toEqual({ status: 'on-press' });
    expect(stepViewNow(linked(SPATIAL), 'target')).toEqual({ status: 'reading' });
    const model = { stand: 'in' };
    spatial.spatialPaperMapOf.mockReturnValueOnce({ map: 'of the paper' });
    expect(stepViewNow(linked(SPATIAL), 'target', { model, aux: null } as never)).toEqual({
      status: 'read',
      end: { render: SPATIAL, model: { mode: 'folded-3d', spatial: { map: 'of the paper' } } },
    });
    expect(spatial.spatialPaperMapOf).toHaveBeenCalledWith(model);
    spatial.spatialPaperMapOf.mockReturnValueOnce(null);
    expect(stepViewNow(linked(SPATIAL), 'target', { model, aux: null } as never)).toEqual({
      status: 'unread',
    });
  });

  it('has nothing to read on a step with no folded view of its own', () => {
    expect(stepViewNow(referencesStep('r'), 'source')).toEqual({ status: 'unread' });
    const simulated = linked({
      mode: 'simulated',
      foldPercent: 50,
      view: { yaw: 0, pitch: 0, zoom: 1 },
    } as never);
    expect(stepViewNow(simulated, 'source')).toEqual({ status: 'unread' });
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
      end: { render: FLAT, model: { mode: 'folded-flat', page: pageAtTurn(fold, 90) } },
    });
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
});
