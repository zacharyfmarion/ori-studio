import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import type {
  OristudioCpCommandPayload,
  OristudioCpCommandPreview,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { creaseFoldAngle, formatFoldAngle } from '../../lib/foldAngle';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import { cpToolUnavailableMessage } from '../tools/toolUnavailable';
import { toolPreviewSegments } from '../tools/toolPreviewSegments';
import { cpContentBounds } from '../cpContentBounds';
import type { CpToolOptionWindow } from '../toolOptions/toolOptionWindow';
import {
  isSteppable,
  outcomeForPreview,
  stepReview,
  type VertexSolveReview,
} from './vertexSolveReview';

type SolveOperation = 'VertexSolveFoldAngles' | 'VertexAddCreaseAdjustFold';

export function isVertexSolveOperation(id?: OristudioCpOperationId | null): id is SolveOperation {
  return id === 'VertexSolveFoldAngles' || id === 'VertexAddCreaseAdjustFold';
}

interface Options {
  preview: (
    id: OristudioCpOperationId,
    payload: OristudioCpCommandPayload
  ) => Promise<OristudioCpCommandPreview | null>;
  execute: (id: OristudioCpOperationId, payload: OristudioCpCommandPayload) => Promise<boolean>;
  buildPayload: (payload: OristudioCpCommandPayload) => OristudioCpCommandPayload;
  lineSegments?: readonly OristudioCpLineSegment[];
  activeOperation?: OristudioCpOperationId;
}

interface Shown {
  operation: SolveOperation;
  lineSegments: Options['lineSegments'];
  payload: OristudioCpCommandPayload;
  review: VertexSolveReview;
  preview: OristudioCpCommandPreview;
}

/** Keep each step's payload, overlay, warnings and Apply action together. A new
 * pick, mode, document or cancellation invalidates outstanding worker replies. */
export function useVertexSolve(options: Options) {
  const { t } = useTranslation(['tools']);
  const [shown, setShown] = useState<Shown | null>(null);
  const request = useRef(0);
  const requestedIndex = useRef(0);
  const invalidate = useCallback(() => {
    request.current++;
  }, []);
  const cancel = useCallback(() => {
    invalidate();
    setShown(null);
  }, [invalidate]);
  useLayoutEffect(() => {
    cancel();
    return invalidate;
  }, [options.lineSegments, options.activeOperation, cancel, invalidate]);

  const { preview, execute, lineSegments, activeOperation, buildPayload } = options;
  const show = useCallback(
    async (operation: SolveOperation, payload: OristudioCpCommandPayload, initial: boolean) => {
      const id = ++request.current;
      const response = await preview(operation, payload);
      if (request.current !== id || !response) return;
      const mixed = response.mixed_fold;
      const lineIds = mixed ? [mixed.adjusted_line_id] : (payload.line_ids ?? []);
      const outcome = outcomeForPreview(
        lineIds,
        response,
        operation === 'VertexAddCreaseAdjustFold' || !initial
      );
      if (outcome.kind === 'none') {
        setShown(null);
        const message = cpToolUnavailableMessage(t, outcome.reason);
        if (message) toast.info(message);
      } else if (outcome.kind === 'apply') {
        await execute(operation, payload);
      } else {
        const review = { ...outcome.review, index: payload.candidate_index ?? 0 };
        setShown({ operation, lineSegments, payload, review, preview: response });
      }
    },
    [lineSegments, execute, preview, t]
  );

  const begin = useCallback(
    (operation: SolveOperation, picks: OristudioCpCommandPayload) => {
      cancel();
      requestedIndex.current = 0;
      return show(operation, buildPayload({ ...picks, candidate_index: 0 }), true);
    },
    [buildPayload, cancel, show]
  );

  const current =
    shown?.lineSegments === lineSegments && shown?.operation === activeOperation
      ? shown
      : null;
  const review = current?.review ?? null;
  const step = useCallback(
    (delta: number) => {
      if (!current || !isSteppable(current.review)) return;
      const next = stepReview({ ...current.review, index: requestedIndex.current }, delta);
      requestedIndex.current = next.index;
      void show(current.operation, { ...current.payload, candidate_index: next.index }, false);
    },
    [current, show]
  );

  const apply = useCallback(async () => {
    if (!current) return;
    cancel();
    await execute(current.operation, current.payload);
  }, [cancel, current, execute]);
  const segments = useMemo(
    () => toolPreviewSegments(current?.preview.segments, current?.operation),
    [current]
  );

  // Scan the drawing once when review opens. Each candidate uses the same frame.
  const reviewedLines = current?.lineSegments;
  const bounds = useMemo(
    () => reviewedLines && cpContentBounds({ lineSegments: reviewedLines, modelToSvg: (point) => point }),
    [reviewedLines]
  );
  const option = useMemo((): CpToolOptionWindow | null => {
    if (!current || !bounds) return null;
    const { preview: result, review } = current;
    const notes: string[] = [];
    const mixed = result.mixed_fold;
    if (mixed) {
      const [adjusted, added] = result.segments.map(creaseFoldAngle);
      if (adjusted != null && added != null) {
        const before =
          mixed.previous_degrees == null
            ? t('tools:cpContext.solveAngles.undecided', 'Undecided')
            : formatFoldAngle(mixed.previous_degrees);
        notes.push(
          t(
            'tools:cpContext.solveAngles.changes',
            'Existing {{before}} → {{after}} · New {{added}}',
            {
              before,
              after: formatFoldAngle(adjusted),
              added: formatFoldAngle(added),
            }
          )
        );
      }
      if (mixed.self_crossing)
        notes.push(
          t(
            'tools:cpContext.solveAngles.crossing',
            'The folded paper crosses itself at this vertex.'
          )
        );
      if (mixed.additional_family)
        notes.push(
          t(
            'tools:cpContext.solveAngles.free',
            'Several fold angles are possible. Set the existing fold angle, then use Foldable Line.'
          )
        );
    }
    if (review.contradictsHint) {
      notes.push(
        t(
          'tools:cpContext.solveAngles.againstHint',
          'This folds a crease the opposite way from the direction remembered for it — applying replaces that.'
        )
      );
    } else if (review.leavesUndecided) {
      notes.push(
        t(
          'tools:cpContext.solveAngles.leavesUndecided',
          'This answer does not fold one of the creases at all, so it stays undecided — step to see an answer that decides all three.'
        )
      );
    } else if (review.isFamily) {
      notes.push(
        t(
          'tools:cpContext.solveAngles.family',
          'These three creases leave one degree of freedom, so this is one of infinitely many answers — pick a different third crease for a definite one.'
        )
      );
    } else if (review.isCurrent) {
      notes.push(
        t(
          'tools:cpContext.solveAngles.current',
          'This is what the vertex already does — step to see the alternative.'
        )
      );
    }
    return {
      bounds,
      clipFrameToViewport: true,
      title: t('tools:cpContext.solveAngles.title', 'Fold angles'),
      index: review.index,
      count: review.count,
      note: notes.join(' '),
      onStep: step,
      onApply: () => void apply(),
      onCancel: cancel,
    };
  }, [current, bounds, step, apply, cancel, t]);

  return useMemo(
    () => ({
      review,
      steppable: isSteppable(review),
      segments,
      replacedLineIds: review?.lineIds ?? [],
      option,
      begin,
      step,
      apply,
      cancel,
    }),
    [review, segments, option, begin, step, apply, cancel]
  );
}
