import '../../layer-spread/captureWorker.testSupport';
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { DEFAULT_DIAGRAM_STYLE, type DiagramCpRender } from '../document/diagramDocument';
import { readPaperFaces } from '../document/paperFacesFile';
import {
  cpDocument,
  fakeCaptureRuntime,
  halfFoldOnSheetKernelScene,
  twoSquaresIndex,
} from './capture.fixtures';
import { chooseStepCreases } from './captureCreases';
import { captureStep, type CaptureStepResult, type CpCaptureRuntime } from './captureFolded';
import { createCaptureSession, type CaptureSessionDeps } from './captureSession';
import { poseLinkedStep } from './linkedPose';
import { pageOfPaperFaces, type PoseCarrySource } from './poseCarry';
import { NEW_LINK_HOLD } from './stepHold';
import { NO_HELD_SPOTS } from '../../cp-workspace/held/heldSpots';

const sheets = twoSquaresIndex();
const [left] = sheetRegions(sheets);
const scope = { kind: 'segment' as const, region: regionReferenceFor(left!) };

/** The kernel's rear pass of a scene: mirrored left to right, its stacks read from the other side. */
function rearPass(scene: OristudioCpFoldedPaperScene): OristudioCpFoldedPaperScene {
  const mirror = ({ x, y }: { x: number; y: number }) => ({ x: -x, y });
  return {
    ...scene,
    flipped: true,
    faces: scene.faces.map((face) => ({
      ...face,
      outline: face.outline.map(mirror),
      front_up: !face.front_up,
      edges: face.edges.map((edge) => ({ ...edge, from: mirror(edge.from), to: mirror(edge.to) })),
    })),
    subfaces: scene.subfaces.map((subface) => ({
      polygon: subface.polygon.map(mirror),
      faces_top_to_bottom: [...subface.faces_top_to_bottom].reverse(),
    })),
  };
}

/** A fake kernel folding the half fold on its sheet, each figure on the side its model says. */
function kernel(): CpCaptureRuntime & { sides: Map<number, 'front' | 'back'> } {
  const sides = new Map<number, 'front' | 'back'>();
  let next = 100;
  const solved = {
    discoveredCases: 1,
    displayStyle: 'Paper5' as const,
    outcome: 'Solved' as const,
  };
  const runtime = fakeCaptureRuntime({
    fold: vi.fn(async (_face, _order, model) => {
      const handle = (next += 1);
      sides.set(handle, model?.state === 'Back1' ? 'back' : 'front');
      return { handle, ...solved };
    }),
    setModel: vi.fn(async (handle, model) => {
      sides.set(handle, model.state === 'Back1' ? 'back' : 'front');
      return solved;
    }),
    paperScene: vi.fn(async (handle: number) =>
      sides.get(handle) === 'back'
        ? rearPass(halfFoldOnSheetKernelScene())
        : halfFoldOnSheetKernelScene()
    ),
  });
  return Object.assign(runtime, { sides });
}

const FLAT = (side: 'front' | 'back', rotationDeg: number): DiagramCpRender => ({
  mode: 'folded-flat',
  side,
  rotationDeg,
  foldCase: 1,
});

/**
 * The half fold as Defox saves it (`defoxViewPose.ts`): its unit sheet folded
 * along y = ½, the near half held still, the view turned over and turned an
 * eighth.
 */
const DEFOX_VIEW = JSON.stringify({
  fold: {
    V: [
      [0, 0],
      [1, 0],
      [1, 0.5],
      [0, 0.5],
      [0, 1],
      [1, 1],
    ],
    Vf: [
      [0, 0],
      [1, 0],
      [1, 0.5],
      [0, 0.5],
      [0, 0],
      [1, 0],
    ],
    FV: [
      [0, 1, 2, 3],
      [3, 2, 5, 4],
    ],
    Ff: [false, true],
  },
  params: { flip0: true, rotate: 0.625 },
});

