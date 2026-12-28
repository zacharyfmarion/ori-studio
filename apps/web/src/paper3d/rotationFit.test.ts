import {
  multiplyMat3,
  transposeMat3,
  viewRotationFor,
  type Mat3,
} from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import { applyMat3, IDENTITY, normalize, rotationAbout, type Vec3 } from './roomCamera';
import {
  det3,
  faceFrame,
  nearestRotation,
  rotationApart,
  rotationOnto,
  rotationsWithin,
} from './rotationFit';
import { apart, expectMat3Close, random } from './turn/turnGimbal.testSupport';

function randomAxis(next: () => number): Vec3 {
  return normalize([next() * 2 - 1, next() * 2 - 1, next() * 2 - 1]) ?? [0, 0, 1];
}

function randomRotation(next: () => number): Mat3 {
  return rotationAbout(randomAxis(next), (next() * 2 - 1) * Math.PI);
}

function scaled(m: Mat3, by: number): Mat3 {
  return m.map((value) => value * by) as unknown as Mat3;
}

function sum(a: Mat3, b: Mat3): Mat3 {
  return a.map((value, k) => value + b[k]) as unknown as Mat3;
}

/** `m` is a proper rotation: orthonormal, and it keeps space's handedness. */
function expectRotation(m: Mat3, digits = 12) {
  expectMat3Close(multiplyMat3(m, transposeMat3(m)), IDENTITY, digits);
  expect(det3(m)).toBeCloseTo(1, digits);
}

const DEGREE = Math.PI / 180;

/** A camera's whole view rotation (`viewRotationFor`), its zoom 1. */
const cameraAt = (yaw: number, pitch: number, orient?: Mat3): Mat3 =>
  viewRotationFor({ yaw, pitch, zoom: 1, ...(orient ? { orient } : {}) });

describe('det3', () => {
  it('is the determinant', () => {
    expect(det3(IDENTITY)).toBe(1);
    expect(det3([2, 0, 0, 0, 3, 0, 0, 0, 4])).toBe(24);
    expect(det3([0, 1, 0, 1, 0, 0, 0, 0, 1])).toBe(-1);
    expect(det3([1, 2, 3, 4, 5, 6, 7, 8, 10])).toBeCloseTo(-3, 12);
    expect(det3([1, 2, 3, 4, 5, 6, 7, 8, 9])).toBeCloseTo(0, 12);
  });

  it('is +1 for a rotation and −1 for a camera, which mirrors as it turns', () => {
    const next = random(7);
    for (let i = 0; i < 10; i += 1) {
      expect(det3(randomRotation(next))).toBeCloseTo(1, 12);
      expect(det3(cameraAt(next() * 7 - 3.5, next() * 3 - 1.5))).toBeCloseTo(-1, 12);
    }
  });
});

describe('rotationOnto', () => {
  /** `Σ a bᵀ` of the cloud `a` and of `move` of it, row by row. */
  const products = (cloud: readonly Vec3[], move: (point: Vec3) => Vec3): Mat3 => {
    const total = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const a of cloud) {
      const b = move(a);
      for (let k = 0; k < 9; k += 1) total[k]! += a[Math.floor(k / 3)]! * b[k % 3]!;
    }
    return total as unknown as Mat3;
  };
  /** A cloud about its own centre: `flat` in the plane a sheet lies in, or through space. */
  const cloudOf = (next: () => number, flat: boolean): Vec3[] =>
    Array.from({ length: 20 }, (): Vec3 => [next() - 0.5, flat ? 0 : next() - 0.5, next() - 0.5]);

  it('finds the rotation one cloud was turned by, of a flat sheet as of a solid one', () => {
    const next = random(11);
    for (const flat of [false, true]) {
      for (let i = 0; i < 20; i += 1) {
        const turned = randomRotation(next);
        const found = rotationOnto(products(cloudOf(next, flat), (a) => applyMat3(turned, a)));
        expectRotation(found);
        expectMat3Close(found, turned, 9);
      }
    }
  });

  it('finds a half turn, and none for a cloud where it was', () => {
    const next = random(12);
    const cloud = cloudOf(next, false);
    for (const axis of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ] as const) {
      const half = rotationAbout(axis, Math.PI);
      expectMat3Close(rotationOnto(products(cloud, (a) => applyMat3(half, a))), half, 9);
    }
    expectMat3Close(rotationOnto(products(cloud, (a) => a)), IDENTITY, 12);
  });

  it('is the best rotation there is for clouds that no rotation lays together, never a mirror', () => {
    const next = random(13);
    for (let i = 0; i < 10; i += 1) {
      const turned = randomRotation(next);
      const cloud = cloudOf(next, i % 2 === 0);
      // Moved each its own way, or mirrored too, which a mirror would lay closer.
      const m = products(cloud, (a) => {
        const [x, y, z] = applyMat3(turned, a);
        const off = () => (next() - 0.5) * 0.6;
        return [i % 3 === 0 ? -x : x, y + off(), z + off()];
      });
      const found = rotationOnto(m);
      expectRotation(found);
      // `Σ |R·a − b|²` is least where the trace of `R · Σ a bᵀ` is most.
      const lays = (r: Mat3) => {
        const both = multiplyMat3(r, m);
        return both[0] + both[4] + both[8];
      };
      for (let k = 0; k < 60; k += 1) {
        const other = rotationAbout(randomAxis(next), (next() - 0.5) * (k < 30 ? 0.1 : 6));
        expect(lays(multiplyMat3(other, found))).toBeLessThanOrEqual(lays(found) + 1e-12);
      }
    }
  });

  it('is still a rotation for a cloud that says nothing', () => {
    expectRotation(rotationOnto([0, 0, 0, 0, 0, 0, 0, 0, 0]));
    // Along one line: any turn about it does as well.
    const line: Vec3[] = [
      [0, 0, -1],
      [0, 0, 1],
    ];
    const found = rotationOnto(products(line, ([, , z]) => [z, 0, 0]));
    expectRotation(found);
    expect(applyMat3(found, [0, 0, 1])[0]).toBeCloseTo(1, 9);
  });
});

