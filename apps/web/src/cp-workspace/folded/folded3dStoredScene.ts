/**
 * One 3D figure, one picture: the single place a figure's {@link PaperScene} is
 * built, whoever is asking.
 *
 * Three callers used to be three builders. The export painted the window's mesh
 * through `folded3dPaperScene`; the store and the live orbit painted a *second*
 * geometry through the CPU projector; and the `.osf` kept whatever the second
 * one produced. That is the shape F9 recorded and D5 retired — so this module
 * takes the figure, the render model beside its handle, and a style, and
 * answers the scene. The export, the store writes and the re-projection all
 * call it, and a figure therefore has one drawing.
 *
 * # Two spaces, and why the stored one is not the page's
 *
 * A scene's coordinates are the px of the camera it was built at. The export
 * wants the figure's on-screen size, so it builds at the canvas's px (D3: the
 * default sheet is what the figure measures on screen). The **stored** scene
 * cannot: it is drawn again on every frame of a pan, a zoom and a resize, and
 * `cpFoldedToScene` already carries it through the figure's
 * {@link FoldedFigurePlacement} — so a picture built at the placed size would
 * be scaled by the placement a second time, and a figure resized after its
 * scene was made would draw at the square of its scale.
 *
 * So `'document'` builds at the figure's **local user space**: the frame's side
 * in user units before any placement, shifted so the model's centroid lands on
 * {@link FOLDED_3D_LOCAL_CENTER}, which is exactly where the placement affine
 * expects to find it. A stored scene is then local geometry like a flat
 * figure's `renderSnapshot` after `cpModelToSvg`, and drawing it is a
 * placement and nothing else.
 */

