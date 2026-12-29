import { describe, expect, it } from 'vitest';
import { createDiagram, createStep, createTurn } from './diagramDocument';
import { cpStep, scenePicture } from './diagramSteps.fixtures';
import { stepAfter, stepBefore } from './neighbourSteps';

describe('the steps either side of one', () => {
  it('are the nearest with a picture, turns and empty steps passed over', () => {
    const [first, empty, last] = [
      cpStep('first'),
      createStep(() => 'empty'),
      cpStep('last', undefined, scenePicture('scene-2')),
    ];
    const turn = createTurn({ kind: 'turn-over', axis: 'vertical' }, () => 'turn');
    const document = { ...createDiagram(), steps: [first, turn, empty, last] };
    const sides = (id: string) => [stepBefore(document, id), stepAfter(document, id)];
    expect(sides(first.id)).toEqual([null, last]);
    expect(sides(empty.id)).toEqual([first, last]);
    expect(sides(last.id)).toEqual([first, null]);
    expect(sides('nowhere')).toEqual([null, null]);
  });
});
