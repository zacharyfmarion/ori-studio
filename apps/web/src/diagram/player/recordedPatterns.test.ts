import { describe, expect, it } from 'vitest';
import { face, line, markup, sceneOf, SQUARE } from '../../lib/paper/paperScene.fixtures';
import { patternScene, recordPatterns } from './recordedPatterns';

const ACROSS = line('mountain', [0, 50], [100, 50]);
const DOWN = line('diagram-valley', [1 / 3, 0], [1 / 3, 100]);
const EDGE = line('edge', [0, 0], [100, 0]);
const first = sceneOf([face([SQUARE]), ACROSS, EDGE]);
const second = sceneOf([face([SQUARE], { side: 'back' }), DOWN, { ...ACROSS, role: 'aux' }, EDGE]);

describe('the crease patterns of a recorded diagram', () => {
  it('come out as they went in, each at its step', () => {
    const recorded = recordPatterns([first, undefined, second])!;
    expect(patternScene(recorded, 0)).toEqual(first);
    expect(patternScene(recorded, 1)).toBeNull();
    expect(patternScene(recorded, 2)).toEqual(second);
  });

  it('have each point once, however many creases end there and in however many steps', () => {
    const recorded = recordPatterns([first, second, first])!;
    // Two of the crease across, two of the edge and two of the crease down.
    expect(recorded.points).toHaveLength(2 * 6);
    expect(recorded.steps.map((step) => step!.ends.length)).toEqual([4, 6, 4]);
  });

  it('are none where no step has one', () => {
    expect(recordPatterns([undefined, undefined])).toBeNull();
  });

  it('have nothing on them that would be lost', () => {
    const marked = sceneOf([face([SQUARE]), markup('<circle r="1"/>')]);
    expect(() => recordPatterns([marked])).toThrow('markup');
  });
});
