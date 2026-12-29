/**
 * Steps drawn by hand, recognised over the real engine: what was done to the
 * paper from one to the next, and where each picture lies on it. Skipped when
 * the bridge has not been built; CI builds it first.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { applyMat3, type Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { foldedLineOf, squashPocketsOf } from '../../fold/engine/foldEngineCompoundWire';
import { createFoldEngineMotionCalls } from '../../fold/engine/foldEngineMotionCalls';
import { createFoldEngineRecogniseCalls } from '../../fold/engine/foldEngineRecogniseCalls';
import { flatSceneOf, type FoldScene } from '../../fold/engine/foldEngineWire';
import { foldSentenceStepOf } from '../../fold/sequence/foldSentenceStep';
import { foldStateFrame } from '../../fold/sequence/foldStateFrame';
import {
  inProcessFoldRuntime,
  type InProcessFoldRuntime,
} from '../../fold/session/foldSession.fixtures';
import { foldStepSentence } from '../../fold/stepSentence';
import i18n from '../../i18n';
import { CAPTURE_PX_PER_UNIT } from '../capture/captureGeometry';
import type { DiagramDocument } from '../document/diagramDocument';
import { stepsIn } from '../document/diagramSteps.fixtures';
import { foldPreviewMarks } from '../fold/layFoldPreviewArrows';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  DOOR_CREASES,
  DOORS,
  foldedStep,
  patternAsset,
  patternStep,
  strip,
  type Drawn,
  type FoldedFace,
  type Pt,
} from '../foldLines/foldLines.fixtures';
import { captured, capturedDiagram } from './patternSteps.fixtures';
import { recognisedMoves } from './recognisedMoves';
import { stepPapers } from './stepPapers';
import { createStepRecogniser, type RecognisedStep, type StepRecogniser } from './stepRecogniser';

const WASM = resolve('src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');

const [, FROM, TO] = BOOK_CREASE;
/** The right quarter of the sheet folded over it, which leaves nothing about it even. */
const FLAP_CREASE: Drawn = ['valley', [0.25, -0.5], [0.25, 0.5]];
const FLAP: FoldedFace[] = [{ paper: strip(-0.5, 0.25) }, DOORS[1]];

const PATTERNS: Record<string, readonly Drawn[]> = {
  blank: [],
  creased: [['aux', FROM, TO]],
  book: [BOOK_CREASE],
  flap: [FLAP_CREASE],
  doors: DOOR_CREASES,
};

const turned = (faces: FoldedFace[], turn: (at: Pt) => Pt, over = false): FoldedFace[] =>
  faces.map(({ lay = (at: Pt) => at, side = 'front', ...face }) => ({
    ...face,
    lay: (at: Pt) => turn(lay(at)),
    side: over === (side === 'front') ? 'back' : 'front',
  }));

let runtime: InProcessFoldRuntime;
let recogniser: StepRecogniser | null = null;

/** What was done from each step of a diagram to the next. */
async function recognised(document: DiagramDocument): Promise<(RecognisedStep | null)[]> {
  const { paperOf } = stepPapers(document, { document: null, sheets: null, heldSpots: [] });
  recogniser = createStepRecogniser({ runtime, paperOf });
  const answers: (RecognisedStep | null)[] = [];
  for (const step of stepsIn(document))
    answers.push(await recogniser.recognise(answers.at(-1)?.state ?? null, step));
  return answers;
}

const did = (step: RecognisedStep | null) =>
  step && [step.done, ...step.folds.map(({ op }) => op.kind)];

/** The corners of each panel of the paper as its picture has them, in shares of the sheet, y down. */
async function drawnAt({ state, picture }: RecognisedStep): Promise<Pt[][]> {
  const still = await recogniser!.ask([state], (engine) => engine.still(state.id));
  const { places, ring, ring_start } = still!.paper;
  const { rotation, origin, pxPerUnit } = picture;
  const units = pxPerUnit / (100 * CAPTURE_PX_PER_UNIT);
  const corners = Array.from({ length: places.length / 3 }, (_, at): Pt => {
    const [x, y, z] = places.subarray(3 * at, 3 * at + 3);
    const place: Vec3 = [x! - origin[0], y! - origin[1], z! - origin[2]];
    const [right, up] = applyMat3(rotation, place);
    return [right * units, -up * units];
  });
  return [...ring_start.subarray(1)].map((end, panel) =>
    [...ring.subarray(ring_start[panel], end)].map((at) => corners[at]!)
  );
}

const boxOf = (corners: Pt[]) => {
  const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
  // No place is -0.
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(
    (value) => Number(value.toFixed(5)) + 0
  );
};

