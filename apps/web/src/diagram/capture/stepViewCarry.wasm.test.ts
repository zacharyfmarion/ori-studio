/**
 * Copy view from on a real flat fold (`stepViewCarry.ts`): Oriedita's bird
 * base folded by the kernel, as two steps of one diagram show it, with a
 * turn-over and a quarter turn between them. The earlier step folds the
 * pattern as saved; the later one the same pattern with its lines listed in
 * reverse, which the kernel numbers otherwise, so face 1, the face a fold
 * holds still, is other paper and no pose can be copied as numbers. Each
 * step's page is its picture as a capture keeps it.
 *
 * - Carried forward, the later step's picture is the earlier step's posed
 *   by the cards; carried back across them, undone, it is the earlier
 *   step's own view, exactly.
 * - Carried back first, the earlier step's picture posed by the cards is
 *   the later step's; carried forward again, the later step's own view.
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
  folded_figure_fold,
  folded_figure_paper_scene,
  folded_figure_set_model,
  free_document,
  free_folded_figure,
  load_cp,
} from '../../generated/oristudio-cp-wasm/oristudio_cp_wasm';
import type { FoldedPicture } from '../../lib/creaseExportFold';
import type { TurnKind } from '../../lib/steps/turn';
import {
  createDiagram,
  createTurn,
  type DiagramCpRender,
  type DiagramEntry,
} from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import { readPaperFaces } from '../document/paperFacesFile';
import { flatPicture } from './captureFolded';
import {
  carriedFlatPose,
  foldOfScene,
  pageOfPaperFaces,
  pagePoseWithCards,
  type PaperMap,
} from './poseCarry';
import { cardsBetween } from './stepCards';
import { storedTurnOf } from './stepTurn';
import { carriedStepView, type StepViewEnd } from './stepViewCarry';

const ORIEDITA_TEST_RESOURCES = resolve(
  process.cwd(),
  '../../third_party/oriedita/oriedita-data/src/test/resources'
);

type Side = 'front' | 'back';
type Order = 'as-saved' | 'reversed';
const scenes = new Map<string, OristudioCpFoldedPaperScene>();

/** The bird base's crease pattern, its lines in the file's order or reversed. */
function birdBase(order: Order): string {
  const lines = readFileSync(resolve(ORIEDITA_TEST_RESOURCES, 'birdbase.cp'), 'utf8')
    .trim()
    .split('\n');
  return `${(order === 'reversed' ? [...lines].reverse() : lines).join('\n')}\n`;
}

/** The kernel's paper scene of a crease pattern folded from face 1, on a side. */
function foldScene(text: string, side: Side): OristudioCpFoldedPaperScene {
  const document = load_cp(text, 'birdbase');
  try {
    const result = folded_figure_fold(
      document,
      1,
      'Order5',
      undefined,
      0
    ) as OristudioCpFoldedFigureResult;
    try {
      if (side === 'back')
        folded_figure_set_model(result.handle, { ...result.snapshot.model, state: 'Back1' });
      const scene = folded_figure_paper_scene(result.handle) as OristudioCpFoldedPaperScene | null;
      if (!scene) throw new Error('the kernel folded no paper scene');
      return scene;
    } finally {
      free_folded_figure(result.handle);
    }
  } finally {
    free_document(document);
  }
}

const sceneOf = (order: Order, side: Side) => scenes.get(`${order}-${side}`)!;

/** A step's picture as captured on a side at a turn, read back as the page a view is carried from. */
function capturedPage(order: Order, side: Side, rotationDeg: number): PaperMap {
  const read: FoldedPicture = {
    snapshot: null as unknown as FoldedPicture['snapshot'],
    scene: sceneOf(order, side),
  };
  const captured = flatPicture(read, rotationDeg);
  if (captured.kind !== 'picture' || captured.picture.kind !== 'scene')
    throw new Error('no scene picture');
  const faces = readPaperFaces(captured.picture.paperFaces);
  if (!faces || typeof faces === 'symbol') throw new Error('no faces on the paper');
  return pageOfPaperFaces(faces.faces)!;
}

/** A step folding the pattern in `order`, shown on `side` at `rotationDeg`. */
function stepEnd(order: Order, side: Side, rotationDeg: number): StepViewEnd {
  return {
    render: { mode: 'folded-flat', side, rotationDeg, foldCase: 1 },
    model: { mode: 'folded-flat', page: capturedPage(order, side, rotationDeg) },
  };
}

