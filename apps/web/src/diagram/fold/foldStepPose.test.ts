import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import type { TFunction } from 'i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDiagramFoldStepPoseActions } from '../actions/diagramPoseActions';
import { createDiagram, insertSteps, type DiagramCpRender } from '../document/diagramDocument';
import { foldStepStep } from '../document/diagramSteps.fixtures';
import { DEFAULT_LAYER_SPREAD } from '../document/diagramDocument';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { antipodalCamera } from '../../paper3d/folded3dCamera';
import {
  applyDiagramFoldStepView,
  flipFoldStepCreases,
  orbitDiagramFoldStep,
  posedFold3dRender,
  posedFoldRender,
  presentDiagramFoldStep,
  relightDiagramFoldStep,
  rotatedFoldRender,
  setDiagramFoldPresentation,
  showFoldStepPaperSide,
  spreadFoldRender,
} from './foldStepActions';

const analytics = vi.hoisted(() => ({ trackDiagramPicturePosed: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;

const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };
const PATTERN: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 90 };
const SPATIAL = {
  mode: 'folded-3d',
  side: 'front',
  camera: { yaw: 0.5, pitch: -0.6, zoom: 1, orient: [1, 0, 0, 0, 0, 1, 0, -1, 0] },
} as const satisfies DiagramCpRender;

describe('a Fold step’s 3D picture posed (fold-3d-folds plan, Phase 4)', () => {
  it('turns to the other side: the eye opposite, the side named the other, and back again', () => {
    const turned = posedFold3dRender(SPATIAL, 'turn-over');
    expect(turned).toEqual({
      render: { ...SPATIAL, side: 'back', camera: antipodalCamera(SPATIAL.camera) },
    });
    expect(posedFold3dRender(turned.render, 'turn-over').render.side).toBe('front');
  });

  it('turns back to the state’s default view from the front, by a view only its state can say', () => {
    const spread = { kind: 'spatial', version: 1, amount: 0.5 } as const;
    // Reset keeps its spread, as a linked pattern's does.
    expect(posedFold3dRender({ ...SPATIAL, side: 'back', spread }, 'reset')).toEqual({
      render: { ...SPATIAL, spread },
      view: 'default',
    });
  });

  it('spreads its layers at the spatial default, and takes the spread off', () => {
    const on = posedFold3dRender(SPATIAL, 'spread-layers').render;
    // At 25%, and at version 2, as a linked pattern's 3D picture starts a spread: the new scale.
    expect(on).toEqual({ ...SPATIAL, spread: { kind: 'spatial', version: 2, amount: 1 } });
    expect(posedFold3dRender(on, 'spread-layers').render).toEqual(SPATIAL);
  });

  it('leaves a 3D picture to its own verbs: no quarter turn, flat Turn Over or angle reaches it', () => {
    expect(posedFoldRender(SPATIAL, 'rotate-left')).toBe(SPATIAL);
    expect(rotatedFoldRender(SPATIAL, 90)).toBe(SPATIAL);
  });
});

describe('a Fold step’s pose (D17)', () => {
  it('turns a quarter either way, about the picture, kept in [0, 360)', () => {
    expect(posedFoldRender(FLAT, 'rotate-left')).toEqual({ ...FLAT, rotationDeg: 270 });
    expect(posedFoldRender(FLAT, 'rotate-right')).toEqual({ ...FLAT, rotationDeg: 90 });
    expect(posedFoldRender(PATTERN, 'rotate-right')).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 180,
    });
  });

  it('turns a flat fold over as Turn Over does: the other side, at the opposite turn', () => {
    expect(posedFoldRender({ ...FLAT, rotationDeg: 90 }, 'turn-over')).toEqual({
      ...FLAT,
      side: 'back',
      rotationDeg: 270,
    });
    expect(
      posedFoldRender(posedFoldRender({ ...FLAT, rotationDeg: 90 }, 'turn-over'), 'turn-over')
    ).toEqual({
      ...FLAT,
      rotationDeg: 90,
    });
  });

  it('puts a crease pattern’s paper on its other side’s colour, nothing else', () => {
    expect(posedFoldRender(PATTERN, 'turn-over')).toEqual({ ...PATTERN, side: 'back' });
    expect(posedFoldRender({ ...PATTERN, side: 'back' }, 'turn-over')).toEqual(PATTERN);
    // But a paper turned over by Flip creases is turned back with it, its turn too.
    expect(posedFoldRender({ ...PATTERN, side: 'back', flipCreases: true }, 'turn-over')).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 270,
      flipCreases: true,
    });
  });

  it('resets a flat fold upright and from the front, keeping its spread', () => {
    const spread = { kind: 'depth' as const, amount: 0.05, toward: 'down' as const };
    expect(posedFoldRender({ ...FLAT, side: 'back', rotationDeg: 180, spread }, 'reset')).toEqual({
      ...FLAT,
      spread,
    });
  });

  it('resets a crease pattern upright, on the side its paper is on, as a linked pattern’s Reset does', () => {
    expect(posedFoldRender({ ...PATTERN, side: 'back' }, 'reset')).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 0,
      side: 'back',
    });
    expect(posedFoldRender(PATTERN, 'reset')).toEqual({ mode: 'crease-pattern', rotationDeg: 0 });
  });
});

