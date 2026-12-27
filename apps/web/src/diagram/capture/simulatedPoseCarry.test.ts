import { transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { IDENTITY, normalize, rotationAbout } from '../../paper3d/roomCamera';
import { rotationApart } from '../../paper3d/rotationFit';
import {
  FLAT_SHEET,
  flapUp,
  rolled,
  simulatedPaper,
  turnedFold,
  type PaperFold,
} from './simulatedPaper.testSupport';
import {
  simulatedPaperOf,
  simulatedPaperRotation,
  type SimulatedPaperMap,
} from './simulatedPoseCarry';

const DEGREE = Math.PI / 180;

/** A turn of the whole model the simulator might come to: about no axis of the sheet. */
const SWUNG = rotationAbout(normalize([1, 2, -0.5])!, 35 * DEGREE);

/** How the model turned between two papers, and the share of the paper it keeps. */
function turned(source: SimulatedPaperMap, target: SimulatedPaperMap) {
  const carried = simulatedPaperRotation(source, target);
  if (carried.status !== 'carried') throw new Error(carried.why);
  return carried;
}

/** The angle, in degrees, between the turn found from `was` to `is` and `turn`. */
const missed = (was: PaperFold, is: PaperFold, turn: Mat3 = IDENTITY) =>
  rotationApart(turned(simulatedPaper(was), simulatedPaper(is)).rotation, turn) / DEGREE;

describe('how a simulated model turned from one step to another', () => {
  it('has not turned where nothing moved, exactly', () => {
    const paper = simulatedPaper(rolled(2));
    expect(turned(paper, paper)).toEqual({ status: 'carried', rotation: IDENTITY, kept: 1 });
  });

  it('is the turn of the whole model, wherever it is and whichever way round', () => {
    for (const fold of [FLAT_SHEET, rolled(2.5), flapUp(0.2, 1.4)]) {
      const was = simulatedPaper(fold);
      const is = simulatedPaper(turnedFold(fold, SWUNG, [3, -1, 0.5]));
      expect(rotationApart(turned(was, is).rotation, SWUNG)).toBeLessThan(1e-5);
      expect(turned(was, is).kept).toBe(1);
      expect(rotationApart(turned(is, was).rotation, transposeMat3(SWUNG))).toBeLessThan(1e-5);
    }
  });

  it('goes by the paper that kept its shape where that is most of it, whatever the rest did', () => {
    // A flap a third of the sheet, folded up: the rest did not move, and is shown where it was.
    for (const angle of [30, 90, 150, 178]) {
      expect(missed(FLAT_SHEET, flapUp(0.34, angle * DEGREE))).toBe(0);
      expect(missed(flapUp(0.34, angle * DEGREE), FLAT_SHEET)).toBe(0);
      // Nor when the model swung round as it folded, which is all that is taken out.
      expect(
        missed(FLAT_SHEET, turnedFold(flapUp(0.34, angle * DEGREE), SWUNG), SWUNG)
      ).toBeLessThan(0.01);
    }
    const { kept } = turned(simulatedPaper(FLAT_SHEET), simulatedPaper(flapUp(0.34, 1.5)));
    expect(kept).toBeGreaterThan(0.66);
    expect(kept).toBeLessThan(0.75);
  });

  it('goes by all of the paper where most of it moved: a model that bends evenly has not turned', () => {
    expect(missed(FLAT_SHEET, rolled(2.5))).toBeLessThan(0.5);
    expect(missed(rolled(1), rolled(4))).toBeLessThan(0.5);
    const { kept } = turned(simulatedPaper(FLAT_SHEET), simulatedPaper(rolled(4)));
    expect(kept).toBeLessThan(0.6);
  });

  it('takes out how such a model swung round, to a degree or two', () => {
    expect(missed(FLAT_SHEET, turnedFold(rolled(2.5), SWUNG), SWUNG)).toBeLessThan(1.5);
    expect(missed(rolled(1), turnedFold(rolled(4), SWUNG), SWUNG)).toBeLessThan(1.5);
  });

  it('stays about as it is where the paper says nothing: a sheet folded in half and shut', () => {
    // Each half up against the other, a hair out of true, as a solver leaves them.
    const shut: PaperFold = (x, z) => [0.004 * x, Math.abs(x) + 0.004 * x, z];
    expect(missed(FLAT_SHEET, shut)).toBeLessThan(20);
  });

  it('reads only the paper both have', () => {
    const cut = simulatedPaper(turnedFold(flapUp(0.6, 1.2), SWUNG), { off: (x) => x < -0.8 });
    const holed = simulatedPaper(FLAT_SHEET, { off: (x, z) => Math.hypot(x, z) < 0.3 });
    expect(rotationApart(turned(holed, cut).rotation, SWUNG)).toBeLessThan(1e-5);
  });

  it('is not to be had between papers of two sizes, or two with no paper in common', () => {
    const paper = simulatedPaper(FLAT_SHEET);
    expect(simulatedPaperRotation(paper, simulatedPaper(FLAT_SHEET, { width: 300 }))).toEqual({
      status: 'not-carried',
      why: 'paper-size',
      kept: 0,
    });
    const left = simulatedPaper(FLAT_SHEET, { off: (x) => x > 0 });
    const right = simulatedPaper(FLAT_SHEET, { off: (x) => x < 0 });
    expect(simulatedPaperRotation(left, right)).toEqual({
      status: 'not-carried',
      why: 'too-little-kept',
      kept: 0,
    });
  });

  it('measures a paper as its pattern draws it', () => {
    const positions = new Float32Array(3);
    const vertices_coords = [
      [0, 0],
      [400, 0],
      [400, 150],
    ];
    expect(simulatedPaperOf({ vertices_coords }, positions)).toEqual({
      positions,
      width: 400,
      height: 150,
    });
  });
});
