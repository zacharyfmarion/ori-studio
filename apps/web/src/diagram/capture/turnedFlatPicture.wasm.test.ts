/**
 * A saved picture turned in place against a capture at the same turn, on a
 * real fold: one of Oriedita's own test patterns, 68 faces, with an aux crease
 * drawn across it, folded by the kernel on both sides and captured as a step's
 * picture is.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { initCpWasm } from '../../engine/oristudioCpTestSupport';
import type {
  OristudioCpFoldedFigureResult,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import {
  folded_figure_fold_selected,
  folded_figure_paper_scene,
  folded_figure_set_model,
  free_document,
  free_folded_figure,
  load_cp,
} from '../../generated/oristudio-cp-wasm/oristudio_cp_wasm';
import {
  createDiagram,
  setLinkedPicture,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramScenePicture,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { cpStep, stepsIn } from '../document/diagramSteps.fixtures';
import { flatScenePicture } from './captureFolded';
import { turnedFlatPicture, turnedInPlace } from './turnedFlatPicture';

type Side = 'front' | 'back';
const SIDES = ['front', 'back'] as const;
/** What a stored coordinate is rounded to, and the noise of taking one from another. */
const ONE_STEP = 0.01 + 1e-9;

const scenes = new Map<Side, OristudioCpFoldedPaperScene>();

beforeAll(async () => {
  await initCpWasm();
  const lines = readFileSync(
    resolve(process.cwd(), '../../third_party/oriedita/oriedita-data/src/test/resources/glitch.cp'),
    'utf8'
  )
    .trim()
    .split('\n');
  // The aux crease last, and not one of the lines folded, as a step's capture asks.
  const document = load_cp(`${[...lines, '4 -120 140 140 -120'].join('\n')}\n`, 'glitch');
  const folds = lines.map((_, index) => index + 1);
  for (const side of SIDES) {
    const result = folded_figure_fold_selected(
      document,
      folds,
      1,
      'Order5',
      undefined,
      0
    ) as OristudioCpFoldedFigureResult;
    if (side === 'back')
      folded_figure_set_model(result.handle, { ...result.snapshot.model, state: 'Back1' });
    scenes.set(side, folded_figure_paper_scene(result.handle) as OristudioCpFoldedPaperScene);
    free_folded_figure(result.handle);
  }
  free_document(document);
});

/** The fold captured on a side at a turn, as a step stores it. */
function captured(side: Side, rotationDeg: number): DiagramScenePicture {
  const result = flatScenePicture(scenes.get(side)!, rotationDeg);
  if (result.kind !== 'picture' || result.picture.kind !== 'scene') throw new Error('no drawing');
  return result.picture;
}

/** How far apart two values' numbers are at most; everything else in them has to be the same. */
function apart(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
  if (typeof a !== 'object' || a === null) {
    expect(a).toBe(b);
    return 0;
  }
  expect(Object.keys(a)).toEqual(Object.keys(b as object));
  return Math.max(
    0,
    ...Object.entries(a).map(([key, value]) => apart(value, (b as Record<string, unknown>)[key]))
  );
}

/** A picture's drawing and its faces on the paper, as they are kept. */
const drawnIn = ({ sceneJson, paperFaces }: DiagramScenePicture): unknown => [
  JSON.parse(sceneJson),
  JSON.parse(paperFaces!),
];