describe('a Fold step’s spread and angle (Phase 13 on a Fold step)', () => {
  const depth = { kind: 'depth' as const, amount: 0.05, toward: 'down' as const };
  const affine = {
    kind: 'affine' as const,
    amount: 0.04,
    keep: 'top' as const,
    skew: 1,
    axisDeg: 81,
  };
  const starts = { connected: DEFAULT_CONNECTED_SPREAD, any: depth, depth, affine };

  it('turns Spread Layers on from the diagram’s start, and off', () => {
    expect(spreadFoldRender(FLAT, { verb: 'spread-layers' }, starts)).toEqual({
      ...FLAT,
      spread: depth,
    });
    expect(
      spreadFoldRender({ ...FLAT, spread: affine }, { verb: 'spread-layers' }, starts)
    ).toEqual(FLAT);
    expect(spreadFoldRender(FLAT, { verb: 'spread-layers' })).toEqual({
      ...FLAT,
      spread: DEFAULT_LAYER_SPREAD,
    });
  });

  it('starts another kind from its own start, and sets a value of the spread it has', () => {
    expect(
      spreadFoldRender({ ...FLAT, spread: depth }, { verb: 'spread-kind', kind: 'affine' }, starts)
    ).toEqual({
      ...FLAT,
      spread: affine,
    });
    expect(
      spreadFoldRender({ ...FLAT, spread: affine }, { verb: 'spread-axis', axisDeg: 190 }, starts)
    ).toEqual({
      ...FLAT,
      spread: { ...affine, axisDeg: 10 },
    });
    // Nothing to set on a fold with none, nor on a crease pattern.
    expect(spreadFoldRender(FLAT, { verb: 'spread-amount', amount: 0.1 }, starts)).toEqual(FLAT);
    expect(spreadFoldRender(PATTERN, { verb: 'spread-layers' }, starts)).toBe(PATTERN);
  });

  it('turns a crease pattern or a flat fold to an angle, kept in [0, 360)', () => {
    expect(rotatedFoldRender({ ...FLAT, spread: depth }, -45)).toEqual({
      ...FLAT,
      spread: depth,
      rotationDeg: 315,
    });
    expect(rotatedFoldRender(PATTERN, 382.5)).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 22.5,
    });
  });

  it('starts a Default spread at the shared scale, and updates a saved one when asked (equal opening)', () => {
    const presentation = {
      kind: 'perspective' as const,
      camera: { yaw: 0, pitch: -0.4, zoom: 1 },
      orderSide: 'front' as const,
    };
    const there: DiagramCpRender = { ...FLAT, presentation };
    expect(
      spreadFoldRender(
        { ...there, spread: affine },
        { verb: 'spread-kind', kind: 'connected' },
        starts
      )
    ).toEqual({ ...there, spread: { ...DEFAULT_CONNECTED_SPREAD, version: 3 } });
    expect(
      spreadFoldRender(
        there,
        { verb: 'spread-layers' },
        { ...starts, any: DEFAULT_CONNECTED_SPREAD }
      )
    ).toEqual({ ...there, spread: { ...DEFAULT_CONNECTED_SPREAD, version: 3 } });
    expect(
      spreadFoldRender(
        { ...FLAT, spread: affine },
        { verb: 'spread-kind', kind: 'connected' },
        starts
      )
    ).toEqual({ ...FLAT, spread: { ...DEFAULT_CONNECTED_SPREAD, version: 3 } });
    // A picture saved there keeps version 1 through a value, and takes 3 only from Update.
    const saved: DiagramCpRender = { ...there, spread: DEFAULT_CONNECTED_SPREAD };
    expect(spreadFoldRender(saved, { verb: 'spread-amount', amount: 0.5 }, starts)).toEqual({
      ...saved,
      spread: { ...DEFAULT_CONNECTED_SPREAD, amount: 0.5 },
    });
    expect(spreadFoldRender(saved, { verb: 'spread-equal-opening', amount: 0.02 }, starts)).toEqual(
      { ...saved, spread: { ...DEFAULT_CONNECTED_SPREAD, version: 3, amount: 0.02 } }
    );
  });
});

