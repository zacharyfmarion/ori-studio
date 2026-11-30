import { describe, expect, it } from 'vitest';
import { DEFAULT_PAPER_STYLE } from '../../../lib/paper/paperStyle';
import type { FoldPlainOp } from '../../document/foldSequenceDocument';
import { foldHomeRotation, foldOrbitRotation } from './foldPlacedCamera';
import { foldPlacedCardCamera, foldPlacedPictureScene, foldPlacedPictureUrl, spreadFoldPlacedPictureUrl } from './foldPlacedPicture';
import { foldPlacedMesh } from './foldPlacedMesh';
import { available, landed, placedScene, raised, RAISE, SQUARE, engine } from './foldPlacedPicks.fixtures';
import { foldDefaultView, foldEyeDirection, foldRaisedHinge, foldStateDefaultView } from './foldPlacedViews';

/** The raised half folded flat onto the table half, then opened back to 90°: the fixture's state, by another path. */
const FLAT_FIRST: FoldPlainOp = { ...RAISE, angle: 180 };
const OPEN_TO_90: FoldPlainOp = { kind: 'valley', line: { via: 'crease', at: [0.5, 0.5] }, moving: [0.75, 0.5], seed: { scope: 'all' }, landing: { kind: 'outer' }, angle: 90, on: [0.75, 0.5] };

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

  it('is drawn at the state’s default view, never the live orbit: a tilt about the raised hinge toward the lifted face', async () => {
    const { scene, built, defaultView } = await raised();
    const home = foldHomeRotation(scene.view);
    const stateView = foldStateDefaultView(scene.spatial, home);
    // On a flap raised from flat paper the state's view is the pane's after the step.
    expect(foldOrbitRotation(stateView)).toEqual(foldOrbitRotation(defaultView).map((v) => expect.closeTo(v, 12)));
    // The eye is over the paper that stayed, on the side the raised half's front faces (−x), tilted 37.5° from the top.
    const eye = foldEyeDirection(stateView);
    expect(eye[0]).toBeLessThan(0);
    expect(eye[2]).toBeCloseTo(Math.cos((37.5 * Math.PI) / 180), 9);
    // The card's camera fills its box with the model, about the mesh's own centre.
    const camera = foldPlacedCardCamera(scene, built, built.mesh);
    expect(camera.center).toEqual(built.mesh.center);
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
    const paneAfterOpening = foldDefaultView(foldRaisedHinge(scene.spatial, home, opened.spatial ?? null));
    expect(foldEyeDirection(paneAfterOpening)[0]).toBeGreaterThan(0);
    // ...but the card is the state's, whichever step landed it.
    expect(foldPlacedPictureUrl(scene, DEFAULT_PAPER_STYLE)).toBe(foldPlacedPictureUrl(direct.scene, DEFAULT_PAPER_STYLE));
  });

  it('spreads its layers by the shared solve, and shows the state at rest where it cannot spread', async () => {
    const { scene } = await raised();
    const rest = foldPlacedPictureUrl(scene, DEFAULT_PAPER_STYLE);
    // No amount: the picture at rest, with no solve.
    await expect(spreadFoldPlacedPictureUrl(scene, DEFAULT_PAPER_STYLE, 0, new AbortController().signal)).resolves.toBe(rest);
    // A card let go of stops waiting.
    const controller = new AbortController();
    controller.abort();
    await expect(spreadFoldPlacedPictureUrl(scene, DEFAULT_PAPER_STYLE, 0.28, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(foldPlacedMesh(scene.spatial)?.kind).toBe('material');
  });
});