describe.skipIf(!existsSync(WASM))('steps recognised over the real engine', () => {
  beforeAll(async () => {
    const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
    wasm.initSync({ module: readFileSync(WASM) });
    runtime = inProcessFoldRuntime(() => {
      const engine = new wasm.FoldEngine();
      const calls = createFoldEngineCalls(engine);
      return {
        ...calls,
        ...createFoldEngineMotionCalls(engine, calls.foldsMade),
        ...createFoldEngineRecogniseCalls(engine),
      };
    }, wasm.fold_engine_version());
  });
  afterEach(() => recogniser?.end());

  it('are told by what was folded, unfolded and creased from each to the next', async () => {
    const document = capturedDiagram(
      [
        patternStep('sheet', 'blank'),
        foldedStep('flap', 'flap', FLAP),
        foldedStep('doors', 'doors', [{ paper: strip(-0.25, 0.25) }, ...DOORS]),
        foldedStep('flap again', 'flap', FLAP),
        patternStep('open', 'blank'),
        patternStep('creased', 'creased'),
        foldedStep('book', 'book', BOOK),
      ],
      PATTERNS
    );
    const steps = await recognised(document);
    expect(steps.map(did)).toEqual([
      ['nothing'],
      ['folded', 'valley'],
      ['folded', 'valley'],
      ['folded', 'unfold'],
      ['folded', 'unfold'],
      ['creased', 'precrease'],
      ['folded', 'valley'],
    ]);
    // Every way of getting there is one the paper can be shown to take.
    for (const [k, step] of steps.slice(1).entries())
      for (const { fold, from, to } of recognisedMoves(steps[k]!.state, step!)) {
        const isThereAndBack = fold?.op.kind === 'precrease';
        const legs = await recogniser!.ask([from, to], async (engine) =>
          isThereAndBack ? engine.motion(to.id) : [await engine.motionBetween(from.id, to.id)]
        );
        expect(legs!.map(({ cut }) => cut)).toEqual(isThereAndBack ? [null, null] : [null]);
      }
  });

  it('are folds with all that a step’s line, arrow and words are made of', async () => {
    const document = capturedDiagram(
      [patternStep('sheet', 'blank'), foldedStep('flap', 'flap', FLAP)],
      PATTERNS
    );
    const [sheet, flap] = await recognised(document);
    const [move] = recognisedMoves(sheet!.state, flap!);
    const { op, state, ...landed } = move!.fold!;
    const scenes = await recogniser!.ask([move!.from, state], (engine) =>
      Promise.all([engine.scene(move!.from.id), engine.scene(state.id)])
    );
    const [parent, child] = scenes!.map((scene) => flatSceneOf(scene)!) as [FoldScene, FoldScene];
    const acted = await recogniser!.ask([state], (engine) => engine.stepAction(state.id));
    if (acted?.status !== 'ok' || !acted.action) throw new Error('a fold without its action');
    const { action } = acted;

    const marks = foldPreviewMarks({ parent, child, op, action, follows: null }, []);
    expect(marks.map(({ kind }) => kind)).toEqual(['valley-line', 'valley-arrow']);
    const sentence = foldSentenceStepOf(op, {
      parent: foldStateFrame(parent),
      child: foldStateFrame(child),
      report: foldedLineOf(landed),
      pockets: squashPocketsOf(landed),
    });
    expect(foldStepSentence(i18n.t.bind(i18n), sentence)).toBe(
      'Valley fold along the line drawn, folding only the flap shown.'
    );
  });

  it('have their paper where their pictures draw it, turned or from behind', async () => {
    const right = ([x, y]: Pt): Pt => [-y, x];
    const over = ([x, y]: Pt): Pt => [-x, y];
    const up = ([x, y]: Pt): Pt => [x + 0.1, y - 0.2];
    for (const [name, faces, box, flap] of [
      ['as it lies', FLAP, [-0.5, -0.5, 0.25, 0.5], [0, -0.5, 0.25, 0.5]],
      ['a quarter turned', turned(FLAP, right), [-0.5, -0.5, 0.5, 0.25], [-0.5, 0, 0.5, 0.25]],
      ['elsewhere', turned(FLAP, up), [-0.4, -0.7, 0.35, 0.3], [0.1, -0.7, 0.35, 0.3]],
      [
        'from behind',
        turned([...FLAP].reverse(), over, true),
        [-0.25, -0.5, 0.5, 0.5],
        [-0.25, -0.5, 0, 0.5],
      ],
    ] as const) {
      const document = capturedDiagram([foldedStep('flap', 'flap', faces)], PATTERNS);
      const [step] = await recognised(document);
      const rings = await drawnAt(step!);
      recogniser!.end();
      expect(boxOf(rings.flat()), name).toEqual(box);
      expect(rings.map(boxOf), name).toContainEqual(flap);
    }
  });

  it('have a sheet where its crease pattern is, and one of another size too', async () => {
    const sheets = [patternStep('sheet', 'blank'), patternStep('creased', 'creased')];
    const [, whole] = await recognised(capturedDiagram(sheets, PATTERNS));
    expect(boxOf((await drawnAt(whole!)).flat())).toEqual([-0.5, -0.5, 0.5, 0.5]);
    recogniser!.end();

    const small = diagramOf([patternStep('small', 'small', { size: 40 })], {});
    const assets = { small: patternAsset('small', [], 40) };
    const [step] = await recognised(captured({ ...small, assets }));
    expect(boxOf((await drawnAt(step!)).flat())).toEqual([-0.2, -0.2, 0.2, 0.2]);
  });

  it('are not known where a picture is not of what its pattern folds to', async () => {
    // Its flap lies a good way from where the crease folds it.
    const slid: FoldedFace[] = [FLAP[0]!, { ...DOORS[1], lay: ([x, y]) => [0.4 - x, y] }];
    const steps = [foldedStep('slid', 'flap', slid), foldedStep('flap', 'flap', FLAP)];
    const [step, next] = await recognised(capturedDiagram(steps, PATTERNS));
    expect(step).toBeNull();
    // The next is told by itself.
    expect(did(next!)).toEqual(['nothing']);
  });
});
