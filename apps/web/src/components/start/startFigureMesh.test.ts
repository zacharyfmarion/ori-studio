/**
 * How the start figure is stood up and framed.
 *
 * `orient` is the fixed model-space rotation that stands the shipped figure up.
 * It is applied to the finished mesh's **positions**, which is fine on its own —
 * but a skin also carries `up` and `centroid`, and `folded3dDrawPasses` asks
 * both of them camera questions: which of a plane's two surfaces faces the eye,
 * and which plane is nearer. Rotating one and not the other answers those in a
 * frame the geometry no longer lives in.
 */

import { describe, expect, it } from 'vitest';
import { projectVertices, viewDepthAxis } from '@treemaker/origami-simulator';
import {
  layersOrder,
  orient,
  orientOrder,
  orientSkins,
  skinsSeenFrom,
  swayCentre,
  turntableCamera,
  turntableFrame,
  type TurntableFrame,
} from './startFigureMesh';
import type { StartFigureLayers } from './startFigureAsset';
import type { Folded3dSkin } from '../../paper3d/folded3dMesh';

/** The angles the shipped penguin is generated with. */
const SHIPPED: [number, number, number] = [3.1236, 1.2208, 1.5508];

function skin(up: [number, number, number], centroid: [number, number, number]): Folded3dSkin {
  return {
    plane: 0,
    up,
    centroid,
    side: 1,
    faceIndexStart: 0,
    faceIndexCount: 3,
    edgeStart: 0,
    edgeCount: 1,
    hingeGroups: [],
  };
}

describe('orienting the start figure', () => {
  it('rotates a skin’s vectors by the same map as the geometry', () => {
    // The invariant a wrong answer breaks: a direction stated in the model's
    // frame must land where the *same* direction taken as a point lands.
    const directions: Array<[number, number, number]> = [
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, 1],
      [0.4364357804719848, 0.8728715609439696, 0.2182178902359924],
    ];
    const asPositions = orient(new Float32Array(directions.flat()), SHIPPED);
    const asSkins = orientSkins(
      directions.map((direction) => skin(direction, direction)),
      SHIPPED
    );
    asSkins.forEach((rotated, index) => {
      for (const axis of [0, 1, 2]) {
        expect(rotated.up[axis]).toBeCloseTo(asPositions[index * 3 + axis]!, 6);
        expect(rotated.centroid[axis]).toBeCloseTo(asPositions[index * 3 + axis]!, 6);
      }
    });
  });

  it('keeps `up` a unit vector, so `up · viewAxis` stays a cosine', () => {
    const rotated = orientSkins([skin([0, 1, 0], [0, 0, 0])], SHIPPED);
    const [x, y, z] = rotated[0]!.up;
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 12);
  });

  it('leaves everything else on the skin alone', () => {
    const original = skin([0, 1, 0], [1, 2, 3]);
    const [rotated] = orientSkins([original], SHIPPED);
    expect(rotated).toMatchObject({
      plane: original.plane,
      side: original.side,
      faceIndexStart: original.faceIndexStart,
      faceIndexCount: original.faceIndexCount,
      edgeStart: original.edgeStart,
      edgeCount: original.edgeCount,
    });
  });

  it('is a pass-through when the asset names no rotation', () => {
    const skins = [skin([0, 1, 0], [1, 2, 3])];
    expect(orientSkins(skins, undefined)).toBe(skins);
    expect(orientSkins(skins, [0, 0, 0])).toBe(skins);
    const positions = new Float32Array([1, 2, 3]);
    expect(orient(positions, undefined)).toBe(positions);
    expect(orient(positions, [0, 0, 0])).toBe(positions);
  });
});

