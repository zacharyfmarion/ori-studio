import type { Mat3 } from '@treemaker/origami-simulator';
import { multiplyMat3 } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { foldHomeRotation } from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldView } from '../../fold/engine/foldEngineWire';
import type { TurnKind } from '../../lib/steps/turn';
import { turnedView } from './turnedView';

const QUARTER = Math.PI / 2;
const view = (flipped: boolean, rotation: number): FoldView => ({ flipped, rotation });
const over = (axis: 'vertical' | 'horizontal'): TurnKind => ({ kind: 'turn-over', axis });
const clockwise: TurnKind = { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } };

/** The same view, whatever whole turns either is given with. */
function expectView(is: FoldView, wanted: FoldView) {
  expect(is.flipped).toBe(wanted.flipped);
  expect(Math.cos(is.rotation)).toBeCloseTo(Math.cos(wanted.rotation), 12);
  expect(Math.sin(is.rotation)).toBeCloseTo(Math.sin(wanted.rotation), 12);
}

const VIEWS = [0, 0.4, -2].flatMap((rotation) => [view(false, rotation), view(true, rotation)]);

describe('how the diagram has the model lying', () => {
  it('is as it was seen, where no card turns it', () => {
    for (const seen of VIEWS) expectView(turnedView(foldHomeRotation(seen), []), seen);
  });

  it('is as the cards leave it, one after the other', () => {
    const front = foldHomeRotation(view(false, 0));
    expectView(turnedView(front, [over('vertical')]), view(true, 0));
    expectView(turnedView(front, [over('horizontal')]), view(true, Math.PI));
    expectView(turnedView(front, [clockwise]), view(false, -QUARTER));
    expectView(turnedView(front, [over('vertical'), clockwise]), view(true, -QUARTER));
    expectView(turnedView(front, [clockwise, over('vertical')]), view(true, QUARTER));
    expectView(
      turnedView(foldHomeRotation(view(true, 0.4)), [over('vertical')]),
      view(false, -0.4)
    );
  });

  it('is the nearest flat view to one from an angle', () => {
    const [cos, sin] = [Math.cos(0.6), Math.sin(0.6)];
    const tilted: Mat3 = [1, 0, 0, 0, cos, -sin, 0, sin, cos];
    for (const seen of [view(false, 0), view(true, 0)])
      expectView(turnedView(multiplyMat3(tilted, foldHomeRotation(seen)), []), seen);
  });
});
