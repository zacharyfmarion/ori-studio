/**
 * The Hold still pin as Edit's Layer order hosts ask for it
 * (`implementation-plans/hold-still-face.md`, D2–D5 and build decision 8):
 * which requests offer it, held where, resting at which turn, and what of
 * an Apply after it moved reaches the store. The rest turn is checked
 * against the dialog's own model: a pick, then Apply, lands a figure at
 * Rotation 0°. The landings themselves, through the store and the kernel,
 * are `foldSelectionWithLayerOrder.test.ts`'s.
 */
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import {
  IDENTITY_FOLDED_PLACEMENT,
  type OristudioCpFoldedFigureEntry,
  type OristudioCpFoldedFigureModel,
  type OristudioCpFoldedFigureSnapshot,
  type OristudioCpFoldedPaperScene,
  type OristudioCpFoldSource,
} from '../../engine/oristudioCpTypes';
import { exportLayerOrderRequest } from '../export/exportLayerOrderRequest';
import {
  foldImportLayerOrderRequest,
  type FoldImportView,
} from '../../fold/io/foldImportLayerOrder';
import { foldAdjustOrderRequest } from '../../fold/order/adjustOrderRequest';
import type { LayerOrderDialogOutcome } from '../../layer-order/dialog/layerOrderDialogGateway';
import { layerOrderRequestInit } from '../../layer-order/dialog/layerOrderDialogInit';
import { FAKE_LAYER_ORDER_SOURCE } from '../../layer-order/engine/layerOrderEngine.fixtures';
import {
  HOLDS,
  dispatch,
  lastOf,
  openFactsOf,
  opened,
} from '../../layer-order/model/layerOrderModel.fixtures';
import type { LayerOrderAction } from '../../layer-order/model/layerOrderState';
import type {
  LayerOrderHeldAnswer,
  LayerOrderRequest,
} from '../../lib/layerOrder/layerOrderRequest';
import { twoConstraintRecord } from '../../lib/layerOrder/layerOrderRecord.fixtures';
import { DEFAULT_FOLDED_MODEL } from '../../lib/orieditaNativeMetadata';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import type { OristudioCpFigureLayerOrderOpening } from '../../store/workspaceStore/types';
import type { HeldFaceRow } from '../held/heldFaceRow';
import {
  editHeldPin,
  figureRotationForTurn,
  foldedFigureLayerOrderRequest,
  heldLandingOf,
  withHeldPin,
  type EditFigureView,
} from './openFoldedFigureLayerOrder';
import { selectionLayerOrderRequest } from './foldSelectionWithLayerOrder';

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;

const SOURCE: OristudioCpFoldSource = {
  segments: [],
  starting_face_id: 1,
  aux_segments: [],
  digest: '0123456789abcdef',
};
const SHOWN = {
  schema_version: 3,
  flipped: false,
  faces: [],
  subfaces: [],
} as unknown as OristudioCpFoldedPaperScene;
const SPOT = { x: 10, y: 20 };

function model(
  state: OristudioCpFoldedFigureModel['state'] = 'Front0'
): OristudioCpFoldedFigureModel {
  return { ...DEFAULT_FOLDED_MODEL, state };
}

/** Edit's canvas, turned `cameraRotation` radians. */
function view(cameraRotation = 0): EditFigureView {
  return {
    display: DEFAULT_PAPER_STYLE,
    cameraRotation,
    lineStyle: 'color',
    lineWidth: 1,
    foldAngleDisplay: 'opacity',
  };
}

/** A flat figure turned `rotation` on the canvas, showing the side `side`. */
function figure(
  rotation = 0,
  side: OristudioCpFoldedFigureModel['state'] = 'Front0'
): OristudioCpFoldedFigureEntry {
  return {
    id: 'generated-1',
    title: 'Folded model 1',
    handle: 3,
    sourceKind: 'generated-from-current-cp',
    sourceCpRevision: 0,
    startingFaceId: 1,
    displayStyle: 'Paper5',
    status: 'ready',
    placement: { ...IDENTITY_FOLDED_PLACEMENT, rotation },
    snapshot: { model: model(side) } as OristudioCpFoldedFigureSnapshot,
    renderSnapshot: null,
    sourceBounds: null,
    sourceFingerprint: null,
    sourceLineIds: [1, 2],
    error: null,
  };
}

type FigureOpening = Extract<OristudioCpFigureLayerOrderOpening, { status: 'ready' }>;

/** What the store opens a live figure's dialog on: its fold's source and scene, with the model it folds with. */
function opening(side: OristudioCpFoldedFigureModel['state'] = 'Front0'): FigureOpening {
  return {
    status: 'ready',
    source: SOURCE,
    shown: SHOWN,
    model: model(side),
    release: async () => {},
  };
}

