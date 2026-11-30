import { describe, expect, it } from 'vitest';
import type { FillGeometry } from '../../../cp-workspace/renderer/types';
import { FOLDED_3D_FACE_ATTR_STRIDE } from '../../../engine/oristudioCpTypes';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import { FOLD_OTHER_PLANES_DIM, foldPlacedDimFills, foldPlacedFill } from './foldPlacedOverlays';

/**
 * The tool's overlays on a 3D state (`foldPlacedOverlays.ts`): a tint drawn
 * in the picked plane's frame is carried onto the picture corner by corner,
 * and paper off the picked plane is dimmed a little.
 */

/** Two triangles, the second with a corner the projection drops (behind the eye). */
const fill: FillGeometry = {
  position: new Float32Array([0, 0, 1, 0, 0, 1, 5, 5, 6, 5, 5, 6]),
  color: new Float32Array([...Array(3).fill([1, 0, 0, 0.5]).flat(), ...Array(3).fill([0, 1, 0, 0.5]).flat()]),
  count: 6,
  depth: new Float32Array([0.1, 0.1, 0.1, 0.2, 0.2, 0.2]),
};

describe('the tool’s overlays on a 3D state', () => {
  it('carries a tint drawn in the plane’s frame onto the picture, corner by corner', () => {
    const projected = foldPlacedFill(fill, ({ x, y }) => ({ x: 2 * x + 1, y: -y }))!;
    expect(projected.count).toBe(6);
    expect(Array.from(projected.position.subarray(0, 6))).toEqual([1, -0, 3, -0, 1, -1]);
    expect(projected.color).toBe(fill.color);
  });

  it('drops a triangle with a corner behind the eye, keeping the others with their colours and depths', () => {
    const projected = foldPlacedFill(fill, (point) => (point.x >= 5 && point.y >= 6 ? null : point))!;
    expect(projected.count).toBe(3);
    expect(Array.from(projected.color.subarray(0, 4))).toEqual([1, 0, 0, 0.5]);
    expect(Array.from(projected.depth!)).toEqual([0.1, 0.1, 0.1].map(Math.fround));
    expect(foldPlacedFill(fill, () => null)).toBeNull();
    expect(foldPlacedFill(null, (point) => point)).toBeNull();
  });

  it('dims every face off the picked plane toward the ground, and nothing before a pick', () => {
    const faceAttr = [0, 1, 0, 2].flatMap((plane) => [plane, 0, 0, 0]);
    expect(FOLDED_3D_FACE_ATTR_STRIDE).toBe(4);
    const scene = { spatial: { render: { face_count: 4, face_attr: faceAttr } } } as unknown as FoldPlacedScene;
    const fills = foldPlacedDimFills(scene, 0, '#204060')!;
    expect(fills).toHaveLength(1);
    expect(fills[0]!.faces).toEqual([1, 3]);
    expect(fills[0]!.mix).toBe(FOLD_OTHER_PLANES_DIM);
    expect(fills[0]!.color.map((c) => Math.round(c * 255))).toEqual([0x20, 0x40, 0x60]);
    expect(foldPlacedDimFills(scene, null, '#204060')).toBeNull();
    expect(foldPlacedDimFills(null, 0, '#204060')).toBeNull();
  });
});
