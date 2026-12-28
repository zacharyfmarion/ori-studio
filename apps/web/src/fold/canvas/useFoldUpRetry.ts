import { useMemo, useState } from 'react';
import type { FoldPaperSide } from '../document/foldSequenceDocument';
import { foldStepInputKey } from '../session/foldSessionEngine';
import { needsUpRetry, withFoldUp } from '../tools/needsUpRetry';
import type { FoldRefused } from '../tools/refusalNotice';
import type { FoldToolStep } from './useFoldToolPreview';

/** A step the tools built, and the retry of it with `up` once the engine asked for one. */
export interface FoldUpRetry {
  /** What to preview and commit: the step built, or once it was refused `needs_up`, the same with its `up`. */
  step: FoldToolStep | null;
  /**
   * Whether `refused` is the built step's `needs_up`, which it is about to be
   * asked again for with its `up`: then it is no refusal to show. Asked once
   * per step; the retry's own refusal is shown as it comes.
   */
  retrying: (refused: FoldRefused | null) => boolean;
}

/**
 * The `needs_up` retry (`tools/needsUpRetry.ts`): a fold that leaves the
 * model flat off the table, asked again once with `up` set to `side`, the
 * side D5 names for the built step (`foldUpSide`: the staying paper's side
 * that faced the camera comes up). The retry is kept by the built step's
 * key, so a new line, side, seed or angle builds a step that is asked as it
 * is first.
 */
export function useFoldUpRetry(
  built: FoldToolStep | null,
  side: FoldPaperSide | undefined
): FoldUpRetry {
  const [asked, setAsked] = useState<{ key: string; up: FoldPaperSide } | null>(null);
  const retried = built !== null && asked !== null && asked.key === built.key ? asked : null;
  const step = useMemo<FoldToolStep | null>(() => {
    if (!built || !retried) return built;
    const op = withFoldUp(built.op, retried.up);
    return {
      op,
      ...(built.choices ? { choices: built.choices } : {}),
      key: foldStepInputKey({ op, choices: built.choices }),
    };
  }, [built, retried]);
  return {
    step,
    retrying: (refused) => {
      if (!built || retried) return false;
      const up = needsUpRetry(built.op, refused, side);
      if (up === null) return false;
      // Set while rendering, as a value derived from the last render is: the next render asks with `up`.
      setAsked({ key: built.key, up });
      return true;
    },
  };
}