async function capture(
  runtime: CpCaptureRuntime,
  render: DiagramCpRender,
  carry?: PoseCarrySource,
  defoxView?: string
) {
  const result = await captureStep(runtime, {
    document: cpDocument(),
    sheets,
    scope,
    render,
    style: DEFAULT_DIAGRAM_STYLE,
    // A new link holds the middle of its paper, as an import's does.
    hold: NEW_LINK_HOLD,
    heldSpots: NO_HELD_SPOTS,
    ...(carry ? { carry } : {}),
    ...(defoxView ? { defoxView } : {}),
  });
  if (result.status !== 'captured') throw new Error(`not captured: ${result.status}`);
  return result;
}

/** A captured step as the page the step after it is carried from. */
function pageOf(result: Extract<CaptureStepResult, { status: 'captured' }>): PoseCarrySource {
  if (result.captured.kind !== 'picture' || result.captured.picture.kind !== 'scene')
    throw new Error('no scene');
  const read = readPaperFaces(result.captured.picture.paperFaces);
  if (!read || typeof read === 'symbol') throw new Error('no faces on the paper');
  return { page: pageOfPaperFaces(read.faces)!, turns: [] };
}

describe('captureStep with a carry', () => {
  it('starts a fresh flat pose in the step before’s turn', async () => {
    const before = await capture(kernel(), FLAT('front', 30));
    const after = await capture(kernel(), FLAT('front', 0), pageOf(before));
    expect(after.source.render).toMatchObject({
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 30,
    });
    expect(after.carried).toEqual({ status: 'carried', side: 'front', rotationDeg: 30, kept: 1 });
  });

  it('folds the other side when the step before showed the paper from there, and frees the first fold', async () => {
    const before = await capture(kernel(), FLAT('back', 0));
    const runtime = kernel();
    const after = await capture(runtime, FLAT('front', 0), pageOf(before));
    expect(after.source.render).toMatchObject({ side: 'back', rotationDeg: 0 });
    // Folded on the front, as asked, then on the back: both figures freed.
    expect(vi.mocked(runtime.fold).mock.calls.map(([, , model]) => model?.state)).toEqual([
      'Front0',
      'Back1',
    ]);
    expect(vi.mocked(runtime.free).mock.calls.map(([handle]) => handle)).toEqual([101, 102]);
  });

  it('keeps the pose asked for when nothing is carried, or the papers differ', async () => {
    expect((await capture(kernel(), FLAT('front', 15))).source.render).toMatchObject({
      side: 'front',
      rotationDeg: 15,
    });
    const before = pageOf(await capture(kernel(), FLAT('front', 30)));
    const stretched = { ...before, page: { ...before.page, width: before.page.width * 2 } };
    const after = await capture(kernel(), FLAT('front', 15), stretched);
    expect(after.source.render).toMatchObject({ side: 'front', rotationDeg: 15 });
    expect(after.carried).toEqual({ status: 'not-carried', why: 'paper-size', kept: 0 });
  });
});

