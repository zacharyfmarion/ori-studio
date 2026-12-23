import type { Folded3dRange, Folded3dSkin } from '../../paper3d/folded3dMesh';

/**
 * The frozen 3D figures the start screen shows, as files under `public/start/`.
 *
 * `scripts/generate-start-figure.mjs` makes one: the kernel folds the design, with
 * the exact folded state the `G` key computes, and `startFigureSurface.ts` keeps
 * the paper a camera can see. Which files there are, and which one a visit gets,
 * is `startFigures.ts`.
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

/** What `generate-start-figure.mjs` writes. */
export interface StartFigureAsset {
  version: number;
  /**
   * What it was folded from. The design is not in the repository, so without
   * these nobody could make the file again.
   */
  source: string;
  document: number;
  component: number | null;
  solution: number;
  view: {
    /** The angle it rests at, radians, turned from the front about its upright axis. */
    yaw: number;
    /**
     * Fixed model-space rotation, radians, applied before the camera — see
     * `orient` in `startFigureMesh.ts`. This is what stands the figure up, by
     * putting the design's own upright axis on model Y.
     */
    orient: [number, number, number];
  };
  surface: StartFigureSurface;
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

/** The shape this reader understands. Bumped when it changes. */
export const START_FIGURE_VERSION = 4;

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * Parse and shape-check a figure's file.
 *
 * Deliberately shallow: the geometry was checked by the kernel and by the mesh
 * builder before it was written. What this catches is a file that is not a figure
 * at all — truncated, an older shape, or the HTML page a host answers a missing
 * file with, at 200. See `pages-spa-fallback`.
 */
export function parseStartFigureAsset(value: unknown): StartFigureAsset | null {
  if (typeof value !== 'object' || value === null) return null;
  const { version, view, surface } = value as Partial<StartFigureAsset>;
  if (version !== START_FIGURE_VERSION) return null;

  if (typeof view !== 'object' || view === null || !isNumber(view.yaw)) return null;
  if (!Array.isArray(view.orient) || view.orient.length !== 3 || !view.orient.every(isNumber)) {
    return null;
  }

  if (typeof surface !== 'object' || surface === null || !isNumber(surface.sheet)) return null;
  const { positions, faceIndices, edgeIndices, edgeAssignments, skins, undetermined } = surface;
  if (
    !Array.isArray(positions) ||
    !Array.isArray(faceIndices) ||
    !Array.isArray(edgeIndices) ||
    !Array.isArray(edgeAssignments) ||
    !Array.isArray(skins) ||
    typeof undetermined !== 'object' ||
    undetermined === null
  ) {
    return null;
  }
  if (positions.length < 9 || faceIndices.length < 3) return null;

  return value as StartFigureAsset;
}

export async function loadStartFigureAsset(
  url: string,
  signal?: AbortSignal
): Promise<StartFigureAsset | null> {
  const response = await fetch(url, { signal });
  if (!response.ok) return null;
  return parseStartFigureAsset(await response.json());
}
