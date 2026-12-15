import { describe, expect, it } from 'vitest';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import type { LayerOrderApplied } from '../../lib/layerOrder/layerOrderRequest';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import type { FoldCompletionChoice, FoldOp } from '../document/foldSequenceDocument';
import type { FoldOrderOpening } from '../engine/foldEngineIoWire';
import type { FoldImportView } from '../io/foldImportLayerOrder';
import { foldOrderAnswer, foldOrderConstrainOffer, foldOrderRequest } from './foldOrderConstraints';

/** Add constraints…: what the chooser asks the Layer order dialog, and what of its answer the step takes. */
const SHOWN = { flipped: false, subfaces: [], faces: [] } as unknown as OristudioCpFoldedPaperScene;
const OPENING: FoldOrderOpening = {
  source: { segments: [], starting_face_id: 1, aux_segments: [], digest: '0123456789abcdef' },
  shown: SHOWN,
  look: { side: 'front', turn_deg: 0 },
  fixed: [2, 0, 3, 1],
};
const VIEW: FoldImportView = {
  style: DEFAULT_PAPER_STYLE,
  lineStyle: 'color',
  lineWidth: 2,
  foldAngleDisplay: 'opacity',
};
const REVERSE = { kind: 'inside-reverse' } as unknown as FoldOp;
const COMPLETION: FoldCompletionChoice = {
  faces: [
    [0.1, 0.2],
    [0.3, 0.4],
  ],
  orders: [[0, 1, 1]],
};

describe('Add constraints…’ Layer order request', () => {
  it('opens on the order previewed with every pair the fold decided held, no record and no Rotate', () => {
    const request = foldOrderRequest(OPENING, VIEW);
    expect(request).toMatchObject({
      surface: 'fold_order',
      record: null,
      shown: SHOWN,
      rotate: false,
    });
    expect(request.fixed).toEqual(Uint32Array.from([2, 0, 3, 1]));
    expect(request.source.digest).toBe('0123456789abcdef');
  });

  it('takes Apply’s relations and digest, an Apply that changed nothing as the order previewed, and nothing from any other answer', () => {
    const relations = Uint32Array.from([1, 0]);
    const applied = { relations, source: { digest: 'cafe' } } as unknown as LayerOrderApplied;
    expect(foldOrderAnswer({ kind: 'applied', applied })).toEqual({
      kind: 'chosen',
      digest: 'cafe',
      relations,
    });
    expect(foldOrderAnswer({ kind: 'unchanged' })).toEqual({ kind: 'shown' });
    for (const outcome of [
      { kind: 'cancelled' },
      { kind: 'busy' },
      { kind: 'unavailable' },
    ] as const)
      expect(foldOrderAnswer(outcome), outcome.kind).toEqual({ kind: 'none' });
  });
});

describe('whether the chooser offers Add constraints…', () => {
  const offer = (over: Partial<Parameters<typeof foldOrderConstrainOffer>[0]>) =>
    foldOrderConstrainOffer({
      op: REVERSE,
      completion: COMPLETION,
      placed: false,
      landed: true,
      ...over,
    });

  it('opens on a landed order whose completion leaves pairs to choose', () => {
    expect(offer({})).toBe('ready');
  });

  it('keeps its place, disabled, while the order lands or leaves nothing to choose', () => {
    expect(offer({ landed: false })).toBe('landing');
    expect(offer({ op: null })).toBe('landing');
    expect(offer({ completion: undefined })).toBe('no_choice');
    expect(offer({ completion: { faces: [], orders: [] } })).toBe('no_choice');
  });

  it('is not offered in 3D, nor for a Collapse, whose order is its own', () => {
    expect(offer({ placed: true })).toBeNull();
    expect(offer({ op: { kind: 'collapse' } as unknown as FoldOp })).toBeNull();
  });
});