/**
 * Front | Back and Flip creases on a Fold step shown as its crease pattern,
 * as a linked pattern's are (`creasePatternSide`, `linkedPose`): each a
 * capture in the render asked for, which the store's capture is stood in for.
 */
describe('a Fold step’s crease pattern turned over (Flip creases)', () => {
  const BACK: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 90, side: 'back' };
  const capture = vi.fn();

  beforeEach(() => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    capture.mockReset();
    capture.mockImplementation(async (_stepId: string, request: { render: DiagramCpRender }) => ({
      status: 'captured',
      changed: true,
      render: request.render,
      tooDetailed: false,
      replaced: 0,
    }));
    useWorkspaceStore.setState({ captureDiagramFoldStep: capture });
  });

  function install(render: DiagramCpRender) {
    const document = insertSteps(createDiagram(), [foldStepStep('s', { render })], 0);
    useWorkspaceStore.getState().installDiagram({ document, readOnly: false, raw: {} });
  }
  const asked = () =>
    (capture.mock.calls.at(-1)?.[1] as { render: DiagramCpRender } | undefined)?.render;

  it('turns the paper over on its back, its turn run the other way, and back again', async () => {
    install(BACK);
    expect(await flipFoldStepCreases('s', true)).toBe(true);
    expect(asked()).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 270,
      side: 'back',
      flipCreases: true,
    });
    install({ ...BACK, rotationDeg: 270, flipCreases: true });
    expect(await flipFoldStepCreases('s', false)).toBe(true);
    expect(asked()).toEqual(BACK);
  });

  it('does nothing on the front, where it would draw nothing', async () => {
    install(PATTERN);
    expect(await flipFoldStepCreases('s', true)).toBe(false);
    expect(capture).not.toHaveBeenCalled();
  });

  it('turns a flipped paper back with its side, and changes only the colour of one that is not', async () => {
    install({ ...BACK, rotationDeg: 270, flipCreases: true });
    await showFoldStepPaperSide('s', 'front');
    expect(asked()).toEqual({ mode: 'crease-pattern', rotationDeg: 90, flipCreases: true });
    install(BACK);
    await showFoldStepPaperSide('s', 'front');
    expect(asked()).toEqual(PATTERN);
  });

  it('counts a 3D camera Turn Model turned the model into as its turn, saying what turned it, once per capture (L14)', async () => {
    analytics.trackDiagramPicturePosed.mockClear();
    install(SPATIAL);
    const turned = { ...SPATIAL.camera, orient: [0, -1, 0, 1, 0, 0, 0, 0, 1] as const };
    expect(await orbitDiagramFoldStep('s', turned, undefined, undefined, 'fields')).toBe(true);
    expect(capture).toHaveBeenCalledOnce();
    expect(asked()).toEqual({ ...SPATIAL, camera: turned });
    expect(analytics.trackDiagramPicturePosed.mock.calls).toEqual([
      ['turn_model', '3d', { turnInput: 'fields' }],
    ]);
    // One no turn fed is an orbit, as always.
    install({ ...SPATIAL, camera: turned });
    expect(await orbitDiagramFoldStep('s', { ...turned, yaw: 1.5 })).toBe(true);
    expect(analytics.trackDiagramPicturePosed.mock.calls).toEqual([
      ['turn_model', '3d', { turnInput: 'fields' }],
      ['orbit', '3d', {}],
    ]);
  });
});

