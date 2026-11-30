import { useMemo, useState } from 'react';
import type { FoldOp, FoldPlainOp } from '../../document/foldSequenceDocument';
import type { FoldSpatialFoldReport } from '../../engine/foldEngineSpatialWire';
import { isPlacedFoldScene, isPlacedFoldState, type FoldPlacedScene } from '../../engine/foldEngineWire';
import type { FoldPendingStep } from '../../session/foldSessionState';
import { FOLD_SCENE_QUERY } from '../../session/foldStateQueries';
import { useFoldStateQuery, type FoldSessionSurface } from '../../session/useFoldSession';
import { foldToolLineKey, type FoldToolState } from '../../tools/foldToolState';
import { useFoldAngleDrag } from '../foldAngleDrag';
import type { FoldToolPreview } from '../useFoldToolPreview';
import type { FoldStateView } from '../useFoldStateView';
import { foldReposedScene, foldReposeTurn } from './foldReposedScene';
import { FOLD_PLACED_UNLATCHED, foldPlacedLatch, isAngledFoldOp } from './foldShownPlaced';

/** What the folded pane draws while a valley or mountain is previewed at an angle short of flat. */
export interface FoldPosedPicture {
  /** The view the folded pane draws: the tools' own, or the posed result in its place. */
  view: FoldStateView;
  /** While a drag re-poses the picture, the answer it re-poses: its frame is kept. */
  anchor: FoldPlacedScene | null;
  /** The pane shows another state than the one the tools pick on: their marks are not drawn over it. */
  posed: boolean;
}

/** A posed answer: the op it folded, its 3D scene and what turned. */
interface PosedAnswer {
  line: string;
  op: FoldPlainOp;
  scene: FoldPlacedScene;
  report: FoldSpatialFoldReport;
}

/** The pending step when it is a valley or mountain at an angle short of flat that landed 3D. */
function posedPending(pending: FoldPendingStep) {
  if (pending.status !== 'landed') return null;
  // The tools fold document ops: a step's op as the canvas built it.
  const op = pending.request.op as FoldOp;
  if ((op.kind !== 'valley' && op.kind !== 'mountain') || !isAngledFoldOp(op) || !isPlacedFoldState(pending.summary)) return null;
  return pending.spatial ? { state: pending.state, op, report: pending.spatial } : null;
}

/**
 * The posed preview (`implementation-plans/fold-3d-folds.md`, "Setting the
 * angle", Live preview): a valley or mountain at an angle short of flat shows
 * its result in the folded pane — the moving paper turned to the angle, lit —
 * and the pane goes 3D, staying 3D until the tool commits or is let go
 * (`foldPlacedLatch`, the one latch rule), so a row dragged back to 180° does
 * not flip the camera. At 180° on a flat state today's preview stands: the
 * state on screen with the line, the arrow and what moves.
 *
 * The held answer: while the next angle's answer is on its way, the last
 * answer for the same line stays on screen; while the row is dragged
 * (`drag`), that answer is re-posed by the client (`foldReposedScene`), and
 * the engine is asked once the row is let go. The tools' own view — what
 * they pick on and build the step from — is never this one.
 */
export function useFoldPosedPreview(input: {
  view: FoldStateView;
  session: Pick<FoldSessionSurface, 'pending' | 'cursor'>;
  tools: FoldToolState;
  preview: Pick<FoldToolPreview, 'step' | 'angle'>;
}): FoldPosedPicture {
  const { view, session, tools, preview } = input;
  const { pending } = session;
  const tool = tools.tool;
  const handle = session.cursor.state;
  // The answer is kept for the tools' line on the state on screen: the angle moving keeps it, another line lets it go.
  const line = handle ? `${handle.generation}:${handle.id}|${foldToolLineKey(tools)}` : null;
  const stepOp = preview.step?.op;
  const op = stepOp && (stepOp.kind === 'valley' || stepOp.kind === 'mountain') ? stepOp : null;
  const along = preview.angle?.along ?? null;
  const drag = useFoldAngleDrag();
  const landed = posedPending(pending);
  const scene = useFoldStateQuery(landed?.state ?? null, FOLD_SCENE_QUERY);
  const fresh = useMemo<PosedAnswer | null>(
    () =>
      landed && line !== null && scene && isPlacedFoldScene(scene)
        ? { line, op: landed.op, scene, report: landed.report }
        : null,
    // The landed step is read through its state and op.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [landed?.state, landed?.op, landed?.report, line, scene]
  );
  // The last posed answer, for its line: what stays on screen while the next is asked.
  const [last, setLast] = useState<PosedAnswer | null>(fresh);
  if (fresh && fresh !== last) setLast(fresh);
  const asking = pending.status === 'working';
  const answer = fresh ?? (last && asking && last.line === line ? last : null);

  // The one latch: set by a preview that went 3D, held for the tool's session from the step on screen.
  const plain = tool === 'valley' || tool === 'mountain';
  const previewing = pending.status === 'idle' ? null : `${view.cursorId ?? ''}|${plain ? 'plain' : tool}`;
  const [latch, setLatch] = useState(FOLD_PLACED_UNLATCHED);
  const latched = foldPlacedLatch(latch, answer !== null, previewing);
  if (latched.latch !== latch) setLatch(latched.latch);

  // Under a drag, the answer re-posed to the row's value; where it cannot be, the answer as it is.
  const shownScene = useMemo(() => {
    if (!answer) return null;
    if (drag === null || !op || !along || drag === answer.op.angle) return answer.scene;
    const turn = foldReposeTurn(answer.report, {
      along: along === 'line' ? 'line' : 'crease',
      kind: op.kind,
      answered: { angle: answer.op.angle ?? 180, kind: answer.op.kind },
      dragged: drag,
    });
    return (turn === null ? null : foldReposedScene(answer.scene, answer.report, turn)) ?? answer.scene;
  }, [answer, drag, op, along]);

  return useMemo<FoldPosedPicture>(() => {
    if (answer && shownScene) {
      return {
        view: {
          ...view,
          placed: true,
          placedScene: shownScene,
          placedShown: true,
          flatShown: false,
          pictureless: false,
          shown: { cursor: view.cursorId, preview: { op: answer.op, rebase: null }, report: answer.report },
        },
        anchor: shownScene === answer.scene ? null : answer.scene,
        posed: true,
      };
    }
    // Back at a flat angle on flat paper, the latch keeps the pane 3D: the state on screen, turned.
    if (latched.held && view.placed !== true) return { view: { ...view, placed: true }, anchor: null, posed: true };
    return { view, anchor: null, posed: false };
  }, [answer, shownScene, latched.held, view]);
}