describe('nearestRotation', () => {
  it('gives a rotation back as it was', () => {
    const next = random(11);
    for (let i = 0; i < 20; i += 1) {
      const turn = randomRotation(next);
      expect(apart(nearestRotation(turn)!, turn)).toBeLessThan(1e-15);
    }
    expect(nearestRotation(IDENTITY)).toEqual(IDENTITY);
  });

  it('is the polar factor: R·S, with S symmetric and positive, gives R', () => {
    const next = random(12);
    for (let i = 0; i < 20; i += 1) {
      const turn = randomRotation(next);
      const a: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0].map(() => next() * 2 - 1) as unknown as Mat3;
      const stretch = sum(multiplyMat3(a, transposeMat3(a)), [0.1, 0, 0, 0, 0.1, 0, 0, 0, 0.1]);
      const fitted = nearestRotation(multiplyMat3(turn, stretch))!;
      expectRotation(fitted);
      expect(apart(fitted, turn)).toBeLessThan(1e-12);
    }
  });

  it('takes a rotation at any size, the sum of 48 × 48 of one included', () => {
    const next = random(13);
    const turn = randomRotation(next);
    expect(apart(nearestRotation(scaled(turn, 7))!, turn)).toBeLessThan(1e-15);
    expect(apart(nearestRotation(scaled(turn, 1e-6))!, turn)).toBeLessThan(1e-15);
    let total: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 48 * 48; i += 1) total = sum(total, turn);
    // As near as the sum itself is to 2304 of it, after 2304 roundings.
    expect(apart(nearestRotation(total)!, turn)).toBeLessThan(1e-13);
  });

  it('averages rotations that agree to within a few degrees', () => {
    const next = random(14);
    const turn = randomRotation(next);
    // A pair either side of it averages to it exactly.
    const axis = randomAxis(next);
    const pair = sum(
      multiplyMat3(turn, rotationAbout(axis, 3 * DEGREE)),
      multiplyMat3(turn, rotationAbout(axis, -3 * DEGREE))
    );
    expect(apart(nearestRotation(pair)!, turn)).toBeLessThan(1e-14);
    // Any spread of them lands among them.
    let total: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 50; i += 1) {
      const nudge = rotationAbout(randomAxis(next), next() * 2 * DEGREE);
      total = sum(total, multiplyMat3(turn, nudge));
    }
    const mean = nearestRotation(total)!;
    expectRotation(mean);
    expect(rotationApart(mean, turn)).toBeLessThan(2 * DEGREE);
  });

  it('refuses what is no proper rotation, or nothing at all', () => {
    expect(nearestRotation([-1, 0, 0, 0, 1, 0, 0, 0, 1])).toBeNull();
    const mirror: Mat3 = [1, 0, 0, 0, -1, 0, 0, 0, 1];
    expect(nearestRotation(multiplyMat3(rotationAbout([0, 0, 1], 0.4), mirror))).toBeNull();
    expect(nearestRotation(cameraAt(0.3, 0.2))).toBeNull();
    expect(nearestRotation([1, 0, 0, 0, 1, 0, 0, 0, 0])).toBeNull();
    expect(nearestRotation([1, 2, 3, 4, 5, 6, 7, 8, 9])).toBeNull();
    expect(nearestRotation([0, 0, 0, 0, 0, 0, 0, 0, 0])).toBeNull();
    expect(nearestRotation([Number.NaN, 0, 0, 0, 1, 0, 0, 0, 1])).toBeNull();
    expect(nearestRotation([Infinity, 0, 0, 0, 1, 0, 0, 0, 1])).toBeNull();
  });
});