describe('Pose’s Show as Folded with a carry', () => {
  function sessionOver(runtime: CpCaptureRuntime) {
    const deps: CaptureSessionDeps = {
      search: (work) => work(runtime),
      runtime: () => runtime,
      retain: () => {},
      release: () => {},
      epoch: () => 0,
    };
    return createCaptureSession(deps);
  }
  const creases = () => {
    const choice = chooseStepCreases(cpDocument(), scope, sheets);
    if (choice.status !== 'found') throw new Error('the left region should be found');
    return choice.creases;
  };

  it('starts a step with no folded pose where the step before left the paper', async () => {
    const before = pageOf(await capture(kernel(), FLAT('back', 90)));
    const carry = vi.fn(() => ({ status: 'source' as const, source: before }));
    const result = await poseLinkedStep(
      sessionOver(kernel()),
      {
        document: cpDocument(),
        creases: creases(),
        startingFace: 1,
        render: { mode: 'crease-pattern', rotationDeg: 0 },
        style: DEFAULT_DIAGRAM_STYLE,
        carry,
      },
      { verb: 'show-folded' }
    );
    expect(result.status).toBe('posed');
    if (result.status !== 'posed') return;
    expect(result.render).toMatchObject({ mode: 'folded-flat', side: 'back', rotationDeg: 90 });
    expect(result.carry?.carried).toMatchObject({ status: 'carried', kept: 1 });
    expect(carry).toHaveBeenCalledOnce();
  });

  it('keeps a folded pose the step remembers, and asks for no carry', async () => {
    const carry = vi.fn(() => ({ status: 'none' as const, why: 'first' as const }));
    const result = await poseLinkedStep(
      sessionOver(kernel()),
      {
        document: cpDocument(),
        creases: creases(),
        startingFace: 1,
        render: { mode: 'crease-pattern', rotationDeg: 0 },
        remembered: { folded: FLAT('front', 45) },
        style: DEFAULT_DIAGRAM_STYLE,
        carry,
      },
      { verb: 'show-folded' }
    );
    expect(result.status === 'posed' && result.render).toMatchObject({
      side: 'front',
      rotationDeg: 45,
    });
    expect(result.status === 'posed' && result.carry).toBeUndefined();
    expect(carry).not.toHaveBeenCalled();
  });

  it('shows a saved Defox view’s fold as the view showed it, and asks for no carry', async () => {
    const before = pageOf(await capture(kernel(), FLAT('front', 30)));
    const carry = vi.fn(() => ({ status: 'source' as const, source: before }));
    const result = await poseLinkedStep(
      sessionOver(kernel()),
      {
        document: cpDocument(),
        creases: creases(),
        startingFace: 1,
        render: { mode: 'defox', snapshot: DEFOX_VIEW },
        style: DEFAULT_DIAGRAM_STYLE,
        carry,
      },
      { verb: 'show-folded' }
    );
    expect(result.status === 'posed' && result.render).toMatchObject({
      mode: 'folded-flat',
      side: 'back',
      rotationDeg: 315,
    });
    expect(carry).not.toHaveBeenCalled();
  });

  it('starts a saved Defox view that says nothing where the step before left the paper', async () => {
    const before = pageOf(await capture(kernel(), FLAT('front', 30)));
    const carry = vi.fn(() => ({ status: 'source' as const, source: before }));
    const result = await poseLinkedStep(
      sessionOver(kernel()),
      {
        document: cpDocument(),
        creases: creases(),
        startingFace: 1,
        render: { mode: 'defox', snapshot: '{"fold":' },
        style: DEFAULT_DIAGRAM_STYLE,
        carry,
      },
      { verb: 'show-folded' }
    );
    expect(result.status === 'posed' && result.render).toMatchObject({
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 30,
    });
    expect(carry).toHaveBeenCalledOnce();
  });
});

describe('captureStep replacing a saved Defox view', () => {
  it('shows the fold as the view showed it: folded on the other side, then turned', async () => {
    const runtime = kernel();
    const result = await capture(runtime, FLAT('front', 0), undefined, DEFOX_VIEW);
    expect(result.source.render).toMatchObject({ side: 'back', rotationDeg: 315 });
    // Folded on the front, as asked, then on the back from the same face: both figures freed.
    expect(vi.mocked(runtime.fold).mock.calls.map(([, , model]) => model?.state)).toEqual([
      'Front0',
      'Back1',
    ]);
    expect(vi.mocked(runtime.free).mock.calls.map(([handle]) => handle)).toEqual([101, 102]);
  });

  it('takes the view’s pose over the step before’s: it is this step’s own picture', async () => {
    const before = await capture(kernel(), FLAT('front', 30));
    const after = await capture(kernel(), FLAT('front', 0), pageOf(before), DEFOX_VIEW);
    expect(after.source.render).toMatchObject({ side: 'back', rotationDeg: 315 });
    expect(after.carried).toBeUndefined();
  });

  it('starts where the step before left the paper when the view says nothing', async () => {
    const before = await capture(kernel(), FLAT('front', 30));
    const after = await capture(kernel(), FLAT('front', 0), pageOf(before), '{"fold":');
    expect(after.source.render).toMatchObject({ side: 'front', rotationDeg: 30 });
    expect(after.carried).toMatchObject({ status: 'carried', rotationDeg: 30 });
  });
});
