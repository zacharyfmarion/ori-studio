import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  multiplyMat3,
  transposeMat3,
  viewRotationFor,
  type Mat3,
} from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AFFINE_SPREAD,
  DEFAULT_CONNECTED_SPREAD,
  DEFAULT_DEPTH_SPREAD,
} from '../../cp-workspace/folded/layerSpreadSettings';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import type { TurnKind } from '../../lib/steps/turn';
import { DEFAULT_FOLDED_3D_CAMERA, type FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { applyMat3, normalize, rotationAbout } from '../../paper3d/roomCamera';
import { apart } from '../../paper3d/turn/turnGimbal.testSupport';
import {
  DEFAULT_SIMULATED_VIEW,
  createDiagram,
  createStep,
  createTurn,
  type DiagramCpRender,
  type DiagramCreasePatternRender,
  type DiagramEntry,
} from '../document/diagramDocument';
import { cpStep, foldStepStep, referencesStep } from '../document/diagramSteps.fixtures';
import {
  bookFold,
  mirrored,
  movedFaces,
  page,
  posed,
  unfolded,
  type Face,
  type Point,
} from './flatPaper.testSupport';
import {
  FLAT_SHEET,
  flapUp,
  simulatedPaper,
  turnedFold,
  type PaperFold,
} from './simulatedPaper.testSupport';
import { spatialPaperMapOf } from './spatialPoseCarry';
import { cardsBetween, undoneCards } from './stepCards';
import { carriedStepView, stepViewModeOf, type StepViewEnd } from './stepViewCarry';

const VERTICAL: TurnKind = { kind: 'turn-over', axis: 'vertical' };
const HORIZONTAL: TurnKind = { kind: 'turn-over', axis: 'horizontal' };
const QUARTER_CW: TurnKind = { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } };
const EXACT_CCW: TurnKind = {
  kind: 'rotate',
  rotate: { amount: 'degrees', degrees: 33.333, direction: 'ccw' },
};
const CARD_SETS: TurnKind[][] = [
  [],
  [VERTICAL],
  [HORIZONTAL],
  [QUARTER_CW],
  [EXACT_CCW],
  [VERTICAL, QUARTER_CW],
  [HORIZONTAL, EXACT_CCW, VERTICAL],
];

/** A flat step's end: shown at `side` and `rotationDeg`, its page read back as its picture keeps it. */
function flatEnd(
  faces: Face[],
  side: 'front' | 'back',
  rotationDeg: number,
  extra: Partial<Extract<DiagramCpRender, { mode: 'folded-flat' }>> = {}
): StepViewEnd {
  return {
    render: { mode: 'folded-flat', side, rotationDeg, foldCase: 1, ...extra },
    model: { mode: 'folded-flat', page: page(faces, posed(side, rotationDeg)) },
  };
}

/** A crease pattern's end. */
const patternEnd = (render: DiagramCreasePatternRender): StepViewEnd => ({
  render,
  model: { mode: 'crease-pattern' },
});

/** The render a carry gives, or a failure naming why there is none. */
function carriedRender(source: StepViewEnd, target: StepViewEnd, cards: readonly TurnKind[]) {
  const carried = carriedStepView(source, target, cards);
  if (carried.status !== 'carried') throw new Error(`not carried: ${carried.why}`);
  return carried.render;
}

