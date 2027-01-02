import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AFFINE_SPREAD,
  DEFAULT_CONNECTED_SPREAD,
  DEFAULT_DEPTH_SPREAD,
} from '../../cp-workspace/folded/layerSpreadSettings';
import type { DiagramCpRender } from '../document/diagramDocument';
import {
  appliedLightOf,
  appliedViewOf,
  viewHeldBy,
  lightAlike,
  spreadAlike,
  withAppliedView,
  withSpreadOf,
} from './applyView';

/** A flat fold presented in Perspective: drawn so only while its layers are spread connected. */
const PERSPECTIVE = {
  kind: 'perspective',
  camera: { yaw: 0, pitch: 0, zoom: 1 },
  orderSide: 'front',
} as const;

const SPATIAL: DiagramCpRender = {
  mode: 'folded-3d',
  camera: { yaw: 0.2, pitch: -0.4, zoom: 1.5 },
  side: 'front',
  spread: { kind: 'spatial', version: 1, amount: 0.3 },
};
const FLAT: DiagramCpRender = {
  mode: 'folded-flat',
  side: 'front',
  rotationDeg: 30,
  foldCase: 3,
  spread: { kind: 'affine', amount: 0.4 } as never,
};
const PATTERN: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 90 };
const SHAPE = { sheet: 'sk1:sheet', state: 'ss1:AAAAAA==', settled: true };
/** Simulated, folded part way, its positions kept with it. */
const SIMULATED: DiagramCpRender = {
  mode: 'simulated',
  foldPercent: 75,
  view: { yaw: 0.8, pitch: -0.9, zoom: 1.4 },
  shape: SHAPE,
};
/** A model stood on its side: a quarter turn about x. */
const ON_ITS_SIDE = [1, 0, 0, 0, 0, -1, 0, 1, 0] as const;

describe('a step’s link and a view given to it', () => {
  it('holds a step whose pattern is gone, however it is shown', () => {
    for (const render of [SPATIAL, FLAT, PATTERN])
      expect(viewHeldBy(render, 'missing')).toBe('unread');
  });

  it('asks a folded step whose pattern changed for a Refresh, and no crease pattern', () => {
    expect(viewHeldBy(SPATIAL, 'stale')).toBe('needs-refresh');
    expect(viewHeldBy(FLAT, 'stale')).toBe('needs-refresh');
    expect(viewHeldBy(PATTERN, 'stale')).toBeNull();
  });

  it('holds nothing while the link is current, or cannot be told yet', () => {
    for (const render of [SPATIAL, FLAT, PATTERN, SIMULATED])
      for (const link of ['current', 'unknown', null] as const)
        expect(viewHeldBy(render, link)).toBeNull();
  });

  it('sends a simulated step whose model only Pose has to Pose, and at 0% to a Refresh', () => {
    const without = { ...SIMULATED, shape: undefined } as DiagramCpRender;
    const another = { ...SIMULATED, shape: { ...SHAPE, more: 1 } } as DiagramCpRender;
    const flat = { ...without, foldPercent: 0 } as DiagramCpRender;
    // Saved before positions were kept, or by another build: nothing here to draw it from.
    expect(viewHeldBy(without, 'current')).toBe('needs-pose');
    expect(viewHeldBy(another, 'current')).toBe('needs-pose');
    // Its creases changed: its positions are of another sheet.
    expect(viewHeldBy(SIMULATED, 'stale')).toBe('needs-pose');
    // The flat sheet is drawn from the creases, by a Refresh where they changed.
    expect(viewHeldBy(flat, 'current')).toBeNull();
    expect(viewHeldBy(flat, 'stale')).toBe('needs-refresh');
    expect(viewHeldBy({ ...another, foldPercent: 0 } as DiagramCpRender, 'current')).toBe(
      'needs-refresh'
    );
    expect(viewHeldBy(SIMULATED, 'missing')).toBe('unread');
  });

  it('holds nothing Pose’s simulator shows, which has the model, but a step whose pattern is gone', () => {
    const without = { ...SIMULATED, shape: undefined } as DiagramCpRender;
    for (const render of [SIMULATED, without])
      for (const link of ['current', 'stale', 'unknown'] as const)
        expect(viewHeldBy(render, link, true)).toBeNull();
    expect(viewHeldBy(SIMULATED, 'missing', true)).toBe('unread');
  });
});