/** Where a carry posed the target: its side and turn, every face kept. */
function carriedPose(source: StepViewEnd, target: StepViewEnd, cards: readonly TurnKind[]) {
  const carried = carriedStepView(source, target, cards);
  if (carried.status !== 'carried' || carried.render.mode !== 'folded-flat')
    throw new Error('not carried flat');
  expect(carried.kept).toBe(1);
  // Only the view changes: the rest of the render is the target's own.
  expect({ ...carried.render, side: 'front', rotationDeg: 0 }).toEqual({
    ...target.render,
    side: 'front',
    rotationDeg: 0,
  });
  return { side: carried.render.side, rotationDeg: carried.render.rotationDeg };
}

/** How the pattern in `order`, shown on `side` at `rotationDeg`, poses the pattern `on` held from the front. */
const poseShownOn = (order: Order, side: Side, rotationDeg: number, on: Order) =>
  carriedFlatPose(
    { page: capturedPage(order, side, rotationDeg), turns: [] },
    foldOfScene(sceneOf(on, 'front'))!,
    'front'
  );

/** A pose with cards after it, as it is stored. */
function posedBy(side: Side, rotationDeg: number, cards: readonly TurnKind[]) {
  const { mirrored, degrees } = pagePoseWithCards(
    { mirrored: side === 'back', degrees: rotationDeg },
    cards
  );
  return {
    side: mirrored ? ('back' as const) : ('front' as const),
    rotationDeg: storedTurnOf(degrees),
  };
}

const VERTICAL: TurnKind = { kind: 'turn-over', axis: 'vertical' };
const QUARTER_CW: TurnKind = { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } };
const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };

/** The diagram's cards between its two steps, each way. */
function cardsEachWay(): { forth: readonly TurnKind[]; back: readonly TurnKind[] } {
  const steps: DiagramEntry[] = [
    cpStep('early', FLAT),
    createTurn(VERTICAL, () => 'turn-1'),
    createTurn(QUARTER_CW, () => 'turn-2'),
    cpStep('late', FLAT),
  ];
  const document = { ...createDiagram({ newId: () => 'diagram-1' }), steps };
  const forth = cardsBetween(document, 'early', 'late');
  const back = cardsBetween(document, 'late', 'early');
  if (typeof forth === 'string' || typeof back === 'string') throw new Error('no cards');
  expect(forth).toEqual([VERTICAL, QUARTER_CW]);
  return { forth, back };
}

beforeAll(async () => {
  await initCpWasm();
  for (const order of ['as-saved', 'reversed'] as const) {
    for (const side of ['front', 'back'] as const)
      scenes.set(`${order}-${side}`, foldScene(birdBase(order), side));
  }
});

describe('Copy view from on the kernel’s flat folds', () => {
  it.each([
    ['front', 37],
    ['back', 112.5],
    ['front', 33.333],
  ] as const)(
    'carries the earlier step on its %s at %s° forward across the cards, and back to itself',
    (side, turn) => {
      const { forth, back } = cardsEachWay();
      const late = carriedPose(
        stepEnd('as-saved', side, turn),
        stepEnd('reversed', 'front', 0),
        forth
      );
      // The numbers with the cards applied would show the model another way: the later step holds other paper.
      expect(late).not.toEqual(posedBy(side, turn, forth));
      // The later step's picture is the earlier step's, posed by the cards.
      expect(poseShownOn('reversed', late.side, late.rotationDeg, 'as-saved')).toMatchObject({
        status: 'carried',
        ...posedBy(side, Math.round(turn * 100) / 100, forth),
        kept: 1,
      });
      // Carried back across the cards undone, onto the earlier step shown another way: its own view.
      expect(
        carriedPose(
          stepEnd('reversed', late.side, late.rotationDeg),
          stepEnd('as-saved', 'back', 200),
          back
        )
      ).toEqual({ side, rotationDeg: turn });
    }
  );

  it.each([
    ['back', 30],
    ['front', 292.5],
  ] as const)(
    'carries the later step on its %s at %s° back across the cards undone, and forward to itself',
    (side, turn) => {
      const { forth, back } = cardsEachWay();
      const early = carriedPose(
        stepEnd('reversed', side, turn),
        stepEnd('as-saved', 'front', 45),
        back
      );
      // The earlier step's picture, posed by the cards, is the later step's.
      const posed = posedBy(early.side, early.rotationDeg, forth);
      expect(poseShownOn('as-saved', posed.side, posed.rotationDeg, 'reversed')).toEqual({
        status: 'carried',
        side,
        rotationDeg: turn,
        kept: 1,
      });
      expect(
        carriedPose(
          stepEnd('as-saved', early.side, early.rotationDeg),
          stepEnd('reversed', 'back', 10),
          forth
        )
      ).toEqual({ side, rotationDeg: turn });
    }
  );
});