describe('a Fold step’s 3D picture given a light of its own (diagram-step-light D7)', () => {
  const capture = vi.fn();
  const LIGHT = { enabled: true, azimuth: 0, elevation: 90, strength: 0.5 };

  beforeEach(() => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    analytics.trackDiagramPicturePosed.mockClear();
    capture.mockReset();
    capture.mockImplementation(async (_stepId: string, request: { render: DiagramCpRender }) => ({
      status: 'captured',
      changed: true,
      render: request.render,
      tooDetailed: false,
      replaced: 0,
    }));
    useWorkspaceStore.setState({ captureDiagramFoldStep: capture });
  });

  function install(render: DiagramCpRender) {
    const document = insertSteps(createDiagram(), [foldStepStep('s', { render })], 0);
    useWorkspaceStore.getState().installDiagram({ document, readOnly: false, raw: {} });
  }

  it('captures the view it shows in the light, as one undo step "Change light", leaving Pose free', async () => {
    install(SPATIAL);
    expect(await relightDiagramFoldStep('s', LIGHT)).toMatchObject({ status: 'captured' });
    expect(capture).toHaveBeenCalledExactlyOnceWith(
      's',
      expect.objectContaining({
        render: SPATIAL,
        label: 'Change light',
        blocksPose: false,
        light: LIGHT,
      })
    );
    // The Light row counts it, not Pose.
    expect(analytics.trackDiagramPicturePosed).not.toHaveBeenCalled();
  });

  it('asks the diagram’s light back with none', async () => {
    install(SPATIAL);
    await relightDiagramFoldStep('s', null);
    expect(capture.mock.calls[0]?.[1]).toMatchObject({ light: null });
  });

  it('captures nothing for a step not shown in 3D', async () => {
    install(FLAT);
    expect(await relightDiagramFoldStep('s', LIGHT)).toBeNull();
    expect(capture).not.toHaveBeenCalled();
  });
});

