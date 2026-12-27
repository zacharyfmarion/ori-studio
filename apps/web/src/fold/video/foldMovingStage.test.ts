import { describe, expect, it } from 'vitest';
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import { foldMovingMesh } from './foldMovingMesh';
import { atRest, cameraOf, flapOver, foldedStrip, shotOf } from './foldMovingPaper.testSupport';
import { foldPartingPlanes, foldStageAt } from './foldMovingStage';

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
      'moving',
      'moving',
      'moving',
      'goal',
      'goal',
    ]);
  });

  it('is given up sooner for a low eye, which sees under a flap as soon as it lifts', () => {
    const stage = stageOf(flapOver(), 6);
    expect(stage(turned(2))).toBe('start');
    expect(stage(turned(4.5))).toBe('moving');
    expect(stage(turned(175.5))).toBe('moving');
    expect(stage(turned(178))).toBe('goal');
  });

  it('holds for the first degree and the last, however low the eye is', () => {
    const stage = stageOf(flapOver(), 0);
    expect([0.5, 1.5, 178.5, 179.5].map((degrees) => stage(turned(degrees)))).toEqual([
      'start',
      'moving',
      'moving',
      'goal',
    ]);
  });

  it('does not ask how low the eye is over paper that nothing lifts from', () => {
    // A flap that stands upright at the start already has a plane to itself.
    const standing = foldedStrip({
      columns: [0, 0.6, 1],
      folds: [[90, 180]],
      start: [[0, 1]],
      goal: [[0], [1]],
    });
    const stage = stageOf({ ...standing, start: standing.moving }, 0);
    expect(stage(4 / 90)).toBe('start');
    expect(stage(6 / 90)).toBe('moving');
  });

  it('is always the goal’s for paper at rest', () => {
    const stage = stageOf(atRest(flapOver()));
    expect(stage(0)).toBe('goal');
    expect(stage(1)).toBe('goal');
  });
});