describe('rotationApart', () => {
  it('is the angle that turns one onto the other, either way round', () => {
    const next = random(21);
    for (const angle of [0.3, 1, 2, 3, Math.PI - 1e-9, Math.PI, 1e-9]) {
      const from = randomRotation(next);
      const to = multiplyMat3(rotationAbout(randomAxis(next), angle), from);
      expect(Math.abs(rotationApart(to, from) - angle)).toBeLessThan(1e-12);
      expect(Math.abs(rotationApart(from, to) - angle)).toBeLessThan(1e-12);
    }
  });

  it('reads no turn as none and a small one to the last digit', () => {
    const next = random(22);
    const turn = randomRotation(next);
    expect(rotationApart(turn, turn)).toBeLessThan(1e-15);
    const tiny = multiplyMat3(rotationAbout([0, 0, 1], 1e-9), turn);
    expect(Math.abs(rotationApart(tiny, turn) - 1e-9)).toBeLessThan(1e-15);
  });

  it('says two rotations are within an angle as rotationApart does, with no matrix made', () => {
    const next = random(24);
    const within = rotationsWithin(DEGREE);
    let [inside, outside] = [0, 0];
    for (let i = 0; i < 400; i += 1) {
      const from = randomRotation(next);
      // Anywhere, near the bound, and a hundred each just inside and just outside it.
      const angle =
        i % 4 === 0
          ? next() * Math.PI
          : i % 4 === 1
            ? next() * 2 * DEGREE
            : DEGREE + (i % 4 === 2 ? -1e-10 : 1e-10);
      const to = multiplyMat3(rotationAbout(randomAxis(next), angle), from);
      const isWithin = rotationApart(to, from) <= DEGREE;
      expect(within(to, from), `${rotationApart(to, from) - DEGREE}`).toBe(isWithin);
      expect(within(from, to)).toBe(isWithin);
      if (i % 4 === 2) inside += isWithin ? 1 : 0;
      if (i % 4 === 3) outside += isWithin ? 0 : 1;
    }
    // The pairs 1e-10 either side of the bound do straddle it.
    expect([inside, outside]).toEqual([100, 100]);
    expect(within(IDENTITY, IDENTITY)).toBe(true);
    expect(rotationsWithin(Math.PI)(IDENTITY, rotationAbout([0, 0, 1], Math.PI))).toBe(true);
  });

  it('measures two cameras, each a mirror, by the turn between them', () => {
    const next = random(23);
    for (let i = 0; i < 10; i += 1) {
      const yaw = next() * 7 - 3.5;
      const turn = (next() * 2 - 1) * 3;
      const from = cameraAt(yaw, 0);
      const to = cameraAt(yaw + turn, 0);
      expect(Math.abs(rotationApart(to, from) - Math.abs(turn))).toBeLessThan(1e-12);
      // At one yaw and pitch, two cameras are as far apart as their orients.
      const [one, other] = [randomRotation(next), randomRotation(next)];
      const pitch = next() * 3 - 1.5;
      const apartAsCameras = rotationApart(cameraAt(yaw, pitch, one), cameraAt(yaw, pitch, other));
      expect(Math.abs(apartAsCameras - rotationApart(one, other))).toBeLessThan(1e-12);
    }
  });
});

/** A face's corners, `sheet`, placed in the model by `turn` and moved by `shift`. */
function placed(sheet: readonly (readonly [number, number])[], turn: Mat3, shift: Vec3): Vec3[] {
  return sheet.map(([x, y]) => {
    const [px, py, pz] = applyMat3(turn, [x, y, 0]);
    return [px + shift[0], py + shift[1], pz + shift[2]];
  });
}

const QUAD: readonly (readonly [number, number])[] = [
  [-40, -10],
  [60, -25],
  [75, 50],
  [-20, 80],
];

