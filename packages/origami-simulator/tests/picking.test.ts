import { describe, expect, it } from 'vitest';
import type { FoldedOrder } from '../src/foldedOrder.js';
import {
  facesVisibleIn,
  facesWithCentreIn,
  frontmostFaceAt,
  frontmostHitAt,
  scaleRect,
  type PickOptions,
  type PickTopology,
  type ScreenPoint,
  type ScreenRect,
} from '../src/picking.js';
import { cameraUniforms, projectVertices, type CameraUniforms } from '../src/webgl/camera.js';

/**
 * Two layers and a stray face, in world space. At yaw = pitch = 0 the view is
 * the y/z swap, so world +y is toward the eye, world x is screen right and
 * world z is screen up.
 *
 * - FRONT (10): a square over the middle, nearer the eye.
 * - BACK (20): a wider square behind it, showing only as a strip on the right.
 * - STRAY (30): a small square off to the left, alone.
 */
const FRONT = 10;
const BACK = 20;
const STRAY = 30;

function square(x0: number, x1: number, z0: number, z1: number, y: number): number[] {
  return [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1];
}

const positions = new Float32Array([
  ...square(-0.5, 0.5, -0.5, 0.5, 0.2),
  ...square(-0.5, 0.9, -0.5, 0.5, -0.2),
  ...square(-0.95, -0.7, -0.1, 0.1, 0),
]);

function quad(first: number): number[] {
  return [first, first + 1, first + 2, first, first + 2, first + 3];
}

const topology: PickTopology = {
  indices: new Uint32Array([...quad(0), ...quad(4), ...quad(8)]),
  faceGroups: new Int32Array([FRONT, FRONT, BACK, BACK, STRAY, STRAY]),
};

const SIZE = 400;
const camera: CameraUniforms = cameraUniforms(
  { yaw: 0, pitch: 0, zoom: 1 },
  [0, 0, 0],
  1,
  SIZE,
  SIZE
);

/** Where a world point lands on screen. */
function onScreen(x: number, y: number, z: number, perspective = true): { x: number; y: number } {
  const projected = projectVertices(new Float32Array([x, y, z]), camera, { perspective });
  return { x: projected.screen[0]!, y: projected.screen[1]! };
}

function around(point: { x: number; y: number }, half: number): ScreenRect {
  return {
    left: point.x - half,
    right: point.x + half,
    top: point.y - half,
    bottom: point.y + half,
  };
}

const sorted = (faces: number[]) => [...faces].sort((a, b) => a - b);

describe('facesWithCentreIn', () => {
  it('picks every face centred in the box, hidden ones included', () => {
    // The back face's centre is behind the front face.
    const box = around(onScreen(0.1, 0, 0), 60);
    expect(
      sorted(facesWithCentreIn(positions, topology, camera, box, { perspective: true }))
    ).toEqual([FRONT, BACK]);
  });

  it('leaves out a face that only passes under the box', () => {
    // Over the back face's exposed strip, but nowhere near its centre.
    const box = around(onScreen(0.8, -0.2, 0.4), 10);
    expect(facesWithCentreIn(positions, topology, camera, box, { perspective: true })).toEqual([]);
  });
});

describe('facesVisibleIn', () => {
  it('picks the front face and not the one hidden behind it', () => {
    const box = around(onScreen(0, 0.2, 0), 40);
    expect(
      facesVisibleIn(positions, topology, camera, box, { perspective: true, sampleStep: 1 })
    ).toEqual([FRONT]);
  });

  it('picks a back face where it shows past the front one', () => {
    const box = around(onScreen(0.75, -0.2, 0), 8);
    expect(
      facesVisibleIn(positions, topology, camera, box, { perspective: true, sampleStep: 1 })
    ).toEqual([BACK]);
  });

  it('picks nothing where nothing is drawn', () => {
    const box = { left: 0, top: 0, right: 10, bottom: 10 };
    expect(
      facesVisibleIn(positions, topology, camera, box, { perspective: true, sampleStep: 1 })
    ).toEqual([]);
  });
});