describe('another step’s view, applied to a Fold step (Copy view from)', () => {
  const capture = vi.fn();

  beforeEach(() => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    analytics.trackDiagramPicturePosed.mockClear();
    capture.mockReset();
    capture.mockImplementation(async (_stepId: string, request: { render: DiagramCpRender }) => ({
      status: 'captured',
      changed: true,
      render: request.render,
      tooDetailed: false,
      replaced: 0,
    }));
    useWorkspaceStore.setState({ captureDiagramFoldStep: capture });
  });

  function install(render: DiagramCpRender, readOnly = false) {
    const document = insertSteps(createDiagram(), [foldStepStep('s', { render })], 0);
    useWorkspaceStore.getState().installDiagram({ document, readOnly, raw: {} });
  }
  const asked = () =>
    capture.mock.calls.at(-1)?.[1] as
      { render: DiagramCpRender; label: string; blocksPose: boolean } | undefined;

  it('captures the view and its spread as one undo step named for Apply, counted as no pose', async () => {
    const spread = { kind: 'depth' as const, amount: 0.05, toward: 'down' as const };
    install({ ...FLAT, spread });
    const affine = {
      kind: 'affine' as const,
      amount: 0.06,
      keep: 'bottom' as const,
      skew: 0.7,
      axisDeg: 120,
    };
    const view: DiagramCpRender = {
      mode: 'folded-flat',
      side: 'back',
      rotationDeg: 45,
      foldCase: 1,
      spread: affine,
    };
    expect(await applyDiagramFoldStepView('s', view)).toBe('applied');
    expect(capture).toHaveBeenCalledOnce();
    expect(asked()).toEqual(
      expect.objectContaining({
        render: { ...FLAT, side: 'back', rotationDeg: 45, spread: affine },
        label: 'Apply view',
        blocksPose: true,
      })
    );
    expect(analytics.trackDiagramPicturePosed).not.toHaveBeenCalled();

    // A view whose layers are not spread leaves the step's unspread.
    install({ ...FLAT, spread });
    const { spread: _spread, ...unspread } = view;
    expect(await applyDiagramFoldStepView('s', unspread)).toBe('applied');
    expect(asked()?.render).toEqual({ ...FLAT, side: 'back', rotationDeg: 45 });
  });

  it('takes a 3D view’s spread with its direction', async () => {
    install({ ...SPATIAL, spread: { kind: 'spatial', version: 1, amount: 0.5 } });
    const spread = { kind: 'spatial' as const, version: 1 as const, amount: 1.75 };
    const view: DiagramCpRender = {
      mode: 'folded-3d',
      side: 'back',
      camera: { yaw: 2, pitch: 0.25, zoom: 4 },
      spread,
    };
    expect(await applyDiagramFoldStepView('s', view)).toBe('applied');
    expect(asked()?.render).toEqual({
      ...SPATIAL,
      camera: { yaw: 2, pitch: 0.25, zoom: SPATIAL.camera.zoom },
      spread,
    });
  });

  it('gives a 3D step the light the view was taken in, in the same capture (diagram-step-light D9)', async () => {
    const light = { enabled: false, azimuth: 30, elevation: 60 };
    install(SPATIAL);
    // The view it shows already, in another light: the light is applied.
    expect(await applyDiagramFoldStepView('s', { ...SPATIAL }, undefined, light)).toBe('applied');
    expect(asked()).toEqual(
      expect.objectContaining({ render: SPATIAL, label: 'Apply view', light })
    );
    // Lit so already, the same view is the same.
    capture.mockClear();
    const lit = insertSteps(
      createDiagram(),
      [{ ...foldStepStep('s', { render: SPATIAL }), light }],
      0
    );
    useWorkspaceStore.getState().installDiagram({ document: lit, readOnly: false, raw: {} });
    expect(await applyDiagramFoldStepView('s', { ...SPATIAL }, undefined, { ...light })).toBe(
      'same'
    );
    expect(capture).not.toHaveBeenCalled();
    // The diagram's light, for a view taken from a step that follows it.
    expect(await applyDiagramFoldStepView('s', { ...SPATIAL }, undefined, null)).toBe('applied');
    expect(asked()).toEqual(expect.objectContaining({ light: null }));
  });

  it('takes a 3D view’s direction at the step’s own zoom', async () => {
    install(SPATIAL);
    const view: DiagramCpRender = {
      mode: 'folded-3d',
      side: 'back',
      camera: { yaw: 2, pitch: 0.25, zoom: 4 },
    };
    expect(await applyDiagramFoldStepView('s', view)).toBe('applied');
    expect(asked()?.render).toEqual({
      ...SPATIAL,
      camera: { yaw: 2, pitch: 0.25, zoom: SPATIAL.camera.zoom },
    });
  });

  it('records nothing for the view the step shows already, its layers spread alike', async () => {
    install(PATTERN);
    expect(await applyDiagramFoldStepView('s', { ...PATTERN })).toBe('same');
    const spread = { kind: 'depth' as const, amount: 0.05, toward: 'down' as const };
    install({ ...FLAT, spread });
    expect(await applyDiagramFoldStepView('s', { ...FLAT, spread: { ...spread } })).toBe('same');
    expect(capture).not.toHaveBeenCalled();
    // The same view under another spread: the spread is applied.
    expect(
      await applyDiagramFoldStepView('s', { ...FLAT, spread: { ...spread, toward: 'up' } })
    ).toBe('applied');
    expect(asked()?.render).toEqual({ ...FLAT, spread: { ...spread, toward: 'up' } });
  });

  it('applies nothing to a step shown another way now, or on a read-only diagram', async () => {
    install(PATTERN);
    expect(await applyDiagramFoldStepView('s', FLAT)).toBe('not-applied');
    install(FLAT, true);
    expect(await applyDiagramFoldStepView('s', { ...FLAT, rotationDeg: 90 })).toBe('not-applied');
    expect(capture).not.toHaveBeenCalled();
  });

  it('says it was not applied when its capture did not land', async () => {
    install(FLAT);
    capture.mockImplementation(async () => ({ status: 'discarded' }));
    expect(await applyDiagramFoldStepView('s', { ...FLAT, rotationDeg: 90 })).toBe('not-applied');
  });

  it('is the same view, counted as nothing, when its capture changed nothing', async () => {
    // A 3D view whose camera the capture finds the step at already: nothing recorded.
    install(SPATIAL);
    capture.mockImplementation(async (_stepId: string, request: { render: DiagramCpRender }) => ({
      status: 'captured',
      changed: false,
      render: request.render,
      tooDetailed: false,
      spreadFailed: null,
      replaced: 0,
    }));
    const view: DiagramCpRender = {
      mode: 'folded-3d',
      side: 'front',
      camera: { yaw: 0.5000001, pitch: -0.6, zoom: 1, orient: SPATIAL.camera.orient },
    };
    expect(await applyDiagramFoldStepView('s', view)).toBe('same');
    expect(capture).toHaveBeenCalledOnce();
    expect(analytics.trackDiagramPicturePosed).not.toHaveBeenCalled();
  });
});

