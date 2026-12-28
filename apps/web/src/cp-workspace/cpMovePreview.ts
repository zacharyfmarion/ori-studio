import type { CpGeometryTransport } from '../engine/oristudioCpGeometry';
import { cpPatchMovedStrokes, type CpStrokeMoves } from './adapters/cpGeometryToScene';
import { cpPatchMovedVertexCenters } from './adapters/cpPointsToScene';
import type { CpTransformPreview } from './adapters/cpSnapshotToScene';
import type { CpRenderer } from './renderer/CpRenderer';
import { instanceRuns } from './renderer/instanceRuns';
import type { InstanceRun, ModelPoint, PointGeometry, StrokeGeometry } from './renderer/types';

/** A move preview built whole, with what lets a later pointer move patch it. */
export interface CpMovePreviewScene {
  strokes: StrokeGeometry;
  /**
   * What the stroke build moved, from the transport it read. Null when the
   * strokes came from a builder that does not say, which every move then
   * rebuilds whole.
   */
  strokeMoves: { transport: CpGeometryTransport; moves: CpStrokeMoves } | null;
  points: PointGeometry;
  /**
   * The vertex dots the point build moved: indices into `vertices`, whose dots
   * follow the `pointCount` bare points in the buffer.
   */
  pointMoves: { pointCount: number; vertices: readonly ModelPoint[]; moved: readonly number[] };
}

/** Builds a move preview whole, through the move's matrix. */
export type CpMovePreviewBuild = (move: CpTransformPreview) => CpMovePreviewScene;

/**
 * Draws a move preview, the creases a gesture is moving drawn through its
 * matrix, one pointer move at a time.
 *
 * The first move of a gesture builds the crease and point buffers whole, as
 * every move once did. Each later one, while only the matrix has changed,
 * rewrites just the instances that move and uploads just those: the moving
 * lines' ends, the hint overlays that repaint them, and their vertex dots. On a
 * pattern of 144k lines that is the difference between rebuilding and
 * uploading everything per move and touching a selection's worth.
 *
 * It shows exactly what building whole again would show. The matrix reaches
 * the buffers only through those instances (`cpPatchMovedStrokes`,
 * `cpPatchMovedVertexCenters`), and the buffers are built whole again whenever
 * anything else they depend on may have changed: a new builder, which is what a
 * new document, selection, theme or line style makes, or a move that carries
 * other lines or ends.
 */
export interface CpMovePreview {
  show(move: CpTransformPreview, build: CpMovePreviewBuild): void;
  /** Let go of the gesture's buffers. The next move builds whole. */
  end(): void;
}

interface Session {
  build: CpMovePreviewBuild;
  move: CpTransformPreview;
  scene: CpMovePreviewScene;
  strokeRuns: InstanceRun[];
  pointRuns: InstanceRun[];
}

export function createCpMovePreview(renderer: CpRenderer): CpMovePreview {
  let session: Session | null = null;
  return {
    show(move, build) {
      const current = session;
      const strokeMoves = current?.scene.strokeMoves;
      if (current && strokeMoves && continues(current, move, build)) {
        const { scene } = current;
        cpPatchMovedStrokes(scene.strokes, strokeMoves.transport, strokeMoves.moves, move.matrix);
        const { pointCount, vertices, moved } = scene.pointMoves;
        cpPatchMovedVertexCenters(scene.points, pointCount, vertices, moved, move.matrix);
        renderer.updateStrokes(scene.strokes, current.strokeRuns);
        renderer.updatePoints(scene.points, current.pointRuns);
        return;
      }
      const built = build(move);
      renderer.setStrokes(built.strokes);
      renderer.setPoints(built.points);
      const moves = built.strokeMoves?.moves;
      const { pointCount, moved } = built.pointMoves;
      session = {
        build,
        move,
        scene: built,
        strokeRuns: moves ? instanceRuns([...moves.slots, ...moves.overlays]) : [],
        pointRuns: instanceRuns(moved.map((j) => pointCount + j)),
      };
    },
    end() {
      session = null;
    },
  };
}

/** Whether `move` differs from the session's only in its matrix, under the same builder. */
function continues(session: Session, move: CpTransformPreview, build: CpMovePreviewBuild): boolean {
  return (
    session.build === build &&
    session.move.ids === move.ids &&
    session.move.endpoints === move.endpoints &&
    session.move.heldEndpoints === move.heldEndpoints
  );
}
