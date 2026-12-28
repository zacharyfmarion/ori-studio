import { describe, expect, it } from 'vitest';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import type {
  DiagramCpRender,
  DiagramScenePicture,
  DiagramStep,
} from '../document/diagramDocument';
import { cpStep, fixedPicture, foldStepStep } from '../document/diagramSteps.fixtures';
import { halfFoldOnSheetKernelScene } from './capture.fixtures';
import { flatScenePicture } from './captureFolded';
import { turnedInPlace } from './turnedFlatPicture';

type Flat = Extract<DiagramCpRender, { mode: 'folded-flat' }>;
const flat = (rotationDeg: number, extra: Partial<Flat> = {}): Flat => ({
  mode: 'folded-flat',
  side: 'front',
  rotationDeg,
  foldCase: 1,
  ...extra,
});
const SPREAD = { kind: 'depth' as const, amount: 0.05, toward: 'down' as const };

/** A half fold captured at a turn. */
function captured(rotationDeg: number, spread?: Flat['spread']): DiagramScenePicture {
  const result = flatScenePicture(halfFoldOnSheetKernelScene(), rotationDeg, spread);
  if (result.kind !== 'picture' || result.picture.kind !== 'scene') throw new Error('no drawing');
  return result.picture;
}

const STEP = cpStep('s', flat(30), captured(30));

describe('a step that only turns', () => {
  it('is its picture turned, its source as it was but for the turn', () => {
    const turned = turnedInPlace(STEP, flat(120))!;
    expect(turned).toEqual({
      source: { ...STEP.source, render: flat(120) },
      picture: captured(120),
    });
    // The way round it is stored in: a Refresh that finds nothing changed says so by it.
    expect(JSON.stringify(turned.source)).toBe(
      JSON.stringify({ ...STEP.source, render: flat(120) })
    );
  });

  it('keeps what else its source holds: its own pattern, its layer order and its held face', () => {
    const source = {
      ...STEP.source,
      pattern: 'cp-1',
      held: { at: [3, 4], own: true },
      remembered: { 'crease-pattern': { mode: 'crease-pattern', rotationDeg: 10 } },
    } as DiagramStep['source'];
    expect(turnedInPlace({ ...STEP, source }, flat(75))!.source).toEqual({
      ...source,
      render: flat(75),
    });
  });
});

describe('a step that has to be captured again', () => {
  const { paperFaces, ...faceless } = captured(30);
  it.each<[string, DiagramStep, DiagramCpRender]>([
    ['shown from its other side', STEP, flat(120, { side: 'back' })],
    ['given a layer spread', STEP, flat(120, { spread: SPREAD })],
    ['losing its own', cpStep('s', flat(30, { spread: SPREAD }), captured(30, SPREAD)), flat(120)],
    ['at another layer solution', STEP, flat(120, { foldCase: 2 })],
    ['whose picture keeps no faces', { ...STEP, picture: faceless }, flat(120)],
    [
      'whose faces are a newer build’s',
      {
        ...STEP,
        picture: {
          ...faceless,
          paperFaces: JSON.stringify({ ...JSON.parse(paperFaces!), later: 1 }),
        },
      },
      flat(120),
    ],
    ['kept as an SVG', { ...STEP, picture: fixedPicture() }, flat(120)],
    [
      'kept as an image',
      { ...STEP, picture: { kind: 'asset', assetId: 'a', paperScale: null, key: 'asset:a' } },
      flat(120),
    ],
    [
      'whose spread failed',
      { ...STEP, picture: { ...captured(30), spreadFailed: true } },
      flat(120),
    ],
    ['with no picture', { ...STEP, picture: null }, flat(120)],
    ['a newer build’s', { ...STEP, unknown: { later: true } }, flat(120)],
    [
      'folded in 3D',
      cpStep('s', { mode: 'folded-3d', camera: DEFAULT_FOLDED_3D_CAMERA, side: 'front' }),
      { mode: 'folded-3d', camera: DEFAULT_FOLDED_3D_CAMERA, side: 'front' },
    ],
    [
      'a crease pattern',
      cpStep('s', { mode: 'crease-pattern', rotationDeg: 0 }),
      { mode: 'crease-pattern', rotationDeg: 90 },
    ],
    ['of Fold’s', foldStepStep('s', { render: flat(30) }, captured(30)), flat(120)],
  ])('%s', (_which, step, render) => {
    expect(turnedInPlace(step, render)).toBeNull();
  });
});