describe('taking another step’s view', () => {
  it('takes a 3D camera’s direction and the view’s spread, keeping the step’s own zoom and side', () => {
    const view: DiagramCpRender = {
      mode: 'folded-3d',
      camera: { yaw: 2, pitch: 0.5, zoom: 3, orient: ON_ITS_SIDE },
      side: 'back',
      spread: { kind: 'spatial', version: 1, amount: 0.8 },
    };
    expect(withAppliedView(SPATIAL, view)).toEqual({
      ...SPATIAL,
      camera: { yaw: 2, pitch: 0.5, zoom: 1.5, orient: ON_ITS_SIDE },
      spread: { kind: 'spatial', version: 1, amount: 0.8 },
    });
    // A view whose layers are not spread leaves the step’s unspread too.
    const { spread: _spread, ...unspread } = view;
    const { spread: _own, ...expected } = SPATIAL;
    expect(withAppliedView(SPATIAL, unspread)).toEqual({
      ...expected,
      camera: { yaw: 2, pitch: 0.5, zoom: 1.5, orient: ON_ITS_SIDE },
    });
  });

  it('drops the step’s own orient for a view with none', () => {
    const oriented: DiagramCpRender = {
      ...SPATIAL,
      camera: { yaw: 0, pitch: 0, zoom: 1, orient: ON_ITS_SIDE },
    } as DiagramCpRender;
    const view: DiagramCpRender = {
      mode: 'folded-3d',
      camera: { yaw: 1, pitch: 0, zoom: 1 },
      side: 'front',
    };
    const applied = withAppliedView(oriented, view);
    expect(applied?.mode === 'folded-3d' && applied.camera).toEqual({ yaw: 1, pitch: 0, zoom: 1 });
  });

  it('takes a flat fold’s side, turn and spread, keeping its own layer order', () => {
    const view: DiagramCpRender = {
      mode: 'folded-flat',
      side: 'back',
      rotationDeg: 135,
      foldCase: 1,
      spread: DEFAULT_DEPTH_SPREAD,
    };
    expect(withAppliedView(FLAT, view)).toEqual({
      ...FLAT,
      side: 'back',
      rotationDeg: 135,
      spread: DEFAULT_DEPTH_SPREAD,
    });
    const { spread: _spread, ...unspread } = view;
    const { spread: _own, ...expected } = FLAT;
    expect(withAppliedView(FLAT, unspread)).toEqual({
      ...expected,
      side: 'back',
      rotationDeg: 135,
    });
  });

  it('takes a crease pattern’s turn, side and Flip creases, all its render holds', () => {
    const view: DiagramCpRender = {
      mode: 'crease-pattern',
      rotationDeg: 45,
      side: 'back',
      flipCreases: true,
    };
    expect(withAppliedView(PATTERN, view)).toEqual(view);
    expect(
      withAppliedView(
        { ...PATTERN, side: 'back', flipCreases: true },
        {
          mode: 'crease-pattern',
          rotationDeg: 0,
        }
      )
    ).toEqual({ mode: 'crease-pattern', rotationDeg: 0 });
  });

  it('takes a simulated step’s camera direction, keeping the step’s own zoom, fold % and positions', () => {
    const view: DiagramCpRender = {
      mode: 'simulated',
      foldPercent: 20,
      view: { yaw: 2, pitch: 0.5, zoom: 3, orient: ON_ITS_SIDE },
      shape: { ...SHAPE, state: 'ss1:AACAPw==' },
    };
    expect(withAppliedView(SIMULATED, view)).toEqual({
      ...SIMULATED,
      view: { yaw: 2, pitch: 0.5, zoom: 1.4, orient: ON_ITS_SIDE },
    });
    // Another way of showing it: neither gives the other a view.
    expect(withAppliedView(SIMULATED, SPATIAL)).toBeNull();
    expect(withAppliedView(SPATIAL, view)).toBeNull();
  });

  it('takes none onto a step shown another way, or drawn in Perspective', () => {
    expect(withAppliedView(FLAT, SPATIAL)).toBeNull();
    expect(withAppliedView(SPATIAL, PATTERN)).toBeNull();
    expect(withAppliedView(PATTERN, FLAT)).toBeNull();
    const perspective = {
      ...FLAT,
      spread: DEFAULT_CONNECTED_SPREAD,
      presentation: PERSPECTIVE,
    } as DiagramCpRender;
    expect(withAppliedView(perspective, FLAT)).toBeNull();
  });

  it('takes a flat view onto a fold a Perspective presentation was left on, unspread or spread another way', () => {
    const view: DiagramCpRender = {
      mode: 'folded-flat',
      side: 'back',
      rotationDeg: 60,
      foldCase: 1,
    };
    const { spread: _spread, ...unspread } = FLAT;
    for (const stale of [
      { ...unspread, presentation: PERSPECTIVE },
      { ...FLAT, presentation: PERSPECTIVE },
    ] as DiagramCpRender[]) {
      expect(withAppliedView(stale, view)).toEqual({
        ...unspread,
        presentation: PERSPECTIVE,
        side: 'back',
        rotationDeg: 60,
      });
    }
  });

  it('puts a Perspective presentation left on the step back to Diagram for a Default spread it takes', () => {
    const view: DiagramCpRender = {
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 60,
      foldCase: 1,
      spread: DEFAULT_CONNECTED_SPREAD,
    };
    const stale = { ...FLAT, presentation: PERSPECTIVE } as DiagramCpRender;
    // Drawn as the view is, flat: its kept camera and order side its own.
    expect(withAppliedView(stale, view)).toEqual({
      ...FLAT,
      rotationDeg: 60,
      spread: DEFAULT_CONNECTED_SPREAD,
      presentation: { ...PERSPECTIVE, kind: 'diagram' },
    });
  });
});

