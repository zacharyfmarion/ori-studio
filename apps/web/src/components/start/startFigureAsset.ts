import type { Folded3dRange, Folded3dSkin } from '../../paper3d/folded3dMesh';

/**
 * The frozen 3D figures the start screen shows, as files under `public/start/`.
 *
 * `scripts/generate-start-figure.mjs` makes one: the kernel folds the design, with
 * the exact folded state the `G` key computes, and `startFigureSurface.ts` keeps
 * the paper a camera can see, or `startFigureLayers.ts` where its layers are spread.
 * Which files there are, and which one a visit gets, is `startFigures.ts`.
 *
 * Served from `public/` rather than imported, so a figure stays out of the JS
 * bundle, and a missing or malformed file degrades to the still picture instead of
 * failing the build.
 */

const publicAssetBase = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

/** The address of one of the start screen's files. */
export function startFigureUrl(file: string): string {
  return `${publicAssetBase}start/${file}`;
}

/** What `generate-start-figure.mjs` writes: a model as it was folded, or with its layers spread. */
export type StartFigureAsset = SurfaceFigure | LayeredFigure;

export interface SurfaceFigure extends FigureFile {
  version: typeof SURFACE_FIGURE_VERSION;
  surface: StartFigureSurface;
}

export interface LayeredFigure extends FigureFile {
  version: typeof LAYERED_FIGURE_VERSION;
  /** How far its layers are spread. The app's own Spread slider is at 4 when it says 100%. */
  spread: number;
  layers: StartFigureLayers;
}

/** The shapes this reader understands. A shape that changes gets a number of its own. */
export const SURFACE_FIGURE_VERSION = 4;
export const LAYERED_FIGURE_VERSION = 5;

interface FigureFile {
  /** Which model it is, by its id in `startFigures.ts`. The first files did not say. */
  figure?: string;
  /**
   * What it was folded from. The design is not in the repository, so without
   * these nobody could make the file again.
   */
  source: string;
  document: number;
  component: number | null;
  solution: number;
  view: StartFigureView;
}

export interface StartFigureView {
  /** The angle it rests at, radians, turned from the front about its upright axis. */
  yaw: number;
  /**
   * Fixed model-space rotation, radians, applied before the camera — see
   * `orient` in `startFigureMesh.ts`. This is what stands the figure up, by
   * putting the design's own upright axis on model Y.
   */
  orient: [number, number, number];
  /**
   * How far it can be turned either side of `yaw`, radians, for a file that holds only
   * the paper that shows from there. Without it, all the way round.
   */
  turn?: number;
}

/**
 * The paper of a folded model that a camera can see, in the form it is drawn from.
 *
 * Two surfaces per plane of paper, one for each side, as `folded3dMesh` builds
 * them. What lies between is left out: hidden layers, fold angles and the flat
 * sheet are the design itself, and these are other people's designs.
 */
export interface StartFigureSurface {
  /** `x, y, z` per vertex, about the model's centre. */
  positions: number[];
  /** Three vertices per triangle. */
  faceIndices: number[];
  /** Two vertices per crease, and what kind of crease each is. */
  edgeIndices: number[];
  edgeAssignments: number[];
  /** The unfolded sheet's longer side, which crease widths are worked out from. */
  sheet: number;
  skins: Folded3dSkin[];
  /** Paper whose layer order the kernel could not decide, drawn see-through. */
  undetermined: Folded3dRange;
}

/**
 * The paper of a flat-folded model with its layers spread, as far as it shows.
 *
 * Spread, the layers under the top one show at their edges, so two surfaces are not
 * enough. These are pieces of the layers themselves, moved to where the spread puts
 * them, and drawn by the order they lie in: they touch along every fold, where depth
 * alone cannot tell which is in front. A layer that never shows is not here, and of the
 * others only the pieces that do.
 */
export interface StartFigureLayers {
  /** `x, y, z` per vertex, about the model's centre. */
  positions: number[];
  /** Three vertices per triangle. */
  faceIndices: number[];
  /** Two vertices per crease, and what kind of crease each is. */
  edgeIndices: number[];
  edgeAssignments: number[];
  /** The unfolded sheet's longer side, which crease widths are worked out from. */
  sheet: number;
  /** Where the paper was folded flat, and the side of it the order is given from. */
  plane: { normal: [number, number, number]; origin: [number, number, number] };
  /** What each layer draws. */
  ranges: Folded3dRange[];
  /** Pairs of layers that overlap, the one underneath first. */
  orders: [number, number][];
}

/** A figure's paper, whichever of the two it holds. */
export function figurePaper(asset: StartFigureAsset): StartFigureSurface | StartFigureLayers {
  return asset.version === LAYERED_FIGURE_VERSION ? asset.layers : asset.surface;
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/**
 * Parse and shape-check the file of the model called `figure`.
 *
 * Deliberately shallow: the geometry was checked by the kernel and by the mesh
 * builder before it was written. What this catches is a file that is not a figure
 * at all — truncated, an older shape, or the HTML page a host answers a missing
 * file with, at 200. See `pages-spa-fallback`.
 *
 * And a file of another model. The page credits the designer of the model it asked
 * for, so drawing whatever came back could put one person's name under another's work.
 */
export function parseStartFigureAsset(value: unknown, figure: string): StartFigureAsset | null {
  if (!isObject(value) || !isView(value.view)) return null;
  if (value.figure !== undefined && value.figure !== figure) return null;
  const { surface, layers } = value;
  switch (value.version) {
    case SURFACE_FIGURE_VERSION:
      if (!isPaper(surface) || !Array.isArray(surface.skins) || !isObject(surface.undetermined)) {
        return null;
      }
      break;
    case LAYERED_FIGURE_VERSION:
      if (!isPaper(layers) || !isObject(layers.plane)) return null;
      if (!Array.isArray(layers.ranges) || !Array.isArray(layers.orders)) return null;
      break;
    default:
      return null;
  }
  return value as unknown as StartFigureAsset;
}

function isView(view: unknown): boolean {
  if (!isObject(view) || !isNumber(view.yaw)) return false;
  if (view.turn !== undefined && !isNumber(view.turn)) return false;
  return Array.isArray(view.orient) && view.orient.length === 3 && view.orient.every(isNumber);
}

/** The part the two kinds of paper have in common: at least one triangle, and its creases. */
function isPaper(paper: unknown): paper is Record<string, unknown> {
  if (!isObject(paper) || !isNumber(paper.sheet)) return false;
  const { positions, faceIndices, edgeIndices, edgeAssignments } = paper;
  return (
    Array.isArray(positions) &&
    positions.length >= 9 &&
    Array.isArray(faceIndices) &&
    faceIndices.length >= 3 &&
    Array.isArray(edgeIndices) &&
    Array.isArray(edgeAssignments)
  );
}

export async function loadStartFigureAsset(
  url: string,
  figure: string,
  signal?: AbortSignal
): Promise<StartFigureAsset | null> {
  const response = await fetch(url, { signal });
  if (!response.ok) return null;
  return parseStartFigureAsset(await response.json(), figure);
}