describe('the order a spread figure’s layers lie in', () => {
  /** Two layers, the first of two triangles, and the second underneath it. */
  const layers: StartFigureLayers = {
    positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
    faceIndices: [0, 1, 2, 0, 2, 3, 0, 1, 2],
    edgeIndices: [0, 1, 1, 2, 2, 0],
    edgeAssignments: [1, 2, 1],
    sheet: 1,
    plane: { normal: [0, 0.6, 0.8], origin: [1, 2, 3] },
    ranges: [
      { faceIndexStart: 0, faceIndexCount: 6, edgeStart: 0, edgeCount: 1 },
      { faceIndexStart: 6, faceIndexCount: 3, edgeStart: 1, edgeCount: 2 },
    ],
    orders: [[1, 0]],
  };

  it('names the layer of every triangle and crease', () => {
    const { planes, triangleFaces, edgeFaces } = layersOrder(layers);
    expect(triangleFaces).toEqual([0, 0, 1]);
    expect(edgeFaces).toEqual([0, 1, 1]);
    expect(planes).toMatchObject([{ faces: [0, 1], groups: [0, 1], orders: [[1, 0]] }]);
  });

  it('turns with the paper', () => {
    // Which layer is in front is a question about the plane they lie in. Left where the
    // file has it, a figure is drawn from behind.
    const { normal, origin } = layers.plane;
    const [plane] = orientOrder(layersOrder(layers), SHIPPED).planes;
    const paper = orient(Float32Array.from([...normal, ...origin]), SHIPPED);
    [...plane!.normal, ...plane!.origin].forEach((value, i) =>
      expect(value).toBeCloseTo(paper[i]!, 6)
    );
    expect(plane!.normal).not.toEqual(normal);
  });

  it('stays as it is where the file names no rotation', () => {
    const order = layersOrder(layers);
    expect(orientOrder(order, undefined)).toBe(order);
    expect(orientOrder(order, [0, 0, 0])).toBe(order);
  });
});

/** An open card: a cover to the front, and the other hinged on its right edge and swung away. */
const CARD = new Float32Array(
  [
    [-1, -1.4, 0.1],
    [-1, 1.4, 0.1],
    [0.4, -1.4, 0.1],
    [0.4, 1.4, 0.1],
    [2.1, -1.4, -0.9],
    [2.1, 1.4, -0.9],
  ].flat()
);

/** The drawing buffer, and how much of it the app's cameras fit a model to. */
const FRAME = 1_000;
const FITTED = FRAME * 0.84;

/** Where every vertex lands on screen, in pixels from the middle of the frame. */
function onScreen(positions: Float32Array, frame: TurntableFrame, yaw: number) {
  const { screen } = projectVertices(positions, turntableCamera(frame, { yaw }, FRAME, FRAME));
  const from = Array.from(screen, (at) => at - FRAME / 2);
  return {
    across: from.filter((_, index) => index % 2 === 0),
    down: from.filter((_, index) => index % 2 === 1),
  };
}

const middle = (values: readonly number[]) => (Math.min(...values) + Math.max(...values)) / 2;

describe('framing a figure that turns', () => {
  const SHAPES: ReadonlyArray<readonly [string, Float32Array]> = [
    ['an open card', CARD],
    ['something wide and flat', new Float32Array([-3, 0, 0, 2, 0.2, 1, 0, -0.1, -1.5])],
    ['something tall and thin', new Float32Array([0, -4, 0, 0.3, 4, 0.2, -0.2, 0, 0])],
    ['something tall away from its axis', new Float32Array([1.5, -2, 0, 1.5, 2, 0, 0, 0, 0])],
  ];

  it.each(SHAPES)('fits %s at every angle, with nothing to spare', (_what, positions) => {
    for (const perspective of [false, true]) {
      for (const centre of [
        [0, 0, 0],
        [0.6, 0, -0.4],
      ] as Array<[number, number, number]>) {
        const frame = turntableFrame(positions, { centre, perspective });
        let reach = 0;
        for (let step = 0; step < 720; step += 1) {
          const { across, down } = onScreen(positions, frame, (step / 720) * Math.PI * 2);
          reach = Math.max(reach, ...across.map(Math.abs), ...down.map(Math.abs));
        }
        expect(reach).toBeLessThan(FITTED / 2 + 0.01);
        expect(reach).toBeGreaterThan(FITTED / 2 - 0.1);
      }
    }
  });
});