const PICKED: HeldFaceRow = { held: 'picked', canPick: true, spot: SPOT };
const MIDDLE: HeldFaceRow = { held: 'middle', canPick: true, spot: null };
const OWN_FACE: HeldFaceRow = { held: 'own-face', canPick: true, spot: null };

/** The angle `radians` names, in (−π, π]. */
const angleOf = (radians: number) => Math.atan2(Math.sin(radians), Math.cos(radians));

describe('a figure’s Layer order request (build decision 8)', () => {
  it.each([
    ['its sheet’s picked spot', PICKED, SPOT],
    ['no spot: the middle of the paper', MIDDLE, null],
    ['no spot: a figure saved before held faces, which keeps its face', OWN_FACE, null],
  ] as const)('offers the pin, held by %s', (_what, row, spot) => {
    const request = foldedFigureLayerOrderRequest(
      figure(),
      opening(),
      view(Math.PI / 4),
      null,
      row
    );
    expect(request.held).toEqual({ spot, restTurnDeg: 45 });
  });

  it('offers none for a 3D figure, which has no row, nor for one whose row cannot pick', () => {
    expect(
      foldedFigureLayerOrderRequest(figure(), opening(), view(), null, null)
    ).not.toHaveProperty('held');
    for (const reason of ['no-sheet', 'not-ready', 'blocked', 'no-index'] as const) {
      const row: HeldFaceRow = { held: 'picked', canPick: false, reason, spot: SPOT };
      expect(
        foldedFigureLayerOrderRequest(figure(), opening(), view(), null, row),
        reason
      ).not.toHaveProperty('held');
    }
  });

  it('rests at Rotation 0°: the canvas’s own turn, however the figure is turned now', () => {
    const request = foldedFigureLayerOrderRequest(
      figure(Math.PI / 2),
      opening(),
      view(Math.PI / 4),
      null,
      MIDDLE
    );
    expect(request.look.turnDeg).toBe(135);
    expect(request.held?.restTurnDeg).toBe(45);
    expect(angleOf(figureRotationForTurn(request.held!.restTurnDeg, Math.PI / 4))).toBeCloseTo(
      0,
      12
    );
    // A figure at Rotation 0° opens at the very turn it would rest at.
    for (const camera of [0, Math.PI / 4, -Math.PI / 3, 0.3, (3 * Math.PI) / 2]) {
      const atRest = foldedFigureLayerOrderRequest(
        figure(0),
        opening(),
        view(camera),
        null,
        MIDDLE
      );
      expect(atRest.held?.restTurnDeg, `camera ${camera}`).toBe(atRest.look.turnDeg);
    }
  });
});

describe('a selection’s Layer order request (build decision 8)', () => {
  const selection = (heldAt: { x: number; y: number } | null) => ({
    ...opening(),
    lineIds: [1, 2],
    press: { revision: 0, loadSerial: 1, epoch: 0 },
    figure: { sourceCpRevision: 0, provenance: {}, appearance: undefined },
    heldAt,
  });
  const REGION = { paper: [[{ x: 0, y: 0 }]], auxSegments: [] };

  it('on one sheet, offers the pin held where its source is, resting at Rotation 0°, not where a new figure is placed', () => {
    // Placed upright on a canvas turned 30°: the look's turn is 0, the rest turn the canvas's.
    const request = selectionLayerOrderRequest(
      selection(SPOT),
      view(Math.PI / 6),
      -Math.PI / 6,
      t,
      REGION
    );
    expect(request.look.turnDeg).toBe(0);
    expect(request.held).toEqual({ spot: SPOT, restTurnDeg: 30 });
    expect(selectionLayerOrderRequest(selection(null), view(), 0, t, REGION).held).toEqual({
      spot: null,
      restTurnDeg: 0,
    });
  });

  it('on no one sheet, offers none: such a fold keys no spot (decision 6)', () => {
    expect(selectionLayerOrderRequest(selection(null), view(), 0, t, null)).not.toHaveProperty(
      'held'
    );
  });
});

describe('the pin, with no Rotate', () => {
  it('is never offered: a held face always hands a turn back', () => {
    const request = foldedFigureLayerOrderRequest(figure(), opening(), view(), null, null);
    expect(
      withHeldPin({ ...request, rotate: false }, editHeldPin(SPOT, view()))
    ).not.toHaveProperty('held');
    expect(withHeldPin(request, editHeldPin(SPOT, view()))).toMatchObject({ held: { spot: SPOT } });
    expect(withHeldPin(request, null)).toBe(request);
  });
});

