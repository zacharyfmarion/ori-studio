import { useMemo, useRef, useState } from 'react';
import { clampSpatialSpreadAmount } from '../../paper3d/spatialSpreadAmount';
import type { DiagramCpRender } from '../document/diagramDocument';
import type { LinkedPoseRequest } from './linkedPose';

/**
 * What captures the Amount slider's let-go: a linked pattern's pose
 * controller, or a Fold step's own capture. What it comes to is its own to say.
 */
export interface SpatialSpreadCommit {
  run: (request: LinkedPoseRequest) => Promise<unknown>;
}

export interface SpatialSpreadAmount {
  amount: number;
  disabled: boolean;
  preview: (amount: number) => void;
  commit: () => void;
}

/** A slider gesture changes only the live amount; release captures once through
 * the existing pose controller, so undo and stale-source checks stay shared. A
 * Fold step's 3D picture runs its own capture (`useFoldStep3dPose`). */
export function useSpatialSpreadAmount(
  key: string | null,
  render: DiagramCpRender | null,
  controller: SpatialSpreadCommit | null,
  disabled: boolean
): SpatialSpreadAmount | null {
  const stored = render?.mode === 'folded-3d' ? render.spread : undefined;
  const [previewed, setPreviewed] = useState<{
    key: string | null;
    stored: typeof stored;
    amount: number;
  } | null>(null);
  const current = useRef(previewed);
  return useMemo(
    () =>
      stored && controller
        ? {
            amount:
              previewed?.key === key && previewed.stored === stored
                ? previewed.amount
                : stored.amount,
            disabled,
            preview: (amount: number) => {
              if (disabled || !Number.isFinite(amount)) return;
              const next = {
                key,
                stored,
                amount: clampSpatialSpreadAmount(amount),
              };
              current.current = next;
              setPreviewed(next);
            },
            commit: () => {
              const pending = current.current;
              if (disabled || pending?.key !== key || pending.stored !== stored) return;
              void controller.run({ verb: 'spread-amount', amount: pending.amount }).finally(() => {
                if (current.current === pending) {
                  current.current = null;
                  setPreviewed(null);
                }
              });
            },
          }
        : null,
    [key, stored, controller, disabled, previewed]
  );
}
