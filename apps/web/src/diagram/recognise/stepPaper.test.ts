import { describe, expect, it } from 'vitest';
import type { Ends } from '../../fold/sequence/creaseStretches';
import { CAPTURE_PX_PER_UNIT as PX } from '../capture/captureGeometry';
import { cpDocumentOf } from '../document/cpDocumentAsset';
import type { DiagramScenePicture, DiagramStep } from '../document/diagramDocument';
import {
  cpStep,
  fixedPicture,
  foldStepStep,
  referencesStep,
} from '../document/diagramSteps.fixtures';
import {
  BOOK,
  BOOK_CREASE,
  foldedStep,
  mirrored,
  patternAsset,
  patternStep,
  strip,
  type Drawn,
  type FoldedFace,
} from '../foldLines/foldLines.fixtures';
import { defaultSpreadStep } from '../zoom/zoom.fixtures';
import { showsItsPaper, stepPaperOf, type CreasesToMake, type StepPaper } from './stepPaper';

/** The paper of a step drawn from these creases, on a square 100 units across. */
function paperOf(
  step: DiagramStep,
  creases: readonly Drawn[],
  toMake?: CreasesToMake
): StepPaper | null {
  if (!showsItsPaper(step)) throw new Error('its picture does not show its paper');
  const { crease_pattern } = cpDocumentOf(patternAsset('own', creases))!;
  const { boundary } = step.source.scope.region;
  return stepPaperOf(step, { lines: crease_pattern.line_segments, sheet: boundary }, toMake);
}

/** The faces the engine is told of, a row each. */
const facesOf = (paper: StepPaper | null) =>
  Array.from({ length: paper!.drawn.faces.length / 5 }, (_, face) =>
    [...paper!.drawn.faces.subarray(5 * face, 5 * face + 5)].map((value) =>
      Number(value.toFixed(6))
    )
  );

/** The outlines it is told were painted, back to front. */
function paintedOf({ drawn: { painted, paintedEnds } }: StepPaper) {
  let start = 0;
  return [...paintedEnds].map((end) => {
    const corners = Array.from({ length: end - start }, (_, k) => [
      painted[2 * (start + k)]!,
      painted[2 * (start + k) + 1]!,
    ]);
    start = end;
    return corners.map((corner) => corner.map((value) => Number(value.toFixed(4))));
  });
}

const TURNED = Number(Math.PI.toFixed(6));

describe('a step that shows its paper', () => {
  it('is one drawn from a crease pattern, folded flat with its faces or as the pattern', () => {
    expect(showsItsPaper(foldedStep('book', 'own', BOOK))).toBe(true);
    expect(showsItsPaper(patternStep('sheet', 'own'))).toBe(true);
    // Its picture was taken before they kept where their faces are.
    expect(showsItsPaper(foldedStep('book', 'own', BOOK, { stored: false }))).toBe(false);
    const camera = { yaw: 0, pitch: 0, zoom: 1 };
    for (const step of [
      cpStep('3d', { mode: 'folded-3d', side: 'front', camera }),
      cpStep('simulated', { mode: 'simulated', foldPercent: 100, view: camera }),
      cpStep('drawn', undefined, fixedPicture()),
      cpStep('empty', undefined, null),
      foldStepStep('fold'),
      referencesStep('references'),
    ])
      expect(showsItsPaper(step), step.id).toBe(false);
  });
});