describe('a Fold step shown in Perspective 3D (equal opening)', () => {
  const PERSPECTIVE = {
    kind: 'perspective' as const,
    camera: { yaw: 0.3, pitch: -0.4, zoom: 1 },
    orderSide: 'front' as const,
  };
  const SHOWN: DiagramCpRender = { ...FLAT, spread: DEFAULT_CONNECTED_SPREAD };
  const SAVED: DiagramCpRender = { ...SHOWN, presentation: PERSPECTIVE };
  const capture = vi.fn();

  beforeEach(() => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    capture.mockReset();
    capture.mockImplementation(async (_stepId: string, request: { render: DiagramCpRender }) => ({
      status: 'captured',
      changed: true,
      render: request.render,
      tooDetailed: false,
      replaced: 0,
    }));
    useWorkspaceStore.setState({ captureDiagramFoldStep: capture });
  });

  function install(render: DiagramCpRender) {
    const document = insertSteps(createDiagram(), [foldStepStep('s', { render })], 0);
    useWorkspaceStore.getState().installDiagram({ document, readOnly: false, raw: {} });
  }
  const asked = () =>
    (capture.mock.calls.at(-1)?.[1] as { render: DiagramCpRender } | undefined)?.render;

  it('draws a spread shown in Perspective 3D for the first time by version 2, at its amount', async () => {
    install(SHOWN);
    expect(await presentDiagramFoldStep('s', PERSPECTIVE)).toBe(true);
    expect(asked()).toEqual({ ...SAVED, spread: { ...DEFAULT_CONNECTED_SPREAD, version: 2 } });
  });

  it('keeps a picture saved there by version 1 through a camera move, and back from Diagram', async () => {
    install(SAVED);
    const moved = { ...PERSPECTIVE, camera: { yaw: 1, pitch: -1, zoom: 1 } };
    expect(await presentDiagramFoldStep('s', moved, undefined, true)).toBe(true);
    expect(asked()).toEqual({ ...SAVED, presentation: moved });
    // A Diagram presentation kept from Perspective 3D: switching back is reversible.
    install({ ...SAVED, presentation: { ...PERSPECTIVE, kind: 'diagram' } });
    await setDiagramFoldPresentation('s', 'perspective');
    expect(asked()).toEqual(SAVED);
  });

  it('writes no presentation when Diagram is asked of a step never shown in Perspective 3D', async () => {
    install(SHOWN);
    await setDiagramFoldPresentation('s', 'diagram');
    expect(capture).not.toHaveBeenCalled();
  });

  it('restarts a spread under a Diagram kept from Perspective 3D at the shared scale', async () => {
    const away: DiagramCpRender = {
      ...SAVED,
      spread: { ...DEFAULT_CONNECTED_SPREAD, version: 2 },
      presentation: { ...PERSPECTIVE, kind: 'diagram' },
    };
    // Spread Layers turned off and on; Default chosen again after another kind.
    const turnedOn = spreadFoldRender(spreadFoldRender(away, { verb: 'spread-layers' }), {
      verb: 'spread-layers',
    });
    const chosen = spreadFoldRender(
      spreadFoldRender(away, { verb: 'spread-kind', kind: 'affine' }),
      { verb: 'spread-kind', kind: 'connected' }
    );
    for (const restarted of [turnedOn, chosen]) {
      expect(restarted).toEqual({ ...away, spread: { ...DEFAULT_CONNECTED_SPREAD, version: 3 } });
      install(restarted);
      await setDiagramFoldPresentation('s', 'perspective');
      expect(asked()).toEqual({ ...restarted, presentation: PERSPECTIVE });
    }
  });

  it('puts a Default spread back to version 1 when Reset leaves it no presentation', () => {
    const away: DiagramCpRender = {
      ...FLAT,
      rotationDeg: 90,
      spread: { ...DEFAULT_CONNECTED_SPREAD, version: 2 },
      presentation: { ...PERSPECTIVE, kind: 'diagram' },
    };
    expect(posedFoldRender(away, 'reset')).toEqual({ ...FLAT, spread: DEFAULT_CONNECTED_SPREAD });
  });
});

