import { cameraUniforms, type CameraUniforms } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import type { PaperScene, ScenePoint } from '../../../lib/paper/paperScene';
import { DEFAULT_PAPER_STYLE } from '../../../lib/paper/paperStyle';
import type { FoldPlainOp } from '../../document/foldSequenceDocument';
import {
  FOLD_FRONT_VIEW,
  applyMat3,
  displayToOrbitDirection,
  dot,
  foldHomeOrient,
  foldHomeRotation,
  foldOrbitRotation,
  foldOrbitView,
} from './foldPlacedCamera';
import {
  foldPlacedCardCamera,
  foldPlacedPictureScene,
  foldPlacedPictureUrl,
  spreadFoldPlacedPictureUrl,
} from './foldPlacedPicture';
import { foldPlacedMesh } from './foldPlacedMesh';
import {
  available,
  landed,
  placedScene,
  raised,
  RAISE,
  SQUARE,
  engine,
} from './foldPlacedPicks.fixtures';
import {
  foldDefaultView,
  foldEyeDirection,
  foldRaisedHinge,
  foldStateDefaultView,
} from './foldPlacedViews';
import { foldPlacedSides, placedSeenSide } from '../../sequence/foldSeenSides';

/** A number as the page writes it, two places: what tells two pictures apart. */
const px = (value: number) => Math.round(value * 100) / 100;

/**
 * What a picture shows: its extent, its lines, and the area each side of the
 * paper covers at each shade. The 3D core may cut one face into pieces
 * differently when the paper's faces are numbered differently (its
 * triangulation follows their order), which draws the same picture.
 */
function shown(picture: PaperScene) {
  const area = (ring: readonly ScenePoint[]) =>
    Math.abs(
      ring.reduce((sum, [x, y], i) => {
        const [nx, ny] = ring[(i + 1) % ring.length]!;
        return sum + x * ny - nx * y;
      }, 0)
    ) / 2;
  const faces = new Map<string, number>();
  const lines: string[] = [];
  for (const item of picture.items) {
    if (item.kind === 'face') {
      if (item.hidden) continue;
      const key = `${item.side}|${item.shade.toFixed(6)}`;
      faces.set(key, (faces.get(key) ?? 0) + item.rings.reduce((sum, ring) => sum + area(ring), 0));
    } else {
      lines.push(
        JSON.stringify(item, (_, value: unknown) => (typeof value === 'number' ? px(value) : value))
      );
    }
  }
  const { minX, minY, maxX, maxY } = picture.bounds;
  return {
    bounds: [minX, minY, maxX, maxY].map(px),
    faces: [...faces].map(([key, value]) => [key, px(value)] as const).sort(),
    lines: lines.sort(),
  };
}

/** The raised half folded flat onto the table half, then opened back to 90°: the fixture's state, by another path. */
const FLAT_FIRST: FoldPlainOp = { ...RAISE, angle: 180 };
const OPEN_TO_90: FoldPlainOp = {
  kind: 'valley',
  line: { via: 'crease', at: [0.5, 0.5] },
  moving: [0.75, 0.5],
  seed: { scope: 'flaps', at: [[0.75, 0.5]] },
  landing: { kind: 'outer' },
  angle: 90,
  on: [0.75, 0.5],
};

