import { describe, expect, it, vi } from 'vitest';
import { precreasedBook } from '../../cp-workspace/folded/foldedPrecrease.fixtures';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import {
  createStep,
  DEFAULT_DIAGRAM_STYLE,
  type DiagramCpRender,
  type DiagramCpScope,
  type DiagramCpSource,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { cpStep, scenePicture } from '../document/diagramSteps.fixtures';
import { NO_HELD_SPOTS } from '../../cp-workspace/held/heldSpots';
import type { SpreadPresentation } from '../../layer-spread/presentation';
import type { PaperScene } from '../../lib/paper/paperScene';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import { olderCapture } from '../pictures/olderCapture.fixtures';
import {
  BEFORE_HELD_FACES,
  cpDocument,
  fakeCaptureRuntime,
  halfFoldOnSheetKernelScene,
  TWO_SQUARES,
  twoSquaresIndex,
  type FixtureLine,
} from './capture.fixtures';
import { captureStep } from './captureFolded';
import { refreshKind } from './linkStatus';
import {
  lacksPaperFaces,
  lacksXRayCreases,
  selectedRefreshKind,
  stepWithPaperFaces,
} from './stepPaperFaces';

const sheets = twoSquaresIndex();
const [left] = sheetRegions(sheets);
const scope: DiagramCpScope = { kind: 'segment', region: regionReferenceFor(left!) };
const FLAT: Extract<DiagramCpRender, { mode: 'folded-flat' }> = {
  mode: 'folded-flat',
  side: 'front',
  rotationDeg: 30,
  foldCase: 1,
  spread: { kind: 'depth', amount: 0.05, toward: 'down' },
};

/** The half fold on its sheet, as the kernel stand-in folds the left square. */
const runtime = () =>
  fakeCaptureRuntime({ paperScene: vi.fn(async () => halfFoldOnSheetKernelScene()) });

/** The left square's diagonal turned valley: the step's link reads stale. */
const edited = () =>
  cpDocument(
    TWO_SQUARES.map((line, i): FixtureLine =>
      i === 7 ? ([...line.slice(0, 4), 'Blue2'] as FixtureLine) : line
    )
  );

/**
 * A flat step as this build captures it — with its faces — and the same step
 * as a build before them kept it: the same picture, no faces.
 */
async function captured(
  render: DiagramCpRender = FLAT,
  kernel = runtime()
): Promise<{ now: DiagramStep; older: DiagramStep }> {
  const result = await captureStep(kernel, {
    document: cpDocument(),
    sheets,
    scope,
    render,
    style: DEFAULT_DIAGRAM_STYLE,
    hold: BEFORE_HELD_FACES,
    heldSpots: NO_HELD_SPOTS,
  });
  if (result.status !== 'captured' || result.captured.kind !== 'picture')
    throw new Error('expected a picture');
  const picture = result.captured.picture;
  if (picture.kind !== 'scene' || picture.paperFaces === undefined)
    throw new Error('expected a scene with faces');
  const now: DiagramStep = { ...createStep(() => 'step-1'), source: result.source, picture };
  const { paperFaces: _faces, ...without } = picture;
  return { now, older: { ...now, picture: without } };
}

const request = (
  step: DiagramStep,
  patch: Partial<Parameters<typeof stepWithPaperFaces>[1]> = {}
) => ({
  step,
  document: cpDocument(),
  sheets,
  heldSpots: NO_HELD_SPOTS,
  style: DEFAULT_DIAGRAM_STYLE,
  ...patch,
});

describe('a flat step captured before its faces were kept (Revision 2)', () => {
  it('is told apart from one that has them, and from pictures that have none to keep', async () => {
    const { now, older } = await captured();
    expect(lacksPaperFaces(older)).toBe(true);
    expect(lacksPaperFaces(now)).toBe(false);
    expect(lacksPaperFaces(cpStep('cp', { mode: 'crease-pattern', rotationDeg: 0 }))).toBe(false);
    expect(
      lacksPaperFaces({
        ...older,
        picture: { kind: 'fixed', svg: '<svg/>', widthPx: 1, heightPx: 1, key: 'fixed-1' },
      })
    ).toBe(false);
    expect(lacksPaperFaces({ ...older, unknown: {} })).toBe(false);
    // Drawn in perspective, its picture is no flat one, and a fresh one would have none either.
    const source = older.source as DiagramCpSource;
    const drawn = (kind: SpreadPresentation['kind']): DiagramStep => {
      const render: DiagramCpRender = {
        ...FLAT,
        spread: { kind: 'connected', version: 1, amount: 0.05, reveal: [1, 0] },
        presentation: { kind, camera: DEFAULT_FOLDED_3D_CAMERA, orderSide: 'front' },
      };
      return { ...older, source: { ...source, render } };
    };
    expect(lacksPaperFaces(drawn('diagram'))).toBe(true);
    expect(lacksPaperFaces(drawn('perspective'))).toBe(false);
  });

  it('is refreshed with the steps selected, its picture right as it is, and not by Refresh all', async () => {
    const { now, older } = await captured();
    expect(selectedRefreshKind(older, 'current', DEFAULT_DIAGRAM_STYLE)).toBe('refresh');
    expect(refreshKind(older, 'current', DEFAULT_DIAGRAM_STYLE)).toBeNull();
    expect(selectedRefreshKind(now, 'current', DEFAULT_DIAGRAM_STYLE)).toBeNull();
    // Whatever Refresh all takes it takes too, and nothing whose link cannot be told.
    expect(selectedRefreshKind(now, 'stale', DEFAULT_DIAGRAM_STYLE)).toBe('refresh');
    for (const link of ['unknown', 'missing', undefined] as const)
      expect(selectedRefreshKind(older, link, DEFAULT_DIAGRAM_STYLE)).toBeNull();
  });

  it('gets them from its pattern folded again while its link is current: the faces a capture keeps, the picture as it was', async () => {
    const { now, older } = await captured();
    const kernel = runtime();
    const result = await stepWithPaperFaces(kernel, request(older));
    expect(kernel.fold).toHaveBeenCalledOnce();
    expect(kernel.free).toHaveBeenCalledWith(7);
    expect(result).toEqual({ status: 'faces', step: now });
    // Nothing else of the step changed: its revision, marks and key stand.
    if (result.status !== 'faces') throw new Error('faces');
    expect(result.step.revision).toBe(older.revision);
    expect(result.step.picture?.key).toBe(older.picture?.key);
  });

  it('works for a pose with no spread, where the stored scene leaves the buried face out', async () => {
    const { spread: _spread, ...unspread } = FLAT;
    const { now, older } = await captured(unspread);
    expect(await stepWithPaperFaces(runtime(), request(older))).toEqual({
      status: 'faces',
      step: now,
    });
  });

  it('works for a step whose outlines an earlier build stored in another order, which stay as stored', async () => {
    const precreased = () =>
      fakeCaptureRuntime({ paperScene: vi.fn(async () => precreasedBook()) });
    const { now, older } = await captured(FLAT, precreased());
    if (now.picture?.kind !== 'scene' || older.picture?.kind !== 'scene') throw new Error('scenes');
    const stored = { ...older, picture: olderCapture(older.picture) };
    expect(await stepWithPaperFaces(precreased(), request(stored))).toEqual({
      status: 'faces',
      step: { ...stored, picture: { ...stored.picture, paperFaces: now.picture.paperFaces } },
    });
    // Another fold's faces are still refused.
    expect(await stepWithPaperFaces(runtime(), request(stored))).toEqual({
      status: 'refresh',
      why: 'redrawn',
    });
  });

  it('gets them of a fold drawn with other lines now, where only its paper is asked for', async () => {
    const { now, older } = await captured();
    if (now.picture?.kind !== 'scene' || older.picture?.kind !== 'scene') throw new Error('scenes');
    const { items, ...scene } = JSON.parse(older.picture.sceneJson) as PaperScene;
    const unlined = items.flatMap((item) =>
      item.kind === 'face' ? [{ ...item, outline: undefined }] : []
    );
    const sceneJson = JSON.stringify({ ...scene, items: unlined });
    const stored = { ...older, picture: { ...older.picture, sceneJson, key: 'scene-unlined' } };
    const redrawn = { status: 'refresh', why: 'redrawn' };
    expect(await stepWithPaperFaces(runtime(), request(stored))).toEqual(redrawn);
    expect(await stepWithPaperFaces(runtime(), request(stored, { paperOnly: true }))).toEqual({
      status: 'faces',
      step: { ...stored, picture: { ...stored.picture, paperFaces: now.picture.paperFaces } },
    });
    // Another paper's are still refused.
    const elsewhere = { ...older, picture: { ...scenePicture('scene-other'), paperScale: 4 } };
    expect(await stepWithPaperFaces(runtime(), request(elsewhere, { paperOnly: true }))).toEqual(
      redrawn
    );
  });

  it('folds nothing for a step that has them, or could have none', async () => {
    const { now, older } = await captured();
    const kernel = runtime();
    expect(await stepWithPaperFaces(kernel, request(now))).toEqual({ status: 'faces', step: now });
    expect(
      await stepWithPaperFaces(
        kernel,
        request(cpStep('cp', { mode: 'crease-pattern', rotationDeg: 0 }))
      )
    ).toEqual({
      status: 'none',
    });
    const fixed = {
      ...older,
      picture: { kind: 'fixed' as const, svg: '<svg/>', widthPx: 1, heightPx: 1, key: 'fixed-1' },
    };
    expect(await stepWithPaperFaces(kernel, request(fixed))).toEqual({ status: 'none' });
    expect(kernel.fold).not.toHaveBeenCalled();
  });

  it('sends a step whose link is not current to Refresh, folding nothing', async () => {
    const { older } = await captured();
    const kernel = runtime();
    expect(await stepWithPaperFaces(kernel, request(older, { document: edited() }))).toEqual({
      status: 'refresh',
      why: 'stale',
    });
    expect(
      await stepWithPaperFaces(kernel, request(older, { sheets: twoSquaresIndex({ left: false }) }))
    ).toEqual({
      status: 'refresh',
      why: 'missing',
    });
    expect(await stepWithPaperFaces(kernel, request(older, { document: null }))).toEqual({
      status: 'refresh',
      why: 'unknown',
    });
    expect(await stepWithPaperFaces(kernel, request(older, { sheets: null }))).toEqual({
      status: 'refresh',
      why: 'unknown',
    });
    expect(kernel.fold).not.toHaveBeenCalled();
  });

  // The link reads current, but the fold draws another picture than the one
  // stored — a build that folds or draws differently: faces of that picture
  // would not be the stored one's.
  it('sends a step to Refresh when its fold draws another picture now', async () => {
    const { older } = await captured();
    const drawnElsewhere = { ...older, picture: { ...scenePicture('scene-other'), paperScale: 4 } };
    expect(await stepWithPaperFaces(runtime(), request(drawnElsewhere))).toEqual({
      status: 'refresh',
      why: 'redrawn',
    });
  });
});

describe('an x-rayed flat step captured before its faces’ creases were kept (Revision 3, R3-16b B)', () => {
  const xray: KnownDiagramAnnotation = {
    id: 'xray',
    kind: 'x-ray',
    from: [0.5, 0.5],
    to: [0.5, 0.5],
    radius: 0.2,
    depth: 1,
  };
  /** `step` with its stored faces as a build before creases kept them: the same faces, no `creases`. */
  const withoutCreases = (step: DiagramStep): DiagramStep => {
    if (step.picture?.kind !== 'scene' || step.picture.paperFaces === undefined)
      throw new Error('expected faces');
    const { creases: _creases, ...faces } = JSON.parse(step.picture.paperFaces) as Record<
      string,
      unknown
    >;
    return { ...step, picture: { ...step.picture, paperFaces: JSON.stringify(faces) } };
  };

  it('is told apart: an x-ray on it, faces kept, none of their creases', async () => {
    const { now, older } = await captured();
    const marked = (step: DiagramStep): DiagramStep => ({ ...step, annotations: [xray] });
    // A capture now keeps the field, even with no crease to keep.
    expect(now.picture?.kind === 'scene' && now.picture.paperFaces).toContain('"creases":[]');
    expect(lacksXRayCreases(marked(now))).toBe(false);
    expect(lacksXRayCreases(marked(withoutCreases(now)))).toBe(true);
    // Only where a window would draw them: not without an x-ray, and not without faces at all, which is Refresh's
    // for another reason.
    expect(lacksXRayCreases(withoutCreases(now))).toBe(false);
    expect(lacksXRayCreases(marked(older))).toBe(false);
    expect(lacksXRayCreases({ ...marked(withoutCreases(now)), unknown: {} })).toBe(false);
  });
});
