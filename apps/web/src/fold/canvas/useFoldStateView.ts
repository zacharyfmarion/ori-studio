import { useFoldPickPreparation, type FoldPickPreparation } from './useFoldPickPreparation';
import { isSequenceTool } from '../tools/foldToolCatalog';
import { useFoldTools } from '../tools/foldToolState';
import { useEffect, useMemo } from 'react';
import { useKeptAtCommit } from '../../hooks/useKeptAtCommit';
import { reportError } from '../../monitoring';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { foldStepTree, pathTo, visibleMarks } from '../document/foldStepTree';
import {
  foldOpSteps,
  isLockedStep,
  markPoints,
  type FoldMark,
  type FoldOp,
  type FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import {
  flatSceneOf,
  isPlacedFoldScene,
  type FoldLandmarks,
  type FoldPlacedScene,
  type FoldScene,
  type FoldStateScene,
  type FoldStateSummary,
} from '../engine/foldEngineWire';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import type { FoldRigidMotion, FoldSpatialFoldReport } from '../engine/foldEngineSpatialWire';
import type { FoldPlacedMap } from './placed/foldPlacedMap';
import { foldPathHoldsAngle, foldShowsPlaced } from './placed/foldShownPlaced';
import type { FoldStateCall } from '../session/foldSession';
import { sameFoldState, type FoldSessionNode } from '../session/foldSessionState';
import { FOLD_SCENE_QUERY, foldLandmarksQuery } from '../session/foldStateQueries';
import { useFoldStateQuery, useFoldCursor, useFoldSessionState } from '../session/useFoldSession';
import { type FoldMarkPoint, type FoldPickIndex } from './foldPicking';

/** What the canvas knows about the state on screen, from the engine and the document. */
export interface FoldStateView {
  /** The step on screen; null for the sheet. */
  cursorId: string | null;
  /**
   * The summary of the state the panes show: the step number, the counts,
   * the sheet's outline. While the step on screen loads, the last one shown
   * (see {@link FoldStateView.scene}).
   */
  summary: FoldStateSummary | null;
  /**
   * How many steps led to the state the step on screen folds from, in the
   * count `summary.step` keeps: the creases made after it are the step's own
   * — every operation's of a Repeat (`foldOpSteps`). Of the same state as
   * `summary`; null with it.
   */
  since: number | null;
  /**
   * Whether an Import CP step landed the state shown: its own creases are
   * then the whole pattern, collapsed along at once, not an instruction
   * over one. Of the same state as `summary`.
   */
  imported: boolean;
  /**
   * The scene the panes show. While the step on screen has yet to land, or
   * its scene is on its way, the last one shown stays up rather than leaving
   * the panes blank; null once the step on screen can have none (broken,
   * locked) and before anything was shown. Null too while the state shown is
   * 3D: a flat pane draws nothing for it rather than a wrong flat picture
   * (`implementation-plans/fold-3d-folds.md`; the 3D pane is Phase 2's).
   */
  scene: FoldScene | null;
  /**
   * What the canvas picks among on the state shown: null until they are in,
   * and for a 3D state, whose landmarks are its planes' (Phase 2's plane
   * view), so a flat pane has nothing to pick on it.
   */
  landmarks: FoldLandmarks | null;
  /** The Divide-line marks a reader sees there (plan D6). */
  marks: readonly FoldMark[];
  /** Their points, as the landmark query takes them, each with its mark. */
  markPoints: readonly FoldMarkPoint[];
  /**
   * Everything a pointer move over either pane reads: null until the step
   * on screen's own scene is in, so nothing is located on the one before.
   */
  index: FoldPickIndex | null;
  picking?: FoldPickPreparation | null;
  pickingStatus?: 'idle' | 'preparing' | 'ready' | 'error';
  /**
   * Whether the folded pane is 3D (`foldShowsPlaced`, the one predicate):
   * the state shown is 3D, or, while it loads, its path holds an angled op.
   * Nothing holds it 3D past that: a sequence tool's flat preview is flat.
   */
  placed?: boolean;
  /** The 3D state's scene the pane draws while it is 3D: kept while the next one loads, as `scene` is. */
  placedScene?: FoldPlacedScene | null;
  /** The state shown is flat and its own scene is in (`scene` is not a stand-in for one still on its way). */
  flatShown?: boolean;
  /** The state shown is 3D and its own scene is in (`placedScene` is not a stand-in). */
  placedShown?: boolean;
  /**
   * The step on screen can have no picture (broken, locked): the folded pane
   * shows none, flat or 3D, rather than the last picture it had.
   */
  pictureless?: boolean;
  /**
   * Which state is shown, for the camera: the step on screen's id (null for
   * the sheet), or a sequence tool's preview, folded from it.
   */
  shown?: FoldShownStep;
  /**
   * The state the panes show: a sequence tool's landed preview, or the step
   * on screen. What a click on the 3D pane is made on, so what its planes'
   * landmarks are asked of (`useFoldPlacedPicking`).
   */
  shownState?: FoldEngineStateHandle | null;
  /**
   * The state shown is a landing kept on show while the tool's next preview
   * is on its way: the session let it go when it asked for the next
   * (`FoldSession.preview`). What was asked of it is still known; nothing new
   * may be asked of it, which the engine, no longer holding it, would answer
   * `unknown_state`, and the session take for a replay it lost.
   */
  shownLetGo?: boolean;
  /**
   * On a 3D state, the map of its picture at the frame the camera settled on
   * (`FoldPlacedMap`), which the tools draw on its paper through; set on the
   * view the tools read (`useFoldPlacedTools`), null until the frame settles.
   */
  placedMap?: FoldPlacedMap | null;
}

/** The state the panes show, as a step of the tree: the camera follows a re-base between two of them (D5). */
export interface FoldShownStep {
  /** The step on screen; null for the sheet. */
  cursor: string | null;
  /** A sequence tool's landed preview, shown in its place: its op, and how it moved the frame. */
  preview: { op: FoldOp; rebase: FoldRigidMotion | null } | null;
  /** What the 3D fold that landed the shown state turned; null for any other step. */
  report: FoldSpatialFoldReport | null;
}

/** A state the panes can show: its scene and its summary, together, the step count of the state before it, and whether an import landed it. */
interface FoldPicture {
  /** Flat or 3D: a 3D state's replaces the picture shown before it, and draws nothing flat. */
  scene: FoldStateScene;
  summary: FoldStateSummary;
  since: number;
  imported: boolean;
}

const NO_MARKS: readonly FoldMark[] = [];

/** Every point each mark makes, with the mark it came from. */
export function foldMarkPoints(marks: readonly FoldMark[]): FoldMarkPoint[] {
  return marks.flatMap((mark) => markPoints(mark).map((at) => ({ at, mark: mark.id })));
}

/** The marks visible at the step on screen; empty before the first edit, when there is no sequence. */
export function foldMarksAt(
  sequence: FoldSequenceDocument | null,
  cursorId: string | null
): readonly FoldMark[] {
  return sequence ? visibleMarks(sequence, cursorId) : NO_MARKS;
}

/** Whether the step on screen will have a picture once it loads: it is landing, or landed. */
const loading = (cursor: FoldSessionNode) =>
  cursor.status !== 'broken' && cursor.status !== 'locked';

/**
 * The picture to show: the step on screen's own once it is in; while it
 * loads, the last one shown. Kept as of the last commit so it outlives the
 * render that showed it, and replaced only by a newer picture: one of the
 * same scene and summary leaves the one kept as it is.
 */
function usePicture(fresh: FoldPicture | null, keep: boolean): FoldPicture | null {
  const shown = useKeptAtCommit<FoldPicture>((last) =>
    fresh && (fresh.scene !== last?.scene || fresh.summary !== last.summary) ? fresh : last
  );
  return fresh ?? (keep ? shown : null);
}

/**
 * The state on screen as the canvas reads it: its scene and landmarks from
 * the engine, asked once per state (and per set of marks), and the pick index
 * built from them once. Tier 1 of D14 reads only this.
 */
export function useFoldStateView(): FoldStateView {
  const cursor = useFoldCursor();
  const cursorId = useFoldSessionState((snapshot) => snapshot.cursor);
  const sequence = useFoldSessionState((snapshot) => snapshot.sequence);
  // The sequence tools show another state than the step on screen once their
  // preview lands: the pose Unfold to step returns to, or Repeat's result.
  // So does Collapse: the paper collapsed, where its creases are set again.
  const tool = useFoldTools((state) => state.tool);
  const pending = useFoldSessionState((s) => s.pending);
  const showsLanding = isSequenceTool(tool) || tool === 'collapse';
  const landedReturn =
    showsLanding && pending.status === 'landed' && pending.request.op.kind === tool
      ? pending
      : null;
  // While the tool's next preview is on its way from the same step, the one it last landed stays on show: the pane
  // does not turn to the step on screen and back (3D, then flat again) between two flat targets. Only from one
  // preview to the next: once the tool lets go, or a preview is refused, nothing is kept.
  const nextReturn =
    showsLanding && pending.status === 'working' && pending.request.op.kind === tool
      ? pending
      : null;
  const lastReturn = useKeptAtCommit<NonNullable<typeof landedReturn>>(
    (last) => landedReturn ?? (nextReturn ? last : null)
  );
  const returned =
    landedReturn ??
    (nextReturn && lastReturn && sameFoldState(lastReturn.parent, nextReturn.parent)
      ? lastReturn
      : null);
  const marks = useMemo(() => foldMarksAt(sequence, cursorId), [sequence, cursorId]);
  const candidatePoints = useMemo(() => foldMarkPoints(marks), [marks]);
  // View-only sequence edits recreate the marks array. Picking is keyed by
  // material references, not document identity or the spread controls.
  const marksKey = JSON.stringify(candidatePoints);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const points = useMemo(() => candidatePoints, [marksKey]);
  // The landmarks with the marks as point landmarks: a new call when the
  // marks change, the same call (and no new ask) while they stay.
  const pointsKey = points.map(({ at }) => `${at[0]},${at[1]}`).join(';');
  const landmarksQuery = useMemo<FoldStateCall<FoldLandmarks | null>>(
    () => foldLandmarksQuery(points.map(({ at }) => at)),
    // `points` is read through its key: an equal list must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pointsKey]
  );
  const shownState = returned?.state ?? cursor.state;
  const scene = useFoldStateQuery(shownState, FOLD_SCENE_QUERY);
  const landmarks = useFoldStateQuery(shownState, landmarksQuery);
  // A landed preview becomes the step on screen when it is committed, with
  // these marks: its landmarks are asked now, while the folder looks at it,
  // so the canvas can pick on the step the moment it is committed.
  const landedPending = pending.status === 'landed' ? pending.state : null;
  useEffect(() => {
    if (!landedPending) return;
    foldSession()
      .query(landedPending, landmarksQuery)
      .catch((error: unknown) => reportError(error, { surface: 'fold:landed-landmarks' }));
  }, [landedPending, landmarksQuery]);
  const summary = returned?.summary ?? cursor.summary;
  // The operation that landed the state shown: the sequence tool's preview, or the step on screen.
  const node = cursorId === null ? undefined : sequence?.steps.find((step) => step.id === cursorId);
  const op = returned ? returned.request.op : node && !isLockedStep(node) ? node.op : null;
  const fresh = useMemo(
    () =>
      scene && summary
        ? {
            scene,
            summary,
            since: summary.step - (op ? foldOpSteps(op) : 1),
            imported: op?.kind === 'cp-jump',
          }
        : null,
    [scene, summary, op]
  );
  const picture = usePicture(fresh, loading(cursor));
  const picking = useFoldPickPreparation(flatSceneOf(scene), landmarks, points);
  const index = picking.prepared?.index ?? null;

  // 3D or flat: the one predicate, asked of the state shown; while it lands, of its path.
  const pathHoldsAngle = useMemo(
    () =>
      sequence && cursorId !== null
        ? foldPathHoldsAngle(pathTo(foldStepTree(sequence.steps), cursorId))
        : false,
    [sequence, cursorId]
  );
  const landing = loading(cursor);
  // Exactly while the state shown is 3D: a sequence tool's flat preview from a 3D step shows flat.
  const placed = foldShowsPlaced(returned?.summary ?? cursor.summary, {
    holdsAngle: pathHoldsAngle,
    landing,
  });
  const placedScene = useKept(
    picture && isPlacedFoldScene(picture.scene) ? picture.scene : null,
    placed
  );
  const shown = useMemo<FoldShownStep>(
    () => ({
      cursor: cursorId,
      preview: returned
        ? { op: returned.request.op as FoldOp, rebase: returned.rebase ?? null }
        : null,
      report: (returned ? returned.spatial : cursor.spatial) ?? null,
    }),
    [cursorId, returned, cursor.spatial]
  );
  return {
    cursorId,
    summary: picture?.summary ?? summary,
    since: picture?.since ?? null,
    imported: picture?.imported ?? false,
    scene: flatSceneOf(picture?.scene),
    landmarks,
    marks,
    markPoints: points,
    // Unfold to step takes no clicks; Repeat's axis may be drawn on its own preview, as on the step before it.
    picking: picking.prepared,
    pickingStatus: picking.status,
    index: tool === 'unfold-to' ? null : index,
    placed,
    placedScene,
    flatShown: fresh !== null && !isPlacedFoldScene(fresh.scene),
    placedShown: fresh !== null && isPlacedFoldScene(fresh.scene),
    pictureless: returned === null && !landing,
    shown,
    shownState,
    shownLetGo: landedReturn === null && returned !== null,
  };
}

/** A value kept while `keep` holds and a fresh one is on its way: the last 3D scene, while the next 3D state loads. */
function useKept<T>(fresh: T | null, keep: boolean): T | null {
  const kept = useKeptAtCommit<T>((last) => fresh ?? last);
  return fresh ?? (keep ? kept : null);
}