describe('which side of the paper shows', () => {
  /** A sheet to one side of the axis, wound anticlockwise about its `up`. */
  const SHEET = new Float32Array([0.8, -1, -0.6, 0.8, 1, 0, 0.8, -1, 0.6]);
  const UP: [number, number, number] = [1, 0, 0];

  it.each([false, true])(
    'is the one the eye is on, at every angle (perspective: %s)',
    (perspective) => {
      const frame = turntableFrame(SHEET, { centre: [0, 0, 0], perspective });
      /** Which way round the sheet lands on screen, which is what its colour goes by. */
      const winding = (yaw: number) => {
        const { across: x, down: y } = onScreen(SHEET, frame, yaw);
        return (x[1]! - x[0]!) * (y[2]! - y[0]!) - (x[2]! - x[0]!) * (y[1]! - y[0]!);
      };
      const facesEye = (yaw: number) => {
        const camera = turntableCamera(frame, { yaw }, FRAME, FRAME);
        const [seen] = skinsSeenFrom([skin(UP, [0.8, -1 / 3, 0])], camera);
        const axis = viewDepthAxis(camera.rotation);
        return seen!.up.reduce((sum, up, at) => sum + up * axis[at]!, 0);
      };
      // At a quarter turn the sheet's `up` points straight at the eye.
      const front = Math.sign(winding(Math.PI / 2));
      expect(Math.sign(facesEye(Math.PI / 2))).toBe(1);

      const seen = { front: 0, back: 0 };
      for (let step = 0; step < 720; step += 1) {
        const yaw = (step / 720) * Math.PI * 2;
        const area = winding(yaw);
        // Edge-on to within a pixel or so, it has no side to show.
        if (Math.abs(area) < FRAME) continue;
        const side = Math.sign(area) * front;
        expect(Math.sign(facesEye(yaw)), `at ${step / 2} degrees`).toBe(side);
        seen[side > 0 ? 'front' : 'back'] += 1;
      }
      // Close up, less than half of a turn is spent in front of a sheet that far out.
      if (perspective) expect(seen.front).toBeLessThan(seen.back - 20);
      else expect(seen.front).toBe(seen.back);
    }
  );
});

describe('the axis of a figure that sways', () => {
  const [YAW, SWAY] = [0.86, 0.21];

  it('keeps it centred on screen at both ends of the sway', () => {
    const centre = swayCentre(CARD, YAW, SWAY);
    const frame = turntableFrame(CARD, { centre, perspective: false });
    for (const yaw of [YAW - SWAY, YAW + SWAY]) {
      const { across, down } = onScreen(CARD, frame, yaw);
      expect(middle(across)).toBeCloseTo(0, 1);
      expect(middle(down)).toBeCloseTo(0, 1);
    }
  });

  it('keeps it near enough centred in between', () => {
    const centre = swayCentre(CARD, YAW, SWAY);
    const frame = turntableFrame(CARD, { centre, perspective: false });
    for (const yaw of [YAW - SWAY / 2, YAW, YAW + SWAY / 2]) {
      expect(Math.abs(middle(onScreen(CARD, frame, yaw).across))).toBeLessThan(FRAME * 0.01);
    }
  });

  it('draws a lopsided figure larger than turning it about its own centre would', () => {
    const swayed = turntableFrame(CARD, {
      centre: swayCentre(CARD, YAW, SWAY),
      perspective: true,
    });
    const turned = turntableFrame(CARD, { centre: [0, 0, 0], perspective: true });
    expect(swayed.radius).toBeLessThan(turned.radius);
  });
});