describe('stepViewModeOf', () => {
  it('names how a step shows its paper', () => {
    expect(stepViewModeOf(cpStep('a'))).toBe('crease-pattern');
    expect(
      stepViewModeOf(
        cpStep('b', { mode: 'folded-flat', side: 'back', rotationDeg: 0, foldCase: 2 })
      )
    ).toBe('folded-flat');
    expect(
      stepViewModeOf(
        cpStep('c', { mode: 'folded-3d', camera: DEFAULT_FOLDED_3D_CAMERA, side: 'front' })
      )
    ).toBe('folded-3d');
    expect(
      stepViewModeOf(
        cpStep('s', { mode: 'simulated', foldPercent: 50, view: DEFAULT_SIMULATED_VIEW })
      )
    ).toBe('simulated');
    expect(stepViewModeOf(foldStepStep('d'))).toBe('folded-flat');
    const diagramShown = {
      kind: 'diagram' as const,
      camera: DEFAULT_FOLDED_3D_CAMERA,
      orderSide: 'front' as const,
    };
    expect(
      stepViewModeOf(
        cpStep('e', {
          mode: 'folded-flat',
          side: 'front',
          rotationDeg: 0,
          foldCase: 1,
          presentation: diagramShown,
        })
      )
    ).toBe('folded-flat');
  });

  it('says why a step has no view to give or take', () => {
    expect(stepViewModeOf({ ...cpStep('a'), unknown: { later: true } })).toBe('locked');
    expect(stepViewModeOf(createStep(() => 'b'))).toBe('not-folded');
    expect(stepViewModeOf(referencesStep('c'))).toBe('not-folded');
    expect(stepViewModeOf(cpStep('e', { mode: 'defox', snapshot: 'snap' }))).toBe('defox');
    const perspective = {
      kind: 'perspective' as const,
      camera: DEFAULT_FOLDED_3D_CAMERA,
      orderSide: 'front' as const,
    };
    expect(
      stepViewModeOf(
        cpStep('f', {
          mode: 'folded-flat',
          side: 'front',
          rotationDeg: 0,
          foldCase: 1,
          spread: DEFAULT_CONNECTED_SPREAD,
          presentation: perspective,
        })
      )
    ).toBe('perspective');
  });

  it('reads a Perspective presentation left on a fold not spread connected as the flat fold it draws', () => {
    const perspective = {
      kind: 'perspective' as const,
      camera: DEFAULT_FOLDED_3D_CAMERA,
      orderSide: 'front' as const,
    };
    const flat = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 } as const;
    expect(stepViewModeOf(cpStep('a', { ...flat, presentation: perspective }))).toBe('folded-flat');
    expect(
      stepViewModeOf(
        foldStepStep('b', {
          render: {
            ...flat,
            spread: { kind: 'depth', amount: 0.05, toward: 'down' },
            presentation: perspective,
          },
        })
      )
    ).toBe('folded-flat');
  });
});

