import { describe, expect, it } from 'vitest';
import { easeInOutSine } from '../../lib/foldMotion/foldPlayback';
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import { foldMovingMesh } from './foldMovingMesh';
import {
  atRest,
  cameraOf,
  flapOver,
  foldedStrip,
  shotOf,
  thickFlapOpens,
} from './foldMovingPaper.testSupport';
import { foldPartingPlanes, foldStageAt, foldStagesOf } from './foldMovingStage';

const size = { width: 540, height: 540 };

/** The order a paper is drawn in, seen from `up` degrees over the table it lies on. */
function stageOf(paper: FoldMovingPaper, up = 90) {
  const parting = foldPartingPlanes(foldMovingMesh(paper));
  const camera = cameraOf({ ...shotOf(paper, size, { up }), centre: [0.5, 0.5, 0] }, size);
  return (progress: number) => foldStageAt(paper, parting, progress, camera);
}

/** How far along a flap that folds right over is when it has turned by `degrees`. */
const turned = (degrees: number) => degrees / 180;

describe('the order a moving paper is drawn in', () => {
  it('is an end’s own while every panel leans less than five degrees from there', () => {
    const stage = stageOf(flapOver());
    expect([0, 4, 6, 90, 174, 176, 180].map((degrees) => stage(turned(degrees)))).toEqual([
      'start',
      'start',
      0,
      0,
      0,
      'goal',
      'goal',
    ]);
  });

  it('is the next one’s from the moment that one is for', () => {
    const paper = thickFlapOpens();
    expect(foldStagesOf(paper).map(([stage]) => stage)).toEqual(['start', 0, 1, 'goal']);
    const stage = stageOf(paper);
    expect([0.1, 0.5, 16.9 / 32, 17 / 32, 0.9, 1].map(stage)).toEqual([0, 0, 0, 1, 1, 'goal']);
  });

  it('is so in a frame that falls on that moment, but for rounding', () => {
    const paper = thickFlapOpens();
    const [first, second] = paper.moving;
    // Two thirds of the way of a fold is three quarters of its motion.
    const stage = stageOf({ ...paper, moving: [first!, { ...second!, from: 24 }] });
    const progress = easeInOutSine(2 / 3);
    expect(progress).toBeLessThan(24 / 32);
    expect(stage(progress)).toBe(1);
    expect(stage(progress - 1e-5)).toBe(0);
  });

  it('is given up sooner for a low eye, which sees under a flap as soon as it lifts', () => {
    const stage = stageOf(flapOver(), 6);
    expect(stage(turned(2))).toBe('start');
    expect(stage(turned(4.5))).toBe(0);
    expect(stage(turned(175.5))).toBe(0);
    expect(stage(turned(178))).toBe('goal');
  });

  it('holds for the first degree and the last, however low the eye is', () => {
    const stage = stageOf(flapOver(), 0);
    expect([0.5, 1.5, 178.5, 179.5].map((degrees) => stage(turned(degrees)))).toEqual([
      'start',
      0,
      0,
      'goal',
    ]);
  });

  it('asks how low the eye is over layers that part only later, too', () => {
    // The flap has a plane to itself at the start, and comes in two on the way.
    const paper = thickFlapOpens();
    const stage = stageOf({ ...paper, start: paper.moving[0]! }, 0);
    expect(stage(0.5 / 360)).toBe('start');
    expect(stage(1.5 / 360)).toBe(0);
  });

  it('does not ask how low the eye is over paper that nothing lifts from', () => {
    // A flap that stands upright at the start already has a plane to itself.
    const standing = foldedStrip({
      columns: [0, 0.6, 1],
      folds: [[90, 180]],
      start: [[0, 1]],
      goal: [[0], [1]],
    });
    const stage = stageOf({ ...standing, start: standing.moving[0]! }, 0);
    expect(stage(4 / 90)).toBe('start');
    expect(stage(6 / 90)).toBe(0);
  });

  it('is always the goal’s for paper at rest', () => {
    const stage = stageOf(atRest(flapOver()));
    expect(stage(0)).toBe('goal');
    expect(stage(1)).toBe('goal');
  });
});