describe('an Apply after the pin moved, as the store lands it', () => {
  const HELD: LayerOrderHeldAnswer = {
    spot: SPOT,
    startingFaceId: 2,
    sideChanged: true,
    relations: Uint32Array.of(0, 1),
  };
  const APPLIED = {
    record: twoConstraintRecord(),
    relations: Uint32Array.of(0, 1),
    source: FAKE_LAYER_ORDER_SOURCE,
  };

  it('is the dialog’s held answer with the Apply’s turn, in the new fold’s terms', () => {
    expect(heldLandingOf({ kind: 'applied', applied: APPLIED, turnDeg: 45, held: HELD })).toEqual({
      ...HELD,
      turnDeg: 45,
    });
  });

  it('is nothing for any other answer', () => {
    const others: LayerOrderDialogOutcome[] = [
      { kind: 'applied', applied: APPLIED, turnDeg: 45 },
      { kind: 'unchanged', turnDeg: 45 },
      { kind: 'cancelled' },
      { kind: 'busy' },
      { kind: 'unavailable' },
    ];
    for (const outcome of others) expect(heldLandingOf(outcome), outcome.kind).toBeUndefined();
  });
});

/**
 * The dialog's model opened on a host's request as the dialog opens it
 * (`useLayerOrderDialog`), the faces' poses its fixture's; the pin pressed,
 * face `face` picked, then `then`, then Apply: the turn it hands back.
 */
function appliedTurnAfterPick(
  request: LayerOrderRequest,
  face: number,
  then: LayerOrderAction[] = []
): number {
  const init = {
    ...layerOrderRequestInit(request),
    side: request.look.side,
    turnDeg: request.look.turnDeg,
  };
  let { state } = opened(openFactsOf({ holds: HOLDS }), init);
  const actions: LayerOrderAction[] = [
    { type: 'hold_armed', on: true },
    { type: 'face_picked', face, origin: 'pattern' },
    ...then,
  ];
  for (const action of actions) state = dispatch(state, action).state;
  const apply = lastOf(dispatch(state, { type: 'apply', at: 5_000 }).effects, 'apply');
  expect(apply.result).toMatchObject({ held: { face } });
  return apply.turnDeg!;
}

describe('the rest turn, through the dialog’s model', () => {
  // Faces of the model fixture with a pose: one shown from the back, two from the front.
  const FACES = [1, 2, 6];
  const CAMERAS = [0, Math.PI / 4, -Math.PI / 3, 0.3, (3 * Math.PI) / 2];

  it('lands a figure picked anew at Rotation 0°, whichever way the canvas, the figure and the face are turned', () => {
    for (const side of ['Front0', 'Back1'] as const) {
      for (const camera of CAMERAS) {
        const request = foldedFigureLayerOrderRequest(
          figure(1, side),
          opening(side),
          view(camera),
          null,
          MIDDLE
        );
        for (const face of FACES) {
          const rotation = figureRotationForTurn(appliedTurnAfterPick(request, face), camera);
          // Within the rows' two decimals of a degree.
          expect(
            Math.abs(angleOf(rotation)),
            `${side}, camera ${camera}, face ${face}`
          ).toBeLessThan(1e-4);
        }
      }
    }
  });

  it('and a Rotate Right after the pick lands it a step clockwise from there', () => {
    for (const side of ['Front0', 'Back1'] as const) {
      for (const camera of CAMERAS) {
        const request = foldedFigureLayerOrderRequest(
          figure(1, side),
          opening(side),
          view(camera),
          null,
          MIDDLE
        );
        const turn = appliedTurnAfterPick(request, 1, [{ type: 'turned', direction: 'right' }]);
        expect(
          angleOf(figureRotationForTurn(turn, camera)),
          `${side}, camera ${camera}`
        ).toBeCloseTo(Math.PI / 12, 4);
      }
    }
  });
});

describe('no host but Edit’s offers the pin', () => {
  const FOLD_VIEW: FoldImportView = {
    style: DEFAULT_PAPER_STYLE,
    lineStyle: 'color',
    lineWidth: 2,
    foldAngleDisplay: 'opacity',
  };
  const LOOK = { side: 'front', turn_deg: 0 } as const;

  it('Fold’s Import CP and Adjust order, the crease export’s figure and the Share card’s', () => {
    const requests: LayerOrderRequest[] = [
      foldImportLayerOrderRequest(
        {
          request: { kind: 'sample', sample: 'waterbomb-base' },
          opening: { source: SOURCE, shown: SHOWN, look: LOOK },
        },
        FOLD_VIEW
      ),
      foldAdjustOrderRequest({ source: SOURCE, shown: SHOWN, look: LOOK }, FOLD_VIEW),
      ...(['crease_export', 'share_card'] as const).map((surface) =>
        exportLayerOrderRequest({
          surface,
          source: FAKE_LAYER_ORDER_SOURCE,
          shown: SHOWN,
          region: null,
          record: null,
          style: DEFAULT_PAPER_STYLE,
          side: 'Front0',
          turnDeg: 0,
          xray: false,
          lineStyle: 'color',
          lineWidth: 2,
          foldAngleDisplay: 'color',
          name: 'Kabuto',
        })
      ),
    ];
    for (const request of requests) expect(request, request.surface).not.toHaveProperty('held');
  });
});