describe('a Fold step’s pose verbs (D17)', () => {
  const build = (state: Partial<Parameters<typeof buildDiagramFoldStepPoseActions>[0]> = {}) => {
    const pose = vi.fn();
    const actions = buildDiagramFoldStepPoseActions(
      {
        render: FLAT,
        carriesUnknownAnnotations: false,
        capturing: false,
        readOnly: false,
        ...state,
      },
      { t, pose }
    );
    return { actions, pose };
  };

  it('turns a flat fold a quarter either way, over, and back, each by its verb', () => {
    const { actions, pose } = build({ render: { ...FLAT, rotationDeg: 90 } });
    expect(actions.map((action) => action.id)).toEqual([
      'rotate-left',
      'rotate-right',
      'turn-over',
      'reset',
    ]);
    for (const action of actions) action.run();
    expect(pose.mock.calls.map(([verb]) => verb)).toEqual([
      'rotate-left',
      'rotate-right',
      'turn-over',
      'reset',
    ]);
  });

  it('turns a crease pattern but leaves its side to the Front | Back field', () => {
    expect(build({ render: PATTERN }).actions.map((action) => action.id)).toEqual([
      'rotate-left',
      'rotate-right',
      'reset',
    ]);
  });

  // Its Reset Pose is Pose's own toolbar's, held at the state's default view, which only Pose's view reads: here it
  // could not be held there, and would be offered where it changes nothing (review of the 3D Diagram branch).
  it('offers a 3D state its other side, named as a linked pattern’s 3D picture names it, and no quarter turn or Reset', () => {
    const { actions, pose } = build({ render: SPATIAL });
    expect(actions.map((action) => [action.id, action.label, action.disabled])).toEqual([
      ['turn-over', 'View From the Other Side', false],
    ]);
    actions[0]!.run();
    expect(pose).toHaveBeenCalledWith('turn-over');
  });

  it('holds every verb while a capture runs, on a read-only diagram, and over a newer build’s marks', () => {
    for (const state of [
      { capturing: true },
      { readOnly: true },
      { carriesUnknownAnnotations: true },
    ]) {
      expect(build(state).actions.every((action) => action.disabled && action.hint)).toBe(true);
    }
    // Reset has nothing to do from the start.
    expect(build().actions.find((action) => action.id === 'reset')).toMatchObject({
      disabled: true,
    });
  });

  it('offers Reset exactly when it would change the picture', () => {
    const renders: DiagramCpRender[] = [
      FLAT,
      { ...FLAT, rotationDeg: 90 },
      { ...FLAT, side: 'back' },
      PATTERN,
      { ...PATTERN, rotationDeg: 0 },
      { ...PATTERN, side: 'back' },
      { ...PATTERN, rotationDeg: 0, side: 'back' },
    ];
    for (const render of renders) {
      const reset = build({ render }).actions.find((action) => action.id === 'reset');
      expect(reset?.disabled, JSON.stringify(render)).toBe(
        JSON.stringify(posedFoldRender(render, 'reset')) === JSON.stringify(render)
      );
    }
  });
});