describe('a pick through tilted paper', () => {
  // A panel rising to the right across the frame, and a patch on the layer just behind its middle.
  const behind = 0.05;
  const tilted = (x: number, half: number, drop: number) => [
    ...[-half, 0.6 * -half - drop, -half, x, 0.6 * x - drop, -half],
    ...[x, 0.6 * x - drop, half, -half, 0.6 * -half - drop, half],
  ];
  const stack = new Float32Array([...tilted(0.8, 0.8, 0), ...tilted(0.2, 0.2, behind)]);
  const layers: PickTopology = {
    indices: new Uint32Array([...quad(0), ...quad(4)]),
    faceGroups: new Int32Array([FRONT, FRONT, BACK, BACK]),
  };

  it.each([true, false])('answers with the panel in front, perspective %s', (perspective) => {
    for (const x of [-0.15, 0, 0.15]) {
      const point = onScreen(x, 0.6 * x - behind, 0, perspective);
      expect(frontmostFaceAt(stack, layers, camera, point, { perspective })).toBe(FRONT);
    }
  });
});

describe('frontmostFaceAt', () => {
  it('answers with the nearer of two stacked faces', () => {
    expect(
      frontmostFaceAt(positions, topology, camera, onScreen(0, 0.2, 0), { perspective: true })
    ).toBe(FRONT);
  });

  it('answers with a back face where it is the only one there', () => {
    expect(
      frontmostFaceAt(positions, topology, camera, onScreen(0.8, -0.2, 0), { perspective: true })
    ).toBe(BACK);
    expect(
      frontmostFaceAt(positions, topology, camera, onScreen(-0.8, 0, 0), { perspective: true })
    ).toBe(STRAY);
  });

  it('answers null off the model', () => {
    expect(
      frontmostFaceAt(positions, topology, camera, { x: 2, y: 2 }, { perspective: true })
    ).toBeNull();
  });

  it('projects the way the screen was drawn, perspective or not', () => {
    // The front face is nearer the eye, so the perspective divide widens it:
    // its edge lands past 0.53 of the scale, where the orthographic picture
    // has already moved on to the back face.
    const point = { x: SIZE / 2 + 0.52 * camera.scale, y: SIZE / 2 };
    expect(frontmostFaceAt(positions, topology, camera, point, { perspective: true })).toBe(FRONT);
    expect(frontmostFaceAt(positions, topology, camera, point, { perspective: false })).toBe(BACK);
  });
});

describe('frontmostHitAt', () => {
  /** The world point a hit's weights name. */
  function pointOf(hit: NonNullable<ReturnType<typeof frontmostHitAt>>): [number, number, number] {
    const out: [number, number, number] = [0, 0, 0];
    hit.nodes.forEach((node, slot) => {
      for (let axis = 0; axis < 3; axis += 1)
        out[axis] += positions[node * 3 + axis]! * hit.weights[slot]!;
    });
    return out;
  }

  for (const perspective of [true, false]) {
    it(`grips the spot under the press on the nearer face (${perspective ? 'perspective' : 'orthographic'})`, () => {
      const press = onScreen(0.1, 0.2, -0.3, perspective);
      const hit = frontmostHitAt(positions, topology, camera, press, { perspective });
      expect(hit?.face).toBe(FRONT);
      const gripped = pointOf(hit!);
      // On the front face's plane, exactly where the press was aimed.
      expect(gripped[1]).toBeCloseTo(0.2, 6);
      const back = onScreen(...gripped, perspective);
      expect(back.x).toBeCloseTo(press.x, 3);
      expect(back.y).toBeCloseTo(press.y, 3);
      expect(hit!.weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 12);
    });
  }

  it('names the triangle and its three nodes', () => {
    const hit = frontmostHitAt(positions, topology, camera, onScreen(-0.8, 0, 0), {
      perspective: true,
    });
    expect(hit?.face).toBe(STRAY);
    const triangle = hit!.triangle;
    expect(hit!.nodes).toEqual([
      topology.indices[triangle * 3],
      topology.indices[triangle * 3 + 1],
      topology.indices[triangle * 3 + 2],
    ]);
  });

  it('answers null off the model', () => {
    expect(
      frontmostHitAt(positions, topology, camera, { x: 2, y: 2 }, { perspective: true })
    ).toBeNull();
  });
});

