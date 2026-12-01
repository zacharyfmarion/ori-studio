/**
 * Review state for the three-angle vertex solve.
 *
 * The tool's engine is the ordinary `line-entity` one: it picks three creases
 * and emits a commit. What happens to that commit is the difference — closing a
 * vertex generally admits more than one set of fold angles, so instead of
 * applying, the hook holds the answers, previews whichever one is selected, and
 * waits.
 *
 * The state lives here rather than in the `ToolEngine` reducer because stepping
 * and applying are driven by keys and buttons, not by pointers; widening
 * `ToolInput['kind']` would touch every engine's exhaustive switch for one
 * tool's benefit. See vertexSolveReview.ts and the implementation plan.
 *
 * What it renders through is generic: the hook produces a
 * {@link CpToolOptionWindow} descriptor and nothing about the window knows what
 * a fold angle is.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import type {
  OristudioCpCommandPayload,
  OristudioCpCommandPreview,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import { cpToolUnavailableMessage } from '../tools/toolUnavailable';
import { toolPreviewSegments } from '../tools/toolPreviewSegments';
import type { ToolPreviewSegment } from '../tools/types';
import { boundsOfPoints, type CpToolOptionWindow } from '../toolOptions/toolOptionWindow';
import {
  isSteppable,
  outcomeForPreview,
  stepReview,
  type VertexSolveReview,
} from './vertexSolveReview';

const OPERATION: OristudioCpOperationId = 'VertexSolveFoldAngles';

function keyForReview(review: VertexSolveReview): string {
  return `${review.lineIds.join(',')}:${review.index}`;
}

export interface UseVertexSolveOptions {
  preview: (
    operationId: OristudioCpOperationId,
    payload: OristudioCpCommandPayload
  ) => Promise<OristudioCpCommandPreview | null>;
  execute: (
    operationId: OristudioCpOperationId,
    payload: OristudioCpCommandPayload
  ) => Promise<boolean>;
  /** Fills in grid width, active colour and the rest, as the panel does. */
  buildPayload: (payload: OristudioCpCommandPayload) => OristudioCpCommandPayload;
  /**
   * Anything whose identity changes when the document's creases do — the
   * segment array will do. See the effect that watches it.
   */
  documentVersion: unknown;
}

export interface VertexSolveController {
  review: VertexSolveReview | null;
  /** Whether back/forward should be offered — more than one answer to see. */
  steppable: boolean;
  /**
   * The three creases as the selected answer would leave them, carrying their
   * solved mountain/valley and fold angle — so the canvas ramp and the angle
   * badges show what applying would do, in the channel they already use.
   */
  segments: readonly ToolPreviewSegment[];
  /**
   * The creases whose place the preview has taken, as 1-based ids — so the
   * document stops drawing them and the answer stands on its own.
   *
   * Driven by the *preview*, not by the review: they must appear and disappear
   * in the same render, or the creases would vanish for the length of a kernel
   * round trip and come back as the preview arrived.
   */
  replacedLineIds: readonly number[];
  /** The on-canvas window, or null when the tool has no question open. */
  option: CpToolOptionWindow | null;
  /**
   * Take the tool's three-crease commit. Applies straight away when there is a
   * single isolated answer; otherwise enters review. Returns whether it handled
   * the commit, so the caller knows not to execute it itself.
   */
  begin: (lineIds: readonly number[]) => Promise<boolean>;
  step: (delta: number) => void;
  apply: () => Promise<void>;
  cancel: () => void;
}

/** What the kernel said about the answer currently being shown. */
interface SolvedPreview {
  /** The line ids and candidate index this response belongs to. */
  key: string;
  /** The document whose geometry produced this response. */
  documentVersion: unknown;
  /** The operation and preview request that produced this response. */
  operationId: number;
  requestId: number;
  /**
   * The three creases as they would become, **in the order they were picked** —
   * the kernel re-orders them out of its own fan order for exactly this, so
   * these zip against `review.lineIds` with no geometry matching.
   */
  segments: readonly OristudioCpLineSegment[];
  /** The vertex, named by the kernel rather than re-derived here. */
  anchor: Point | null;
}

