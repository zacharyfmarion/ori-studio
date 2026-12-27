/**
 * The active path, landed, for what leaves a Fold sequence (`foldHandOffs.ts`)
 * and the picture of it (`foldFilePicture.ts`): the engine is held while they
 * work, and what keeps one from happening is a {@link FoldHandOffBlocked}.
 */
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import type { FoldSession, FoldSessionWorker } from '../session/foldSession';
import { foldPathReady, type FoldPathReady } from './foldSessionWaits';

/** Why a hand-off did not happen (`foldHandOffBlockedWords`). */
export type FoldHandOffBlock =
  /** A step of the active path no longer folds, or was made by a newer build. */
  | 'path-broken'
  /** The engine could not be reached, or went away mid-way. */
  | 'unavailable'
  /** The path has no numbered step: nothing to export. */
  | 'no-step'
  /** "This step" with the flat sheet on screen, or a turn before the first step: no page to open on. */
  | 'sheet-on-screen'
  /** The FOLD file would be over the export's size cap. */
  | 'too-large';

/** A hand-off that did not happen, for a reason that is not a defect. */
export class FoldHandOffBlocked extends Error {
  constructor(readonly why: FoldHandOffBlock) {
    super(`The sequence could not be handed off: ${why}`);
    this.name = 'FoldHandOffBlocked';
  }
}

/** Run `handOff` with the active path landed, the engine held while it does. */
export async function withLandedPath<T>(
  session: FoldSession,
  handOff: (path: FoldPathReady) => Promise<T>
): Promise<T> {
  const release = session.retain();
  try {
    const path = await foldPathReady(session);
    if (path.status !== 'ready') {
      throw new FoldHandOffBlocked(path.reason === 'no-state' ? 'path-broken' : 'unavailable');
    }
    return await handOff(path);
  } finally {
    release();
  }
}

/** The path's last state: its tip, or the sheet for a sequence with no step. */
export function tipOf(path: FoldPathReady): FoldEngineStateHandle {
  return path.steps.at(-1)?.state ?? path.sheet;
}

/**
 * Ask the engine about a landed state, which it must still hold. Every
 * hand-off takes a 3D state as it takes a flat one
 * (`implementation-plans/fold-3d-folds.md`, "Downstream"), so whatever the
 * engine throws is a defect, for the crash reporter.
 */
export async function askLanded<T>(
  session: FoldSession,
  state: FoldEngineStateHandle,
  call: (engine: FoldSessionWorker, id: number) => Promise<T>
): Promise<T> {
  const answer = await session.withState(state, call);
  if (answer.status === 'answered') return answer.value;
  throw new FoldHandOffBlocked('unavailable');
}