describe('carriedStepView between flat steps', () => {
  it('copies the view in exact degrees, the target keeping its layers and presentation', () => {
    const presentation = {
      kind: 'diagram' as const,
      camera: DEFAULT_FOLDED_3D_CAMERA,
      orderSide: 'back' as const,
    };
    const target = flatEnd(bookFold('left'), 'back', 200, { foldCase: 3, presentation });
    expect(carriedStepView(flatEnd(bookFold('left'), 'front', 33.333), target, [])).toEqual({
      status: 'carried',
      render: {
        mode: 'folded-flat',
        side: 'front',
        rotationDeg: 33.333,
        foldCase: 3,
        presentation,
      },
      same: false,
      kept: 1,
    });
  });

  it('copies front and back at 0°, 30°, 112.5° and 359.99°', () => {
    for (const side of ['front', 'back'] as const) {
      for (const degrees of [0, 30, 112.5, 359.99]) {
        for (const target of [
          flatEnd(bookFold('left'), 'front', 0),
          flatEnd(bookFold('left'), 'back', 77),
        ]) {
          expect(carriedRender(flatEnd(bookFold('left'), side, degrees), target, [])).toMatchObject(
            { side, rotationDeg: degrees }
          );
        }
      }
    }
  });

  it('gives the target the source’s spread, of any kind, or none', () => {
    const affine = { ...DEFAULT_AFFINE_SPREAD, keep: 'bottom' as const, axisDeg: 40 };
    for (const [from, onto] of [
      [DEFAULT_DEPTH_SPREAD, undefined],
      [undefined, DEFAULT_DEPTH_SPREAD],
      [affine, DEFAULT_CONNECTED_SPREAD],
      [DEFAULT_CONNECTED_SPREAD, affine],
    ] as const) {
      const render = carriedRender(
        flatEnd(bookFold('left'), 'front', 30, from ? { spread: from } : {}),
        flatEnd(bookFold('left'), 'back', 200, onto ? { spread: onto } : {}),
        // Across a turn the spread stays as it was set, as every pose verb leaves it.
        [VERTICAL]
      );
      expect(render).toMatchObject({ mode: 'folded-flat', side: 'back' });
      expect(render.mode === 'folded-flat' && render.spread).toEqual(from ?? undefined);
    }
  });

  it('is the same view only with the layers spread alike', () => {
    const source = flatEnd(bookFold('left'), 'front', 33.333, { spread: DEFAULT_DEPTH_SPREAD });
    const onto = (spread?: typeof DEFAULT_DEPTH_SPREAD) => {
      const carried = carriedStepView(
        source,
        flatEnd(bookFold('left'), 'front', 33.333, spread ? { spread } : {}),
        []
      );
      return carried.status === 'carried' && carried.same;
    };
    expect(onto(DEFAULT_DEPTH_SPREAD)).toBe(true);
    expect(onto({ ...DEFAULT_DEPTH_SPREAD, amount: DEFAULT_DEPTH_SPREAD.amount * 2 })).toBe(false);
    expect(onto()).toBe(false);
  });

  it('is the same view when the target already shows it, to 0.005°', () => {
    const source = flatEnd(bookFold('left'), 'front', 33.333);
    const same = (side: 'front' | 'back', degrees: number) => {
      const carried = carriedStepView(source, flatEnd(bookFold('left'), side, degrees), []);
      return carried.status === 'carried' && carried.same;
    };
    expect(same('front', 33.333)).toBe(true);
    expect(same('front', 33.336)).toBe(true);
    expect(same('front', 33.34)).toBe(false);
    expect(same('back', 33.333)).toBe(false);
  });

  it('carries backward across a turn-over and a quarter turn, and there and back is no change', () => {
    const FLAT: DiagramCpRender = {
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 0,
      foldCase: 1,
    };
    const steps: DiagramEntry[] = [
      cpStep('early', FLAT),
      createTurn(VERTICAL, () => 'turn-1'),
      createTurn(QUARTER_CW, () => 'turn-2'),
      cpStep('late', FLAT),
    ];
    const document = { ...createDiagram({ newId: () => 'diagram-1' }), steps };
    const back = cardsBetween(document, 'late', 'early');
    const forth = cardsBetween(document, 'early', 'late');
    if (typeof back === 'string' || typeof forth === 'string') throw new Error('cards');
    // The late step at 30° on the front, the cards undone: a quarter back, then over.
    const early = carriedRender(
      flatEnd(bookFold('left'), 'front', 30),
      flatEnd(bookFold('left'), 'front', 0),
      back
    );
    expect(early).toMatchObject({ side: 'back', rotationDeg: 60 });
    if (early.mode !== 'folded-flat') return;
    const late = carriedRender(
      flatEnd(bookFold('left'), early.side, early.rotationDeg),
      flatEnd(bookFold('left'), 'back', 123),
      forth
    );
    expect(late).toMatchObject({ side: 'front', rotationDeg: 30 });
  });

  it('carries every card set there and back to the pose it started from', () => {
    for (const cards of CARD_SETS) {
      for (const side of ['front', 'back'] as const) {
        for (const degrees of [0, 33.333, 112.5, 359.99]) {
          const there = carriedRender(
            flatEnd(bookFold('left'), side, degrees),
            flatEnd(bookFold('right'), 'front', 45),
            cards
          );
          if (there.mode !== 'folded-flat') throw new Error('flat');
          const again = carriedRender(
            flatEnd(bookFold('right'), there.side, there.rotationDeg),
            flatEnd(bookFold('left'), 'back', 10),
            undoneCards(cards)
          );
          expect(again).toMatchObject({ side, rotationDeg: degrees });
        }
      }
    }
  });

  it('carries a Fold turn-over kept in the next state’s fold: 30° on the front gives 330° on the front', () => {
    const turnedOver = movedFaces(bookFold('left'), mirrored);
    expect(
      carriedRender(flatEnd(bookFold('left'), 'front', 30), flatEnd(turnedOver, 'front', 0), [
        VERTICAL,
      ])
    ).toMatchObject({ side: 'front', rotationDeg: 330 });
  });

  it('keeps the paper most of the paper agrees on, and carries nothing between papers of two sizes', () => {
    expect(
      carriedStepView(flatEnd(bookFold('left'), 'front', 30), flatEnd(unfolded(), 'back', 5), [])
    ).toMatchObject({ status: 'carried', render: { side: 'front', rotationDeg: 30 }, kept: 0.5 });
    const big = bookFold('left').map((face) => ({
      ...face,
      paper: face.paper.map(([x, y]): Point => [x * 2, y * 2]),
    }));
    expect(
      carriedStepView(flatEnd(bookFold('left'), 'front', 30), flatEnd(big, 'front', 0), [])
    ).toEqual({ status: 'not-carried', why: 'paper-size', kept: 0 });
  });
});