import type { PaperScene, ScenePoint } from '@treemaker/origami-simulator';
import type {
  FoldedFigurePlacement,
  OristudioCpFolded3dAuxLines,
  OristudioCpFolded3dRenderModel,
  OristudioCpFolded3dSnapshot,
  OristudioCpFoldedFigureDisplayStyle,
} from '../../engine/oristudioCpTypes';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import {
  FOLDED_3D_LOCAL_CENTER,
  folded3dLocalFrameSide,
  foldedFigureBox,
  type FoldedFigureDrawing,
} from '../adapters/cpFoldedToScene';
import { folded3dMesh, type Folded3dMeshResult } from '../../paper3d/folded3dMesh';
import { folded3dPaperScene, folded3dSceneCamera } from '../../paper3d/folded3dScene';
import { folded3dFrameRadius, type FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { ensureSpatialSpread, posedSpatialMesh, spatialAmount } from './folded3dSpread';
import { captureSpatialScene } from '../../layer-spread/spatialCapture';
import { PAPER_STYLE_POLICIES, surfacePaperStyle } from '../../lib/paper/paperStyleResolve';
import type { FoldedFigureSpread } from './foldedFigureSpread';
import { folded3dHasLayerOrder } from './foldedFigureState';

/**
 * What a scene needs off the figure. Every field is on the entry, and the four
 * a *page* scene needs beyond the document one — the figure's box, which is
 * its placed frame — are optional so a figure still being folded can ask for
 * its stored picture before it is an entry.
 */
export interface Folded3dSceneFigure extends Partial<FoldedFigureDrawing> {
  spread?: FoldedFigureSpread | null;
  camera?: FoldedFigureCamera | null;
  displayStyle: OristudioCpFoldedFigureDisplayStyle;
  folded3d?: Folded3dSceneFold | null;
}

/**
 * What a scene reads of the 3D fold beside its render model: whether it has a
 * layer order, and the kernel tolerances it was folded at. An Edit figure's
 * snapshot, or a Fold state's, which passed the same gate.
 */
export interface Folded3dSceneFold {
  verdict: Pick<OristudioCpFolded3dSnapshot['verdict'], 'verdict'>;
  diagnostics: Pick<OristudioCpFolded3dSnapshot['diagnostics'], 'tolerances'>;
}

export interface Folded3dFigureSceneOptions {
  /** The figure's effective style — the app slot with the figure's pins on top. */
  style: PaperStyle;
  /**
   * Where the picture lands.
   *
   * `'document'` is the figure's local user space, for the stored scene and
   * the canvas. A number is CSS px per user unit at the canvas the figure is
   * on, for a page sized as the figure is on screen.
   */
  space: 'document' | number;
  /**
   * The document's aux lines on the figure (`folded3dAuxLines.ts`), drawn on
   * the layers that show them; none when absent.
   */
  aux?: OristudioCpFolded3dAuxLines | null;
  /**
   * Mark the pieces nothing shows. On for a stored scene, so the canvas can
   * leave buried paper out of every frame while an export that keeps hidden
   * faces still has it; off for a page that keeps them anyway, which is the
   * expensive half of building a scene wasted.
   */
  markHidden?: boolean;
}

/**
 * The scene a figure's window shows, or `null` when there is none to build —
 * no 3D fold, a model past the mesh's vertex budget, or a figure with no frame
 * to size the picture from. `null` is an answer, not a failure: the caller
 * keeps the picture it has.
 *
 * `model` is the render model beside the figure's handle
 * (`folded3dRenderModel`); a figure reopened from a file has none and never
 * reaches here.
 */
export function folded3dFigureScene(
  figure: Folded3dSceneFigure,
  model: OristudioCpFolded3dRenderModel,
  { style, space, markHidden = true, aux = null }: Folded3dFigureSceneOptions
): PaperScene | null {
  const folded3d = figure.folded3d;
  if (!folded3d) return null;
  if ((spatialAmount(figure) ?? 0) > 0)
    return capturedScene(model, captureKey(figure, { style, space, markHidden, aux }), aux);
  const built = folded3dSceneMesh(model, aux);
  if (built.kind !== 'mesh') return null;
  const box = sceneBox(figure, model, space);
  if (box === null) return null;

  const camera = folded3dSceneCamera(figure.camera, built.mesh, box.side);
  const scene = folded3dPaperScene(built.mesh, model, camera, {
    style,
    markHidden,
    tolerances: folded3d.diagnostics.tolerances,
    displayStyle: figure.displayStyle,
  });
  if (scene.items.length === 0) return null;
  return box.shift ? shiftScene(scene, box.shift) : scene;
}

/**
 * The square the picture is drawn in, and where it has to end up.
 *
 * `cameraUniforms` centres a model in its box, so a scene comes out spanning
 * `[0, side]` on both axes. The page crops to the scene's own bounds and does
 * not care where that square sits; local user space does, so the document
 * space asks for the shift that puts the box's centre on the pivot the
 * placement turns and scales about.
 */
function sceneBox(
  figure: Folded3dSceneFigure,
  model: OristudioCpFolded3dRenderModel,
  space: 'document' | number
): { side: number; shift: ScenePoint | null } | null {
  if (space !== 'document') {
    const { placement } = figure;
    if (!placement) return null;
    const side = folded3dFigureBoxCssPx(
      { ...figure, placement, renderSnapshot: figure.renderSnapshot ?? null },
      space
    );
    return side === null ? null : { side, shift: null };
  }
  // The stored frame when there is one, so the picture fills the box the
  // canvas draws chrome around; the model's own otherwise, which is the number
  // a fold records as `frameRadius` in the first place.
  const frameRadius = figure.frameRadius ?? folded3dFrameRadius(model);
  if (!(frameRadius > 0)) return null;
  const side = folded3dLocalFrameSide(frameRadius);
  if (!(side > 0)) return null;
  return {
    side,
    shift: [FOLDED_3D_LOCAL_CENTER.x - side / 2, FOLDED_3D_LOCAL_CENTER.y - side / 2],
  };
}

/**
 * The side of a figure's box in CSS px at a crease-pattern camera whose user
 * space is `cssPerUserUnit` px per unit — 1 at the canvas's 100%, which is the
 * box at zoom 1 when no canvas is mounted. The same box the window is sized
 * from (`foldedFigureBox`, the frame from the figure's `frameRadius`); null
 * when the figure has none.
 */
export function folded3dFigureBoxCssPx(
  figure: FoldedFigureDrawing,
  cssPerUserUnit = 1
): number | null {
  const box = foldedFigureBox(figure);
  if (!box) return null;
  const side = Math.min(box.width, box.height) * cssPerUserUnit;
  return Number.isFinite(side) && side > 0 ? side : null;
}

/**
 * A stored scene in the space a *page* scene is built in: local user units
 * scaled to the CSS px the figure covers on the canvas.
 *
 * For a figure with no live kernel, which is the one that cannot rebuild. A
 * page scene is in the CSS px its live build measures its pens in
 * (`widestPenCssPx`), so the stored scene is brought into them and the two
 * builds of one figure are one scene. The factor is `placement.scale ×
 * cssPerUserUnit`, because a page scene's box is the local frame side through
 * both ({@link folded3dFigureBoxCssPx} over `foldedFigureBox`).
 *
 * How heavy its creases read on the page no longer turns on it: the painter
 * sizes a figure by its own longer side (`PaperSizeMeasure`), whatever units
 * the scene is in. It did while a page could be drawn at the scene's own
 * scale, when a document scene painted as a page one exported its creases
 * that factor too heavy against the paper.
 */
export function folded3dStoredSceneInCssPx(
  scene: PaperScene,
  placement: FoldedFigurePlacement,
  cssPerUserUnit: number
): PaperScene {
  const factor = placement.scale * cssPerUserUnit;
  if (!(factor > 0) || !Number.isFinite(factor) || factor === 1) return scene;
  return scaleScene(scene, factor);
}

/** Every point of a scene moved by `shift`; `sheet` is a length and does not. */
function shiftScene(scene: PaperScene, [dx, dy]: ScenePoint): PaperScene {
  const move = ([x, y]: ScenePoint): ScenePoint => [x + dx, y + dy];
  return {
    sheet: scene.sheet,
    bounds: {
      minX: scene.bounds.minX + dx,
      minY: scene.bounds.minY + dy,
      maxX: scene.bounds.maxX + dx,
      maxY: scene.bounds.maxY + dy,
    },
    items: scene.items.map((item) => {
      if (item.kind === 'face') {
        return { ...item, rings: item.rings.map((ring) => ring.map(move)) };
      }
      if (item.kind === 'line') {
        return {
          ...item,
          a: move(item.a),
          b: move(item.b),
          ...(item.whole
            ? { whole: { ...item.whole, a: move(item.whole.a), b: move(item.whole.b) } }
            : {}),
        };
      }
      return {
        ...item,
        svg: `<g transform="translate(${dx} ${dy})">${item.svg}</g>`,
        bounds: {
          minX: item.bounds.minX + dx,
          minY: item.bounds.minY + dy,
          maxX: item.bounds.maxX + dx,
          maxY: item.bounds.maxY + dy,
        },
      };
    }),
  };
}

/**
 * Every length of a scene multiplied by `factor`, `sheet` included: erode is
 * measured against the sheet, so a scene that scaled its points and not its
 * sheet would pull its creases back by a different fraction of the paper.
 *
 * A bounded spatial raster carries trusted, generated markup. Transform its
 * picture together with its bounds, just as the vector points are transformed.
 */
function scaleScene(scene: PaperScene, factor: number): PaperScene {
  const grow = ([x, y]: ScenePoint): ScenePoint => [x * factor, y * factor];
  const growBounds = (bounds: PaperScene['bounds']): PaperScene['bounds'] => ({
    minX: bounds.minX * factor,
    minY: bounds.minY * factor,
    maxX: bounds.maxX * factor,
    maxY: bounds.maxY * factor,
  });
  return {
    sheet: scene.sheet * factor,
    bounds: growBounds(scene.bounds),
    items: scene.items.map((item) => {
      if (item.kind === 'face') {
        return { ...item, rings: item.rings.map((ring) => ring.map(grow)) };
      }
      if (item.kind === 'line') {
        return {
          ...item,
          a: grow(item.a),
          b: grow(item.b),
          ...(item.whole
            ? { whole: { ...item.whole, a: grow(item.whole.a), b: grow(item.whole.b) } }
            : {}),
        };
      }
      return {
        ...item,
        svg: `<g transform="scale(${factor})">${item.svg}</g>`,
        bounds: growBounds(item.bounds),
      };
    }),
  };
}

/**
 * The mesh a render model makes, once per model.
 *
 * An unwindowed figure rebuilds its picture on every pointermove of a turn,
 * and the mesh is the half of that which the camera does not change: packing
 * it per frame would be the model's whole geometry walked sixty times a second
 * to hand the scene producer the same buffers each time. Keyed on the model
 * object, which the kernel replaces whenever the geometry does.
 */
const meshes = new WeakMap<
  OristudioCpFolded3dRenderModel,
  { aux: OristudioCpFolded3dAuxLines | null; built: Folded3dMeshResult }
>();

/**
 * The same, for the aux lines it was built with: new ones are a new mesh.
 *
 * Also what Pose's live view of a Diagram step draws while its layers are not
 * spread, so the view and the captures of one model build its mesh once: a
 * Fold state's model is one object for as long as the Fold session keeps its
 * scene (`readFoldStepCapture`). Nothing that reads it may write to it: the
 * view sends copies to its worker (`folded3dMeshPayload`).
 */
export function folded3dSceneMesh(
  model: OristudioCpFolded3dRenderModel,
  aux: OristudioCpFolded3dAuxLines | null
): Folded3dMeshResult {
  const cached = meshes.get(model);
  if (cached && cached.aux === aux) {
    drewFrom(model);
    return cached.built;
  }
  const built = folded3dMesh(model, aux);
  meshes.set(model, { aux, built });
  drewFrom(model);
  return built;
}

// A small per-model cache of settled pictures, not an unbounded camera history.
const captures = new WeakMap<
  OristudioCpFolded3dRenderModel,
  { key: string; aux: OristudioCpFolded3dAuxLines | null; scene: PaperScene }[]
>();
function captureKey(figure: Folded3dSceneFigure, options: Folded3dFigureSceneOptions): string {
  return JSON.stringify([
    figure.camera,
    figure.spread,
    figure.frameRadius,
    figure.placement,
    options.space,
    options.style,
  ]);
}
function capturedScene(
  model: OristudioCpFolded3dRenderModel,
  key: string,
  aux: OristudioCpFolded3dAuxLines | null
): PaperScene | null {
  const scene = captures.get(model)?.find((c) => c.key === key && c.aux === aux)?.scene ?? null;
  if (scene) drewFrom(model);
  return scene;
}

/**
 * How many borrowed models ({@link borrowFolded3dModel}) keep their meshes and
 * captures here: Pose's step and the captures beside it, with room to spare.
 */
const BORROWED_KEPT = 4;
const borrowed = new WeakSet<OristudioCpFolded3dRenderModel>();
/** The borrowed models drawn from last, oldest first; held weakly, so none outlives its keeper for being here. */
let drawnLast: WeakRef<OristudioCpFolded3dRenderModel>[] = [];

/**
 * Keep what is built here from `model` — its mesh, its captures — only while
 * it is one of the {@link BORROWED_KEPT} borrowed models drawn from last.
 *
 * For a model something else keeps alive, beyond any one picture of it: a Fold
 * state's, which the Fold session keeps for as long as it keeps the state's
 * scene (`FOLD_SCENE_QUERY`, up to 48 a query), where a deep state's mesh is
 * megabytes (4 MB on the owner's model, measured). Kept by the model alone,
 * every state the Diagram ever drew would keep its mesh with it. An Edit
 * figure's model lives as long as its figure, and keeps what is built from it
 * that long, as before.
 */
export function borrowFolded3dModel(model: OristudioCpFolded3dRenderModel): void {
  borrowed.add(model);
}

/** `model` was drawn from: a borrowed one is the newest, and those past the bound let go of what was built from them. */
function drewFrom(model: OristudioCpFolded3dRenderModel): void {
  if (!borrowed.has(model)) return;
  const kept = drawnLast.filter((ref) => {
    const other = ref.deref();
    return other !== undefined && other !== model;
  });
  kept.push(new WeakRef(model));
  for (const ref of kept.splice(0, Math.max(0, kept.length - BORROWED_KEPT))) {
    const old = ref.deref();
    if (!old) continue;
    meshes.delete(old);
    captures.delete(old);
  }
  drawnLast = kept;
}

/** Save/export wait for this boundary; live windows only move an amount uniform.
 * A stale completion can fill the cache but cannot replace a newer figure. */
export async function settledFolded3dFigureScene(
  figure: Folded3dSceneFigure,
  model: OristudioCpFolded3dRenderModel,
  options: Folded3dFigureSceneOptions,
  signal?: AbortSignal
): Promise<PaperScene | null> {
  if ((spatialAmount(figure) ?? 0) <= 0) return folded3dFigureScene(figure, model, options);
  if (!folded3dHasLayerOrder(figure.folded3d))
    throw new Error('Spatial spread requires a layer order');
  const aux = options.aux ?? null,
    key = captureKey(figure, options);
  const cached = capturedScene(model, key, aux);
  if (cached) return cached;
  await ensureSpatialSpread(model, aux, signal);
  const mesh = posedSpatialMesh(figure, model, aux),
    box = sceneBox(figure, model, options.space);
  if (!mesh || !box) throw new Error('No settled spatial geometry');
  const camera = folded3dSceneCamera(figure.camera, mesh, box.side);
  const scene = await captureSpatialScene(
    mesh,
    camera,
    surfacePaperStyle(options.style, PAPER_STYLE_POLICIES['folded-3d']),
    signal
  );
  const placed = box.shift ? shiftScene(scene, box.shift) : scene;
  captures.set(model, [{ key, aux, scene: placed }, ...(captures.get(model) ?? []).slice(0, 3)]);
  drewFrom(model);
  return placed;
}
