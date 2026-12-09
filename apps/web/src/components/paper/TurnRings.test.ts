import type { CameraUniforms } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { roomRotation } from '../../paper3d/roomCamera';
import { turnRingsDrawn, type TurnRingsDrawn } from '../../paper3d/turn/turnRings';
import { TURN_RINGS, type TurnRing } from '../../paper3d/turn/turnGimbal';
import { drawTurnRingsHalf, type TurnRingInks } from './TurnRings';

/**
 * The rings as the under and over canvases paint them
 * (`fold-3d-hold-still.md` §5): a recording 2D context, so what reaches the
 * canvas is read without a browser. Dashes mean valley folds, so no stroke is
 * ever dashed, the far halves included. The orbit is the room's
 * (`roomRotation`), which Fold re-exports as `foldOrbitRotation`.
 */

const CAMERA: CameraUniforms = {
  center: [0, 0, 0],
  rotation: [1, 0, 0, 0, 1, 0, 0, 0, -1],
  scale: 100,
  width: 800,
  height: 600,
  depthRange: 10,
  camDist: 4,
};

const INKS: TurnRingInks = { frontBack: '#f00', leftRight: '#0f0', spin: '#00f', core: '#fff' };

interface Stroke {
  ink: string;
  width: number;
  alpha: number;
  dash: readonly number[];
  shadow: number;
  /** The polyline runs: each a list of points. */
  runs: [number, number][][];
}

/** A 2D context that keeps every stroke it is asked for, with the state it was drawn in. */
function recorder() {
  const strokes: Stroke[] = [];
  let runs: [number, number][][] = [];
  let dash: readonly number[] = [];
  const context = {
    lineCap: 'butt',
    lineJoin: 'miter',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    shadowBlur: 0,
    shadowColor: 'transparent',
    setLineDash(segments: number[]) {
      dash = [...segments];
    },
    getLineDash: () => [...dash],
    beginPath() {
      runs = [];
    },
    moveTo(x: number, y: number) {
      runs.push([[x, y]]);
    },
    lineTo(x: number, y: number) {
      runs.at(-1)!.push([x, y]);
    },
    stroke() {
      strokes.push({
        ink: context.strokeStyle,
        width: context.lineWidth,
        alpha: context.globalAlpha,
        dash,
        shadow: context.shadowBlur,
        runs,
      });
    },
  };
  return { context: context as unknown as CanvasRenderingContext2D, strokes };
}

/** Seen from 25° above the table and 40° round: every ring shows a near and a far half. */
const drawn = turnRingsDrawn(
  CAMERA,
  roomRotation({ yaw: 0.7, pitch: -Math.PI / 2 + 0.44, roll: 0 }),
  1.12,
  { frontBack: 10, leftRight: -20, spin: 35 }
);

const paint = (
  half: 'near' | 'far',
  focus: { ring: TurnRing; dragging: boolean } | null,
  cssPx = 2,
  rings: TurnRingsDrawn = drawn
) => {
  const { context, strokes } = recorder();
  drawTurnRingsHalf(context, rings, half, focus ? { ...focus, x: 0, y: 0 } : null, INKS, cssPx);
  return strokes;
};

/**
 * The segments a half's strokes cover, by their ends' sample indices along the ring. A run follows the
 * samples in order from where it starts, which is checked point by point (the last sample is the first
 * again, so a point alone cannot say which of the two it is).
 */
function segmentsOf(
  strokes: readonly Stroke[],
  ring: TurnRing,
  rings: TurnRingsDrawn = drawn
): Set<string> {
  const samples = rings.rings[ring].samples;
  const covered = new Set<string>();
  for (const stroke of strokes.filter((entry) => entry.ink === INKS[ring])) {
    for (const run of stroke.runs) {
      const start = samples.findIndex(
        (sample) => sample.x === run[0]![0] && sample.y === run[0]![1]
      );
      run.forEach(([x, y], j) =>
        expect([x, y]).toEqual([samples[start + j]!.x, samples[start + j]!.y])
      );
      for (let j = 1; j < run.length; j += 1) covered.add(`${start + j - 1}-${start + j}`);
    }
  }
  return covered;
}

describe('drawTurnRingsHalf', () => {
  it('never dashes a ring: near, far, lit or in hand', () => {
    for (const half of ['near', 'far'] as const) {
      for (const focus of [
        null,
        { ring: 'spin' as const, dragging: false },
        { ring: 'frontBack' as const, dragging: true },
      ]) {
        const strokes = paint(half, focus);
        expect(strokes.length).toBeGreaterThan(0);
        for (const stroke of strokes) expect(stroke.dash).toEqual([]);
      }
    }
  });

  it('draws the near halves 2.5 px, the lit one 4 px with a core, the one in hand 5 px with a glow; the far halves faint', () => {
    const widths = (strokes: readonly Stroke[], ink: string) =>
      strokes
        .filter((stroke) => stroke.ink === ink)
        .map((stroke) => [stroke.width / 2, stroke.alpha]);
    expect(widths(paint('near', null), INKS.spin)).toEqual([[2.5, 1]]);
    expect(widths(paint('far', null), INKS.spin)).toEqual([[2, 0.38]]);
    const lit = paint('near', { ring: 'spin', dragging: false });
    expect(widths(lit, INKS.spin)).toEqual([[4, 1]]);
    expect(widths(lit, INKS.core)).toEqual([[1, 0.55]]);
    // Lit, drawn last: over the other rings.
    expect(lit.at(-1)!.ink).toBe(INKS.core);
    expect(widths(paint('far', { ring: 'spin', dragging: false }), INKS.spin)).toEqual([[3, 0.6]]);
    const held = paint('near', { ring: 'leftRight', dragging: true });
    const glow = held.find((stroke) => stroke.ink === INKS.leftRight)!;
    expect([glow.width / 2, glow.shadow / 2]).toEqual([5, 10]);
    expect(widths(held, INKS.core)).toEqual([[1.5, 1]]);
  });

  it('draws every segment of a ring once, on the near canvas or the far one, so the halves meet without a gap', () => {
    for (const ring of TURN_RINGS) {
      const near = segmentsOf(paint('near', null), ring);
      const far = segmentsOf(paint('far', null), ring);
      expect(near.size).toBeGreaterThan(0);
      expect(far.size).toBeGreaterThan(0);
      const samples = drawn.rings[ring].samples;
      for (let i = 1; i < samples.length; i += 1) {
        const segment = `${i - 1}-${i}`;
        // By the half its first end is on, and by that half alone.
        expect(near.has(segment), `${ring} ${segment}`).toBe(samples[i - 1]!.front);
        expect(far.has(segment), `${ring} ${segment}`).toBe(!samples[i - 1]!.front);
      }
    }
  });

  it('draws a lone sample’s segment once: on the half the sample is on, not on both', () => {
    // Near, near, far alone, near, near.
    const samples = [true, true, false, true, true].map((front, i) => ({ x: 10 * i, y: 0, front }));
    const lone: TurnRingsDrawn = {
      ...drawn,
      rings: { ...drawn.rings, spin: { frame: drawn.rings.spin.frame, samples } },
    };
    expect([...segmentsOf(paint('near', null, 2, lone), 'spin', lone)].sort()).toEqual([
      '0-1',
      '1-2',
      '3-4',
    ]);
    expect([...segmentsOf(paint('far', null, 2, lone), 'spin', lone)]).toEqual(['2-3']);
  });
});