describe.skipIf(!available)('a 3D state’s card (plan §4, D8)', () => {
  it('is the 3D paper core’s picture of the state, an SVG fitted to the figure', async () => {
    const { scene } = await raised();
    const url = foldPlacedPictureUrl(scene, DEFAULT_PAPER_STYLE);
    expect(url).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    const svg = decodeURIComponent(url!.slice(url!.indexOf(',') + 1));
    expect(svg).toContain('<svg');
    // Both halves are drawn, each face lit by the style's light.
    const picture = foldPlacedPictureScene(scene, DEFAULT_PAPER_STYLE)!;
    expect(picture.items.filter((item) => item.kind === 'face').length).toBeGreaterThanOrEqual(2);
  });

  it('is drawn at the state’s default view, never the live orbit: in front of the held face, turned toward the lifted face', async () => {
    const { scene, built, defaultView } = await raised();
    const home = foldHomeRotation(scene.view);
    const stateView = foldStateDefaultView(scene, home);
    // On a flap raised from flat paper the state's view is the pane's after the step.
    expect(foldOrbitRotation(stateView)).toEqual(
      foldOrbitRotation(defaultView).map((v) => expect.closeTo(v, 12))
    );
    // The eye is in front of the paper that stayed, on the side the raised half's front faces (−x), 20° above level.
    const eye = foldEyeDirection(stateView);
    expect(eye[0]).toBeLessThan(0);
    expect(eye[1]).toBeCloseTo(Math.sin((20 * Math.PI) / 180), 9);
    expect(eye[2]).toBeGreaterThan(0);
    // The card's camera fills its box with the model, about the mesh's own centre.
    const camera = foldPlacedCardCamera(scene, built, built.mesh);
    expect(camera.center).toEqual(built.mesh.center);
  });

  it('points the card’s camera from that view’s eye, not the front view’s', async () => {
    const { scene, built } = await raised();
    const home = foldHomeRotation(scene.view);
    const orient = foldHomeOrient(home, built.kernel);
    // A camera's eye, in the display frame: its depth axis (toward the eye) turned from the drawn frame by the
    // home orientation, then out of the frame the orbit's angles turn in (displayToOrbitDirection's inverse).
    const eyeOf = (camera: CameraUniforms): number[] => {
      const inOrbit = applyMat3(orient, [
        camera.rotation[6]!,
        camera.rotation[7]!,
        camera.rotation[8]!,
      ]);
      return (
        [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ] as const
      ).map((axis) => dot(displayToOrbitDirection(axis), inOrbit));
    };
    // The reading holds: the front view looks straight along the display's z, and pitch 0 (the cube's Top)
    // down its y.
    const front = cameraUniforms(
      foldOrbitView(FOLD_FRONT_VIEW, orient),
      built.mesh.center,
      built.mesh.radius,
      300,
      300
    );
    expect(eyeOf(front)).toEqual([
      expect.closeTo(0, 9),
      expect.closeTo(0, 9),
      expect.closeTo(1, 9),
    ]);
    const top = cameraUniforms(
      foldOrbitView({ yaw: 0, pitch: 0, roll: 0 }, orient),
      built.mesh.center,
      built.mesh.radius,
      300,
      300
    );
    expect(eyeOf(top)).toEqual([expect.closeTo(0, 9), expect.closeTo(1, 9), expect.closeTo(0, 9)]);
    // The card looks from the state's default view: in front of the held half, 30° to its left, 20° above level.
    const eye = eyeOf(foldPlacedCardCamera(scene, built, built.mesh));
    expect(eye).toEqual(
      foldEyeDirection(foldStateDefaultView(scene, home)).map((v) => expect.closeTo(v, 9))
    );
    expect(eye[0]).toBeCloseTo(-Math.cos((20 * Math.PI) / 180) * Math.sin((30 * Math.PI) / 180), 9);
    expect(eye[1]).toBeCloseTo(Math.sin((20 * Math.PI) / 180), 9);
    expect(eye[2]).toBeCloseTo(Math.cos((20 * Math.PI) / 180) * Math.cos((30 * Math.PI) / 180), 9);
    // A state a 3D turn landed is drawn straight on (L28): the front view's eye, the pane's after the turn.
    expect(eyeOf(foldPlacedCardCamera(scene, built, built.mesh, true))).toEqual(
      eyeOf(front).map((v) => expect.closeTo(v, 9))
    );
    expect(foldStateDefaultView(scene, home, true)).toEqual(FOLD_FRONT_VIEW);
  });

  it('names one picture per state: the same state landed another way draws the same card', async () => {
    const direct = await raised();
    const e = await engine();
    let state = landed(e.calls.sheet(SQUARE)).state;
    state = landed(e.calls.step(state, FLAT_FIRST)).state;
    const opened = landed(e.calls.step(state, OPEN_TO_90));
    const scene = placedScene(e.calls, opened.state);
    // One fingerprint for both, as the card's key reads it.
    expect(e.calls.fingerprint(opened.state)).toEqual(direct.e.calls.fingerprint(direct.state));
    // The pane's view after each step differs: the flap opened from flat shows its other side first...
    const home = foldHomeRotation(scene.view);
    const paneAfterOpening = foldDefaultView(
      foldRaisedHinge(scene.spatial, home, opened.spatial ?? null)
    );
    expect(foldEyeDirection(paneAfterOpening)[0]).toBeGreaterThan(0);
    // ...but the card is the state's, whichever step landed it.
    expect(foldPlacedPictureUrl(scene, DEFAULT_PAPER_STYLE)).toBe(
      foldPlacedPictureUrl(direct.scene, DEFAULT_PAPER_STYLE)
    );
  });

  it('names one picture per state whatever order its creases were made in: two flaps raised either way round draw one card', async () => {
    // Fold's crease ids follow the order the creases were made in, and fs1 names no crease by its id.
    const strip = (x: number, moving: number, angle: number): FoldPlainOp => ({
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [x, 0],
          [x, 1],
        ],
      },
      moving: [moving, 0.5],
      seed: { scope: 'all' },
      landing: { kind: 'outer' },
      angle,
      on: [moving, 0.5],
    });
    const LEFT = strip(0.25, 0.125, 90);
    const RIGHT = strip(0.75, 0.875, 60);
    const e = await engine();
    const sheet = landed(e.calls.sheet(SQUARE)).state;
    const both = (first: FoldPlainOp, second: FoldPlainOp) =>
      landed(e.calls.step(landed(e.calls.step(sheet, first)).state, second)).state;
    const leftFirst = both(LEFT, RIGHT);
    const rightFirst = both(RIGHT, LEFT);
    const a = placedScene(e.calls, leftFirst);
    const b = placedScene(e.calls, rightFirst);
    // One state: one fingerprint, though its creases are numbered in the order they were made.
    expect(e.calls.fingerprint(leftFirst)).toEqual(e.calls.fingerprint(rightFirst));
    expect(a.spatial.edge_ids).not.toEqual(b.spatial.edge_ids);
    // One default view, and so one card and one side of each flap seen.
    const eyeOf = (scene: typeof a) =>
      foldEyeDirection(foldStateDefaultView(scene, foldHomeRotation(scene.view)));
    expect(eyeOf(a)).toEqual(eyeOf(b).map((v) => expect.closeTo(v, 9)));
    expect(shown(foldPlacedPictureScene(a, DEFAULT_PAPER_STYLE)!)).toEqual(
      shown(foldPlacedPictureScene(b, DEFAULT_PAPER_STYLE)!)
    );
    const sidesA = foldPlacedSides(a)!;
    const sidesB = foldPlacedSides(b)!;
    for (const at of [
      [0.1, 0.5],
      [0.5, 0.5],
      [0.9, 0.5],
    ] as const)
      expect(placedSeenSide(sidesA, at), `${at}`).toBe(placedSeenSide(sidesB, at));
  });

  it('spreads its layers by the shared solve, and shows the state at rest where it cannot spread', async () => {
    const { scene } = await raised();
    const rest = foldPlacedPictureUrl(scene, DEFAULT_PAPER_STYLE);
    // No amount: the picture at rest, with no solve.
    await expect(
      spreadFoldPlacedPictureUrl(scene, DEFAULT_PAPER_STYLE, 0, new AbortController().signal)
    ).resolves.toBe(rest);
    // A card let go of stops waiting.
    const controller = new AbortController();
    controller.abort();
    await expect(
      spreadFoldPlacedPictureUrl(scene, DEFAULT_PAPER_STYLE, 0.28, controller.signal)
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(foldPlacedMesh(scene.spatial)?.kind).toBe('material');
  });
});