describe('the paper of a step', () => {
  it('is its pattern about the middle of the sheet, and how each face lies', () => {
    const paper = paperOf(foldedStep('book', 'own', BOOK), [BOOK_CREASE])!;
    expect([...paper.drawn.lines.subarray(0, 4)]).toEqual([-50, -50, 50, -50]);
    expect([...paper.drawn.lines.subarray(16)]).toEqual([0, -50, 0, 50]);
    // Four edges and the valley.
    expect([...paper.drawn.kinds]).toEqual([0, 0, 0, 0, 2]);
    // The left half where it was, front up, and the right one over it, turned over side to side.
    const [left, right] = facesOf(paper);
    expect(left).toEqual([-25, 0, 0, 1, 1]);
    expect([right![0], right![1], Math.abs(right![2]!), ...right!.slice(3)]).toEqual([
      25,
      0,
      TURNED,
      0,
      0,
    ]);
    expect(paper.scale).toBeCloseTo(PX, 9);
    // Both halves are drawn at the same place.
    for (const { seen } of paper.places) {
      expect(seen[0]).toBeCloseTo(-25 * PX, 6);
      expect(seen[1]).toBeCloseTo(0, 6);
    }
  });

  it('has a crease of 0° as one that lies flat, and none folded part way', () => {
    const step = foldedStep('sheet', 'own', [{ paper: strip(-0.5, 0.5) }]);
    const [, from, to] = BOOK_CREASE;
    const flat = paperOf(step, [
      ['mountain', from, to, 0],
      ['aux', [-0.5, 0], [0.5, 0]],
    ]);
    expect([...flat!.drawn.kinds.subarray(4)]).toEqual([3, 3]);
    expect(paperOf(step, [['mountain', from, to, 90]])).toBeNull();
    // One shown as its pattern lies open whatever is drawn on it.
    expect(paperOf(patternStep('sheet', 'own'), [['mountain', from, to, 90]])).not.toBeNull();
  });

  it('is without the creases that the step tells to make, and once more with them', () => {
    const creases: Drawn[] = [
      BOOK_CREASE,
      ['aux', [-0.5, 0.2], [0, 0.2]],
      ['aux', [0, 0.2], [0.5, 0.2]],
    ];
    const asked: Ends[] = [];
    const paper = paperOf(foldedStep('book', 'own', BOOK), creases, (crease) => {
      asked.push(crease);
      return crease.to.x > 0 ? 'valley' : null;
    })!;
    expect([...paper.drawn.kinds.subarray(4)]).toEqual([2, 3, 4]);
    expect(paper.creased).toEqual({ ...paper.drawn, kinds: Uint8Array.of(0, 0, 0, 0, 2, 3, 3) });
    // Of those that lie flat only, in shares of the sheet about its middle.
    expect(asked).toEqual([
      { from: { x: -0.5, y: 0.2 }, to: { x: 0, y: 0.2 } },
      { from: { x: 0, y: 0.2 }, to: { x: 0.5, y: 0.2 } },
    ]);
    // One by a mountain line was folded behind.
    const behind = paperOf(foldedStep('book', 'own', BOOK), creases, ({ to }) =>
      to.x > 0 ? 'mountain' : null
    )!;
    expect(behind.drawn).toEqual(paper.drawn);
    expect([...behind.creased!.kinds.subarray(4)]).toEqual([2, 3, 5]);
    // Of a step that tells of none there is only the one.
    for (const toMake of [null, () => null])
      expect(paperOf(foldedStep('book', 'own', BOOK), creases, toMake)!.creased).toBeNull();
  });

  it('is what was painted over what, whole faces and the parts of one woven through', () => {
    const doors: FoldedFace[] = [
      { paper: strip(-0.25, 0.25) },
      { paper: strip(-0.5, -0.25), lay: ([x, y]) => [-0.5 - x, y], side: 'back' },
    ];
    const crease: Drawn = ['valley', [-0.25, -0.5], [-0.25, 0.5]];
    const flat = foldedStep('door', 'own', doors);
    const spread = foldedStep('door', 'own', [
      { ...doors[0]!, spread: [0.02, 0] },
      { ...doors[1]!, spread: [-0.03, 0.01] },
    ]);
    const whole = [strip(-0.25, 0.25), strip(-0.5, -0.25)].map((ring) =>
      ring.map((corner) => corner.map((value) => 100 * value))
    );
    expect(paintedOf(paperOf(flat, [crease])!)).toEqual(whole);
    // Where its layers are spread the picture has them moved, and the paper has not.
    expect(paintedOf(paperOf(spread, [crease])!)).toEqual(whole);

    // The first face comes out over the second once more, along its lower half.
    const woven = withPiece(flat, 0, strip(-0.2, -0.1, 0, 0.5));
    expect(paintedOf(paperOf(woven, [crease])!)).toEqual([
      ...whole,
      strip(-0.2, -0.1, 0, 0.5).map((corner) => corner.map((value) => 100 * value)),
    ]);
  });

  it('is what is seen on what, where a picture keeps only the parts that show', () => {
    // Folded in half: the half on top is face 0, and strips of the other show along two of its sides.
    const spread = defaultSpreadStep();
    const paper = paperOf(spread, [])!;
    expect(facesOf(paper).map(([, , , level, front]) => [level, front])).toEqual([
      [0, 0],
      [1, 1],
    ]);
    expect([...paper.drawn.over]).toEqual([0, 1]);
    expect(paper.drawn.paintedEnds).toHaveLength(0);
    // Whole faces come in an order, which says as much.
    const whole = paperOf(foldedStep('book', 'own', BOOK), [BOOK_CREASE])!;
    expect(whole.drawn.over).toHaveLength(0);
    expect(whole.drawn.paintedEnds).toHaveLength(2);
  });

  it('is turned with its picture, and seen from behind with its back shown', () => {
    const turned = foldedStep('book', 'own', [
      { paper: strip(-0.5, 0.5), lay: ([x, y]) => [-y, x] },
    ]);
    // A quarter turn clockwise, as the page shows it.
    expect(facesOf(paperOf(turned, []))[0]![2]).toBeCloseTo(-Math.PI / 2, 5);
    const over = foldedStep('book', 'own', [
      { paper: strip(-0.5, 0.5), lay: mirrored, side: 'back' },
    ]);
    const [[, , turn, , front]] = facesOf(paperOf(over, [])) as [number[]];
    expect([Math.abs(turn!), front]).toEqual([TURNED, 0]);
  });

  it('is the open sheet where a step is shown as its pattern', () => {
    const creases: Drawn[] = [BOOK_CREASE, ['aux', [-0.5, 0], [0.5, 0]]];
    const paper = paperOf(patternStep('sheet', 'own'), creases)!;
    // Its folds are still to be made, and stay so whatever is creased.
    expect([...paper.drawn.kinds.subarray(4)]).toEqual([4, 3]);
    const told = paperOf(patternStep('sheet', 'own'), creases, () => 'valley')!;
    expect([told.drawn, told.creased!].map(({ kinds }) => [...kinds.subarray(4)])).toEqual([
      [4, 4],
      [4, 3],
    ]);
    expect(facesOf(paper)).toEqual([[0, 0, 0, 0, 1]]);
    expect(paper.drawn.paintedEnds).toHaveLength(0);
    // From behind it is turned over side to side, with its creases or under them.
    const flipped = patternStep('sheet', 'own', { render: { side: 'back', flipCreases: true } });
    const under = patternStep('sheet', 'own', { render: { side: 'back' } });
    for (const step of [flipped, under]) {
      const [[x, y, turn, level, front]] = facesOf(paperOf(step, creases)) as [number[]];
      expect([Math.abs(x!), y, Math.abs(turn!), level, front]).toEqual([0, 0, TURNED, 0, 0]);
    }
  });

  it('is told of by the lines drawn where its creases are seen', () => {
    const pair: Drawn[] = [0.25, -0.25].map((x) => ['aux', [x, -0.5], [x, 0.5]]);
    const toMakeOn = (render: { side?: 'back'; flipCreases?: true }) =>
      paperOf(patternStep('sheet', 'own', { render }), pair, ({ from }) =>
        from.x > 0 ? 'valley' : null
      )!.drawn.kinds.subarray(4);
    // As from the front on the back's colour, each is drawn where the other's paper is.
    expect([...toMakeOn({})]).toEqual([4, 3]);
    expect([...toMakeOn({ side: 'back', flipCreases: true })]).toEqual([4, 3]);
    expect([...toMakeOn({ side: 'back' })]).toEqual([3, 4]);
  });

  it('is found by places its picture draws, seen from behind too', () => {
    // A quarter of the sheet's left side, so that its middle is off the sheet's.
    const [x, y] = [-0.375, 0];
    const cut = (step: DiagramStep) => {
      const picture = step.picture as DiagramScenePicture;
      const scene = JSON.parse(picture.sceneJson) as { items: { rings?: number[][][] }[] };
      const ring = strip(-0.5, -0.25).map((at) => at.map((value) => 100 * value * PX));
      scene.items[0]!.rings = [ring];
      return { ...step, picture: { ...picture, sceneJson: JSON.stringify(scene) } };
    };
    const seenAt = (render: { side?: 'back'; flipCreases?: true }) => {
      const [place] = paperOf(cut(patternStep('sheet', 'own', { render })), [])!.places;
      return [...place!.at, ...place!.seen].map((value) => Number(value.toFixed(4)));
    };
    const drawn = [100 * x * PX, 100 * y * PX].map((value) => Number(value.toFixed(4)));
    expect(seenAt({})).toEqual([100 * x, 100 * y, ...drawn]);
    // Turned over with its creases, what is on the picture's left is the sheet's right.
    expect(seenAt({ side: 'back', flipCreases: true })).toEqual([-100 * x, 100 * y, ...drawn]);
    // And so it is under creases drawn as from the front.
    expect(seenAt({ side: 'back' })).toEqual([-100 * x, 100 * y, ...drawn]);
  });
});

/** A step's picture with one more piece of a face painted on top, given on the sheet. */
function withPiece(step: DiagramStep, face: number, ring: number[][]): DiagramStep {
  const picture = step.picture as DiagramScenePicture;
  const scene = JSON.parse(picture.sceneJson) as { items: Record<string, unknown>[] };
  const like = scene.items.find((item) => item.kind === 'face' && item.face === face)!;
  const rings = [ring.map((corner) => corner.map((value) => 100 * value * PX))];
  const sceneJson = JSON.stringify({ ...scene, items: [...scene.items, { ...like, rings }] });
  return { ...step, picture: { ...picture, sceneJson } };
}