describe('carriedStepView between crease patterns', () => {
  const FRONT_30: DiagramCreasePatternRender = { mode: 'crease-pattern', rotationDeg: 30 };
  const plainFront = patternEnd({ mode: 'crease-pattern', rotationDeg: 0 });

  it('copies the turn and side as they are, with no cards', () => {
    expect(carriedStepView(patternEnd(FRONT_30), plainFront, [])).toEqual({
      status: 'carried',
      render: FRONT_30,
      same: false,
      kept: 1,
    });
    const back: DiagramCreasePatternRender = {
      mode: 'crease-pattern',
      rotationDeg: 33.333,
      side: 'back',
    };
    expect(carriedRender(patternEnd(back), plainFront, [])).toEqual(back);
    const flipped: DiagramCreasePatternRender = {
      mode: 'crease-pattern',
      rotationDeg: 330,
      side: 'back',
      flipCreases: true,
    };
    expect(carriedRender(patternEnd(flipped), plainFront, [])).toEqual(flipped);
  });

  it('turns the paper over as a turn-over card does: mirrored, on the back, Flip creases on', () => {
    const render = carriedRender(patternEnd(FRONT_30), plainFront, [VERTICAL]);
    expect(render).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 330,
      side: 'back',
      flipCreases: true,
    });
    // In the order the file writes a crease pattern's fields.
    expect(Object.keys(render)).toEqual(['mode', 'rotationDeg', 'side', 'flipCreases']);
    expect(carriedRender(patternEnd(FRONT_30), plainFront, [HORIZONTAL])).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 150,
      side: 'back',
      flipCreases: true,
    });
    // The back's colour alone, turned over: the mirrored pattern on the back.
    const backColour = patternEnd({ mode: 'crease-pattern', rotationDeg: 10, side: 'back' });
    expect(carriedRender(backColour, plainFront, [VERTICAL])).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 350,
      side: 'back',
      flipCreases: true,
    });
    expect(carriedRender(backColour, plainFront, [VERTICAL, VERTICAL])).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 10,
      side: 'back',
    });
  });

  it('turns a flipped pattern back as it lies, on the colour the target chose', () => {
    const flipped = patternEnd({
      mode: 'crease-pattern',
      rotationDeg: 330,
      side: 'back',
      flipCreases: true,
    });
    expect(carriedRender(flipped, plainFront, [VERTICAL])).toEqual(FRONT_30);
    // Flip creases kept on the front, where it draws nothing.
    const keepsFlip = patternEnd({ mode: 'crease-pattern', rotationDeg: 0, flipCreases: true });
    expect(carriedRender(flipped, keepsFlip, [VERTICAL])).toEqual({
      ...FRONT_30,
      flipCreases: true,
    });
    // The back's colour, as the target chose it.
    const backColour = patternEnd({ mode: 'crease-pattern', rotationDeg: 200, side: 'back' });
    expect(carriedRender(flipped, backColour, [VERTICAL])).toEqual({
      ...FRONT_30,
      side: 'back',
    });
    // A target turned over too chose no colour: the front comes up, its Flip creases kept there.
    expect(carriedRender(flipped, flipped, [VERTICAL])).toEqual({
      ...FRONT_30,
      flipCreases: true,
    });
  });

  it('turns by rotation cards in exact degrees', () => {
    expect(carriedRender(patternEnd(FRONT_30), plainFront, [QUARTER_CW])).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 120,
    });
    expect(
      carriedRender(patternEnd({ mode: 'crease-pattern', rotationDeg: 0 }), plainFront, [EXACT_CCW])
    ).toEqual({ mode: 'crease-pattern', rotationDeg: 326.667 });
  });

  it('is the same view when the turn, the side and Flip creases all match', () => {
    const carried = (target: DiagramCreasePatternRender) => {
      const view = carriedStepView(patternEnd(FRONT_30), patternEnd(target), []);
      return view.status === 'carried' && view.same;
    };
    expect(carried(FRONT_30)).toBe(true);
    expect(carried({ mode: 'crease-pattern', rotationDeg: 30.004 })).toBe(true);
    expect(carried({ mode: 'crease-pattern', rotationDeg: 30.01 })).toBe(false);
    expect(carried({ mode: 'crease-pattern', rotationDeg: 30, side: 'back' })).toBe(false);
    // A target keeping Flip creases on its front keeps it: the same view.
    expect(carried({ mode: 'crease-pattern', rotationDeg: 30, flipCreases: true })).toBe(true);
  });

  it('carries every card set there and back to the pattern it started from', () => {
    const starts: DiagramCreasePatternRender[] = [
      { mode: 'crease-pattern', rotationDeg: 0 },
      { mode: 'crease-pattern', rotationDeg: 33.333, side: 'back' },
      { mode: 'crease-pattern', rotationDeg: 112.5, side: 'back', flipCreases: true },
      { mode: 'crease-pattern', rotationDeg: 359.99, flipCreases: true },
    ];
    const targets: DiagramCreasePatternRender[] = [
      { mode: 'crease-pattern', rotationDeg: 0 },
      { mode: 'crease-pattern', rotationDeg: 45, side: 'back' },
    ];
    for (const start of starts) {
      for (const target of targets) {
        for (const cards of CARD_SETS) {
          const there = carriedRender(patternEnd(start), patternEnd(target), cards);
          if (there.mode !== 'crease-pattern') throw new Error('a crease pattern');
          const back = carriedRender(patternEnd(there), patternEnd(start), undoneCards(cards));
          expect(back).toEqual(start);
        }
      }
    }
  });
});

