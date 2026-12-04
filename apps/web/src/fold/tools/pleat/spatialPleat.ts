import { faceNormal, planeFrame } from '../../../paper3d/folded3dModelReader';
import { dot, foldKernelFrame } from '../../canvas/placed/foldPlacedCamera';
import { foldPlaneScene } from '../../canvas/placed/foldPlaneScene';
import {
  applyIsometry,
  chordOfConvex,
  clipConvex,
  insideConvex,
  invertIsometry,
  pointOnLine,
  polygonArea,
  polygonCentroid,
  sideOf,
  toPair,
  toPoint,
} from '../../canvas/foldCanvasGeometry';
import type {
  FoldDirection,
  FoldModelLine,
  FoldWorkingPlane,
  SheetPoint,
} from '../../document/foldSequenceDocument';
import type { FoldPlaneAnalysed, FoldStatePoses } from '../../engine/foldEngineSpatialWire';
import type {
  FoldAnalysis,
  FoldEngineOp,
  FoldPlacedScene,
  FoldScene,
} from '../../engine/foldEngineWire';
import { frontRelativeLetter } from '../foldStepBuilder';

/** Read construction coordinates from the engine's poses. Only the painted spans need the render cells. */
export function pleatPlanePaper(
  scene: FoldPlacedScene,
  poses: FoldStatePoses,
  plane: FoldPlaneAnalysed,
  pick: FoldWorkingPlane
): FoldScene | null {
  const members = poses.faces.filter((face) => face.plane === plane.plane);
  const reference = members.find((face) =>
    insideConvex(
      face.ring.map((v) => poses.sheet_points[v]!),
      toPoint(pick.on)
    )
  );
  if (!reference) return null;
  const spatial = scene.spatial;
  const up = planeFrame(spatial.render, plane.plane).up;
  const frontUp = (i: number) => dot(faceNormal(spatial.render, i), up) > 0;
  const seesUp = frontUp(spatial.face_ids.indexOf(reference.id)) === (pick.seen === 'front');
  const paper = foldPlaneScene(scene, foldKernelFrame(spatial), {
    ...plane,
    seesUp,
    seen: (i) => (frontUp(i) === seesUp ? 'front' : 'back'),
  });
  const byId = new Map(members.map((face) => [face.id, face]));
  paper.sheet_points = poses.sheet_points;
  for (const [i, id] of spatial.face_ids.entries()) {
    const face = byId.get(id);
    if (!face) continue;
    paper.face_transforms[i] = face.in_plane;
    paper.faces[i]!.points = face.ring;
  }
  return paper;
}

/** The return line and its tips on material that actually moved on leg one. Sheet anchors survive a change of plane frame. */
export function spatialPleatReturn(
  source: FoldScene,
  analysis: FoldAnalysis,
  secondLine: FoldModelLine,
  side: 1 | -1,
  child: FoldStatePoses,
  letter: FoldDirection
): { second: FoldEngineOp; allowed: Set<number> } | null {
  const moving = new Set(analysis.moving);
  const candidates = source.faces.flatMap((face, i) => {
    if (!moving.has(source.lineage[i]!.id) || !face.points.length) return [];
    return [
      {
        ring: face.points.map((v) => source.sheet_points[v]!),
        map: source.face_transforms[i]!,
        seen: face.front_up ? ('front' as const) : ('back' as const),
      },
    ];
  });
  const allowed = new Set<number>();
  const witnesses: SheetPoint[] = [];
  let through: [SheetPoint, SheetPoint] | undefined;
  let on: SheetPoint | undefined;
  let kind = letter;
  for (const face of child.faces) {
    const ring = face.ring.map((v) => child.sheet_points[v]!);
    const at = polygonCentroid(ring);
    const owner = candidates.find((candidate) => insideConvex(candidate.ring, at));
    if (!owner || sideOf(analysis.line, applyIsometry(owner.map, at)) * side <= 1e-8) continue;
    allowed.add(face.id);
    const image = ring.map((p) => applyIsometry(owner.map, p));
    const tip = clipConvex(image, secondLine, side);
    if (tip.length < 3 || Math.abs(polygonArea(tip)) <= 1e-10) continue;
    const inverse = invertIsometry(owner.map);
    const witness = toPair(applyIsometry(inverse, polygonCentroid(tip)));
    witnesses.push(witness);
    const chord = chordOfConvex(image, secondLine, 1e-9);
    if (!through && chord && chord[1] - chord[0] > 1e-8) {
      const [start, end] = chord;
      const along = (fraction: number) =>
        toPair(applyIsometry(inverse, pointOnLine(secondLine, start + fraction * (end - start))));
      through = [along(0.25), along(0.75)];
      on = witness;
      kind = frontRelativeLetter(letter, owner.seen);
    }
  }
  if (!through || !on) return null;
  return {
    second: {
      kind,
      on,
      moving: on,
      line: { via: 'free', through },
      seed: { scope: 'flaps', at: witnesses },
    },
    allowed,
  };
}