describe('a pick from a picture drawn in the order of its fold', () => {
  // Sheets at heights of their own. The fold stacks the first three; it lays the fourth
  // on nothing, and the last is no face of it.
  const faces = [10, 20, 30, 40, 50];
  const sheets = new Float32Array([
    ...square(-0.83, 0.35, -0.71, 0.42, -0.08),
    ...square(-0.47, 0.72, -0.53, 0.66, 0.02),
    ...square(-0.21, 0.57, -0.88, 0.23, 0.1),
    ...square(0.17, 0.91, -0.31, 0.87, -0.04),
    ...square(-0.92, 0.04, -0.08, 0.77, 0.05),
  ]);
  const byDepth: PickTopology = {
    indices: new Uint32Array(faces.flatMap((_, sheet) => quad(4 * sheet))),
    faceGroups: new Int32Array(faces.flatMap((face) => [face, face])),
  };

  const STEP = 10;
  const points = Array.from({ length: (SIZE / STEP) ** 2 }, (_, i) => ({
    x: ((i % (SIZE / STEP)) + 0.5) * STEP,
    y: (Math.floor(i / (SIZE / STEP)) + 0.5) * STEP,
  }));
  const boxes = points
    .filter(({ x, y }) => x % 50 === 25 && y % 50 === 25)
    .map((middle) => around(middle, 25));
  const holds = ({ left, right, top, bottom }: ScreenRect, { x, y }: ScreenPoint) =>
    x > left && x < right && y > top && y < bottom;

  /**
   * The face on top at each point: of the sheets there, leave out each that another one
   * there covers, and it is the nearest of the rest, or of all where that leaves none.
   */
  function onTop(
    eye: CameraUniforms,
    options: PickOptions,
    covers: (over: number, under: number) => boolean
  ): (number | null)[] {
    const { screen, view } = projectVertices(sheets, eye, options);
    const seen = faces.map((face, sheet) => {
      const [x0, y0, , , x1, y1] = [...screen.subarray(8 * sheet, 8 * sheet + 6)];
      const [left, right] = [Math.min(x0!, x1!), Math.max(x0!, x1!)];
      const [top, bottom] = [Math.min(y0!, y1!), Math.max(y0!, y1!)];
      return { face, sheet, near: view[12 * sheet + 2]!, on: { left, right, top, bottom } };
    });
    return points.map((point) => {
      const here = seen.filter(({ on }) => holds(on, point));
      const open = here.filter(({ sheet }) => !here.some((other) => covers(other.sheet, sheet)));
      const [top] = (open.length > 0 ? open : here).sort((a, b) => b.near - a.near);
      return top?.face ?? null;
    });
  }

  const stack = [
    [0, 1],
    [0, 2],
    [1, 2],
  ];
  const ring = [
    [0, 1],
    [1, 2],
    [2, 0],
  ];
  describe.each<[what: string, pairs: number[][], frontUp: number[]]>([
    ['a stack', stack, [1, 1, 1, 1]],
    ['a ring, each over the next', ring, [1, 1, 1, 1]],
    ['a stack whose middle has yet to turn over', stack, [1, 0, 1, 1]],
  ])('%s', (_what, pairs, frontUp) => {
    it.each<[from: string, pitch: number, perspective: boolean]>([
      ['above', 0, true],
      ['below', Math.PI, false],
    ])('answers with the face that shows, seen from %s', (_from, pitch, perspective) => {
      const eye = cameraUniforms({ yaw: 0, pitch, zoom: 1 }, [0, 0, 0], 1, SIZE, SIZE);
      const options = { perspective };
      const above = (sheet: number) => (pitch === 0) === (frontUp[sheet] === 1);
      const rule = onTop(eye, options, (over, under) => {
        if (above(over) !== above(under)) return false;
        const pair = above(over) ? [over, under] : [under, over];
        return pairs.some((stacked) => String(stacked) === String(pair));
      });

      const inOrder: PickTopology = {
        ...byDepth,
        foldedOrder: {
          faces: Int32Array.from([0, 0, 1, 1, 2, 2, 3, 3, -1, -1]),
          frontUp: Uint8Array.from(frontUp),
          pairs: Uint32Array.from(pairs.flat()),
          largest: Uint32Array.from([0, 2, 4, 6]),
        },
      };
      const picked = (topology: PickTopology) =>
        points.map((point) => frontmostFaceAt(sheets, topology, eye, point, options));
      const pressed = points.map((point) => frontmostHitAt(sheets, inOrder, eye, point, options));
      expect(picked(inOrder)).toEqual(rule);
      expect(pressed.map((hit) => hit?.face ?? null)).toEqual(rule);
      for (const box of boxes) {
        const found = facesVisibleIn(sheets, inOrder, eye, box, { ...options, sampleStep: STEP });
        const there = new Set(rule.filter((_, i) => holds(box, points[i]!)));
        expect(sorted(found)).toEqual(sorted([...there].filter((face) => face !== null)));
      }

      const nearest = onTop(eye, options, () => false);
      expect(picked(byDepth)).toEqual(nearest);
      expect(rule).not.toEqual(nearest);
    });
  });

  it('answers with the nearest while the fold is still open', () => {
    const open = sheets.map((at, i) => (i % 3 === 1 ? 10 * at : at));
    const eye = cameraUniforms({ yaw: 0, pitch: 0, zoom: 1 }, [0, 0, 0], 1, SIZE, SIZE);
    const foldedOrder: FoldedOrder = {
      faces: Int32Array.from([0, 0, 1, 1, 2, 2, 3, 3, -1, -1]),
      frontUp: Uint8Array.from([1, 1, 1, 1]),
      pairs: Uint32Array.from(stack.flat()),
      largest: Uint32Array.from([0, 2, 4, 6]),
    };
    const [inOrder, nearest] = [{ ...byDepth, foldedOrder }, byDepth].map((topology) =>
      points.map((point) => frontmostFaceAt(open, topology, eye, point, { perspective: true }))
    );
    expect(inOrder).toEqual(nearest);
  });
});

describe('scaleRect', () => {
  it('maps a drag in CSS pixels to drawing-buffer pixels', () => {
    const rect = scaleRect(
      { left: 10, top: 20, right: 110, bottom: 70 },
      { width: 400, height: 300 },
      { width: 800, height: 600 }
    );
    expect(rect).toEqual({ left: 20, top: 40, right: 220, bottom: 140 });
  });

  it('normalises a drag made up and to the left', () => {
    const rect = scaleRect(
      { left: 110, top: 70, right: 10, bottom: 20 },
      { width: 1, height: 1 },
      { width: 1, height: 1 }
    );
    expect(rect).toEqual({ left: 10, top: 20, right: 110, bottom: 70 });
  });

  it('scales each axis on its own, for a buffer floored to a minimum size', () => {
    const rect = scaleRect(
      { left: 0, top: 0, right: 100, bottom: 100 },
      { width: 200, height: 100 },
      { width: 400, height: 360 }
    );
    expect(rect).toEqual({ left: 0, top: 0, right: 200, bottom: 360 });
  });
});