type Model = OristudioCpFolded3dRenderModel;

function fixture(name: string): Model {
  const path = resolve(process.cwd(), `src/paper3d/__fixtures__/material/${name}.rendermodel.json`);
  return JSON.parse(readFileSync(path, 'utf8')) as Model;
}

/** `model`'s paper turned by `turn` in the kernel's frame. */
function turnedModel(model: Model, turn: Mat3): Model {
  const material = model.material!;
  return {
    ...model,
    material: { ...material, positions: material.positions.map((p) => applyMat3(turn, p)) },
  };
}

/** A 3D step's end: its render and its model's paper. */
function spatialEnd(
  model: Model,
  camera: FoldedFigureCamera,
  extra: Partial<Extract<DiagramCpRender, { mode: 'folded-3d' }>> = {}
): StepViewEnd {
  return {
    render: { mode: 'folded-3d', camera, side: 'front', ...extra },
    model: { mode: 'folded-3d', spatial: spatialPaperMapOf(model)! },
  };
}

describe('carriedStepView between 3D steps', () => {
  const SIM: Mat3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];
  const turn = rotationAbout(normalize([1, 2, -0.5])!, 2.2);
  const source: FoldedFigureCamera = { yaw: 0.7, pitch: -0.4, zoom: 1.3 };

  it('turns the target’s camera to show the shared paper as the source does, with its spread, the rest its own', () => {
    const model = fixture('pinwheel');
    const spread = { kind: 'spatial' as const, version: 1 as const, amount: 0.4 };
    const target = spatialEnd(turnedModel(model, turn), DEFAULT_FOLDED_3D_CAMERA, {
      side: 'back',
      spread,
    });
    const sourceSpread = { kind: 'spatial' as const, version: 1 as const, amount: 1.5 };
    const carried = carriedStepView(
      spatialEnd(model, source, { spread: sourceSpread }),
      target,
      []
    );
    expect(carried).toMatchObject({ status: 'carried', same: false, kept: 1 });
    if (carried.status !== 'carried' || carried.render.mode !== 'folded-3d') return;
    const { camera, side } = carried.render;
    expect(side).toBe('back');
    expect(carried.render.spread).toBe(sourceSpread);
    // A source whose layers are not spread leaves the target’s unspread.
    const bare = carriedStepView(spatialEnd(model, source), target, []);
    expect(bare.status === 'carried' && bare.render).not.toHaveProperty('spread');
    expect(camera.zoom).toBe(DEFAULT_FOLDED_3D_CAMERA.zoom);
    const turnInSim = multiplyMat3(SIM, multiplyMat3(turn, transposeMat3(SIM)));
    expect(
      apart(multiplyMat3(viewRotationFor(camera), turnInSim), viewRotationFor(source))
    ).toBeLessThan(1e-12);
  });

  it('is the same view when the target already shows it, and the source’s own camera where nothing moved', () => {
    const model = fixture('box_90');
    const carried = carriedStepView(
      spatialEnd(model, source),
      spatialEnd(model, { ...source, zoom: 2 }),
      []
    );
    expect(carried).toEqual({
      status: 'carried',
      render: { mode: 'folded-3d', camera: { ...source, zoom: 2 }, side: 'front' },
      same: true,
      kept: 1,
    });
  });

  it('is not the same view under another spread: Apply gives the target the source’s', () => {
    const model = fixture('box_90');
    const spread = { kind: 'spatial' as const, version: 1 as const, amount: 0.6 };
    const onto = (extra: Partial<Extract<DiagramCpRender, { mode: 'folded-3d' }>>) =>
      carriedStepView(spatialEnd(model, source, { spread }), spatialEnd(model, source, extra), []);
    expect(onto({ spread })).toMatchObject({ status: 'carried', same: true });
    expect(onto({ spread: { ...spread, amount: 0.7 } })).toMatchObject({
      status: 'carried',
      same: false,
      render: { spread },
    });
    expect(onto({})).toMatchObject({ status: 'carried', same: false, render: { spread } });
  });

  it('carries there and back to the view it started from, cards and all', () => {
    const model = fixture('hinge_90');
    const turnedOne = turnedModel(model, turn);
    for (const cards of CARD_SETS) {
      const there = carriedRender(
        spatialEnd(model, source),
        spatialEnd(turnedOne, DEFAULT_FOLDED_3D_CAMERA),
        cards
      );
      if (there.mode !== 'folded-3d') throw new Error('3D');
      const again = carriedStepView(
        spatialEnd(turnedOne, there.camera),
        spatialEnd(model, DEFAULT_FOLDED_3D_CAMERA),
        undoneCards(cards)
      );
      if (again.status !== 'carried' || again.render.mode !== 'folded-3d') throw new Error('3D');
      expect(apart(viewRotationFor(again.render.camera), viewRotationFor(source))).toBeLessThan(
        1e-12
      );
    }
  });

  it('carries nothing between papers of two sizes', () => {
    const model = fixture('hinge_90');
    const material = model.material!;
    const grown: Model = {
      ...model,
      material: {
        ...material,
        sheet: material.sheet.map(([x, y]): [number, number] => [x * 2, y * 2]),
      },
    };
    expect(carriedStepView(spatialEnd(model, source), spatialEnd(grown, source), [])).toEqual({
      status: 'not-carried',
      why: 'paper-size',
      kept: 0,
    });
  });
});