describe('the layer spread a view brings', () => {
  const flatWith = (spread?: unknown): DiagramCpRender =>
    ({ ...FLAT, ...(spread ? { spread } : {}) }) as DiagramCpRender;

  it('copies a flat spread of each kind whole, every value as it is', () => {
    const { spread: _own, ...unspread } = FLAT;
    const reveal = { ...DEFAULT_CONNECTED_SPREAD, amount: 0.5, reveal: [-0.6, 0.8] };
    for (const spread of [
      DEFAULT_DEPTH_SPREAD,
      { ...DEFAULT_DEPTH_SPREAD, amount: 0.07, toward: 'up-left' },
      DEFAULT_AFFINE_SPREAD,
      { ...DEFAULT_AFFINE_SPREAD, keep: 'bottom', skew: 0.4, axisDeg: 12 },
      reveal,
    ]) {
      expect(withSpreadOf(FLAT, flatWith(spread))).toEqual({ ...unspread, spread });
    }
  });

  it('turns the step’s spread on, off, or to the view’s, in 3D and flat', () => {
    const { spread: _flat, ...flatUnspread } = FLAT;
    const { spread: _spatial, ...spatialUnspread } = SPATIAL;
    expect(withSpreadOf(flatUnspread, FLAT)).toEqual(FLAT);
    expect(withSpreadOf(FLAT, flatUnspread)).toEqual(flatUnspread);
    expect(withSpreadOf(spatialUnspread, SPATIAL)).toEqual(SPATIAL);
    expect(withSpreadOf(SPATIAL, spatialUnspread)).toEqual(spatialUnspread);
  });

  it('leaves a crease pattern, and a render shown another way, as they are', () => {
    expect(withSpreadOf(PATTERN, FLAT)).toBe(PATTERN);
    expect(withSpreadOf(FLAT, SPATIAL)).toBe(FLAT);
    expect(withSpreadOf(SPATIAL, FLAT)).toBe(SPATIAL);
  });

  it('keeps the step’s own presentation, drawn as the view is', () => {
    const diagramPresentation = { ...PERSPECTIVE, kind: 'diagram' } as const;
    const kept = { ...FLAT, presentation: diagramPresentation } as DiagramCpRender;
    expect(withSpreadOf(kept, flatWith(DEFAULT_CONNECTED_SPREAD))).toEqual({
      ...kept,
      spread: DEFAULT_CONNECTED_SPREAD,
    });
  });

  it('tells two renders’ spreads alike: one spread, or none on either', () => {
    const { spread: _flat, ...flatUnspread } = FLAT;
    const { spread: _spatial, ...spatialUnspread } = SPATIAL;
    expect(spreadAlike(FLAT, flatWith({ amount: 0.4, kind: 'affine' }))).toBe(true);
    expect(spreadAlike(FLAT, flatWith(DEFAULT_AFFINE_SPREAD))).toBe(false);
    expect(spreadAlike(FLAT, flatUnspread)).toBe(false);
    expect(spreadAlike(flatUnspread, flatUnspread)).toBe(true);
    expect(spreadAlike(SPATIAL, { ...SPATIAL, camera: { yaw: 1, pitch: 0, zoom: 1 } })).toBe(true);
    expect(
      spreadAlike(SPATIAL, { ...SPATIAL, spread: { kind: 'spatial', version: 1, amount: 0.31 } })
    ).toBe(false);
    expect(spreadAlike(SPATIAL, spatialUnspread)).toBe(false);
    expect(spreadAlike(PATTERN, flatUnspread)).toBe(true);
    expect(spreadAlike(PATTERN, FLAT)).toBe(false);
  });

  // A spread's version says what its Amount means (`implementation-plans/spread-equal-opening.md`).
  it('copies a spread with its version, so the step draws the Amount as the view does', () => {
    const shared = { ...DEFAULT_CONNECTED_SPREAD, version: 3 } as const;
    const older = flatWith(DEFAULT_CONNECTED_SPREAD);
    expect(withSpreadOf(older, flatWith(shared))).toEqual(flatWith(shared));
    // The same Amount at another version is another spread: Apply still has work to do.
    expect(spreadAlike(older, flatWith(shared))).toBe(false);
    // A Perspective presentation left behind goes back to Diagram, the version the view's.
    const stale = { ...FLAT, presentation: PERSPECTIVE } as DiagramCpRender;
    expect(withSpreadOf(stale, flatWith(shared))).toEqual({
      ...FLAT,
      spread: shared,
      presentation: { ...PERSPECTIVE, kind: 'diagram' },
    });
    const gained = { kind: 'spatial', version: 2, amount: 0.3 } as const;
    expect(withSpreadOf(SPATIAL, { ...SPATIAL, spread: gained })).toEqual({
      ...SPATIAL,
      spread: gained,
    });
    expect(spreadAlike(SPATIAL, { ...SPATIAL, spread: gained })).toBe(false);
  });
});

