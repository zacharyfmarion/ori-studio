import { describe, expect, it } from 'vitest';
import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import type { DiagramCpRender } from '../document/diagramDocument';
import { appliedViewOf, withAppliedView } from './applyView';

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
/** A model stood on its side: a quarter turn about x. */
const ON_ITS_SIDE = [1, 0, 0, 0, 0, -1, 0, 1, 0] as const;

describe('taking another step’s view', () => {
  it('takes a 3D camera’s direction, keeping the step’s own zoom, side and spread', () => {
    const view: DiagramCpRender = {
      mode: 'folded-3d',
      camera: { yaw: 2, pitch: 0.5, zoom: 3, orient: ON_ITS_SIDE },
      side: 'back',
    };
    expect(withAppliedView(SPATIAL, view)).toEqual({
      ...SPATIAL,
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

  it('takes a flat fold’s side and turn, keeping its layer order and spread', () => {
    const view: DiagramCpRender = {
      mode: 'folded-flat',
      side: 'back',
      rotationDeg: 135,
      foldCase: 1,
    };
    expect(withAppliedView(FLAT, view)).toEqual({ ...FLAT, side: 'back', rotationDeg: 135 });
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
      expect(withAppliedView(stale, view)).toEqual({ ...stale, side: 'back', rotationDeg: 60 });
    }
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