describe('carriedStepView between simulated steps', () => {
  const source: FoldedFigureCamera = { yaw: 0.7, pitch: -0.4, zoom: 1.3 };
  const simulatedEnd = (
    view: FoldedFigureCamera,
    fold: PaperFold = FLAT_SHEET,
    extra: Partial<Extract<DiagramCpRender, { mode: 'simulated' }>> = {}
  ): StepViewEnd => ({
    render: { mode: 'simulated', foldPercent: 40, view, ...extra },
    model: { mode: 'simulated', paper: simulatedPaper(fold) },
  });
  /** The camera `target` gets from `from`. */
  const viewCarried = (from: StepViewEnd, target: StepViewEnd, cards: TurnKind[] = []) => {
    const render = carriedRender(from, target, cards);
    if (render.mode !== 'simulated') throw new Error('simulated');
    return render.view;
  };
  /** A flap folded up, most of the paper where it was; the model then swung round by `SWUNG`. */
  const FLAP = flapUp(0.4, 1.9);
  const SWUNG = rotationAbout(normalize([1, 2, -0.5])!, 0.6);

  it('gives the camera as it is where the paper kept still, the target’s zoom, fold % and positions its own', () => {
    const shape = { sheet: 'sk1:sheet', state: 'ss1:AAAAAA==', settled: true };
    const target = simulatedEnd({ yaw: 2, pitch: 0.1, zoom: 0.8 }, FLAP, {
      foldPercent: 95,
      shape,
    });
    const carried = carriedStepView(simulatedEnd(source), target, []);
    expect(carried).toMatchObject({ status: 'carried', same: false });
    expect(carried.status === 'carried' && carried.render).toEqual({
      mode: 'simulated',
      foldPercent: 95,
      view: { yaw: source.yaw, pitch: source.pitch, zoom: 0.8 },
      shape,
    });
    // Most of the paper, not all: the flap moved.
    expect(carried.kept).toBeGreaterThan(0.65);
    expect(carried.kept).toBeLessThan(0.75);
  });

  it('shows the paper from the same side however the model swung round, there and back', () => {
    const swung = turnedFold(FLAP, SWUNG, [0.4, -2, 1]);
    const there = viewCarried(simulatedEnd(source), simulatedEnd(DEFAULT_SIMULATED_VIEW, swung));
    // Each bit of the paper that kept its shape: turned with the model, it is seen as it was.
    expect(
      apart(multiplyMat3(viewRotationFor(there), SWUNG), viewRotationFor(source))
    ).toBeLessThan(1e-5);
    expect(there.zoom).toBe(DEFAULT_SIMULATED_VIEW.zoom);
    const back = viewCarried(
      simulatedEnd(there, swung),
      simulatedEnd({ yaw: 0, pitch: 0, zoom: 1 })
    );
    expect(apart(viewRotationFor(back), viewRotationFor(source))).toBeLessThan(1e-5);
  });

  it('is the same view when the target shows the paper so already, whatever its zoom and fold %', () => {
    const target = simulatedEnd({ ...source, zoom: 2 }, FLAP, { foldPercent: 0 });
    const carried = carriedStepView(simulatedEnd(source), target, []);
    expect(carried).toMatchObject({ status: 'carried', render: target.render, same: true });
    // One camera on two models that lie two ways shows the paper from two sides.
    const swung = turnedFold(FLAP, SWUNG);
    expect(carriedStepView(simulatedEnd(source), simulatedEnd(source, swung), [])).toMatchObject({
      status: 'carried',
      same: false,
    });
    const shown = viewCarried(simulatedEnd(source), simulatedEnd(source, swung));
    expect(carriedStepView(simulatedEnd(source), simulatedEnd(shown, swung), [])).toMatchObject({
      status: 'carried',
      same: true,
    });
  });

  it('keeps the model turned as the source shows it turned (`orient`), and turns none that is not', () => {
    const orient = [...rotationAbout(normalize([1, 2, -0.5])!, 2.2)] as Mat3;
    const turned = simulatedEnd({ ...source, orient });
    const plain = simulatedEnd({ ...source, zoom: 1 });
    expect(
      apart(viewRotationFor(viewCarried(turned, plain)), viewRotationFor({ ...source, orient }))
    ).toBeLessThan(1e-12);
    expect(
      apart(viewRotationFor(viewCarried(simulatedEnd(source), turned)), viewRotationFor(source))
    ).toBeLessThan(1e-12);
  });

  it('turns by the cards between the two as a 3D step does, there and back', () => {
    const model = fixture('hinge_90');
    for (const cards of CARD_SETS) {
      const there = viewCarried(simulatedEnd(source), simulatedEnd(DEFAULT_SIMULATED_VIEW), cards);
      const spatial = carriedRender(
        spatialEnd(model, source),
        spatialEnd(model, DEFAULT_SIMULATED_VIEW),
        cards
      );
      if (spatial.mode !== 'folded-3d') throw new Error('mode');
      expect(apart(viewRotationFor(there), viewRotationFor(spatial.camera))).toBeLessThan(1e-12);
      const again = viewCarried(
        simulatedEnd(there),
        simulatedEnd(DEFAULT_SIMULATED_VIEW),
        undoneCards(cards)
      );
      expect(apart(viewRotationFor(again), viewRotationFor(source))).toBeLessThan(1e-12);
    }
  });

  it('carries nothing between papers of two sizes', () => {
    const wide: StepViewEnd = {
      render: { mode: 'simulated', foldPercent: 40, view: source },
      model: { mode: 'simulated', paper: simulatedPaper(FLAT_SHEET, { width: 300 }) },
    };
    expect(carriedStepView(simulatedEnd(source), wide, [])).toEqual({
      status: 'not-carried',
      why: 'paper-size',
      kept: 0,
    });
  });
});

