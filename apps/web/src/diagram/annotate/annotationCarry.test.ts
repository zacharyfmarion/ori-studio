import { describe, expect, it } from 'vitest';
import { turnClockwise } from '../../lib/geometry';
import {
  encodeLayerOrderRecord,
  type LayerOrderAttention,
  type LayerOrderRecord,
} from '../../lib/layerOrder/layerOrderRecord';
import type { PaperItem, PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import {
  annotationsOutOfStep,
  createDiagram,
  insertSteps,
  setFoldStepPicture,
  setLinkedPicture,
  setReferencesSide,
  setStepPicture,
  setUploadPose,
  type DiagramAnnotation,
  type DiagramCpRender,
  type DiagramDocument,
  type DiagramScenePicture,
  type DiagramStep,
  type KnownDiagramAnnotation,
  type QuarterTurns,
} from '../document/diagramDocument';
import { storableScene, storedSceneStep } from '../capture/captureGeometry';
import { storedSceneJson } from '../document/diagramFile';
import {
  cpSource,
  cpStep,
  foldStepSource,
  foldStepStep,
  referencesStep,
  scenePicture,
  stepsIn,
} from '../document/diagramSteps.fixtures';
import { flatScenePicture } from '../capture/captureFolded';
import { olderCapture } from '../pictures/olderCapture.fixtures';
import { storedScene } from '../pictures/storedScene';
import { plainBook, precreasedBook } from '../../cp-workspace/folded/foldedPrecrease.fixtures';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { face, sceneOf } from '../../lib/paper/paperScene.fixtures';
import { poseMove } from './annotationCarry';
import { rightAngleAt, rightAngleDiagonal } from './annotationModel';
import { compiledAnnotation } from './annotationPrimitives';

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"/>';
const ASSET = {
  id: 'asset-1',
  kind: 'svg' as const,
  svg: SVG,
  widthPx: 400,
  heightPx: 300,
  bytes: SVG.length,
};

const POSES = [0, 1, 2, 3].flatMap((turns) =>
  [false, true].map((mirrored) => ({ rotationQuarterTurns: turns as QuarterTurns, mirrored }))
);

const ARROW: KnownDiagramAnnotation = {
  id: 'a-1',
  kind: 'valley-arrow',
  from: [0.1, 0.2],
  to: [0.5, 0.2],
  bend: 0.1,
};

/** A document of one step, its annotations drawn on the picture it has. */
function annotated(step: DiagramStep, annotations: DiagramAnnotation[] = [ARROW]): DiagramDocument {
  const drawn = { ...step, annotations, annotatedPictureKey: step.picture?.key ?? null };
  return {
    ...insertSteps(createDiagram({ title: 'Crane' }), [drawn], 0),
    assets: { [ASSET.id]: ASSET },
  };
}

function uploadStep(): DiagramStep {
  return {
    ...cpStep('step-1'),
    source: { kind: 'upload', assetId: ASSET.id, rotationQuarterTurns: 0, mirrored: false },
    picture: { kind: 'asset', assetId: ASSET.id, paperScale: null, key: `asset:${ASSET.id}` },
  };
}

const close = (point: readonly number[], expected: readonly number[]) =>
  point.forEach((value, index) => expect(value).toBeCloseTo(expected[index]!, 9));

describe('an upload re-posed', () => {
  it('moves a point with what the picture shows', () => {
    const upright = POSES[0]!;
    // A quarter turn clockwise: the top-left corner goes to the top right of a 300 × 400 picture.
    const right = poseMove(400, 300, upright, { rotationQuarterTurns: 1, mirrored: false });
    close(right.point([0, 0]), [0.75, 0]);
    close(right.point([1, 0.75]), [0, 1]);
    expect(right).toMatchObject({ mirrors: false, turnDeg: 90 });
    close(
      poseMove(400, 300, upright, { rotationQuarterTurns: 0, mirrored: true }).point([0.1, 0.2]),
      [0.9, 0.2]
    );
  });

  it('comes back to where it was from any pose, through any other', () => {
    for (const a of POSES) {
      for (const b of POSES) {
        const there = poseMove(400, 300, a, b);
        const back = poseMove(400, 300, b, a);
        close(back.point(there.point([0.13, 0.41])), [0.13, 0.41]);
        expect(there.mirrors).toBe(a.mirrored !== b.mirrored);
      }
    }
  });

  it('carries the annotations, and keeps them in step with the picture', () => {
    const document = annotated(uploadStep());
    const turned = stepsIn(
      setUploadPose(document, 'step-1', { rotationQuarterTurns: 1, mirrored: false })
    )[0]!;
    const arrow = turned.annotations[0] as KnownDiagramAnnotation;
    close(arrow.from, [0.75 - 0.2, 0.1]);
    expect(arrow.bend).toBe(0.1);
    expect(annotationsOutOfStep(turned)).toBe(false);
    const flipped = stepsIn(
      setUploadPose(document, 'step-1', { rotationQuarterTurns: 0, mirrored: true })
    )[0]!;
    expect((flipped.annotations[0] as KnownDiagramAnnotation).bend).toBe(-0.1);
    // A picture flipped is the same side of the paper: its folds keep their names (17c).
    expect((flipped.annotations[0] as KnownDiagramAnnotation).kind).toBe('valley-arrow');
  });
});

describe('equal divisions carried (Revision 2)', () => {
  const DIVISIONS: KnownDiagramAnnotation = {
    id: 'd-1',
    kind: 'divisions',
    from: [0, 0],
    to: [1, 0],
    parts: 5,
    offset: 2.5,
    mirrored: true,
    ticks: 2,
    numbered: true,
  };

  it('keep their line on the paper’s same side through a mirror, and their print sizes through a turn', () => {
    const document = annotated(uploadStep(), [DIVISIONS]);
    const flipped = stepsIn(
      setUploadPose(document, 'step-1', { rotationQuarterTurns: 0, mirrored: true })
    )[0]!;
    const mirrored = flipped.annotations[0] as KnownDiagramAnnotation;
    close(mirrored.from, [1, 0]);
    close(mirrored.to, [0, 0]);
    // Its side turned over with the picture: still off the top edge.
    expect(mirrored.mirrored).toBeUndefined();
    expect(mirrored).toMatchObject({ parts: 5, offset: 2.5, ticks: 2, numbered: true });
    const turned = stepsIn(
      setUploadPose(document, 'step-1', { rotationQuarterTurns: 1, mirrored: false })
    )[0]!;
    expect(turned.annotations[0]).toMatchObject({
      parts: 5,
      offset: 2.5,
      mirrored: true,
      ticks: 2,
      numbered: true,
    });
  });

  it('turn their side over on a References step turned over', () => {
    const back = stepsIn(
      setReferencesSide(annotated(referencesStep('step-1'), [DIVISIONS]), 'step-1', true)
    )[0]!;
    expect((back.annotations[0] as KnownDiagramAnnotation).mirrored).toBeUndefined();
  });
});

describe('a References step turned over', () => {
  it('flips its annotations about the sheet, and keeps them in step with the other side', () => {
    const document = annotated(referencesStep('step-1'));
    const back = stepsIn(setReferencesSide(document, 'step-1', true))[0]!;
    const arrow = back.annotations[0] as KnownDiagramAnnotation;
    close(arrow.from, [0.9, 0.2]);
    expect(arrow.bend).toBe(-0.1);
    expect(back.annotatedPictureKey).toBe(back.picture?.key);
    expect(annotationsOutOfStep(back)).toBe(false);
  });

  /** Marks drawn by hand on a References card, a fold of every kind among them (17c). */
  const DRAWN: KnownDiagramAnnotation[] = [
    { id: 'valley', kind: 'valley-line', from: [0.1, 0.3], to: [0.9, 0.3] },
    {
      id: 'mountain',
      kind: 'mountain-line',
      from: [0.1, 0.4],
      to: [0.9, 0.4],
      behind: { from: 1 },
    },
    { id: 'arrow', kind: 'valley-arrow', from: [0.1, 0.6], to: [0.4, 0.6], bend: 0.1 },
    {
      id: 'shaped',
      kind: 'mountain-arrow',
      from: [0.6, 0.6],
      to: [0.9, 0.6],
      path: [
        { at: [0.6, 0.6], out: [0.7, 0.45] },
        { at: [0.9, 0.6], in: [0.8, 0.45] },
      ],
    },
    { id: 'unfold', kind: 'fold-unfold-arrow', from: [0.1, 0.8], to: [0.4, 0.8] },
    { id: 'solid', kind: 'solid-line', from: [0.1, 0.5], to: [0.9, 0.5], color: '#c91d87' },
    { id: 'hidden', kind: 'hidden-line', from: [0.1, 0.2], to: [0.9, 0.2] },
    { id: 'ring', kind: 'circle', from: [0, 1], to: [0, 1] },
    {
      id: 'letter',
      kind: 'label',
      from: [0, 1],
      to: [0, 1],
      text: 'P',
      bold: true,
      sizePt: 9,
      offsetPt: [-6, 4],
    },
  ];

  it('names every fold from the other side, drawn by hand or not, as the card names its own (RM7)', () => {
    const document = annotated(referencesStep('step-1'), DRAWN);
    const back = stepsIn(setReferencesSide(document, 'step-1', true))[0]!;
    const marks = back.annotations as KnownDiagramAnnotation[];
    expect(marks.map((mark) => [mark.id, mark.kind])).toEqual([
      ['valley', 'mountain-line'],
      ['mountain', 'valley-line'],
      ['arrow', 'mountain-arrow'],
      ['shaped', 'valley-arrow'],
      ['unfold', 'fold-unfold-arrow'],
      ['solid', 'solid-line'],
      ['hidden', 'hidden-line'],
      ['ring', 'circle'],
      ['letter', 'label'],
    ]);
    // Mirrored about the sheet as before, each with what else it carries.
    close(marks[0]!.from, [0.9, 0.3]);
    expect(marks[1]!.behind).toEqual({ from: 1 });
    expect(marks[2]!.bend).toBe(-0.1);
    expect(marks[5]!.color).toBe('#c91d87');
    close(marks[8]!.offsetPt!, [6, 4]);
    // A shaped arrow's head is its kind's: the mountain drawn on the front is a valley from the back.
    const shaped = compiledAnnotation(marks[3]!);
    expect(
      shaped?.kind === 'mark' && shaped.primitive.kind === 'path-arrow'
        ? shaped.primitive.fold
        : null
    ).toBe('valley');
    expect(annotationsOutOfStep(back)).toBe(false);

    // Turned back, each is named as it was drawn, where it was drawn.
    const again = stepsIn(setReferencesSide({ ...document, steps: [back] }, 'step-1', false))[0]!;
    const returned = again.annotations as KnownDiagramAnnotation[];
    expect(returned.map((mark) => mark.kind)).toEqual(DRAWN.map((mark) => mark.kind));
    returned.forEach((mark, index) => {
      close(mark.from, DRAWN[index]!.from);
      close(mark.to, DRAWN[index]!.to);
    });
  });

  it('leaves them out of step if they already were', () => {
    const step = {
      ...referencesStep('step-1'),
      annotations: [ARROW],
      annotatedPictureKey: 'another-picture',
    };
    const document = { ...insertSteps(createDiagram(), [step], 0) };
    const back = stepsIn(setReferencesSide(document, 'step-1', true))[0]!;
    // Drawn on another picture, never placed on this one: not moved, and still out of step.
    expect(back.annotations).toEqual([ARROW]);
    expect(back.annotatedPictureKey).toBe('another-picture');
    expect(annotationsOutOfStep(back)).toBe(true);
    // Turned back, the picture is the one they are out of step with still.
    const again = stepsIn(setReferencesSide({ ...document, steps: [back] }, 'step-1', false))[0]!;
    expect(again.annotations).toEqual([ARROW]);
    expect(annotationsOutOfStep(again)).toBe(true);
  });
});

describe('a crease pattern put on its back’s colour (Front | Back)', () => {
  it('moves nothing and names every fold as it was (Zach, 2026-10-06), its marks in step with the new picture', () => {
    const marks: KnownDiagramAnnotation[] = [
      { id: 'valley', kind: 'valley-line', from: [0.1, 0.3], to: [0.9, 0.3] },
      { id: 'arrow', kind: 'mountain-arrow', from: [0.1, 0.6], to: [0.4, 0.6], bend: 0.1 },
    ];
    const front = cpStep(
      'step-1',
      { mode: 'crease-pattern', rotationDeg: 0 },
      scenePicture('scene-front')
    );
    const back = stepsIn(
      setLinkedPicture(annotated(front, marks), 'step-1', {
        source: cpSource({ mode: 'crease-pattern', rotationDeg: 0, side: 'back' }),
        picture: scenePicture('scene-back'),
      })
    )[0]!;
    expect(back.annotations).toEqual(marks);
    expect(back.annotatedPictureKey).toBe('scene-back');
  });
});

describe('a Perspective 3D picture updated to equal opening (Update)', () => {
  const PERSPECTIVE = {
    kind: 'perspective' as const,
    camera: { yaw: 0.3, pitch: -0.4, zoom: 1 },
    orderSide: 'front' as const,
  };
  const V1 = {
    kind: 'connected' as const,
    version: 1 as const,
    amount: 2,
    reveal: [0, 0] as [number, number],
  };
  const SAVED = {
    mode: 'folded-flat' as const,
    side: 'front' as const,
    rotationDeg: 30,
    foldCase: 1,
    spread: V1,
    presentation: PERSPECTIVE,
  };
  // Update rounds the amount that keeps the picture, which can change the stored scene's key but not the picture.
  const updated = (amount: number) => ({
    ...SAVED,
    spread: { ...V1, version: 3 as const, amount },
  });

  /** The step posed from `before`, its picture replaced by `picture` posed from `render`: by default drawn the same, under another key. */
  function linkedUpdate(
    render: DiagramCpRender,
    before: DiagramCpRender = SAVED,
    picture = scenePicture('scene-v2')
  ) {
    const step = cpStep('step-1', before, scenePicture('scene-v1'));
    return stepsIn(
      setLinkedPicture(annotated(step), 'step-1', { source: cpSource(render), picture })
    )[0]!;
  }

  /** The replacing picture with its paper's far corner drawn `by` px further right. */
  function cornerMoved(by: number): DiagramScenePicture {
    const picture = scenePicture('scene-v2');
    const scene = structuredClone(storedScene(picture)!);
    const sheet = scene.items.find((item) => item.kind === 'face')!;
    const [x, y] = sheet.rings[0]![2]!;
    sheet.rings[0]![2] = [x + by, y];
    return { ...picture, sceneJson: storedSceneJson(scene)! };
  }

  it('keeps the marks in step, where they were, when the picture is kept', () => {
    const after = linkedUpdate(updated(0.1854));
    expect(after.annotations).toEqual([ARROW]);
    expect(after.annotatedPictureKey).toBe('scene-v2');
    expect(annotationsOutOfStep(after)).toBe(false);
    // Drawn a grid step otherwise, as rounding the amount can: the same picture.
    expect(
      annotationsOutOfStep(linkedUpdate(updated(0.1854), SAVED, cornerMoved(storedSceneStep(100))))
    ).toBe(false);
  });

  it('says the picture changed when the Update draws it apart from the one it replaces, as an older build drew it', () => {
    expect(annotationsOutOfStep(linkedUpdate(updated(0.1854), SAVED, cornerMoved(1)))).toBe(true);
  });

  it('says the picture changed when the Update came down to 100%, or anything but the version moved', () => {
    expect(annotationsOutOfStep(linkedUpdate(updated(2), SAVED, cornerMoved(2)))).toBe(true);
    // Shown in Perspective 3D for the first time: version 2 at the same amount, which draws it otherwise.
    const { presentation: _shown, ...flat } = SAVED;
    expect(
      annotationsOutOfStep(linkedUpdate(updated(0.4), { ...flat, spread: { ...V1, amount: 0.4 } }))
    ).toBe(true);
    // The Amount moved at one version, either one.
    expect(annotationsOutOfStep(linkedUpdate(updated(0.6), updated(0.5)))).toBe(true);
    expect(
      annotationsOutOfStep(
        linkedUpdate(
          { ...SAVED, spread: { ...V1, amount: 0.6 } },
          { ...SAVED, spread: { ...V1, amount: 0.5 } }
        )
      )
    ).toBe(true);
    // Another camera.
    const camera = { yaw: 0.9, pitch: -0.4, zoom: 1 };
    expect(
      annotationsOutOfStep(
        linkedUpdate({ ...updated(0.1854), presentation: { ...PERSPECTIVE, camera } })
      )
    ).toBe(true);
  });

  it('keeps an enlarged step’s marks in step the same way, its frame where it was', () => {
    const frame = { centre: [0.4, 0.45] as [number, number], radius: 0.1 };
    const step = {
      ...cpStep('step-1', SAVED, scenePicture('scene-v1')),
      zoom: { from: 'area-gone', shape: 'circle' as const, frame },
    };
    const after = stepsIn(
      setLinkedPicture(annotated(step), 'step-1', {
        source: cpSource(updated(0.1854)),
        picture: scenePicture('scene-v2'),
      })
    )[0]!;
    expect(after.zoom!.frame).toEqual(frame);
    expect(after.annotations).toEqual([ARROW]);
    expect(after.annotatedPictureKey).toBe('scene-v2');
    expect(annotationsOutOfStep(after)).toBe(false);
    const capped = stepsIn(
      setLinkedPicture(annotated(step), 'step-1', {
        source: cpSource(updated(2)),
        picture: cornerMoved(2),
      })
    )[0]!;
    expect(annotationsOutOfStep(capped)).toBe(true);
  });

  it('keeps a Fold step’s marks in step the same way', () => {
    const step = foldStepStep('step-1', { render: SAVED }, scenePicture('scene-v1'));
    const { document } = setFoldStepPicture(annotated(step), 'step-1', {
      source: foldStepSource({ render: updated(0.1854) }),
      picture: scenePicture('scene-v2'),
      marks: [],
    });
    const after = stepsIn(document)[0]!;
    expect(after.annotations).toEqual([ARROW]);
    expect(annotationsOutOfStep(after)).toBe(false);
  });
});

describe('a folded step captured again as it was, though an earlier build stored it another way', () => {
  const render = { mode: 'folded-flat', side: 'front', rotationDeg: 30, foldCase: 1 } as const;
  const captured = (kernel: OristudioCpFoldedPaperScene): DiagramScenePicture => {
    const result = flatScenePicture(kernel, render.rotationDeg);
    if (result.kind !== 'picture' || result.picture.kind !== 'scene') throw new Error('a scene');
    return result.picture;
  };
  const now = captured(precreasedBook());
  const older = olderCapture(now);
  const refreshed = (
    document: DiagramDocument,
    picture: DiagramScenePicture,
    to: DiagramCpRender = render
  ) =>
    setLinkedPicture(document, 'step-1', {
      source: { ...cpSource(to), fingerprint: 'fp-2' },
      picture,
    }).steps[0] as DiagramStep;

  it('keeps its marks where they are, in step, with one it cannot read among them', () => {
    const marks: DiagramAnnotation[] = [
      ARROW,
      { id: 'n-1', unknown: { id: 'n-1', kind: 'spiral' } },
    ];
    const document = annotated(cpStep('step-1', render, older), marks);
    const step = refreshed(document, now);
    expect(step.picture?.key).toBe(now.key);
    expect(step.annotations).toEqual(marks);
    expect(step.annotatedPictureKey).toBe(now.key);
    expect(annotationsOutOfStep(step)).toBe(false);
  });

  it('leaves them out of step if they already were, and with a picture of anything else', () => {
    const document = annotated(cpStep('step-1', render, older));
    const stale = {
      ...document,
      steps: [{ ...(document.steps[0] as DiagramStep), annotatedPictureKey: 'scene-before' }],
    };
    expect(annotationsOutOfStep(refreshed(stale, now))).toBe(true);
    expect(annotationsOutOfStep(refreshed(document, captured(plainBook())))).toBe(true);
    // Its pose another, though the picture is not: a turn is carried by its own rule.
    expect(annotationsOutOfStep(refreshed(document, now, { ...render, foldCase: 2 }))).toBe(true);
  });
});

describe('a simulated view painted otherwise, its paper and its camera where they were', () => {
  const VIEW = { yaw: 0.4, pitch: -0.9, zoom: 1.2 };
  const shape = { sheet: 'sk1:a', state: 'ss1:AAAA', settled: true };
  const render = { mode: 'simulated', foldPercent: 74, view: VIEW, shape } as const;
  const MARKS: DiagramAnnotation[] = [ARROW, { id: 'n-1', unknown: { id: 'n-1', kind: 'spiral' } }];
  // The sheet its crease no longer shows on: not the picture painted as it was.
  const { items, ...sheet } = JSON.parse(scenePicture().sceneJson) as PaperScene;
  const sceneJson = JSON.stringify({ ...sheet, items: items.slice(0, -1) });
  const repainted = (
    to: DiagramCpRender,
    from: DiagramCpRender = render,
    fingerprint = 'fp-1'
  ): DiagramStep =>
    setLinkedPicture(annotated(cpStep('step-1', from), MARKS), 'step-1', {
      source: { ...cpSource(to), fingerprint },
      picture: { ...scenePicture('scene-repainted'), sceneJson },
    }).steps[0] as DiagramStep;

  it('keeps its marks where they are, in step, one it cannot read among them', () => {
    const inOrder = { ...render, foldedOrder: true } as const;
    for (const step of [
      // Folded layer order turned on, and off again.
      repainted(inOrder),
      repainted(render, inOrder),
      // Drawn in another light or by another build, or once the solver settled with a face pinned.
      repainted(render),
      repainted({ ...render, shape: { ...shape, settled: false, pins: 'sp1:' } }),
      // The flat sheet, which needs no positions.
      repainted(
        { mode: 'simulated', foldPercent: 0, view: VIEW, foldedOrder: true },
        { mode: 'simulated', foldPercent: 0, view: VIEW }
      ),
    ]) {
      expect(step.annotations).toEqual(MARKS);
      expect(step.annotatedPictureKey).toBe('scene-repainted');
      expect(annotationsOutOfStep(step)).toBe(false);
    }
  });

  it('leaves them out of step with the paper or the camera anywhere else', () => {
    const unkept = { mode: 'simulated', foldPercent: 74, view: VIEW } as const;
    for (const step of [
      repainted({ ...render, view: { ...VIEW, yaw: 0.5 }, foldedOrder: true }),
      repainted({ ...render, shape: { ...shape, state: 'ss1:BBBB' }, foldedOrder: true }),
      repainted(render, unkept),
      // Folded, and neither step says where to.
      repainted({ ...unkept, foldedOrder: true }, unkept),
      // The same positions of other creases.
      repainted(render, render, 'fp-2'),
    ]) {
      expect(step.annotations).toEqual(MARKS);
      expect(annotationsOutOfStep(step)).toBe(true);
    }
  });
});

/** A scene mirrored side to side about its origin, as a crease pattern turned over is drawn. */
function mirrored(scene: PaperScene): PaperScene {
  const point = ([x, y]: ScenePoint): ScenePoint => [-x + 0, y];
  const items = scene.items.map((item): PaperItem =>
    item.kind === 'face'
      ? { ...item, rings: item.rings.map((ring) => ring.map(point)) }
      : item.kind === 'line'
        ? { ...item, a: point(item.a), b: point(item.b) }
        : item
  );
  const { minX, minY, maxX, maxY } = scene.bounds;
  return { ...scene, items, bounds: { minX: -maxX + 0, minY, maxX: -minX + 0, maxY } };
}

// Zach, 2026-10-12: "the lines should also mirror... basically it's like flipping the paper over for real."
describe('a crease pattern turned over on its back (Flip creases)', () => {
  /** The crane's step 4, on its back, and turned over: its turn run the other way. */
  const BACK = { mode: 'crease-pattern' as const, rotationDeg: 315, side: 'back' as const };
  const OVER = {
    mode: 'crease-pattern' as const,
    rotationDeg: 45,
    side: 'back' as const,
    flipCreases: true as const,
  };
  const DRAWN: KnownDiagramAnnotation[] = [
    { id: 'valley', kind: 'valley-line', from: [0.1, 0.3], to: [0.7, 0.3] },
    { id: 'arrow', kind: 'mountain-arrow', from: [0.1, 0.6], to: [0.4, 0.6], bend: 0.1 },
    { id: 'over', kind: 'turn-over', from: [0.5, 0.5], to: [0.5, 0.5], axis: 'vertical' },
    { id: 'words', kind: 'label', from: [0.2, 0.8], to: [0.2, 0.8], text: 'Fold' },
  ];

  /** The two pictures: the turned-over one the first mirrored, as `creasePatternScene` draws it. */
  function pictures() {
    const before = scenePicture('scene-back');
    const scene = storedScene(before)!;
    const after = { ...before, sceneJson: storedSceneJson(mirrored(scene))!, key: 'scene-over' };
    return { before, after, scene };
  }

  it('mirrors every mark with the picture, side to side as it is shown, and names its folds from the other side', () => {
    const { before, after, scene } = pictures();
    const over = stepsIn(
      setLinkedPicture(annotated(cpStep('step-1', BACK, before), DRAWN), 'step-1', {
        source: cpSource(OVER),
        picture: after,
      })
    )[0]!;
    const marks = over.annotations as KnownDiagramAnnotation[];
    // A valley is a mountain from the back, and a mountain a valley; a turn-over and words keep their kind.
    expect(marks.map((mark) => mark.kind)).toEqual([
      'mountain-line',
      'valley-arrow',
      'turn-over',
      'label',
    ]);
    // Where each was on the paper, mirrored within the picture's frame.
    const { minX, minY, maxX, maxY } = scene.bounds;
    const width = (maxX - minX) / Math.max(maxX - minX, maxY - minY);
    marks.forEach((mark, index) => {
      close(mark.from, [width - DRAWN[index]!.from[0], DRAWN[index]!.from[1]]);
      close(mark.to, [width - DRAWN[index]!.to[0], DRAWN[index]!.to[1]]);
    });
    // An arc bulges the other way, and a mirror side to side turns no turn-over's axis — not even at an eighth.
    expect(marks[1]!.bend).toBe(-0.1);
    expect(marks[2]!.axis).toBe('vertical');
    expect(marks[3]!.text).toBe('Fold');
    expect(over.annotatedPictureKey).toBe('scene-over');
    expect(annotationsOutOfStep(over)).toBe(false);
  });

  it('brings every mark back, named as it was drawn, when it is turned back', () => {
    const { before, after } = pictures();
    const document = annotated(cpStep('step-1', BACK, before), DRAWN);
    const over = stepsIn(
      setLinkedPicture(document, 'step-1', { source: cpSource(OVER), picture: after })
    )[0]!;
    const back = stepsIn(
      setLinkedPicture({ ...document, steps: [over] }, 'step-1', {
        source: cpSource(BACK),
        picture: before,
      })
    )[0]!;
    const marks = back.annotations as KnownDiagramAnnotation[];
    expect(marks.map(({ from: _from, to: _to, ...rest }) => rest)).toEqual(
      DRAWN.map(({ from: _from, to: _to, ...rest }) => rest)
    );
    marks.forEach((mark, index) => {
      close(mark.from, DRAWN[index]!.from);
      close(mark.to, DRAWN[index]!.to);
    });
    expect(back.annotatedPictureKey).toBe('scene-back');
  });

  it('turns them over when the back brings back Flip creases kept on the front, and back when the front lets it go', () => {
    const { before, after } = pictures();
    // The front, Flip creases kept and drawing nothing, at the turn the back undoes.
    const front = { mode: 'crease-pattern' as const, rotationDeg: 315, flipCreases: true as const };
    const document = annotated(cpStep('step-1', front, before), DRAWN);
    const over = stepsIn(
      setLinkedPicture(document, 'step-1', { source: cpSource(OVER), picture: after })
    )[0]!;
    expect((over.annotations as KnownDiagramAnnotation[]).map((mark) => mark.kind)).toEqual([
      'mountain-line',
      'valley-arrow',
      'turn-over',
      'label',
    ]);
    const again = stepsIn(
      setLinkedPicture({ ...document, steps: [over] }, 'step-1', {
        source: cpSource(front),
        picture: before,
      })
    )[0]!;
    (again.annotations as KnownDiagramAnnotation[]).forEach((mark, index) => {
      expect(mark.kind).toBe(DRAWN[index]!.kind);
      close(mark.from, DRAWN[index]!.from);
    });
  });

  it('turns no turn-over’s axis through a turn-over and back at any turn, and turns it with a quarter turn after', () => {
    const { before, after, scene } = pictures();
    const turn = {
      ...before,
      sceneJson: storedSceneJson(turned(mirrored(scene), 90))!,
      key: 'scene-over-turned',
    };
    for (const rotationDeg of [0, 30, 45, 135, 225, 315]) {
      const was = { ...BACK, rotationDeg };
      const is = { ...OVER, rotationDeg: (360 - rotationDeg) % 360 };
      const document = annotated(cpStep('step-1', was, before), [DRAWN[2]!]);
      const over = stepsIn(
        setLinkedPicture(document, 'step-1', { source: cpSource(is), picture: after })
      )[0]!;
      expect((over.annotations[0] as KnownDiagramAnnotation).axis).toBe('vertical');
      // A quarter turn of the turned-over picture turns it as a quarter turn of any picture does.
      const quarter = stepsIn(
        setLinkedPicture({ ...document, steps: [over] }, 'step-1', {
          source: cpSource({ ...is, rotationDeg: (is.rotationDeg + 90) % 360 }),
          picture: turn,
        })
      )[0]!;
      expect((quarter.annotations[0] as KnownDiagramAnnotation).axis).toBe('horizontal');
    }
  });
});

/** A scene turned clockwise about its origin, as a linked capture turns its pattern. */
function turned(scene: PaperScene, degrees: number): PaperScene {
  const turn = turnClockwise(degrees);
  const point = ([x, y]: ScenePoint): ScenePoint => {
    const p = turn({ x, y });
    return [p.x, p.y];
  };
  const items = scene.items.map((item): PaperItem =>
    item.kind === 'face'
      ? { ...item, rings: item.rings.map((ring) => ring.map(point)) }
      : item.kind === 'line'
        ? { ...item, a: point(item.a), b: point(item.b) }
        : item
  );
  const xs = items.flatMap((item) =>
    item.kind === 'face' ? item.rings.flat().map(([x]) => x) : []
  );
  const ys = items.flatMap((item) =>
    item.kind === 'face' ? item.rings.flat().map(([, y]) => y) : []
  );
  return {
    ...scene,
    items,
    bounds: {
      minX: Math.min(...xs),
      minY: Math.min(...ys),
      maxX: Math.max(...xs),
      maxY: Math.max(...ys),
    },
  };
}

describe('a linked picture turned about its middle', () => {
  it('turns its annotations with it, through the two pictures’ frames', () => {
    const before = scenePicture();
    const sceneBefore = storedScene(before)!;
    const after = {
      ...before,
      sceneJson: storedSceneJson(turned(sceneBefore, 90))!,
      key: 'scene-turned',
    };
    const document = annotated(cpStep('step-1'));
    const moved = setLinkedPicture(document, 'step-1', {
      source: cpSource({ mode: 'crease-pattern', rotationDeg: 90 }),
      picture: after,
    }).steps[0] as DiagramStep;
    // Where the arrow's tail was on the paper, turned, in the new frame.
    const { bounds: was } = sceneBefore;
    const { bounds: is } = storedScene(after)!;
    const span = (bounds: typeof was) =>
      Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
    const scenePoint = turnClockwise(90)({
      x: was.minX + 0.1 * span(was),
      y: was.minY + 0.2 * span(was),
    });
    close((moved.annotations[0] as KnownDiagramAnnotation).from, [
      (scenePoint.x - is.minX) / span(is),
      (scenePoint.y - is.minY) / span(is),
    ]);
    expect(moved.annotatedPictureKey).toBe('scene-turned');
  });

  describe('its layers spread (Phase 13)', () => {
    const FLAT = {
      mode: 'folded-flat' as const,
      side: 'front' as const,
      rotationDeg: 0,
      foldCase: 1,
    };
    const SPREAD = { kind: 'depth' as const, amount: 0.05, toward: 'up-left' as const };

    /** The scene with a deeper layer stepped up and to the left: the nearest layer stays where it is. */
    function spreadScene(scene: PaperScene): PaperScene {
      const top = scene.items.find((item) => item.kind === 'face')!;
      if (top.kind !== 'face') throw new Error('a face');
      const deeper = {
        ...top,
        face: top.face + 1,
        rings: top.rings.map((ring) => ring.map(([x, y]): ScenePoint => [x - 30, y - 30])),
      };
      const items = [deeper, ...scene.items];
      const { bounds } = scene;
      return {
        ...scene,
        items,
        bounds: { ...bounds, minX: bounds.minX - 30, minY: bounds.minY - 30 },
      };
    }

    /** Where a picture point of `before` lands in `after`, carried as a scene point turned by `degrees`. */
    function expectedFrom(
      before: PaperScene,
      after: PaperScene,
      point: [number, number],
      degrees: number
    ) {
      const span = (bounds: PaperScene['bounds']) =>
        Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
      const { bounds: was } = before;
      const { bounds: is } = after;
      const at = turnClockwise(degrees)({
        x: was.minX + point[0] * span(was),
        y: was.minY + point[1] * span(was),
      });
      return [(at.x - is.minX) / span(is), (at.y - is.minY) / span(is)];
    }

    it('keeps them on the nearest layer, which stays put in the scene, when only the spread changes', () => {
      const before = scenePicture();
      const sceneBefore = storedScene(before)!;
      const spread = spreadScene(sceneBefore);
      const after = { ...before, sceneJson: storedSceneJson(spread)!, key: 'scene-spread' };
      const document = annotated(cpStep('step-1', FLAT));
      const moved = setLinkedPicture(document, 'step-1', {
        source: cpSource({ ...FLAT, spread: SPREAD }),
        picture: after,
      }).steps[0] as DiagramStep;
      const arrow = moved.annotations[0] as KnownDiagramAnnotation;
      close(arrow.from, expectedFrom(sceneBefore, storedScene(after)!, [0.1, 0.2], 0));
      expect(arrow.from[0]).not.toBeCloseTo(0.1, 3);
      expect(moved.annotatedPictureKey).toBe('scene-spread');
      // Off again: back where they were drawn.
      const back = setLinkedPicture({ ...document, steps: [moved] }, 'step-1', {
        source: cpSource(FLAT),
        picture: before,
      }).steps[0] as DiagramStep;
      close((back.annotations[0] as KnownDiagramAnnotation).from, [0.1, 0.2]);
    });

    it('turns them with a turn that came with a spread', () => {
      const before = scenePicture();
      const sceneBefore = storedScene(before)!;
      const after = {
        ...before,
        sceneJson: storedSceneJson(turned(spreadScene(sceneBefore), 90))!,
        key: 'scene-both',
      };
      const document = annotated(cpStep('step-1', FLAT));
      const moved = setLinkedPicture(document, 'step-1', {
        source: cpSource({ ...FLAT, rotationDeg: 90, spread: SPREAD }),
        picture: after,
      }).steps[0] as DiagramStep;
      close(
        (moved.annotations[0] as KnownDiagramAnnotation).from,
        expectedFrom(sceneBefore, storedScene(after)!, [0.1, 0.2], 90)
      );
    });

    it('moves a mark with the face under it, where the spread stepped that face’s corners unequally', () => {
      const before = scenePicture();
      const sceneBefore = storedScene(before)!;
      // The face's corner at the sheet's far corner meets a deeper layer, and steps half its way.
      const top = sceneBefore.items.find((item) => item.kind === 'face')!;
      if (top.kind !== 'face') throw new Error('a face');
      const ring = top.rings[0]!.map(([x, y], corner): ScenePoint =>
        corner === 2 ? [x - 20, y - 20] : [x, y]
      );
      const sceneAfter: PaperScene = {
        ...sceneBefore,
        items: sceneBefore.items.map((item) => (item === top ? { ...top, rings: [ring] } : item)),
      };
      const after = { ...before, sceneJson: storedSceneJson(sceneAfter)!, key: 'scene-unequal' };
      const document = annotated(cpStep('step-1', FLAT), [
        { ...ARROW, from: [0.5, 0.5], to: [0.9, 0.5] },
      ]);
      const moved = setLinkedPicture(document, 'step-1', {
        source: cpSource({ ...FLAT, spread: SPREAD }),
        picture: after,
      }).steps[0] as DiagramStep;
      const arrow = moved.annotations[0] as KnownDiagramAnnotation;
      // The square's middle weighs its four corners alike: a quarter of the corner's step.
      const span = Math.max(
        sceneBefore.bounds.maxX - sceneBefore.bounds.minX,
        sceneBefore.bounds.maxY - sceneBefore.bounds.minY
      );
      close(arrow.from, [0.5 - 5 / span, 0.5 - 5 / span]);
      // Nearer that corner, more of its step; never more than all of it.
      const shift = 0.9 - arrow.to[0];
      expect(shift).toBeGreaterThan(5 / span);
      expect(shift).toBeLessThan(20 / span);
    });

    it('keeps a right angle in its corner of the face it is drawn in, and a circle on that corner, wherever the spread steps the faces round them (review)', () => {
      // A flap over a sheet; the spread steps the sheet up and to the left, the flap stays put in the scene.
      const square = (lo: number, hi: number): ScenePoint[] => [
        [lo, lo],
        [hi, lo],
        [hi, hi],
        [lo, hi],
      ];
      const sheet = (step: number) =>
        face([square(0, 100).map(([x, y]): ScenePoint => [x - step, y - step])], { face: 0 });
      const flap = face([square(20, 60)], { face: 1 });
      const before = {
        ...scenePicture(),
        sceneJson: storedSceneJson(sceneOf([sheet(0), flap]))!,
        key: 'scene-flat',
      };
      const after = {
        ...before,
        sceneJson: storedSceneJson(sceneOf([sheet(30), flap]))!,
        key: 'scene-spread',
      };
      // A mark in each of the flap's corners, opening into it; a circle on its far corner.
      const corners: [number, number][] = [
        [0.2, 0.2],
        [0.6, 0.2],
        [0.2, 0.6],
        [0.6, 0.6],
      ];
      const marks = corners.map(([x, y], index): KnownDiagramAnnotation => ({
        id: `r-${index}`,
        kind: 'right-angle',
        ...rightAngleAt([x, y], [0.4 - x, 0.4 - y]),
      }));
      const circle: KnownDiagramAnnotation = {
        id: 'c',
        kind: 'circle',
        from: [0.6, 0.6],
        to: [0.6, 0.6],
      };
      const document = annotated(cpStep('step-1', FLAT, before), [...marks, circle]);
      const moved = setLinkedPicture(document, 'step-1', {
        source: cpSource({ ...FLAT, spread: SPREAD }),
        picture: after,
      }).steps[0] as DiagramStep;
      // The sheet's bounds moved 30 of 100 up and left: the flap's corners are 0.3 further along.
      corners.forEach(([x, y], index) => {
        const carried = moved.annotations[index] as KnownDiagramAnnotation;
        close(carried.from, [x + 0.3, y + 0.3]);
        close(rightAngleDiagonal(carried), rightAngleDiagonal(marks[index]!));
      });
      close((moved.annotations[4] as KnownDiagramAnnotation).from, [0.9, 0.9]);

      // A flap thinner than the way a mark's `to` is written along: `to` lies on the sheet under it, the
      // mark on the flap. Carried with the flap, its opening kept.
      const sliver = face(
        [
          [
            [20, 20],
            [60, 20],
            [60, 21],
            [20, 21],
          ],
        ],
        { face: 1 }
      );
      const thin = {
        ...before,
        sceneJson: storedSceneJson(sceneOf([sheet(0), sliver]))!,
        key: 'scene-thin',
      };
      const thinAfter = {
        ...before,
        sceneJson: storedSceneJson(sceneOf([sheet(30), sliver]))!,
        key: 'scene-thin-spread',
      };
      const mark: KnownDiagramAnnotation = {
        id: 'r',
        kind: 'right-angle',
        ...rightAngleAt([0.2, 0.2], [1, 1]),
      };
      const carried = (
        setLinkedPicture(annotated(cpStep('step-1', FLAT, thin), [mark]), 'step-1', {
          source: cpSource({ ...FLAT, spread: SPREAD }),
          picture: thinAfter,
        }).steps[0] as DiagramStep
      ).annotations[0] as KnownDiagramAnnotation;
      close(carried.from, [0.5, 0.5]);
      close(rightAngleDiagonal(carried), rightAngleDiagonal(mark));
    });

    it('carries a mark with its face through a turn while a depth spread stays on, the spread staying on the screen (review)', () => {
      // A flap over a sheet, the sheet stepped 30 up and to the left on the screen, before the turn and after it.
      const square = (lo: number, hi: number): ScenePoint[] => [
        [lo, lo],
        [hi, lo],
        [hi, hi],
        [lo, hi],
      ];
      const turn = turnClockwise(90);
      const turnedRing = (ring: ScenePoint[]) =>
        ring.map(([x, y]): ScenePoint => [turn({ x, y }).x, turn({ x, y }).y]);
      const spreadOn = (sheet: ScenePoint[], flap: ScenePoint[]) =>
        sceneOf([
          face([sheet.map(([x, y]): ScenePoint => [x - 30, y - 30])], { face: 0 }),
          face([flap], { face: 1 }),
        ]);
      const [sheet, flap] = [square(0, 100), square(20, 60)];
      const sceneBefore = spreadOn(sheet, flap);
      const sceneAfter = spreadOn(turnedRing(sheet), turnedRing(flap));
      const before = {
        ...scenePicture(),
        sceneJson: storedSceneJson(sceneBefore)!,
        key: 'scene-0',
      };
      const after = { ...before, sceneJson: storedSceneJson(sceneAfter)!, key: 'scene-90' };
      const picturePoint = ({ bounds }: PaperScene, [x, y]: ScenePoint): [number, number] => {
        const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
        return [(x - bounds.minX) / span, (y - bounds.minY) / span];
      };
      // A circle on the sheet's corner past the flap, and one on the flap's.
      const marks: KnownDiagramAnnotation[] = [
        {
          id: 'sheet',
          kind: 'circle',
          from: picturePoint(sceneBefore, [70, -30]),
          to: picturePoint(sceneBefore, [70, -30]),
        },
        {
          id: 'flap',
          kind: 'circle',
          from: picturePoint(sceneBefore, [60, 60]),
          to: picturePoint(sceneBefore, [60, 60]),
        },
      ];
      const spread = { ...FLAT, spread: SPREAD };
      const moved = setLinkedPicture(annotated(cpStep('step-1', spread, before), marks), 'step-1', {
        source: cpSource({ ...spread, rotationDeg: 90 }),
        picture: after,
      }).steps[0] as DiagramStep;
      // Each on the same corner of its face in the turned picture: the sheet's turned, then stepped as before.
      const [sheetCorner] = turnedRing([[100, 0]]);
      const [flapCorner] = turnedRing([[60, 60]]);
      close(
        (moved.annotations[0] as KnownDiagramAnnotation).from,
        picturePoint(sceneAfter, [sheetCorner![0] - 30, sheetCorner![1] - 30])
      );
      close(
        (moved.annotations[1] as KnownDiagramAnnotation).from,
        picturePoint(sceneAfter, flapCorner!)
      );
      expect(moved.annotatedPictureKey).toBe('scene-90');
    });

    it('carries marks on corners through a turn by less than a quarter, then a spread, as through both at once, though the turn rounds the corners to the stored grid (review)', () => {
      const square = (lo: number, hi: number): ScenePoint[] => [
        [lo, lo],
        [hi, lo],
        [hi, hi],
        [lo, hi],
      ];
      const [sheet, flap] = [square(0, 100), square(20, 60)];
      /** The flap over the sheet turned by `degrees`, the sheet stepped by `step` on the screen, stored as a capture stores it. */
      const posed = (degrees: number, step: number) => {
        const turn = turnClockwise(degrees);
        const point = ([x, y]: ScenePoint): ScenePoint => [turn({ x, y }).x, turn({ x, y }).y];
        const stepped = ([x, y]: ScenePoint): ScenePoint => [x - step, y - step];
        const scene = storableScene(
          sceneOf([
            face([sheet.map(point).map(stepped)], { face: 0 }),
            face([flap.map(point)], { face: 1 }),
          ])
        );
        return {
          scene,
          sheetCorner: (corner: ScenePoint) => stepped(point(corner)),
          flapCorner: point,
        };
      };
      const picture = (scene: PaperScene, key: string) => ({
        ...scenePicture(),
        sceneJson: storedSceneJson(scene)!,
        key,
      });
      const picturePoint = ({ bounds }: PaperScene, [x, y]: ScenePoint): [number, number] => {
        const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
        return [(x - bounds.minX) / span, (y - bounds.minY) / span];
      };
      const [flat, turned15, spread15] = [posed(0, 0), posed(15, 0), posed(15, 30)];
      // A circle on each of the flap's corners and the sheet's, and a right angle in each of the flap's, opening into it.
      const opening = ([x, y]: ScenePoint): [number, number] => [40 - x, 40 - y];
      const marks: KnownDiagramAnnotation[] = [
        ...flap.map((corner, index): KnownDiagramAnnotation => {
          const at = picturePoint(flat.scene, corner);
          return { id: `flap-${index}`, kind: 'circle', from: at, to: at };
        }),
        ...sheet.map((corner, index): KnownDiagramAnnotation => {
          const at = picturePoint(flat.scene, corner);
          return { id: `sheet-${index}`, kind: 'circle', from: at, to: at };
        }),
        ...flap.map((corner, index): KnownDiagramAnnotation => ({
          id: `angle-${index}`,
          kind: 'right-angle',
          ...rightAngleAt(picturePoint(flat.scene, corner), opening(corner)),
        })),
      ];
      const document = annotated(cpStep('step-1', FLAT, picture(flat.scene, 'flat')), marks);
      const spreadOn = {
        source: cpSource({ ...FLAT, rotationDeg: 15, spread: SPREAD }),
        picture: picture(spread15.scene, 'both'),
      };
      const once = setLinkedPicture(document, 'step-1', spreadOn).steps[0] as DiagramStep;
      const turnedFirst = setLinkedPicture(document, 'step-1', {
        source: cpSource({ ...FLAT, rotationDeg: 15 }),
        picture: picture(turned15.scene, 'turned'),
      });
      const twice = setLinkedPicture(turnedFirst, 'step-1', spreadOn).steps[0] as DiagramStep;
      // Within the stored grid's rounding of the corners: a quarter of a thousandth of the picture.
      const near = (point: readonly number[], expected: readonly number[], what: string) =>
        point.forEach((value, index) =>
          expect(Math.abs(value - expected[index]!), what).toBeLessThan(2.5e-4)
        );
      const turn = turnClockwise(15);
      for (const [path, step] of [
        ['once', once],
        ['twice', twice],
      ] as const) {
        const carried = (id: string) =>
          step.annotations.find((it) => it.id === id) as KnownDiagramAnnotation;
        flap.forEach((corner, index) => {
          near(
            carried(`flap-${index}`).from,
            picturePoint(spread15.scene, spread15.flapCorner(corner)),
            `${path} flap ${index}`
          );
          near(
            carried(`angle-${index}`).from,
            picturePoint(spread15.scene, spread15.flapCorner(corner)),
            `${path} angle ${index}`
          );
          const way = turn({ x: opening(corner)[0], y: opening(corner)[1] });
          const length = Math.hypot(way.x, way.y);
          near(
            rightAngleDiagonal(carried(`angle-${index}`)),
            [way.x / length, way.y / length],
            `${path} angle ${index} opening`
          );
        });
        sheet.forEach((corner, index) => {
          near(
            carried(`sheet-${index}`).from,
            picturePoint(spread15.scene, spread15.sheetCorner(corner)),
            `${path} sheet ${index}`
          );
        });
      }
    });

    it('keeps a mark on the corner it was put on when a face has since come over it, as a turn under a depth spread brings one', () => {
      // A deeper face, and one drawn over it that has come over its far corner (40, 40).
      const square = (lo: number, hi: number): ScenePoint[] => [
        [lo, lo],
        [hi, lo],
        [hi, hi],
        [lo, hi],
      ];
      const scene = (step: number) =>
        sceneOf([
          face([square(0, 40).map(([x, y]): ScenePoint => [x - step, y - step])], { face: 0 }),
          face([square(30, 70)], { face: 1 }),
        ]);
      const before = { ...scenePicture(), sceneJson: storedSceneJson(scene(0))!, key: 'scene-0' };
      const after = { ...before, sceneJson: storedSceneJson(scene(10))!, key: 'scene-10' };
      const picturePoint = ({ bounds }: PaperScene, [x, y]: ScenePoint): [number, number] => {
        const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
        return [(x - bounds.minX) / span, (y - bounds.minY) / span];
      };
      const corner = picturePoint(scene(0), [40, 40]);
      // And one drawn on the face over it, a hair off that corner: it goes with that face.
      const inside = picturePoint(scene(0), [40.5, 40.5]);
      const marks: KnownDiagramAnnotation[] = [
        { id: 'corner', kind: 'circle', from: corner, to: corner },
        { id: 'inside', kind: 'circle', from: inside, to: inside },
      ];
      const moved = setLinkedPicture(
        annotated(cpStep('step-1', { ...FLAT, spread: SPREAD }, before), marks),
        'step-1',
        {
          source: cpSource({ ...FLAT, spread: { ...SPREAD, amount: 0.1 } }),
          picture: after,
        }
      ).steps[0] as DiagramStep;
      close(
        (moved.annotations[0] as KnownDiagramAnnotation).from,
        picturePoint(scene(10), [30, 30])
      );
      close(
        (moved.annotations[1] as KnownDiagramAnnotation).from,
        picturePoint(scene(10), [40.5, 40.5])
      );

      // Where the face over it has an edge through that corner, the corner is still what it was put on.
      const edged = (step: number) =>
        sceneOf([
          face([square(0, 40).map(([x, y]): ScenePoint => [x - step, y - step])], { face: 0 }),
          face(
            [
              [
                [40, 20],
                [80, 20],
                [80, 60],
                [40, 60],
              ],
            ],
            { face: 1 }
          ),
        ]);
      const edgedBefore = { ...before, sceneJson: storedSceneJson(edged(0))!, key: 'edged-0' };
      const edgedAfter = { ...before, sceneJson: storedSceneJson(edged(10))!, key: 'edged-10' };
      const onEdge = picturePoint(edged(0), [40, 40]);
      const carried = setLinkedPicture(
        annotated(cpStep('step-1', { ...FLAT, spread: SPREAD }, edgedBefore), [
          { id: 'corner', kind: 'circle', from: onEdge, to: onEdge },
        ]),
        'step-1',
        { source: cpSource({ ...FLAT, spread: { ...SPREAD, amount: 0.1 } }), picture: edgedAfter }
      ).steps[0] as DiagramStep;
      close(
        (carried.annotations[0] as KnownDiagramAnnotation).from,
        picturePoint(edged(10), [30, 30])
      );
    });

    it('keeps a right angle in its face’s corner when a face without a corner there has since come over the angle (review)', () => {
      // A deeper face, and one drawn over it that has come over its far corner (40, 40) and the angle there.
      const square = (lo: number, hi: number): ScenePoint[] => [
        [lo, lo],
        [hi, lo],
        [hi, hi],
        [lo, hi],
      ];
      const scene = (step: number) =>
        sceneOf([
          face([square(0, 40).map(([x, y]): ScenePoint => [x - step, y - step])], { face: 0 }),
          face([square(30, 70)], { face: 1 }),
        ]);
      const before = { ...scenePicture(), sceneJson: storedSceneJson(scene(0))!, key: 'scene-0' };
      const after = { ...before, sceneJson: storedSceneJson(scene(10))!, key: 'scene-10' };
      const picturePoint = ({ bounds }: PaperScene, [x, y]: ScenePoint): [number, number] => {
        const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
        return [(x - bounds.minX) / span, (y - bounds.minY) / span];
      };
      // In the deeper face's corner, opening into it; and in the face over it, whose corner it is not.
      const marks: KnownDiagramAnnotation[] = [
        {
          id: 'deeper',
          kind: 'right-angle',
          ...rightAngleAt(picturePoint(scene(0), [40, 40]), [-1, -1]),
        },
        {
          id: 'over',
          kind: 'right-angle',
          ...rightAngleAt(picturePoint(scene(0), [40, 40]), [1, 1]),
        },
      ];
      const moved = setLinkedPicture(
        annotated(cpStep('step-1', { ...FLAT, spread: SPREAD }, before), marks),
        'step-1',
        {
          source: cpSource({ ...FLAT, spread: { ...SPREAD, amount: 0.1 } }),
          picture: after,
        }
      ).steps[0] as DiagramStep;
      const [deeper, over] = moved.annotations as KnownDiagramAnnotation[];
      close(deeper!.from, picturePoint(scene(10), [30, 30]));
      close(rightAngleDiagonal(deeper!), [-Math.SQRT1_2, -Math.SQRT1_2]);
      // Not a corner of the face it opens into: carried by a point inside its angle, with that face.
      close(over!.from, picturePoint(scene(10), [40, 40]));
      close(rightAngleDiagonal(over!), [Math.SQRT1_2, Math.SQRT1_2]);
    });

    it('brings a mark back home when a nearer face has come over it on the way and gone (review)', () => {
      // A deeper face the spread slides under the one drawn over it, and back.
      const square = (lo: number, hi: number): ScenePoint[] => [
        [lo, lo],
        [hi, lo],
        [hi, hi],
        [lo, hi],
      ];
      const scene = (step: number) =>
        sceneOf([
          face([square(30, 70).map(([x, y]): ScenePoint => [x - step, y - step])], { face: 0 }),
          face([square(0, 40)], { face: 1 }),
        ]);
      const picture = (step: number) => ({
        ...scenePicture(),
        sceneJson: storedSceneJson(scene(step))!,
        key: `scene-${step}`,
      });
      const picturePoint = ({ bounds }: PaperScene, [x, y]: ScenePoint): [number, number] => {
        const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
        return [(x - bounds.minX) / span, (y - bounds.minY) / span];
      };
      const home = picturePoint(scene(0), [45, 45]);
      const near = { ...FLAT, spread: SPREAD };
      const far = { ...FLAT, spread: { ...SPREAD, amount: 0.1 } };
      const there = setLinkedPicture(
        annotated(cpStep('step-1', near, picture(0)), [
          { id: 'circle', kind: 'circle', from: home, to: home },
        ]),
        'step-1',
        { source: cpSource(far), picture: picture(10) }
      );
      // With its face, under the one drawn over it now.
      close(
        ((there.steps[0] as DiagramStep).annotations[0] as KnownDiagramAnnotation).from,
        picturePoint(scene(10), [35, 35])
      );
      // A new capture of the same pose, as the app makes one.
      const back = setLinkedPicture(there, 'step-1', {
        source: cpSource(near),
        picture: picture(0),
      }).steps[0] as DiagramStep;
      close((back.annotations[0] as KnownDiagramAnnotation).from, home);
    });

    it('keeps a mark’s place on a face a picture leaves out, through a turn, for the next that draws it (review)', () => {
      // A deeper face stepped up and to the left, a face over it; with the spread off the deeper one is left out.
      const square = (lo: number, hi: number): ScenePoint[] => [
        [lo, lo],
        [hi, lo],
        [hi, hi],
        [lo, hi],
      ];
      const turn = (degrees: number) => (ring: ScenePoint[]) =>
        ring.map(([x, y]): ScenePoint => [
          turnClockwise(degrees)({ x, y }).x,
          turnClockwise(degrees)({ x, y }).y,
        ]);
      const stepped = (step: number) => (ring: ScenePoint[]) =>
        ring.map(([x, y]): ScenePoint => [x - step, y - step]);
      const [deeper, over] = [square(0, 40), square(20, 60)];
      const scenes = {
        spread: sceneOf([face([stepped(10)(deeper)], { face: 0 }), face([over], { face: 1 })]),
        off: sceneOf([face([over], { face: 1 })]),
        offTurned: sceneOf([face([turn(90)(over)], { face: 1 })]),
        spreadTurned: sceneOf([
          face([stepped(20)(turn(90)(deeper))], { face: 0 }),
          face([turn(90)(over)], { face: 1 }),
        ]),
      };
      const picture = (name: keyof typeof scenes) => ({
        ...scenePicture(),
        sceneJson: storedSceneJson(scenes[name])!,
        key: name,
      });
      const picturePoint = ({ bounds }: PaperScene, [x, y]: ScenePoint): [number, number] => {
        const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
        return [(x - bounds.minX) / span, (y - bounds.minY) / span];
      };
      // A circle on the deeper face's corner that shows, past the face over it.
      const at = picturePoint(scenes.spread, stepped(10)(deeper)[3]!);
      let document = annotated(cpStep('step-1', { ...FLAT, spread: SPREAD }, picture('spread')), [
        { id: 'circle', kind: 'circle', from: at, to: at },
      ]);
      document = setLinkedPicture(document, 'step-1', {
        source: cpSource(FLAT),
        picture: picture('off'),
      });
      document = setLinkedPicture(document, 'step-1', {
        source: cpSource({ ...FLAT, rotationDeg: 90 }),
        picture: picture('offTurned'),
      });
      document = setLinkedPicture(document, 'step-1', {
        source: cpSource({ ...FLAT, rotationDeg: 90, spread: { ...SPREAD, amount: 0.1 } }),
        picture: picture('spreadTurned'),
      });
      const carried = (document.steps[0] as DiagramStep).annotations[0] as KnownDiagramAnnotation;
      // On that corner of the deeper face again, turned and stepped as the spread steps it now.
      close(carried.from, picturePoint(scenes.spreadTurned, stepped(20)(turn(90)(deeper))[3]!));
    });

    it('keeps a mark inside a face with that face, though a deeper face has an edge through it (review)', () => {
      // A flap over a sheet whose fold runs under the flap's diagonal: the spread steps the sheet, the flap stays.
      const square = (lo: number, hi: number): ScenePoint[] => [
        [lo, lo],
        [hi, lo],
        [hi, hi],
        [lo, hi],
      ];
      const scene = (step: number) =>
        sceneOf([
          face(
            [
              [
                [0, 0],
                [100, 0],
                [100, 100],
              ].map(([x, y]): ScenePoint => [x! - step, y! - step]),
            ],
            { face: 0 }
          ),
          face([square(20, 60)], { face: 1 }),
        ]);
      const before = { ...scenePicture(), sceneJson: storedSceneJson(scene(0))!, key: 'scene-0' };
      const after = { ...before, sceneJson: storedSceneJson(scene(30))!, key: 'scene-30' };
      const picturePoint = ({ bounds }: PaperScene, [x, y]: ScenePoint): [number, number] => {
        const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
        return [(x - bounds.minX) / span, (y - bounds.minY) / span];
      };
      // A right angle in the flap's corner, opening along the fold under it, and a circle on the fold inside the flap.
      const marks: KnownDiagramAnnotation[] = [
        {
          id: 'angle',
          kind: 'right-angle',
          ...rightAngleAt(picturePoint(scene(0), [20, 20]), [1, 1]),
        },
        {
          id: 'circle',
          kind: 'circle',
          from: picturePoint(scene(0), [40, 40]),
          to: picturePoint(scene(0), [40, 40]),
        },
      ];
      const moved = setLinkedPicture(annotated(cpStep('step-1', FLAT, before), marks), 'step-1', {
        source: cpSource({ ...FLAT, spread: SPREAD }),
        picture: after,
      }).steps[0] as DiagramStep;
      const [angle, circle] = moved.annotations as KnownDiagramAnnotation[];
      close(angle!.from, picturePoint(scene(30), [20, 20]));
      close(rightAngleDiagonal(angle!), [Math.SQRT1_2, Math.SQRT1_2]);
      close(circle!.from, picturePoint(scene(30), [40, 40]));
    });

    it('moves each end of equal divisions with the face under it, their offset a print size kept (Revision 2)', () => {
      const before = scenePicture();
      const sceneBefore = storedScene(before)!;
      // The face's far corner steps, so the end nearer it is carried farther.
      const top = sceneBefore.items.find((item) => item.kind === 'face')!;
      if (top.kind !== 'face') throw new Error('a face');
      const ring = top.rings[0]!.map(([x, y], corner): ScenePoint =>
        corner === 2 ? [x - 20, y - 20] : [x, y]
      );
      const sceneAfter: PaperScene = {
        ...sceneBefore,
        items: sceneBefore.items.map((item) => (item === top ? { ...top, rings: [ring] } : item)),
      };
      const after = { ...before, sceneJson: storedSceneJson(sceneAfter)!, key: 'scene-divisions' };
      const divisions: KnownDiagramAnnotation = {
        id: 'd-1',
        kind: 'divisions',
        from: [0.5, 0.5],
        to: [0.9, 0.5],
        parts: 4,
        offset: 2.5,
      };
      const document = annotated(cpStep('step-1', FLAT), [divisions]);
      const moved = setLinkedPicture(document, 'step-1', {
        source: cpSource({ ...FLAT, spread: SPREAD }),
        picture: after,
      }).steps[0] as DiagramStep;
      const carried = moved.annotations[0] as KnownDiagramAnnotation;
      const span = Math.max(
        sceneBefore.bounds.maxX - sceneBefore.bounds.minX,
        sceneBefore.bounds.maxY - sceneBefore.bounds.minY
      );
      // Each end as a line's: the middle a quarter of the corner's step, the far end more.
      close(carried.from, [0.5 - 5 / span, 0.5 - 5 / span]);
      expect(0.9 - carried.to[0]).toBeGreaterThan(5 / span);
      expect(carried).toMatchObject({ parts: 4, offset: 2.5 });
      expect(carried.mirrored).toBeUndefined();
    });

    it('moves a callout with the face under its point, its box keeping its place beside it', () => {
      const before = scenePicture();
      const sceneBefore = storedScene(before)!;
      // As above: the face's far corner steps, so a box farther along it would be carried farther.
      const top = sceneBefore.items.find((item) => item.kind === 'face')!;
      if (top.kind !== 'face') throw new Error('a face');
      const ring = top.rings[0]!.map(([x, y], corner): ScenePoint =>
        corner === 2 ? [x - 20, y - 20] : [x, y]
      );
      const sceneAfter: PaperScene = {
        ...sceneBefore,
        items: sceneBefore.items.map((item) => (item === top ? { ...top, rings: [ring] } : item)),
      };
      const after = { ...before, sceneJson: storedSceneJson(sceneAfter)!, key: 'scene-callout' };
      const callout: KnownDiagramAnnotation = {
        id: 'c-1',
        kind: 'callout',
        from: [0.5, 0.5],
        to: [0.9, 0.6],
        text: 'Repeat behind',
      };
      const document = annotated(cpStep('step-1', FLAT), [callout]);
      const moved = setLinkedPicture(document, 'step-1', {
        source: cpSource({ ...FLAT, spread: SPREAD }),
        picture: after,
      }).steps[0] as DiagramStep;
      const carried = moved.annotations[0] as KnownDiagramAnnotation;
      const span = Math.max(
        sceneBefore.bounds.maxX - sceneBefore.bounds.minX,
        sceneBefore.bounds.maxY - sceneBefore.bounds.minY
      );
      // Its point as any mark's on that face: a quarter of the corner's step.
      close(carried.from, [0.5 - 5 / span, 0.5 - 5 / span]);
      // Its box where it was beside the point, not stretched with the face under it.
      close([carried.to[0] - carried.from[0], carried.to[1] - carried.from[1]], [0.4, 0.1]);
      expect(carried.text).toBe('Repeat behind');
    });

    it('moves a mark with the face under it when an affine spread changes, which moves a face by an affine map (13g)', () => {
      const before = scenePicture();
      const sceneBefore = storedScene(before)!;
      const top = sceneBefore.items.find((item) => item.kind === 'face')!;
      if (top.kind !== 'face') throw new Error('a face');
      const [, y0] = top.rings[0]![0]!;
      // An affine opening takes each face by an affine map of its own: here a shear along x.
      const shear = ([x, y]: ScenePoint): ScenePoint => [x + 0.2 * (y - y0), y];
      const sceneAfter: PaperScene = {
        ...sceneBefore,
        items: sceneBefore.items.map((item) =>
          item === top ? { ...top, rings: [top.rings[0]!.map(shear)] } : item
        ),
      };
      const after = { ...before, sceneJson: storedSceneJson(sceneAfter)!, key: 'scene-affine' };
      const AFFINE = {
        kind: 'affine' as const,
        amount: 0.03,
        keep: 'top' as const,
        skew: 1,
        axisDeg: 81,
      };
      // Only its skew changed: the same amount, the same kind.
      const document = annotated(cpStep('step-1', { ...FLAT, spread: { ...AFFINE, skew: 0.5 } }), [
        { ...ARROW, from: [0.5, 0.5], to: [0.6, 0.4] },
      ]);
      const moved = setLinkedPicture(document, 'step-1', {
        source: cpSource({ ...FLAT, spread: AFFINE }),
        picture: after,
      }).steps[0] as DiagramStep;
      const { bounds } = sceneBefore;
      const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
      const carried = (u: number, v: number) => {
        const [x, y] = shear([bounds.minX + u * span, bounds.minY + v * span]);
        return [(x - bounds.minX) / span, (y - bounds.minY) / span];
      };
      const arrow = moved.annotations[0] as KnownDiagramAnnotation;
      close(arrow.from, carried(0.5, 0.5));
      close(arrow.to, carried(0.6, 0.4));
      expect(arrow.from[0]).not.toBeCloseTo(0.5, 3);
      expect(moved.annotatedPictureKey).toBe('scene-affine');
    });

    it('leaves them where they were when the spread came with another side or layer order', () => {
      const before = scenePicture();
      const after = {
        ...before,
        sceneJson: storedSceneJson(spreadScene(storedScene(before)!))!,
        key: 'scene-other',
      };
      for (const render of [
        { ...FLAT, side: 'back' as const, spread: SPREAD },
        { ...FLAT, foldCase: 2, spread: SPREAD },
      ]) {
        const document = annotated(cpStep('step-1', FLAT));
        const moved = setLinkedPicture(document, 'step-1', {
          source: cpSource(render),
          picture: after,
        }).steps[0] as DiagramStep;
        expect(moved.annotations).toEqual([ARROW]);
        expect(annotationsOutOfStep(moved)).toBe(true);
      }
    });

    // A chosen layer order is the record's, whatever case the render says (layer order H7).
    describe('with a layer order record', () => {
      const record = (
        constraints: LayerOrderRecord['constraints'],
        order: LayerOrderRecord['order'],
        attention?: LayerOrderAttention
      ) =>
        encodeLayerOrderRecord({
          faces: [
            { at: [0.2, 0.2], area: 0.5 },
            { at: [0.8, 0.8], area: 0.5 },
          ],
          constraints,
          order,
          ...(attention ? { attention } : {}),
        });
      const json = (...args: Parameters<typeof record>) => {
        const encoded = record(...args);
        if (!encoded.ok) throw new Error('encodes');
        return encoded.json;
      };
      const respread = (from: string | undefined, to: string | undefined) => {
        const before = scenePicture();
        const after = {
          ...before,
          sceneJson: storedSceneJson(spreadScene(storedScene(before)!))!,
          key: 'scene-respread',
        };
        const step = cpStep('step-1', FLAT);
        const document = annotated({
          ...step,
          source: { ...cpSource(FLAT), ...(from ? { layerOrder: from } : {}) },
        });
        return setLinkedPicture(document, 'step-1', {
          source: { ...cpSource({ ...FLAT, spread: SPREAD }), ...(to ? { layerOrder: to } : {}) },
          picture: after,
        }).steps[0] as DiagramStep;
      };

      it('carries them through a respread of the same order: what its constraints say, or a flag, draws nothing', () => {
        const shown = json([[0, 1, 1]], [[0, 1, 1]]);
        expect(respread(shown, shown).annotatedPictureKey).toBe('scene-respread');
        // The same order, another constraint list and a flag: the same picture.
        expect(
          respread(shown, json([], [[0, 1, 1]], { reason: 'unresolved', count: 1 }))
            .annotatedPictureKey
        ).toBe('scene-respread');
      });

      it('never mistakes a change of order for a turn: another order, or a record put on or taken off', () => {
        const shown = json([[0, 1, 1]], [[0, 1, 1]]);
        for (const [from, to] of [
          [shown, json([[1, 0, 1]], [[1, 0, 1]])],
          [undefined, shown],
          [shown, undefined],
        ] as const) {
          const moved = respread(from, to);
          expect(moved.annotations).toEqual([ARROW]);
          expect(annotationsOutOfStep(moved)).toBe(true);
        }
      });
    });
  });

  it('leaves them where they were on a picture kept as a bitmap, which knows no turn (a deviation from D8)', () => {
    const raster = (key: string) => ({
      kind: 'asset' as const,
      assetId: ASSET.id,
      paperScale: 100,
      key,
    });
    const document = annotated({ ...cpStep('step-1'), picture: raster('raster-0') });
    const turnedRaster = setLinkedPicture(document, 'step-1', {
      source: cpSource({ mode: 'crease-pattern', rotationDeg: 15 }),
      picture: raster('raster-15'),
    }).steps[0] as DiagramStep;
    expect(turnedRaster.annotations).toEqual([ARROW]);
    expect(annotationsOutOfStep(turnedRaster)).toBe(true);
  });

  it('turns a Fold step’s with its picture, as a linked pattern’s (D17), but not across another state', () => {
    const before = scenePicture();
    const after = {
      ...before,
      sceneJson: storedSceneJson(turned(storedScene(before)!, 90))!,
      key: 'scene-turned',
    };
    const document = annotated(
      foldStepStep('step-1', { render: { mode: 'crease-pattern', rotationDeg: 0 } })
    );
    const turn = (patch: Parameters<typeof foldStepSource>[0]) =>
      setLinkedPicture(document, 'step-1', {
        source: foldStepSource({ render: { mode: 'crease-pattern', rotationDeg: 90 }, ...patch }),
        picture: after,
      }).steps[0] as DiagramStep;
    const moved = turn({});
    expect((moved.annotations[0] as KnownDiagramAnnotation).from).not.toEqual(ARROW.from);
    expect(moved.annotatedPictureKey).toBe('scene-turned');
    // Another state of the step — the sequence changed under it — is a new picture.
    const restated = turn({ state: 'fs1:another' });
    expect(restated.annotations).toEqual([ARROW]);
    expect(annotationsOutOfStep(restated)).toBe(true);
    // A linked pattern's capture in its place is a new picture too.
    const relinked = setLinkedPicture(document, 'step-1', {
      source: cpSource({ mode: 'crease-pattern', rotationDeg: 90 }),
      picture: after,
    }).steps[0] as DiagramStep;
    expect(relinked.annotations).toEqual([ARROW]);
  });

  it('leaves them where they were for anything else: a refold, a new picture, one it cannot read', () => {
    const document = annotated(cpStep('step-1'));
    const refolded = setLinkedPicture(document, 'step-1', {
      source: { ...cpSource({ mode: 'crease-pattern', rotationDeg: 90 }), fingerprint: 'fp-2' },
      picture: { ...scenePicture(), key: 'scene-refolded' },
    }).steps[0] as DiagramStep;
    expect(refolded.annotations).toEqual([ARROW]);
    expect(annotationsOutOfStep(refolded)).toBe(true);

    const replaced = stepsIn(setStepPicture(document, 'step-1', ASSET))[0]!;
    expect(replaced.annotations).toEqual([ARROW]);
    expect(annotationsOutOfStep(replaced)).toBe(true);

    const carried = annotated(uploadStep(), [
      ARROW,
      { id: 'n-1', unknown: { id: 'n-1', kind: 'spiral' } },
    ]);
    // A pose is refused outright for a step carrying one (`poseBlocker`).
    expect(setUploadPose(carried, 'step-1', { rotationQuarterTurns: 1, mirrored: false })).toBe(
      carried
    );
  });
});
