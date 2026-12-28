import { describe, expect, it } from 'vitest';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  ANNOTATION_REACH,
  carryAnnotation,
  flipCentre,
  flipMove,
  flipPoints,
  middleOf,
  moveAnnotation,
  placedPoints,
  type FlipAxis,
} from './annotationModel';
import { flipAnnotations, flipChangesAnnotations, moveAnnotations } from './annotationSet';
import { EVERY_KIND, markOfKind } from './everyKind.fixtures';

/** A mark `by` further right: the rest of it as it was. */
const beside = (mark: KnownDiagramAnnotation, by: number, id = `${mark.id}-2`) => ({
  ...moveAnnotation(mark, [by, 0]),
  id,
});

const spreadOf = (marks: readonly KnownDiagramAnnotation[]) => {
  const points = marks.flatMap(placedPoints);
  const xs = points.map(([x]) => x);
  return { left: Math.min(...xs), right: Math.max(...xs) };
};

describe('moving several marks', () => {
  it('moves each whole by the one delta, as it moves alone', () => {
    const moved = moveAnnotations(EVERY_KIND, [0.12, -0.05]);
    expect(moved).toEqual(EVERY_KIND.map((mark) => moveAnnotation(mark, [0.12, -0.05])));
    expect(moveAnnotations(EVERY_KIND, [0, 0])).toEqual(EVERY_KIND);
    expect(moveAnnotations([], [1, 1])).toEqual([]);
  });

  it('stops them all where the first meets reach’s edge, still as far apart', () => {
    const marks = [markOfKind('circle', 'left'), beside(markOfKind('valley-line'), 1.5, 'right')];
    const moved = moveAnnotations(marks, [100, 0]);
    expect(spreadOf(moved).right).toBeCloseTo(ANNOTATION_REACH, 12);
    const by = moved[1]!.from[0] - marks[1]!.from[0];
    expect(moved[0]!.from[0] - marks[0]!.from[0]).toBeCloseTo(by, 12);
    // Alone, the left one would have gone on without the other.
    expect(moveAnnotation(marks[0]!, [100, 0]).from[0]).toBeGreaterThan(moved[0]!.from[0] + 1);
  });
});

describe('flipping several marks', () => {
  it.each(['horizontal', 'vertical'] as const)(
    'turns every kind over about the middle of them all, %s, and twice is as they were',
    (axis) => {
      const marks = EVERY_KIND.map((mark, index) => moveAnnotation(mark, [index * 0.03, 0]));
      const move = flipMove(middleOf(marks.flatMap(flipPoints)), axis);
      const flipped = flipAnnotations(marks, axis);
      expect(flipped.map(({ id }) => id)).toEqual(marks.map(({ id }) => id));
      for (const [index, mark] of marks.entries()) {
        const [x, y] = move.point(flipCentre(mark));
        const [atX, atY] = flipCentre(flipped[index]!);
        expect(atX, mark.kind).toBeCloseTo(x, 9);
        expect(atY, mark.kind).toBeCloseTo(y, 9);
      }
      expect(flipChangesAnnotations(marks, axis)).toBe(true);
      // Twice over is as they were: nothing drawn differs.
      const back = flipAnnotations(flipped, axis);
      for (const [index, mark] of marks.entries()) {
        const centre = flipCentre(back[index]!);
        expect(centre[0], mark.kind).toBeCloseTo(flipCentre(mark)[0], 9);
        expect(centre[1], mark.kind).toBeCloseTo(flipCentre(mark)[1], 9);
      }
    }
  );

  it('puts a circle and a label, which have no Flip of their own, across with the rest, the words as they read', () => {
    const marks = [
      { ...markOfKind('label'), from: [0.2, 0.3], to: [0.2, 0.3] },
      { ...markOfKind('circle'), from: [0.6, 0.5], to: [0.6, 0.5] },
    ] as KnownDiagramAnnotation[];
    const [label, circle] = flipAnnotations(marks, 'horizontal');
    expect(label!.from).toEqual([expect.closeTo(0.6, 12), 0.3]);
    expect(circle!.from).toEqual([expect.closeTo(0.2, 12), 0.5]);
    expect(label!.text).toBe(marks[0]!.text);
  });

  describe('is refused where it would draw the same', () => {
    /** `mark` and its own mirror about a line beside it, named and laid as anyone's: a mirrored pair. */
    const pair = (mark: KnownDiagramAnnotation, axis: FlipAxis): KnownDiagramAnnotation[] => {
      const [x, y] = flipCentre(mark);
      const about = flipMove(axis === 'horizontal' ? [x + 0.2, y] : [x, y + 0.2], axis);
      return [mark, { ...carryAnnotation(mark, about), id: `${mark.id}-mirrored` }];
    };

    it.each(EVERY_KIND.map((mark) => [mark.kind, mark] as const))(
      'a %s beside its own mirror, which only swaps places with it',
      (_kind, mark) => {
        for (const axis of ['horizontal', 'vertical'] as const) {
          expect(flipChangesAnnotations(pair(mark, axis), axis), axis).toBe(false);
          // One of the two moved a hair further, and there is something to change.
          const [first, second] = pair(mark, axis);
          const apart = [
            first!,
            moveAnnotation(second!, axis === 'horizontal' ? [0, 0.01] : [0.01, 0]),
          ];
          expect(flipChangesAnnotations(apart, axis), axis).toBe(true);
        }
      }
    );

    it('a pair laid the other way round: a line from its other end, an angle mark from its other arm, a shade from another corner', () => {
      const [line, mirrored] = pair(markOfKind('mountain-line'), 'horizontal');
      const turned = { ...mirrored!, from: mirrored!.to, to: mirrored!.from };
      expect(flipChangesAnnotations([line!, turned], 'horizontal')).toBe(false);
      const [angle, angled] = pair(markOfKind('angle-mark'), 'horizontal');
      const swapped = { ...angled!, to: angled!.other!, other: angled!.to };
      expect(flipChangesAnnotations([angle!, swapped], 'horizontal')).toBe(false);
      const [shade, shaded] = pair(markOfKind('shade'), 'horizontal');
      const [corner, ...rest] = shaded!.points!;
      const from = rest[0]!;
      const started = { ...shaded!, points: [...rest, corner!], from, to: from };
      expect(flipChangesAnnotations([shade!, started], 'horizontal')).toBe(false);
    });

    it('but never two that only look alike in kind and place: another colour, another depth at one end', () => {
      const [line, mirrored] = pair(markOfKind('valley-line'), 'horizontal');
      const red = { ...mirrored!, color: '#ff0000' };
      expect(flipChangesAnnotations([line!, red], 'horizontal')).toBe(true);
      const tucked = { ...mirrored!, behind: { from: 1 } } as KnownDiagramAnnotation;
      expect(flipChangesAnnotations([line!, tucked], 'horizontal')).toBe(true);
      // The same depth at the end that is its mirror is a mirrored pair again.
      const both = [{ ...line!, behind: { from: 1 } } as KnownDiagramAnnotation, tucked];
      expect(flipChangesAnnotations(both, 'horizontal')).toBe(false);
    });
  });
});