describe('what an Apply came to', () => {
  const captured = (changed: boolean) =>
    ({ status: 'captured', changed, render: FLAT, tooDetailed: false }) as never;

  it('is applied when the capture changed the step, the same view when it did not', () => {
    expect(appliedViewOf(captured(true))).toBe('applied');
    expect(appliedViewOf(captured(false))).toBe('same');
  });

  it('is not applied when the capture refused, stopped, or never ran', () => {
    expect(appliedViewOf({ status: 'discarded' } as never)).toBe('not-applied');
    expect(appliedViewOf({ status: 'failed', message: 'no' } as never)).toBe('not-applied');
    expect(appliedViewOf(null)).toBe('not-applied');
  });

  it('is refused when the step cannot take the view as it is shown now, which a Refresh sorts out', () => {
    expect(appliedViewOf({ status: 'view-refused' })).toBe('refused');
    // Simulated, its model one only Pose has: a Refresh would not do.
    expect(appliedViewOf({ status: 'view-refused', needsPose: true })).toBe('needs-pose');
  });

  it('is applied when its layer order could not be drawn and its record was flagged anew, as one undo step', () => {
    const attention = { reason: 'constraints', count: 2 } as never;
    expect(appliedViewOf({ status: 'needs-attention', attention, changed: true })).toBe('applied');
    // Flagged so already: nothing was recorded.
    expect(appliedViewOf({ status: 'needs-attention', attention, changed: false })).toBe(
      'not-applied'
    );
  });
});

describe('the light a view brings (diagram-step-light D9)', () => {
  const OWN = { enabled: true, azimuth: 0, elevation: 90, strength: 0.5 };

  it('gives a 3D view’s light with it: the step’s own, Off included, or the diagram’s', () => {
    expect(appliedLightOf(SPATIAL, OWN)).toBe(OWN);
    expect(appliedLightOf(SPATIAL, { ...OWN, enabled: false })).toEqual({ ...OWN, enabled: false });
    expect(appliedLightOf(SPATIAL, null)).toBeNull();
    expect(appliedLightOf(SIMULATED, OWN)).toBe(OWN);
    expect(appliedLightOf(SIMULATED, null)).toBeNull();
  });

  it('leaves the light of a step given a view not drawn lit as it is', () => {
    expect(appliedLightOf(FLAT, OWN)).toBeUndefined();
    expect(appliedLightOf(PATTERN, OWN)).toBeUndefined();
  });

  it('says a step lit alike by value, the diagram’s by none, and any light by undefined', () => {
    expect(lightAlike(OWN, { ...OWN })).toBe(true);
    expect(lightAlike(OWN, { ...OWN, strength: 0.6 })).toBe(false);
    expect(lightAlike(null, null)).toBe(true);
    // A light of its own the same as the diagram's is still not following it.
    expect(lightAlike(OWN, null)).toBe(false);
    expect(lightAlike(null, OWN)).toBe(false);
    expect(lightAlike(OWN, undefined)).toBe(true);
  });
});