export function useVertexSolve(options: UseVertexSolveOptions): VertexSolveController {
  const { t } = useTranslation(['tools']);
  const [review, setReview] = useState<VertexSolveReview | null>(null);
  const [solved, setSolved] = useState<SolvedPreview | null>(null);
  // The options object is rebuilt on every panel render; keeping it in a ref
  // means the returned callbacks stay stable, so the shortcut registry is not
  // re-bound on every keystroke's worth of state change. Written in an effect
  // rather than during render — the callbacks that read it all run later (a
  // click, a keypress, an async response), so there is nothing to miss.
  const latest = useRef({ ...options, t });
  useEffect(() => {
    latest.current = { ...options, t };
  });
  /** The document the open review was solved against. */
  const documentAtReview = useRef<unknown>(null);
  // A begin/cancel/document change invalidates the whole operation. A separate
  // request counter orders previews within that operation (notably fast steps).
  const operation = useRef(0);
  const request = useRef(0);
  useEffect(
    () => () => {
      operation.current += 1;
      request.current += 1;
    },
    []
  );

  const payloadFor = useCallback(
    (lineIds: readonly number[], index: number): OristudioCpCommandPayload =>
      latest.current.buildPayload({ line_ids: [...lineIds], candidate_index: index }),
    []
  );

  const begin = useCallback(
    async (lineIds: readonly number[]) => {
      if (lineIds.length < 3) return false;
      const operationId = ++operation.current;
      request.current += 1;
      const documentVersion = latest.current.documentVersion;
      documentAtReview.current = documentVersion;
      setReview(null);
      setSolved(null);
      const preview = await latest.current.preview(OPERATION, payloadFor(lineIds, 0));
      if (operationId !== operation.current || documentVersion !== latest.current.documentVersion) return true;
      const outcome = outcomeForPreview(lineIds, preview);
      if (outcome.kind === 'none') {
        // A toast rather than the context panel's inline line.
        //
        // The panel's version is for a *continuous* state — the completion tool
        // recomputes it on every pointer move, so it reads as a running
        // commentary on wherever the cursor is. This is a discrete answer to a
        // question the user just finished asking, and it landed there for a
        // fraction of a second before the next preview wiped it, which is worse
        // than not saying anything.
        const message = cpToolUnavailableMessage(latest.current.t, outcome.reason);
        if (message) toast.info(message);
        documentAtReview.current = null;
        setReview(null);
        return true;
      }
      if (outcome.kind === 'apply') {
        documentAtReview.current = null;
        setReview(null);
        await latest.current.execute(OPERATION, payloadFor(lineIds, 0));
        return true;
      }
      setReview(outcome.review);
      return true;
    },
    [payloadFor]
  );

  // Drop the review if the document changes under it.
  //
  // Line ids are *indices*, so an undo or a parallel edit leaves both the solve
  // and the replaced set pointing at whatever now occupies those slots. The
  // answers were already stale at that point; what makes it worth guarding is
  // that the creases are hidden, so a stale set would blank geometry that has
  // nothing to do with the solve.
  //
  // `apply` clears the review before it commits, so its own mutation never
  // reaches here.
  const { documentVersion } = options;
  useEffect(() => {
    if (documentVersion === documentAtReview.current) return;
    // With neither a pending begin nor an open review there is nothing to
    // invalidate (including on the initial mount).
    if (!review && documentAtReview.current === null) return;
    operation.current += 1;
    request.current += 1;
    documentAtReview.current = null;
    setReview(null);
    setSolved(null);
  }, [documentVersion, review]);

  // Re-preview whenever the selected answer changes, so stepping shows the
  // creases that answer would produce. Guarded by a request id because the
  // previews are async and a fast step would otherwise let an older response
  // land last.
  const key = review ? keyForReview(review) : null;
  useEffect(() => {
    if (!review || !key) {
      request.current += 1;
      setSolved(null);
      return;
    }
    const id = ++request.current;
    const operationId = operation.current;
    const reviewDocument = documentAtReview.current;
    void latest.current
      .preview(OPERATION, payloadFor(review.lineIds, review.index))
      .then((preview) => {
        if (
          id !== request.current ||
          operationId !== operation.current ||
          reviewDocument !== latest.current.documentVersion
        ) {
          return;
        }
        if (!preview) {
          setSolved(null);
          return;
        }
        setSolved({
          key,
          documentVersion: reviewDocument,
          operationId,
          requestId: id,
          segments: preview.segments,
          anchor: preview.points?.[0] ?? null,
        });
        // Only the kernel knows whether the answer now shown is the one the
        // creases already hold, whether it folds one of them against a direction
        // the user marked, or whether it declines to fold one at all. All three
        // are refreshed from the same response that produced the segments rather
        // than guessed at step time.
        const isCurrent = preview.candidate_is_current === true;
        const contradictsHint = preview.candidate_contradicts_hint === true;
        const leavesUndecided = preview.candidate_leaves_undecided === true;
        setReview((current) =>
          current &&
          keyForReview(current) === key &&
          (current.isCurrent !== isCurrent ||
            current.contradictsHint !== contradictsHint ||
            current.leavesUndecided !== leavesUndecided)
            ? { ...current, isCurrent, contradictsHint, leavesUndecided }
            : current
        );
      });
    // `key` is the identity of what is being previewed; `review` itself is a new
    // object on every step even when nothing about the request changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, payloadFor]);

  const currentSolved =
    review && solved?.key === key && solved.documentVersion === documentVersion ? solved : null;

  const step = useCallback((delta: number) => {
    // Invalidate synchronously so even an apply closure from this render cannot
    // commit the old branch before React processes the state update.
    request.current += 1;
    setSolved(null);
    setReview((current) => (current ? stepReview(current, delta) : current));
  }, []);

  const apply = useCallback(async () => {
    const current = review;
    // A step changes the branch before its async preview returns. Never let
    // Apply pair the previous branch's drawing with the new branch's index.
    if (
      !current ||
      !currentSolved ||
      currentSolved.operationId !== operation.current ||
      currentSolved.requestId !== request.current ||
      documentAtReview.current !== latest.current.documentVersion
    ) {
      return;
    }
    // Invalidate every in-flight preview before the commit changes the document.
    operation.current += 1;
    request.current += 1;
    documentAtReview.current = null;
    setReview(null);
    setSolved(null);
    await latest.current.execute(OPERATION, payloadFor(current.lineIds, current.index));
  }, [currentSolved, payloadFor, review]);

  const cancel = useCallback(() => {
    operation.current += 1;
    request.current += 1;
    documentAtReview.current = null;
    setReview(null);
    setSolved(null);
  }, []);

  const segments = useMemo(
    () => toolPreviewSegments(currentSolved?.segments, OPERATION),
    [currentSolved]
  );

  const replacedLineIds = useMemo(
    () => (review && currentSolved ? [...review.lineIds] : []),
    [currentSolved, review]
  );

  const option = useMemo((): CpToolOptionWindow | null => {
    if (!review || !currentSolved) return null;
    // The three creases, plus the vertex — so a solve whose creases all run one
    // way still frames the point they meet at rather than sitting off it.
    const bounds = boundsOfPoints([
      ...currentSolved.segments.flatMap((segment) => [segment.a, segment.b]),
      ...(currentSolved.anchor ? [currentSolved.anchor] : []),
    ]);
    if (!bounds) return null;
    // Ordered by what the user stands to lose, not by how interesting each note
    // is. The hint clash comes first because it is the only one that *destroys*
    // something — applying replaces the direction mark, and there is no way to
    // notice afterwards that it was ever there. Next is the answer that declines
    // to decide one of the three picks: nothing is lost, but a pick that does
    // not move is the thing a user would otherwise have to spot for themselves
    // against a counter that says all three are answered. The last two describe
    // an answer that costs nothing to look at again.
    const note = review.contradictsHint
      ? t(
          'tools:cpContext.solveAngles.againstHint',
          'This folds a crease the opposite way from the direction remembered for it — applying replaces that.'
        )
      : review.leavesUndecided
        ? t(
            'tools:cpContext.solveAngles.leavesUndecided',
            'This answer does not fold one of the creases at all, so it stays undecided — step to see an answer that decides all three.'
          )
        : review.isFamily
          ? t(
              'tools:cpContext.solveAngles.family',
              'These three creases leave one degree of freedom, so this is one of infinitely many answers — pick a different third crease for a definite one.'
            )
          : review.isCurrent
            ? t(
                'tools:cpContext.solveAngles.current',
                'This is what the vertex already does — step to see the alternative.'
              )
            : null;
    return {
      bounds,
      title: t('tools:cpContext.solveAngles.title', 'Fold angles'),
      index: review.index,
      count: review.count,
      note,
      onStep: step,
      onApply: () => void apply(),
      onCancel: cancel,
    };
  }, [apply, cancel, currentSolved, review, step, t]);

  return useMemo(
    () => ({
      review,
      steppable: isSteppable(review),
      segments,
      replacedLineIds,
      option,
      begin,
      step,
      apply,
      cancel,
    }),
    [apply, begin, cancel, option, replacedLineIds, review, segments, step]
  );
}
