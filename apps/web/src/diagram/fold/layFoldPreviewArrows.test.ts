import { describe, expect, it } from 'vitest';
import type { FoldPreviewStep } from '../../fold/canvas/foldPreviewArrows';
import type { FoldActionGeometry } from '../../fold/engine/foldEngineWire';
import { squareScene } from '../../fold/sequence/foldScene.fixtures';
import type { Point } from '../../lib/geometry';
import { DIAGRAM_SINK_ARROW_INK } from '../../lib/stepDiagram/diagramInk';
import type { StepDiagramPrimitive } from '../../lib/stepDiagram/stepDiagramModel';
import { INK_UNITS, mmInPictureUnits } from '../annotate/canvasInk';
import { CANVAS_SIZES } from '../annotate/markUnder';
import { layFoldPreviewArrows } from './layFoldPreviewArrows';

/** The unit square folded in half, its top onto its bottom, as asked: a step the engine refused has no more. */
function halved(
  direction: 'valley' | 'mountain',
  over: Partial<FoldActionGeometry> = {}
): FoldPreviewStep {
  const line: [Point, Point] = [
    { x: 0, y: 0.5 },
    { x: 1, y: 0.5 },
  ];
  return {
    parent: squareScene(),
    child: null,
    op: {
      kind: direction,
      line: {
        via: 'free',
        through: [
          [0, 0.5],
          [1, 0.5],
        ],
      },
      moving: [0.5, 0.75],
      seed: { scope: 'all' },
    },
    action: {
      kind: 'fold',
      direction,
      line,
      spans: [{ from: line[0], to: line[1], hidden: false }],
      moving: [0],
      grip: {
        at: { x: 0.5, y: 1 },
        image: { x: 0.5, y: 0 },
        hidden_at: 0,
        hidden_image: null,
      },
      ...over,
    },
    follows: null,
  };
}

/** The one arrow of a step, on a picture drawn `scale` times as large as its card. */
function arrowAt(step: FoldPreviewStep, scale = 1): StepDiagramPrimitive {
  const { ink, ringRadius } = CANVAS_SIZES;
  const pen = { width: 0, color: '#000000' };
  const { primitives, arrows } = layFoldPreviewArrows(step, [])!.drawnAt({
    ink: ink / scale,
    ringRadius: ringRadius / scale,
    pens: { edge: pen, valley: pen, mountain: pen, arrow: pen },
  });
  expect(arrows).toHaveLength(1);
  return primitives[arrows[0]!]!;
}

describe('the arrows of a step previewed', () => {
  it('are laid from the step as asked where it did not land, on the state it folds from', () => {
    const step = halved('valley');
    const { space } = layFoldPreviewArrows(step, [])!;
    // The primitives' space hangs from the square's top-left corner, y up, a unit to its side.
    expect(space).toMatchObject({ origin: { x: 0, y: 1 }, unit: 1 });
    expect(arrowAt(step)).toMatchObject({ kind: 'one-way-arrow', fold: 'valley' });
  });

  it('are none for a step whose picture has none', () => {
    expect(layFoldPreviewArrows(halved('valley', { grip: null }), [])).toBeNull();
  });

  it('are the push and the pleat of a compound fold too, each between the engine’s points', () => {
    const none = { grip: null, line: null, spans: [] };
    const push = { at: { x: 0.5, y: 1.4 }, toward: { x: 0.5, y: 1 } };
    const pleat = { from: { x: 0.2, y: 0.5 }, to: { x: 0.8, y: 0.5 }, kinks: 2 };
    // On a picture of any size: a painter gives them their own.
    for (const scale of [1, 4]) {
      const pushed = arrowAt(halved('valley', { ...none, push }), scale);
      if (pushed.kind !== 'push-arrow') throw new Error('a push');
      expect(pushed.look).toBe('fishtail');
      const bolt = arrowAt(halved('valley', { ...none, pleat }), scale);
      if (bolt.kind !== 'pleat-arrow') throw new Error('a pleat');
      expect(bolt.kinks).toBe(2);
      for (const [at, [x, y]] of [
        [pushed.to, [0.5, 0]],
        [bolt.from, [0.2, -0.5]],
        [bolt.to, [0.8, -0.5]],
      ] as const) {
        expect(at[0]).toBeCloseTo(x, 5);
        expect(at[1]).toBeCloseTo(y, 5);
      }
    }
  });

  it('keep a sink’s arrow its card’s size on a picture of any size, its tip as far short of the point it pushes', () => {
    const mountain = halved('mountain', {
      push: { at: { x: 0.5, y: 1.4 }, toward: { x: 0.5, y: 1 } },
    });
    const { op } = mountain;
    if (op.kind !== 'mountain') throw new Error('a mountain fold');
    const sink: FoldPreviewStep = {
      ...mountain,
      op: { kind: 'open-sink', line: op.line, seed: { scope: 'all' } },
    };
    for (const scale of [0.5, 1, 3.5, 8]) {
      const arrow = arrowAt(sink, scale);
      if (arrow.kind !== 'white-arrow') throw new Error('the solid arrow');
      expect(arrow.fill).toBe('black');
      // Down onto the middle of the sheet's top edge, at y = 0 in the picture's space.
      const [tail, tip] = [arrow.path[0]![0], arrow.path.at(-1)![3]];
      expect(tail[0]).toBeCloseTo(0.5, 9);
      expect(tip[0]).toBeCloseTo(0.5, 9);
      const { length, standoff } = DIAGRAM_SINK_ARROW_INK;
      expect(tip[1] * scale).toBeCloseTo(standoff * INK_UNITS, 9);
      expect((tail[1] - tip[1]) * scale).toBeCloseTo(length * INK_UNITS, 9);
    }
  });

  it('keep a U round an edge its card’s shape on a picture of any size, going round the edge where it did', () => {
    const uOf = (scale: number) => {
      const arrow = arrowAt(halved('mountain'), scale);
      if (arrow.kind !== 'path-arrow' || !arrow.hook) throw new Error('a U');
      const { from, to } = arrow.hook;
      return {
        // How wide it is and how deep its ends stand under the edge, at y = 0, on the card.
        size: [to[0] - from[0], from[1], to[1]].map((length) => length * scale),
        middle: (from[0] + to[0]) / 2,
        hidden: arrow.hidden!.flat(),
      };
    };
    const card = uOf(1);
    expect(card.size[0]).toBeCloseTo(mmInPictureUnits(4), 9);
    for (const scale of [2, 3.5, 8]) {
      const larger = uOf(scale);
      larger.size.forEach((length, i) => expect(length).toBeCloseTo(card.size[i]!, 9));
      // Not walked off along the edge: within a tenth of a millimetre of the place.
      expect(Math.abs(larger.middle - card.middle)).toBeLessThan(mmInPictureUnits(0.1));
      larger.hidden.forEach((share, i) => expect(share).toBeCloseTo(card.hidden[i]!, 6));
    }
  });
});
