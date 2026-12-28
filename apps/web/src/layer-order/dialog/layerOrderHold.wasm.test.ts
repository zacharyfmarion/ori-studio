/**
 * The Hold still pin's poses from the dialog's own session, over the built
 * Fold bridge behind the worker shell, as an Edit host asks for them
 * (`LayerOrderRequest.held`): the scenes the session draws carry what the
 * poses are read from, and give the poses Edit's own scenes give. So the pin
 * is offered on a real figure, and its previews pose what the CP kernel
 * folds (`panes/layerHoldPose.wasm.test.ts` checks those against its folds
 * from every face).
 *
 * On the pin's pleated strip and the kabuto. Skipped when either bridge has
 * not been built.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type {
  OristudioCpDocumentSummary,
  OristudioCpFoldedFigureResult,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldSource,
} from '../../engine/oristudioCpTypes';
import type { LayerOrderRequest } from '../../lib/layerOrder/layerOrderRequest';
import { layerOrderSourceOf } from '../../lib/layerOrder/layerOrderSource';
import { DEFAULT_FOLDED_MODEL } from '../../lib/orieditaNativeMetadata';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { PAPER_STYLE_POLICIES } from '../../lib/paper/paperStyleResolve';
import { createLayerOrderBridgeBackend } from '../../workers/layerOrderBridgeBackend';
import { inProcessLayerOrderWorkers } from '../engine/layerOrderEngine.fixtures';
import { LAYER_ORDER_LIMITS } from '../engine/layerOrderEngine';
import { createLayerOrderRuntime, type LayerOrderRuntime } from '../engine/layerOrderRuntime';
import { layerHoldPoses } from '../panes/layerHoldPose';
import { PLEATED_STRIP_CP } from '../panes/layerHoldPose.fixtures';
import { openLayerOrderSession } from './layerOrderSession';

const ROOT = process.cwd();
const FOLD_WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const CP_WASM = resolve(ROOT, 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
const FIXTURES = resolve(ROOT, '../../tests/fixtures');
const available = existsSync(FOLD_WASM) && existsSync(CP_WASM);

type FoldWasm = typeof import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
type CpWasm = typeof import('../../generated/oristudio-cp-wasm/oristudio_cp_wasm');

const LOOK: LayerOrderRequest['look'] = {
  style: DEFAULT_PAPER_STYLE,
  policy: PAPER_STYLE_POLICIES['folded-flat'],
  turnDeg: 0,
  side: 'front',
  xray: false,
  lineStyle: 'color',
  lineWidth: 1,
  foldAngleDisplay: 'opacity',
};

describe.skipIf(!available)(
  'the Hold still pin’s poses from the dialog’s session over the Fold bridge',
  () => {
    let fold: FoldWasm;
    let cp: CpWasm;
    let runtime: LayerOrderRuntime | null = null;

    beforeAll(async () => {
      fold = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
      fold.initSync({ module: readFileSync(FOLD_WASM) });
      cp = await import('../../generated/oristudio-cp-wasm/oristudio_cp_wasm');
      cp.initSync({ module: readFileSync(CP_WASM) });
    });

    afterEach(() => {
      runtime?.dispose();
      runtime = null;
    });

    /** A pattern folded whole as Edit folds it, from face 1: its source, and Edit's scenes of it from both sides. */
    function asEditShowsIt(document: number) {
      const summary = cp.document_summary(document) as OristudioCpDocumentSummary;
      const lines = Array.from({ length: summary.line_segments }, (_, index) => index + 1);
      const figure = cp.folded_figure_fold_selected(
        document,
        lines,
        1,
        'Order5',
        null,
        0
      ) as OristudioCpFoldedFigureResult;
      const source = cp.folded_figure_source(figure.handle, document) as OristudioCpFoldSource;
      const front = cp.folded_figure_paper_scene(
        figure.handle
      ) as OristudioCpFoldedPaperScene | null;
      cp.folded_figure_set_model(figure.handle, { ...figure.snapshot.model, state: 'Back1' });
      const back = cp.folded_figure_paper_scene(
        figure.handle
      ) as OristudioCpFoldedPaperScene | null;
      cp.free_folded_figure(figure.handle);
      cp.free_document(document);
      if (!front || !back) throw new Error('the kernel drew nothing');
      return { source: layerOrderSourceOf(source, DEFAULT_FOLDED_MODEL), front, back };
    }

    it.each([
      {
        name: 'pleated strip',
        load: () => cp.load_cp(PLEATED_STRIP_CP, 'pleated strip'),
        faces: 10,
      },
      {
        name: 'kabuto',
        load: () =>
          cp.load_fold(readFileSync(resolve(FIXTURES, 'flat-folder/kabuto.fold'), 'utf8'), ''),
        faces: 18,
      },
    ])('$name: every face posed, as Edit’s own scenes pose it', async ({ load, faces }) => {
      const { source, front, back } = asEditShowsIt(load());
      expect(source.startingFaceId).toBe(1);
      const workers = inProcessLayerOrderWorkers(() =>
        createLayerOrderBridgeBackend(new fold.FoldEngine())
      );
      runtime = createLayerOrderRuntime({ role: 'dialog', spawn: workers.spawn });
      const request: LayerOrderRequest = {
        source,
        record: null,
        look: LOOK,
        shown: front,
        held: { spot: null, restTurnDeg: 0 },
      };
      const answer = await openLayerOrderSession(runtime.engine, request, LAYER_ORDER_LIMITS.open);
      if (answer.kind !== 'ready') throw new Error(`refused: ${JSON.stringify(answer.refusal)}`);
      const { holds } = answer.open.facts;
      const edits = layerHoldPoses({ front, back }, 0)!;
      expect(holds).toHaveLength(faces);
      holds!.forEach((pose, face) => {
        const edit = edits[face]!;
        expect(pose, `face ${face}`).not.toBeNull();
        expect(pose!.side, `face ${face}`).toBe(edit.side);
        expect(pose!.paneTurnDeg, `face ${face}`).toBeCloseTo(edit.paneTurnDeg, 6);
        expect(pose!.spot.x, `face ${face}`).toBeCloseTo(edit.spot.x, 9);
        expect(pose!.spot.y, `face ${face}`).toBeCloseTo(edit.spot.y, 9);
      });
    });
  }
);