describe('carriedStepView between steps shown different ways', () => {
  it('carries nothing between a flat step, a crease pattern, a 3D step and a simulated one', () => {
    const flat = flatEnd(bookFold('left'), 'front', 30);
    const pattern = patternEnd({ mode: 'crease-pattern', rotationDeg: 0 });
    const spatial = spatialEnd(fixture('box_90'), DEFAULT_FOLDED_3D_CAMERA);
    const simulated: StepViewEnd = {
      render: { mode: 'simulated', foldPercent: 40, view: DEFAULT_SIMULATED_VIEW },
      model: { mode: 'simulated', paper: simulatedPaper(FLAT_SHEET) },
    };
    const none = { status: 'not-carried', why: 'different-mode', kept: 0 };
    expect(carriedStepView(flat, pattern, [])).toEqual(none);
    expect(carriedStepView(pattern, flat, [])).toEqual(none);
    expect(carriedStepView(spatial, flat, [])).toEqual(none);
    expect(carriedStepView(flat, spatial, [])).toEqual(none);
    for (const other of [flat, pattern, spatial]) {
      expect(carriedStepView(simulated, other, [])).toEqual(none);
      expect(carriedStepView(other, simulated, [])).toEqual(none);
    }
    // A render and a model that disagree carry nothing either.
    expect(carriedStepView({ ...flat, model: { mode: 'crease-pattern' } }, flat, [])).toEqual(none);
  });

  it('carries nothing from or onto a picture with no view to carry', () => {
    const flat = flatEnd(bookFold('left'), 'front', 30);
    const none = { status: 'not-carried', why: 'different-mode', kept: 0 };
    const defox: StepViewEnd = {
      render: { mode: 'defox', snapshot: 'snap' },
      model: { mode: 'crease-pattern' },
    };
    expect(carriedStepView(defox, flat, [])).toEqual(none);
    expect(carriedStepView(defox, defox, [])).toEqual(none);
    const presentation = {
      kind: 'perspective',
      camera: DEFAULT_FOLDED_3D_CAMERA,
      orderSide: 'front',
    } as const;
    const perspective = flatEnd(bookFold('left'), 'front', 0, {
      spread: DEFAULT_CONNECTED_SPREAD,
      presentation,
    });
    expect(carriedStepView(flat, perspective, [])).toEqual(none);
    // Left on a step whose layers are not spread, Perspective draws nothing: the step is drawn flat.
    const stale = flatEnd(bookFold('left'), 'front', 0, { presentation });
    expect(carriedStepView(flat, stale, [])).toMatchObject({
      status: 'carried',
      render: { mode: 'folded-flat', rotationDeg: 30, presentation },
    });
    // A Default spread it is given would draw it in Perspective: drawn as the source is, in Diagram.
    const spread = flatEnd(bookFold('left'), 'front', 30, { spread: DEFAULT_CONNECTED_SPREAD });
    expect(carriedStepView(spread, stale, [])).toMatchObject({
      status: 'carried',
      render: {
        mode: 'folded-flat',
        rotationDeg: 30,
        spread: DEFAULT_CONNECTED_SPREAD,
        presentation: { ...presentation, kind: 'diagram' },
      },
    });
  });
});
