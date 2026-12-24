import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import {
  folded3dMesh,
  type Folded3dHingeGroup,
  type Folded3dMesh,
  type Folded3dSkin,
} from '../../paper3d/folded3dMesh';
import type { StartFigureSurface } from './startFigureAsset';

/**
 * Reduce a folded model to what the start screen draws of it.
 *
 * Run by `scripts/generate-start-figure.mjs` and never by the app. The kernel's
 * answer holds every hidden layer, every fold angle and the flat crease pattern,
 * and a design can be read back from those. `folded3dMesh` already sorts out the
 * surfaces that can be seen, so this keeps those and drops the run that draws
 * every layer, with the vertices only it uses.
 *
 * Doing it here also saves the browser building the mesh, and the download of the
 * code that builds it.
 */
export function startFigureSurface(model: OristudioCpFolded3dRenderModel): StartFigureSurface {
  const built = folded3dMesh(model);
  if (built.kind !== 'mesh') {
    throw new Error(`the model is too large to draw: ${built.vertexCount} vertices`);
  }
  const { positions, radius, sheet, skins, topology, translucent, undetermined } = built.mesh;

  // The index buffers run skins, then every layer, then what could not be ordered.
  // The middle run goes, so whatever is after it moves up.
  const kept = <T>(all: ArrayLike<T>, from: number, to: number, end: number): T[] =>
    Array.from(all).filter((_, index) => index < from || (index >= to && index < end));
  const faces = kept(
    topology.faceIndices,
    translucent.faceIndexStart,
    undetermined.faceIndexStart,
    undetermined.faceIndexStart + undetermined.faceIndexCount
  );
  const edgeEnd = undetermined.edgeStart + undetermined.edgeCount;
  const edges = kept(
    topology.edgeIndices,
    translucent.edgeStart * 2,
    undetermined.edgeStart * 2,
    edgeEnd * 2
  );

  // Only the vertices something still draws, in the order they were in. Vertices
  // two surfaces share stay shared: the renderer reads where a crease meets the
  // outline from that.
  const used = [...new Set([...faces, ...edges])].sort((a, b) => a - b);
  const place = new Map(used.map((vertex, index) => [vertex, index]));
  const moved = (indices: readonly number[]): number[] =>
    indices.map((vertex) => place.get(vertex)!);

  const length = rounder(radius);
  const point = (values: readonly [number, number, number]): [number, number, number] => [
    length(values[0]),
    length(values[1]),
    length(values[2]),
  ];
  const direction = rounder(1);

  return {
    positions: used.flatMap((vertex) => [
      length(positions[vertex * 3]!),
      length(positions[vertex * 3 + 1]!),
      length(positions[vertex * 3 + 2]!),
    ]),
    faceIndices: moved(faces),
    edgeIndices: moved(edges),
    edgeAssignments: kept(
      topology.edgeAssignments,
      translucent.edgeStart,
      undetermined.edgeStart,
      edgeEnd
    ),
    sheet: length(sheet),
    skins: skins.map((skin) => ({
      ...skin,
      up: [direction(skin.up[0]), direction(skin.up[1]), direction(skin.up[2])],
      centroid: point(skin.centroid),
      hingeGroups: skin.hingeGroups.flatMap((group) =>
        bendsAway(built.mesh, skin, group)
          ? [group, { ...group, requiredSide: group.requiredSide === 1 ? -1 : 1 }]
          : [group]
      ),
    })),
    undetermined: {
      ...undetermined,
      faceIndexStart: translucent.faceIndexStart,
      edgeStart: translucent.edgeStart,
    },
  };
}

/**
 * Whether the paper bends away behind this surface along these folds, rather than
 * towards whoever is looking at it.
 *
 * A fold between two planes is drawn when the paper on both sides of it is showing.
 * Seen from outside the bend it is there to see without that: the paper beyond has
 * turned out of sight, and the fold is where the figure ends. Left out, a white card
 * on a light page has no spine. So those folds are written for either side of the
 * plane behind.
 */
function bendsAway(
  { positions, skins, topology }: Folded3dMesh,
  skin: Folded3dSkin,
  { partnerPlane, requiredSide, edgeStart, edgeCount }: Folded3dHingeGroup
): boolean {
  const partner = skins.find(({ plane }) => plane === partnerPlane);
  if (!partner) return false;
  /** How far `to` is in front of the paper beyond the fold, as seen from a point on the fold. */
  const inFront = (on: number, to: number): number =>
    partner.up.reduce(
      (sum, up, axis) => sum + (positions[to * 3 + axis]! - positions[on * 3 + axis]!) * up,
      0
    ) * requiredSide;

  const paper: number[] = [];
  for (let edge = edgeStart; edge < edgeStart + edgeCount; edge += 1) {
    const a = topology.edgeIndices[edge * 2]!;
    const b = topology.edgeIndices[edge * 2 + 1]!;
    const end = skin.faceIndexStart + skin.faceIndexCount;
    for (let at = skin.faceIndexStart; at < end; at += 3) {
      const corners = [0, 1, 2].map((corner) => topology.faceIndices[at + corner]!);
      if (!corners.includes(a) || !corners.includes(b)) continue;
      paper.push(
        inFront(
          a,
          corners.find((corner) => corner !== a && corner !== b)!
        )
      );
    }
  }
  return paper.length > 0 && paper.every((distance) => distance < 0);
}

/** Rounds to about a millionth of `size`: far finer than a pixel, and half the file. */
export function rounder(size: number): (value: number) => number {
  const digits = Math.max(0, 5 - Math.floor(Math.log10(size)));
  return (value) => Number(value.toFixed(digits));
}
