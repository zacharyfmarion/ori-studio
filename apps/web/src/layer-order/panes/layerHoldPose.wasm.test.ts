/**
 * The Hold still pin's poses against the CP kernel itself
 * (`folded_figure_fold`, `folded_figure_paper_scene`, front and back): the
 * session's picture, posed for face k, is the kernel's own fold from face k,
 * face for face and corner for corner, once one translation is taken out:
 * from its front, and, for a host that shows a fold held anew from its back
 * (`LayerOrderHeld.restSide`), from its back, as the dialog's model poses a
 * pick (`heldViewOf`). On the pin's pleated strip (one order; ten faces, half
 * of them on each side of the paper; the same lines as
 * `tests/fixtures/oristudio-cp/pleated-strip.cp`) and the kabuto (nine
 * orders, its middle on a vertex).
 *
 * Skipped when the CP bridge has not been built.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type {
  OristudioCpFoldedFigureResult,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import { initCpWasm } from '../../engine/oristudioCpTestSupport';
import {
  folded_figure_fold,
  folded_figure_paper_scene,
  folded_figure_set_model,
  free_document,
  free_folded_figure,
  load_cp,
  load_fold_file,
} from '../../generated/oristudio-cp-wasm/oristudio_cp_wasm';
import { turnClockwise, type Point } from '../../lib/geometry';
import { faceSheetTurn } from '../../lib/layerOrder/heldFace';
import type { LayerSide } from '../model/layerOrderEngineFacts';
import { heldViewOf, otherSide } from '../model/layerOrderHold';
import { wrapTurn } from '../model/layerOrderState';
import { layerHoldPoses } from './layerHoldPose';
import { PLEATED_STRIP_CP } from './layerHoldPose.fixtures';
import { paneTurnDeg } from './layerPaneFigure';

const CP_WASM = resolve(process.cwd(), 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
const FIXTURES = resolve(process.cwd(), '../../tests/fixtures');

interface Folded {
  readonly front: OristudioCpFoldedPaperScene;
  readonly back: OristudioCpFoldedPaperScene;
}

/** `document` folded from the kernel's face `startingFaceId` (from 1), both sides drawn. */
function foldFrom(document: number, startingFaceId: number): Folded {
  const result = folded_figure_fold(
    document,
    startingFaceId,
    'Order5',
    undefined,
    0
  ) as OristudioCpFoldedFigureResult;
  const front = folded_figure_paper_scene(result.handle) as OristudioCpFoldedPaperScene | null;
  folded_figure_set_model(result.handle, { ...result.snapshot.model, state: 'Back1' });
  const back = folded_figure_paper_scene(result.handle) as OristudioCpFoldedPaperScene | null;
  free_folded_figure(result.handle);
  if (!front || !back) throw new Error(`the kernel drew nothing from face ${startingFaceId}`);
  return { front, back };
}

/** How far `posed`, turned `turnDeg` clockwise, lies from `held`, one translation taken out. */
function offTranslation(
  posed: OristudioCpFoldedPaperScene,
  held: OristudioCpFoldedPaperScene,
  turnDeg: number
): number {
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

const text = (relative: string) => readFileSync(resolve(FIXTURES, relative), 'utf8');

describe.skipIf(!existsSync(CP_WASM))('Hold still poses against the CP kernel', () => {
  const figures: { name: string; document: number }[] = [];

  beforeAll(async () => {
    await initCpWasm();
    figures.push({ name: 'pleated strip', document: load_cp(PLEATED_STRIP_CP, 'pleated strip') });
    figures.push({ name: 'kabuto', document: load_fold_file(text('flat-folder/kabuto.fold')) });
    return () => {
      for (const { document } of figures) free_document(document);
    };
  }, 600_000);

  it('the strip folds as the plan measured: ten faces, face 1 front up, half the faces on each side', () => {
    const { front } = foldFrom(figures[0]!.document, 1);
    expect(front.faces).toHaveLength(10);
    expect(faceSheetTurn(front, 0)).toEqual({ mirrored: false, turnDeg: 0 });
    // The measured maps from face 1's frame, by kernel id: 2, 4, 9 mirrored a quarter turn; 8, 10 turned back a quarter.
    const read = (id: number) => faceSheetTurn(front, id - 1);
    for (const id of [2, 4, 9])
      expect(read(id), `face ${id}`).toEqual({ mirrored: true, turnDeg: 90 });
    for (const id of [8, 10])
      expect(read(id), `face ${id}`).toEqual({ mirrored: false, turnDeg: 270 });
    for (const id of [5, 7])
      expect(read(id), `face ${id}`).toEqual({ mirrored: true, turnDeg: 180 });
  });

  it('every face’s pose is the kernel’s fold from that face, from the side it shows its front from', () => {
    const rows: string[] = [];
    for (const { name, document } of figures) {
      const session = foldFrom(document, 1);
      const poses = layerHoldPoses(session, 0);
      expect(poses, name).not.toBeNull();
      poses!.forEach((pose, face) => {
        expect(pose, `${name} face ${face}`).not.toBeNull();
        expect(pose!.side, `${name} face ${face}`).toBe(
          session.front.faces[face]!.front_up ? 'front' : 'back'
        );
        const held = foldFrom(document, face + 1);
        const shown = pose!.side === 'front' ? session.front : session.back;
        expect(
          offTranslation(shown, held.front, pose!.paneTurnDeg),
          `${name} face ${face}`
        ).toBeLessThan(session.front.sheet * 1e-9);
        // Held, the face is drawn as the crease pattern draws it, front up.
        expect(faceSheetTurn(held.front, face), `${name} face ${face}`).toEqual({
          mirrored: false,
          turnDeg: 0,
        });
      });
      const back = poses!.filter((pose) => pose?.side === 'back').length;
      rows.push(`${name}: ${poses!.length} faces, ${back} held from the back`);
    }
    console.info(rows.join('\n'));
  });

  it('a pick posed through the dialog’s model is the kernel’s fold from that face seen from the host’s rest side, front or back (P1)', () => {
    const SIDES: readonly LayerSide[] = ['front', 'back'];
    for (const { name, document } of figures) {
      const session = foldFrom(document, 1);
      const poses = layerHoldPoses(session, 0)!;
      poses.forEach((pose, face) => {
        const held = foldFrom(document, face + 1);
        for (const restSide of SIDES) {
          // The kernel's fold from the face, seen from the rest side: what a host shows a fold it holds anew.
          const target = restSide === 'front' ? held.front : held.back;
          for (const hostSide of SIDES) {
            for (const restTurnDeg of [0, 30, 350]) {
              const at = `${name} face ${face}, rest ${restTurnDeg}° from the ${restSide}, host from the ${hostSide}`;
              const view = heldViewOf(pose!, hostSide, { restTurnDeg, restSide });
              expect(view.side, at).toBe(restSide === 'front' ? pose!.side : otherSide(pose!.side));
              // The folded pane draws the view's side turned as it turns it (`useLayerFoldedPane`): the
              // fold's rest side turned by the rest turn, once one translation is taken out.
              const shown = view.side === 'front' ? session.front : session.back;
              const pane = paneTurnDeg(view.turnDeg, hostSide, view.side);
              expect(offTranslation(shown, target, wrapTurn(pane - restTurnDeg)), at).toBeLessThan(
                session.front.sheet * 1e-9
              );
            }
          }
        }
      });
    }
  });
});