describe('a flat picture turned in place', () => {
  it('has the parts of a real one to turn', () => {
    const [scene, faces] = drawnIn(captured('back', 0)) as [
      { items: { kind: string; role?: string }[] },
      { rings: unknown[]; creases: unknown[] },
    ];
    expect(scene.items.filter(({ kind }) => kind === 'face').length).toBeGreaterThan(50);
    expect(scene.items.filter(({ role }) => role === 'edge').length).toBeGreaterThan(50);
    expect(scene.items.some(({ role }) => role === 'aux')).toBe(true);
    expect(faces.rings).toHaveLength(68);
    expect(faces.creases.length).toBeGreaterThan(3);
  });

  it.each(SIDES)('is the capture itself at a quarter turn from it, on the %s', (side) => {
    for (const from of [0, 37, 112.5, 300]) {
      for (const by of [90, 180, -90])
        expect(turnedFlatPicture(captured(side, from), by), `${from} by ${by}`).toEqual(
          captured(side, from + by)
        );
    }
  });

  it.each(SIDES)('is within one rounding step of the capture at any other, on the %s', (side) => {
    for (const from of [0, 37, 300]) {
      for (const by of [22.5, 45, 127.5, -10.3]) {
        const turned = turnedFlatPicture(captured(side, from), by)!;
        const again = captured(side, from + by);
        expect(apart(drawnIn(turned), drawnIn(again)), `${from} by ${by}`).toBeLessThan(ONE_STEP);
        const { paperScale, styleKey } = again;
        expect(turned).toMatchObject({ kind: 'scene', paperScale, styleKey });
      }
    }
  });

  it('drifts no more than a tenth of a pixel in a full circle of small turns', () => {
    let picture = captured('front', 0);
    for (let turn = 0; turn < 24; turn += 1) picture = turnedFlatPicture(picture, 15)!;
    expect(apart(drawnIn(picture), drawnIn(captured('front', 0)))).toBeLessThan(0.1);
  });
});

describe('a step turned in place', () => {
  const flat = (side: Side, rotationDeg: number): DiagramCpRender => ({
    mode: 'folded-flat',
    side,
    rotationDeg,
    foldCase: 1,
  });
  const MARKS: KnownDiagramAnnotation[] = [
    { id: 'm-1', kind: 'valley-arrow', from: [0.2, 0.3], to: [0.6, 0.4], bend: 0.1 },
    { id: 'm-2', kind: 'valley-arrow', from: [0.7, 0.1], to: [0.3, 0.9], bend: -0.2 },
  ];

  const holding = (step: DiagramStep): DiagramDocument => ({
    ...createDiagram({ newId: () => 'diagram-1' }),
    steps: [step],
  });
  const marked = (picture: DiagramScenePicture, patch: Partial<DiagramStep> = {}): DiagramStep => ({
    ...cpStep('s', flat('front', 30), picture),
    annotations: MARKS,
    annotatedPictureKey: picture.key,
    ...patch,
  });
  /** The step after its turn, and after the capture at the same turn. */
  function both(step: DiagramStep, rotationDeg: number): [turned: DiagramStep, again: DiagramStep] {
    const render = flat('front', rotationDeg);
    const source = { ...(step.source as DiagramCpSource), render };
    const link = turnedInPlace(step, render)!;
    expect(link.source).toEqual(source);
    return [
      stepsIn(setLinkedPicture(holding(step), 's', link))[0]!,
      stepsIn(
        setLinkedPicture(holding(step), 's', { source, picture: captured('front', rotationDeg) })
      )[0]!,
    ];
  }

  it('is left as the capture leaves it, its marks moved with the picture', () => {
    const step = marked(captured('front', 30));
    const [turned, again] = both(step, 120);
    expect(turned).toEqual(again);
    expect(turned.annotations).not.toEqual(step.annotations);
    expect(turned.annotatedPictureKey).toBe(turned.picture!.key);

    const [at75, again75] = both(step, 75);
    // Marks are in the picture's units: a rounding step is a fifty-thousandth of its longer side.
    expect(apart(at75.annotations, again75.annotations)).toBeLessThan(1e-4);
    expect(at75.annotatedPictureKey).toBe(at75.picture!.key);
  });

  it('keeps an enlarged step’s frame on its paper, as the capture does', () => {
    const zoom = {
      from: 'area-1',
      shape: 'circle' as const,
      frame: { centre: [0.45, 0.4] as [number, number], radius: 0.12 },
    };
    const step = marked(captured('front', 30), { zoom });
    const [turned, again] = both(step, 120);
    expect(turned).toEqual(again);
    expect(turned.zoom).not.toEqual(zoom);
    const [at75, again75] = both(step, 75);
    expect(apart(at75.zoom, again75.zoom)).toBeLessThan(1e-4);
  });
});
