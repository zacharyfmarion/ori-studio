import { describe, expect, it } from 'vitest';
import type { SheetPoint } from '../../fold/document/foldSequenceDocument';
import type { FoldScene } from '../../fold/engine/foldEngineWire';
import { squareScene } from '../../fold/sequence/foldScene.fixtures';
import { foldStateFrame } from '../../fold/sequence/foldStateFrame';
import type { Point } from '../../lib/geometry';
import { foldMirrorPair, mirrorAcross, type FoldMirrorReading } from './foldMirrorPair';

const at = (x: number, y: number) => ({ x, y });
const on = (x: number, y: number) => ({ scene: at(x, y), sheet: [x, y] as SheetPoint });

/**
 * The flat unit square folded along y = `line`, the strip below it up: what
 * a reading of it says. `over` counts the layers over a sheet point.
 */
function stripFold(
  scene: FoldScene = squareScene(),
  over: (sheet: SheetPoint) => number = () => 0,
  line = 0.25
): FoldMirrorReading {
  return {
    scene,
    frame: foldStateFrame(scene),
    movesFace: () => true,
    landedAt: ([x, y]) => (y < line ? at(x, 2 * line - y) : at(x, y)),
    layersOver: (sheet) => over(sheet),
  };
}

/** The fold line of {@link stripFold}, across the square at y = 1/4. */
const ACROSS: readonly [Point, Point] = [at(0, 0.25), at(1, 0.25)];

describe('the second pair a symmetric point-onto-point fold brings together', () => {
  it('reflects in the mirror at right angles to the fold line, through the middle of its stretch', () => {
    const mirror = mirrorAcross([at(0, 0.5), at(1, 0.5)])!;
    expect(mirror(at(0, 0))).toEqual(at(1, 0));
    expect(mirror(at(0.5, 0.2))).toEqual(at(0.5, 0.2));
    // A corner folded to the middle: the mirror is the diagonal y = x.
    const slanted = mirrorAcross([at(0.5, 0), at(0, 0.5)])!;
    const image = slanted(at(0.5, 0.25));
    expect(image.x).toBeCloseTo(0.25, 12);
    expect(image.y).toBeCloseTo(0.5, 12);
    expect(mirrorAcross([at(0.3, 0.3), at(0.3, 0.3)])).toBeNull();
  });

  it('finds the mirror images of a strip folded up by a corner onto its edge: the other corner, onto the other edge', () => {
    const pair = { mover: on(0, 0), target: on(0, 0.5) };
    const mirrored = foldMirrorPair(ACROSS, pair, stripFold());
    expect(mirrored?.mover.scene).toEqual(at(1, 0));
    expect(mirrored?.target.scene).toEqual(at(1, 0.5));
    expect(mirrored?.mover.sheet[0]).toBeCloseTo(1, 12);
    expect(mirrored?.mover.sheet[1]).toBeCloseTo(0, 12);
    expect(mirrored?.target.sheet[1]).toBeCloseTo(0.5, 12);
  });

  it('finds none for a sheet folded in half by its corners: a fold in half keeps its one pair', () => {
    const pair = { mover: on(0, 0), target: on(0, 1) };
    const half = stripFold(squareScene(), () => 0, 0.5);
    expect(foldMirrorPair([at(0, 0.5), at(1, 0.5)], pair, half)).toBeNull();
    // A hair under the share that folds it in half still has its second pair.
    const under = stripFold(squareScene(), () => 0, 0.44);
    const twice = { mover: on(0, 0), target: on(0, 0.88) };
    expect(foldMirrorPair([at(0, 0.44), at(1, 0.44)], twice, under)?.mover.scene).toEqual(at(1, 0));
  });

  it('finds none where the points lie on the mirror: a corner folded to the middle', () => {
    const reading: FoldMirrorReading = {
      ...stripFold(),
      landedAt: ([x, y]) => (x + y < 0.5 ? at(0.5 - y, 0.5 - x) : at(x, y)),
    };
    const pair = { mover: on(0, 0), target: on(0.5, 0.5) };
    expect(foldMirrorPair([at(0.5, 0), at(0, 0.5)], pair, reading)).toBeNull();
  });

  it('finds none where the paper the fold works on is not symmetric across the mirror', () => {
    // A strip of a second layer down the right side only.
    const scene = squareScene();
    const lopsided: FoldScene = {
      ...scene,
      subfaces: [
        { polygon: [at(0, 0), at(0.7, 0), at(0.7, 1), at(0, 1)], faces_top_to_bottom: [0] },
        { polygon: [at(0.7, 0), at(1, 0), at(1, 1), at(0.7, 1)], faces_top_to_bottom: [0, 0] },
      ],
    };
    const pair = { mover: on(0, 0), target: on(0, 0.5) };
    expect(foldMirrorPair(ACROSS, pair, stripFold(lopsided))).toBeNull();
  });

  it('finds none where the paper at an image lies deeper in its stack than the point it mirrors', () => {
    const pair = { mover: on(0, 0), target: on(0, 0.5) };
    const deeper = stripFold(squareScene(), ([x]) => (x > 0.5 ? 1 : 0));
    expect(foldMirrorPair(ACROSS, pair, deeper)).toBeNull();
  });

  it('finds none where the paper at the mover’s image does not land on the target’s', () => {
    const pair = { mover: on(0, 0), target: on(0, 0.5) };
    // Only the left half of the strip folds: the right stays where it is.
    const half: FoldMirrorReading = {
      ...stripFold(),
      landedAt: ([x, y]) => (y < 0.25 && x < 0.5 ? at(x, 0.5 - y) : at(x, y)),
    };
    expect(foldMirrorPair(ACROSS, pair, half)).toBeNull();
  });
});