describe('faceFrame', () => {
  it('is the rotation that placed a rigid face, wherever it went', () => {
    const next = random(31);
    for (let i = 0; i < 20; i += 1) {
      const turn = randomRotation(next);
      const shift: Vec3 = [next() * 400 - 200, next() * 400 - 200, next() * 400 - 200];
      const frame = faceFrame(QUAD, placed(QUAD, turn, shift))!;
      expect(apart(frame, turn)).toBeLessThan(1e-12);
      expectRotation(frame);
    }
  });

  it('is a proper rotation whichever side is up: the back turns the normal away', () => {
    expect(apart(faceFrame(QUAD, placed(QUAD, IDENTITY, [5, 6, 7]))!, IDENTITY)).toBeLessThan(
      1e-15
    );
    // Turned over about the paper's y axis, and about its x axis.
    const aboutY: Mat3 = [-1, 0, 0, 0, 1, 0, 0, 0, -1];
    const aboutX: Mat3 = [1, 0, 0, 0, -1, 0, 0, 0, -1];
    const backY = faceFrame(QUAD, placed(QUAD, aboutY, [0, 0, 0]))!;
    const backX = faceFrame(QUAD, placed(QUAD, aboutX, [0, 0, 0]))!;
    expect(apart(backY, aboutY)).toBeLessThan(1e-15);
    expect(apart(backX, aboutX)).toBeLessThan(1e-15);
    expect(det3(backY)).toBeCloseTo(1, 15);
    expect(det3(backX)).toBeCloseTo(1, 15);
  });

  it('takes a triangle, and its corners in any order', () => {
    const next = random(32);
    const turn = randomRotation(next);
    const triangle = QUAD.slice(0, 3);
    expect(apart(faceFrame(triangle, placed(triangle, turn, [1, 2, 3]))!, turn)).toBeLessThan(
      1e-12
    );
    const reversed = [...QUAD].reverse();
    expect(apart(faceFrame(reversed, placed(reversed, turn, [1, 2, 3]))!, turn)).toBeLessThan(
      1e-12
    );
  });

  it('fits through a little noise and a little stretch, and stays orthonormal', () => {
    const next = random(33);
    const turn = randomRotation(next);
    const noisy = placed(QUAD, turn, [0, 0, 0]).map(
      (point) => point.map((value) => value + (next() * 2 - 1) * 1e-6) as unknown as Vec3
    );
    const frame = faceFrame(QUAD, noisy)!;
    expectRotation(frame);
    expect(rotationApart(frame, turn)).toBeLessThan(1e-7);
    const stretched = placed(
      QUAD.map(([x, y]) => [x * 1.05, y * 1.02] as const),
      turn,
      [0, 0, 0]
    );
    const fitted = faceFrame(QUAD, stretched)!;
    expectRotation(fitted);
    expect(rotationApart(fitted, turn)).toBeLessThan(1e-12);
  });

  it('says nothing of a face too small, too thin, or plainly not rigid', () => {
    const turn = rotationAbout([1, 2, 3], 0.7);
    expect(faceFrame(QUAD.slice(0, 2), placed(QUAD.slice(0, 2), turn, [0, 0, 0]))).toBeNull();
    expect(faceFrame(QUAD, placed(QUAD.slice(0, 3), turn, [0, 0, 0]))).toBeNull();
    const line = [
      [0, 0],
      [10, 10],
      [30, 30],
    ] as const;
    expect(faceFrame(line, placed(line, turn, [0, 0, 0]))).toBeNull();
    const twice = placed(
      QUAD.map(([x, y]) => [x * 1.5, y] as const),
      turn,
      [0, 0, 0]
    );
    expect(faceFrame(QUAD, twice)).toBeNull();
    const squeezed = placed(
      QUAD.map(([x, y]) => [x * 0.8, y * 0.8] as const),
      turn,
      [0, 0, 0]
    );
    expect(faceFrame(QUAD, squeezed)).toBeNull();
    const sheared = placed(
      QUAD.map(([x, y]) => [x + 0.5 * y, y] as const),
      turn,
      [0, 0, 0]
    );
    expect(faceFrame(QUAD, sheared)).toBeNull();
    const flat = QUAD.map(([x]) => [x, 0, 0] as Vec3);
    expect(faceFrame(QUAD, flat)).toBeNull();
  });

  it.each(['box_90', 'hinge_90', 'pinwheel', 'pinwheel_cyclic', 'spikes_small', 'strip_coupled'])(
    'frames every face of the %s fixture, which the kernel folds rigidly',
    async (name) => {
      const model = (await import(`./__fixtures__/material/${name}.rendermodel.json`))
        .default as unknown as OristudioCpFolded3dRenderModel;
      const material = model.material!;
      for (const face of material.faces) {
        const sheet = face.map((vertex) => material.sheet[vertex] as unknown as [number, number]);
        const points = face.map((vertex) => material.positions[vertex] as unknown as Vec3);
        const frame = faceFrame(sheet, points);
        expect(frame).not.toBeNull();
        expectRotation(frame!);
        // The frame puts each corner back where the model has it.
        const centre = (values: readonly (readonly number[])[], k: number) =>
          values.reduce((total, value) => total + value[k], 0) / values.length;
        for (let i = 0; i < face.length; i += 1) {
          const offset: Vec3 = [sheet[i][0] - centre(sheet, 0), sheet[i][1] - centre(sheet, 1), 0];
          const at = applyMat3(frame!, offset);
          for (let k = 0; k < 3; k += 1) {
            expect(at[k] + centre(points, k)).toBeCloseTo(points[i][k], 6);
          }
        }
      }
    }
  );
});
