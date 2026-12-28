import { describe, expect, it } from 'vitest';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import type { LayerOrderApplied } from '../../lib/layerOrder/layerOrderRequest';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import type { FoldAdjustOrderOpening } from '../engine/foldEngineIoWire';
import type { FoldImportView } from '../io/foldImportLayerOrder';
import { collapseLayerOrderAnswer, collapseLayerOrderRequest } from './creaseCollapseLayerOrder';

/** Edit layer order…: what a Collapse's review asks the Layer order dialog, and what of its answer the step takes. */
const SHOWN = { flipped: false, subfaces: [], faces: [] } as unknown as OristudioCpFoldedPaperScene;
const OPENING: FoldAdjustOrderOpening = {
  source: { segments: [], starting_face_id: 1, aux_segments: [], digest: '0123456789abcdef' },
  shown: SHOWN,
  look: { side: 'front', turn_deg: 0 },
};
const VIEW: FoldImportView = {
  style: DEFAULT_PAPER_STYLE,
  lineStyle: 'color',
  lineWidth: 2,
  foldAngleDisplay: 'opacity',
};

describe('The Layer order request of Edit layer order…', () => {
  it('opens on the order on screen as Adjust order opens a state: no record, no Rotate, nothing held', () => {
    const request = collapseLayerOrderRequest(OPENING, VIEW);
    expect(request).toMatchObject({
      surface: 'fold_collapse',
      record: null,
      shown: SHOWN,
      rotate: false,
    });
    expect(request.source.digest).toBe('0123456789abcdef');
    expect(request).not.toHaveProperty('fixed');
  });

  it('takes Apply’s relations and digest, an Apply that changed nothing as the order on screen, and nothing from any other answer', () => {
    const relations = Uint32Array.from([1, 0]);
    const applied = { relations, source: { digest: 'cafe' } } as unknown as LayerOrderApplied;
    expect(collapseLayerOrderAnswer({ kind: 'applied', applied })).toEqual({
      kind: 'chosen',
      digest: 'cafe',
      relations,
    });
    expect(collapseLayerOrderAnswer({ kind: 'unchanged' })).toEqual({ kind: 'shown' });
    for (const outcome of [
      { kind: 'cancelled' },
      { kind: 'busy' },
      { kind: 'unavailable' },
    ] as const)
      expect(collapseLayerOrderAnswer(outcome), outcome.kind).toEqual({ kind: 'none' });
  });
});
