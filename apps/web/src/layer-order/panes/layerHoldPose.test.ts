import { describe, expect, it } from 'vitest';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { turnClockwise, type Point } from '../../lib/geometry';
import { insideEvenOdd } from '../../cp-workspace/picking/polygonContains';
import { heldDotAt, layerHoldPoses } from './layerHoldPose';
import { STRIP_RINGS, stripFold, stripScene, type StripCamera } from './layerHoldPose.fixtures';
import { ringInterior } from './layerPaneFigure';

/**
 * How far `posed`, each outline point turned `turnDeg` clockwise, lies from
 * `held`, once one translation is taken out: 0 when it is the same picture.
 */
function offTranslation(posed: OristudioCpFoldedPaperScene, held: OristudioCpFoldedPaperScene, turnDeg: number): number {
  const turn = turnClockwise(turnDeg);
  let offset: Point | null = null;
  let worst = 0;
  posed.faces.forEach((face, k) =>
    face.outline.forEach((point, i) => {
      const turned = turn(point);
      const target = held.faces[k]!.outline[i]!;
      const d = { x: target.x - turned.x, y: target.y - turned.y };
      offset ??= d;
      worst = Math.max(worst, Math.hypot(d.x - offset.x, d.y - offset.y));
    })
  );
  return worst;
}

const CAMERAS: readonly { name: string; camera: StripCamera }[] = [
  { name: 'a plain camera', camera: { scale: 1, turnDeg: 0, at: { x: 0, y: 0 } } },
  { name: 'a model that turns and scales the paper', camera: { scale: 0.4, turnDeg: 30, at: { x: 250, y: -80 } } },
];

describe('layerHoldPoses on the pleated strip', () => {
  const fromFirst = stripFold(0);
  const front = stripScene(fromFirst, 'front');
  const back = stripScene(fromFirst, 'back');
  const poses = layerHoldPoses({ front, back }, 0)!;

  it('poses every face: on the side it shows its front from, with a spot inside it', () => {
    expect(poses).toHaveLength(10);
    poses.forEach((pose, face) => {
      expect(pose, `face ${face}`).not.toBeNull();
      expect(pose!.side, `face ${face}`).toBe(front.faces[face]!.front_up ? 'front' : 'back');
      expect(insideEvenOdd(STRIP_RINGS[face]!, pose!.spot), `face ${face}`).toBe(true);
      expect(pose!.spot).toEqual(ringInterior(STRIP_RINGS[face]!));
    });
    // The face the fold holds already: as it is.
    expect(poses[0]).toMatchObject({ side: 'front', paneTurnDeg: 0 });
  });

  it('the plan’s measured poses: 2, 4 and 9 upright from the other side alike; 8 and 10 upright on this one', () => {
    // Kernel ids less one.
    const [two, four, nine, eight, ten] = [poses[1]!, poses[3]!, poses[8]!, poses[7]!, poses[9]!];
    for (const pose of [two, four, nine]) expect(pose).toMatchObject({ side: 'back', paneTurnDeg: two.paneTurnDeg });
    for (const pose of [eight, ten]) expect(pose).toMatchObject({ side: 'front', paneTurnDeg: 90 });
    // The faces above the zigzag on face 1's side of the paper hold it as face 1 does.
    expect(poses[2]).toMatchObject({ side: 'front', paneTurnDeg: 0 });
    expect(poses[5]).toMatchObject({ side: 'front', paneTurnDeg: 0 });
  });

  describe.each(CAMERAS)('with $name', ({ camera }) => {
    const sessionFront = stripScene(fromFirst, 'front', camera);
    const sessionBack = stripScene(fromFirst, 'back', camera);
    const posed = layerHoldPoses({ front: sessionFront, back: sessionBack }, 0)!;

    it.each(STRIP_RINGS.map((_, face) => face))('the session’s picture posed for face %i is the fold from that face', (face) => {
      const pose = posed[face]!;
      const shown = pose.side === 'front' ? sessionFront : sessionBack;
      const heldFront = stripScene(stripFold(face), 'front', camera);
      expect(offTranslation(shown, heldFront, pose.paneTurnDeg)).toBeLessThan(1e-9);
    });
  });

  it('measures from the starting face the session holds, whichever that is', () => {
    const fromEighth = stripFold(7);
    const sessionFront = stripScene(fromEighth, 'front');
    const sessionBack = stripScene(fromEighth, 'back');
    const posed = layerHoldPoses({ front: sessionFront, back: sessionBack }, 7)!;
    expect(posed[7]).toMatchObject({ side: 'front', paneTurnDeg: 0 });
    for (const face of [0, 1, 8]) {
      const pose = posed[face]!;
      const shown = pose.side === 'front' ? sessionFront : sessionBack;
      expect(offTranslation(shown, stripScene(stripFold(face), 'front'), pose.paneTurnDeg)).toBeLessThan(1e-9);
    }
  });
});

describe('layerHoldPoses refuses to guess', () => {
  const fold = stripFold(0);
  const front = stripScene(fold, 'front');
  const back = stripScene(fold, 'back');

  it('with no front scene, or a starting face that does not read front up on it', () => {
    expect(layerHoldPoses({ front: null, back }, 0)).toBeNull();
    // Face 1 shows its back from the front: no fold holds it so.
    expect(layerHoldPoses({ front, back }, 1)).toBeNull();
    expect(layerHoldPoses({ front, back }, 99)).toBeNull();
  });

  it('a face with no ring, or one from the back with no back scene, has no pose', () => {
    const unnamed = { ...front, faces: front.faces.map((face, k) => (k === 5 ? { ...face, points: [] } : face)) };
    const poses = layerHoldPoses({ front: unnamed, back }, 0)!;
    expect(poses[5]).toBeNull();
    expect(poses[4]).not.toBeNull();
    const frontOnly = layerHoldPoses({ front, back: null }, 0)!;
    expect(frontOnly[1]).toBeNull();
    expect(frontOnly[7]).not.toBeNull();
  });
});

describe('heldDotAt', () => {
  const ring = STRIP_RINGS[0]!;

  it('dots the spot when it lies inside the face', () => {
    expect(heldDotAt(ring, { x: -90, y: -150 })).toEqual({ x: -90, y: -150 });
  });

  it('dots inside the face when the spot lies on its edge or off it, or there is none', () => {
    const inside = ringInterior(ring);
    expect(heldDotAt(ring, { x: 0, y: 0 })).toEqual(inside);
    expect(heldDotAt(ring, null)).toEqual(inside);
  });

  it('dots nothing for a face with no ring', () => {
    expect(heldDotAt(undefined, { x: 0, y: 0 })).toBeNull();
    expect(heldDotAt([], null)).toBeNull();
  });
});
