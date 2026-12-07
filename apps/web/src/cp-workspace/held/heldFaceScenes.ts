/**
 * A flat figure's faces as Edit's Hold still pick and its dot read them
 * (`implementation-plans/hold-still-face.md`, D3 and D4): each face's ring on
 * the crease pattern, to find the face under the pointer and ring it, and its
 * folded outline, to light it on the figure.
 *
 * Both come from the kernel's paper scene of the figure
 * (`folded_figure_paper_scene`): a face's ring is its points on the unfolded
 * sheet (`sheet_points`, schema 3; `paneFacesOf`), its outline the scene's,
 * in the render snapshot's coordinates, which the figure's placement puts on
 * the canvas as it puts the picture. Faces are in the kernel's order, so face
 * `k` is the one a fold from `startingFaceId` `k + 1` holds.
 *
 * The scene is asked for once per handle and paper scene
 * ({@link foldedPaperSceneKey}: the side, the order shown, the kernel's turn
 * and scale), and only for a figure the pick or the dot wants: the canvas's
 * own table answers first when the aux overlay or a spread fetched it
 * already. A scene of an older schema names no sheet points, so it has no
 * rings: the pick then lets a click through to the kernel, which finds the
 * face itself.
 *
 * React-free; an external store, read with `useSyncExternalStore`
 * ({@link heldFaceScenesVersion}).
 */
import type {
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureSnapshot,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { paneFacesOf } from '../../layer-order/panes/layerPaneFigure';
import {
  getOristudioCpFoldedFigurePaperScene,
  getOristudioCpFoldedFigureSnapshot,
} from '../../store/workspaceStore/oristudioCpRuntime';
import { StackHitIndex } from '../picking/stackHitIndex';
import { isFolded3dFigure } from '../folded/foldedFigureCapabilities';
import { foldedFigureHandleEpoch, foldedFigureHandleRefCount } from '../folded/foldedFigureHandles';
import { foldedFlatScene } from '../folded/foldedFlatScenes';
import { foldedPaperSceneKey, sameFoldedPaperScene } from '../folded/foldedFlatSpreadScene';

interface SceneEntry {
  /** The handle space it was fetched in (`foldedFigureHandleEpoch`). */
  epoch: number;
  /** The paper scene it is of ({@link foldedPaperSceneKey}). */
  key: string;
  /** Null when there is none to have: the kernel refused, or the handle shows another scene. */
  scene: OristudioCpFoldedPaperScene | null;
}

/** How many handles' scenes are kept: the figure selected now, and the few before it. */
const KEPT = 8;

const entries = new Map<number, SceneEntry>();
/** The paper scene each handle is being asked for. */
const asking = new Map<number, string>();
const listeners = new Set<() => void>();
let version = 0;

function publish(): void {
  version += 1;
  for (const listener of listeners) listener();
}

/** A scene that can ring faces on the crease pattern: one that names where its points lie on the sheet. */
function ringed(
  scene: OristudioCpFoldedPaperScene | null | undefined
): OristudioCpFoldedPaperScene | null {
  return scene && scene.sheet_points.length > 0 ? scene : null;
}

/** A live flat figure the kernel can answer for. */
function fetchable(figure: OristudioCpFoldedFigureEntry): figure is OristudioCpFoldedFigureEntry & {
  handle: number;
  snapshot: OristudioCpFoldedFigureSnapshot;
} {
  // Handle 0 is a valid wasm slot index; only null/undefined means "not ready".
  return figure.handle != null && figure.snapshot !== null && !isFolded3dFigure(figure);
}

/**
 * Figure `figure`'s scene, if it is here: undefined while it has not been
 * fetched (ask with {@link requestHeldFaceScene}), null when there is none to
 * ring faces with. Never starts work.
 */
export function heldFaceScene(
  figure: OristudioCpFoldedFigureEntry
): OristudioCpFoldedPaperScene | null | undefined {
  if (!fetchable(figure)) return null;
  const shared = foldedFlatScene(figure.handle, figure.snapshot);
  if (shared) return ringed(shared);
  const entry = entries.get(figure.handle);
  if (
    !entry ||
    entry.epoch !== foldedFigureHandleEpoch() ||
    entry.key !== foldedPaperSceneKey(figure.snapshot)
  ) {
    return undefined;
  }
  return entry.scene;
}

/** Ask the kernel for figure `figure`'s scene, unless it is here or being asked for already. */
export function requestHeldFaceScene(figure: OristudioCpFoldedFigureEntry): void {
  if (!fetchable(figure) || heldFaceScene(figure) !== undefined) return;
  const key = foldedPaperSceneKey(figure.snapshot);
  if (asking.get(figure.handle) === key) return;
  void fetchScene(figure.handle, figure.snapshot, key);
}

async function fetchScene(
  handle: number,
  snapshot: OristudioCpFoldedFigureSnapshot,
  key: string
): Promise<void> {
  asking.set(handle, key);
  const epoch = foldedFigureHandleEpoch();
  // A handle freed, a document replaced, or a newer ask meanwhile lands nothing.
  const wanted = () =>
    asking.get(handle) === key &&
    foldedFigureHandleEpoch() === epoch &&
    foldedFigureHandleRefCount(handle) > 0;
  let scene: OristudioCpFoldedPaperScene | null = null;
  try {
    // An undo can put back an entry whose handle shows another scene (`useFoldedFlatAux.ts`):
    // that scene is not this figure's, so it has none.
    const now = await getOristudioCpFoldedFigureSnapshot(handle);
    if (wanted() && sameFoldedPaperScene(now, snapshot)) {
      scene = ringed(await getOristudioCpFoldedFigurePaperScene(handle));
    }
  } catch {
    // No scene: the pick lets a click through to the kernel, which finds the face itself.
    scene = null;
  }
  if (!wanted()) return;
  asking.delete(handle);
  entries.delete(handle);
  entries.set(handle, { epoch, key, scene });
  while (entries.size > KEPT) entries.delete(entries.keys().next().value!);
  publish();
}

/** Be told when a scene lands; returns the unsubscribe. */
export function subscribeHeldFaceScenes(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Bumped whenever a scene lands, for `useSyncExternalStore`. */
export function heldFaceScenesVersion(): number {
  return version;
}

/** Forget every scene and every ask in flight. For test isolation. */
export function resetHeldFaceScenes(): void {
  entries.clear();
  asking.clear();
  publish();
}

/** A scene's faces as the pick reads them. */
export interface HeldFaceFaces {
  /** Per face, its ring on the crease pattern; empty for a face the scene names no points of. */
  readonly rings: readonly (readonly Point[])[];
  /** The rings, indexed for the face under a point. */
  readonly hits: StackHitIndex;
}

const facesCache = new WeakMap<OristudioCpFoldedPaperScene, HeldFaceFaces>();

/** Each face's ring on the crease pattern, and an index of them; built once per scene. */
export function heldFaceFacesOf(scene: OristudioCpFoldedPaperScene): HeldFaceFaces {
  const cached = facesCache.get(scene);
  if (cached) return cached;
  const rings = paneFacesOf(scene).pattern;
  // A face with no ring is no cell, and so never under a point; its cell's stack names it.
  const cells = rings.flatMap((ring, face) =>
    ring.length >= 3 ? [{ polygon: ring, faces_top_to_bottom: [face] }] : []
  );
  const faces = { rings, hits: new StackHitIndex(cells) };
  facesCache.set(scene, faces);
  return faces;
}

/**
 * The face of `scene` whose ring on the crease pattern holds `point`
 * (crease-pattern coordinates), from 0, in the kernel's order; null off the
 * paper the figure was folded from. Faces meet along creases, where the
 * first in the kernel's order answers.
 */
export function heldFaceAt(scene: OristudioCpFoldedPaperScene, point: Point): number | null {
  return heldFaceFacesOf(scene).hits.stackAt(point)?.faces[0] ?? null;
}
