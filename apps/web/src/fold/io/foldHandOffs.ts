/**
 * What leaves a Fold sequence (plan D6, D10, D11): Send to Edit, the FOLD
 * export and the paper export of its steps. Send to Edit follows the cursor;
 * the sequence exports follow the complete active path.
 *
 * Each holds the engine for as long as it works, so it runs from the menu
 * with no Fold surface mounted: the session replays the path if it must, and
 * a hand-off waits for the states it needs to land. A sequence export refuses
 * a path with a step that no longer folds or that this build cannot read.
 *
 * The app's stores, toasts and file dialogs are injected, so the hand-offs are
 * tested over a fake session; the app binds them in `foldIoCommands.ts` and,
 * the exports, in their window's tabs (`components/fold/export`).
 */

import type { TFunction } from 'i18next';
import type { SendToEditPayload } from '../../designKinds/types';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { StepDiagramModel } from '../../lib/stepDiagram/stepDiagramModel';
import type { PaperExportTarget } from '../../paperExport/paperExportTarget';
import { exportFilename } from '../../platform/exportFilename';
import { foldOpSteps } from '../document/foldSequenceDocument';
import { foldSendToEditPayload } from '../engine/foldEngineIoSendToEdit';
import type { FoldSentFolded } from '../engine/foldEngineIoWire';
import type { FoldEngineRefused } from '../engine/foldEngineWire';
import type { FoldSession } from '../session/foldSession';
import { foldHandOffBlockedWords } from './foldHandOffWords';
import {
  askLanded,
  FoldHandOffBlocked,
  tipOf,
  withLandedPath,
  type FoldHandOffBlock,
} from './foldLandedPath';
import { foldCursorReady } from './foldSessionWaits';
import {
  foldStepCreaseDiagram,
  foldStepIsNumbered,
  foldStepsExportTarget,
  type FoldStepPage,
} from './foldStepPages';

/** What Send to Edit needs of the app. */
export interface FoldHandOffDeps {
  session: FoldSession;
  t: TFunction;
  /** The sequence's title, or the project's: what the merge is named. */
  title: () => string;
  /** Say why it did not happen. */
  blocked: (why: FoldHandOffBlock) => void;
  /** Merge the crease pattern into Edit's — the chokepoint every Send to Edit goes through — and show Edit. */
  sendToEdit: (payload: SendToEditPayload) => Promise<boolean>;
  /**
   * Open a 3D state's send, just merged, in Edit's 3D figure with Fold's
   * layer order (`implementation-plans/fold-3d-folds.md`, "Send to Edit").
   * Whether a figure was made; a failure has said itself.
   */
  openSentFigure: (sent: FoldSentFolded) => Promise<boolean>;
  /** The analytics event for a Send to Edit that landed. */
  sentToEdit: () => void;
}

/** The title the engine writes into a file: the sequence's, or "Untitled". */
function stem(title: string): string {
  return title.trim() || 'Untitled';
}

/**
 * A file's name from the title, by the rule every export's name is made by
 * (`exportFilename`): a title with a slash or a colon in it is no path, and a
 * desktop dialog would read it as one.
 */
export function foldFilename(title: string): string {
  return exportFilename(title, 'fold');
}

/**
 * Send to Edit (plan D10): the selected step's crease pattern as FOLD, merged into
 * Edit's through `importAddOristudioCpText` with its undo entry. Precreases
 * arrive as auxiliary lines (`foldSendToEditPayload`); the folds keep their
 * letters. A 3D step's creases short of flat keep their angles, and Edit opens
 * them in its 3D figure with Fold's layer order, as a "Fold model" entry of its
 * own (`implementation-plans/fold-3d-folds.md`, "Downstream", "Send to Edit").
 * True once Edit took the creases, whether or not its figure followed: a
 * figure that could not be made has said why.
 */
export async function sendFoldSequenceToEdit(deps: FoldHandOffDeps): Promise<boolean> {
  const { session } = deps;
  const cursor = session.store.getState().cursor;
  const release = session.retain();
  try {
    const selected = await foldCursorReady(session, cursor, 'read');
    if (selected.status !== 'ready') {
      throw new FoldHandOffBlocked(selected.reason === 'no-state' ? 'path-broken' : 'unavailable');
    }
    const title = stem(deps.title());
    const sent = await askLanded(session, selected.state, (engine, id) =>
      engine.sendToEdit(id, title)
    );
    const payload = foldSendToEditPayload(sent.text, {
      label: deps.t('common:toolbar.sendToEdit', 'Send to Edit'),
      filename: foldFilename(title),
    });
    const merged = await deps.sendToEdit(payload);
    if (!merged) return false;
    deps.sentToEdit();
    if (sent.folded) await deps.openSentFigure(sent.folded);
    return true;
  } catch (cause) {
    if (!(cause instanceof FoldHandOffBlocked)) throw cause;
    deps.blocked(cause.why);
    return false;
  } finally {
    release();
  }
}

/** The FOLD export (plan D10): the active path as the text of one file, the sheet first, one frame per state. */
export function foldSequenceFile(session: FoldSession, title: string): Promise<string> {
  return withLandedPath(session, async (path) => {
    const states = [path.sheet, ...path.steps.map((step) => step.state)].map((state) => state.id);
    const exported = await askLanded(session, tipOf(path), (engine) =>
      engine.exportFold(states, stem(title))
    );
    if (exported.status !== 'ok') {
      throw new FoldHandOffBlocked(isTooLarge(exported) ? 'too-large' : 'unavailable');
    }
    return exported.text;
  });
}

function isTooLarge(refused: FoldEngineRefused): boolean {
  return refused.refusal.code === 'fold_export_too_large';
}

/**
 * The steps as pictures (plan D11): one page per numbered step of the active
 * path, each its crease pattern with the step's creases the instruction, and
 * the step on screen, or the numbered one before it, the page on show. It is
 * there at once, so a reader can choose how the pages look while the steps
 * still fold; each page's picture follows.
 */
export function foldStepsTarget({
  session,
  t,
  title,
  exportStyle,
  failed,
}: {
  session: FoldSession;
  t: TFunction;
  /** The sequence's title, or the project's: what the files are named. */
  title: string;
  /** The Settings export style. */
  exportStyle: PaperStyle;
  /** The engine threw while the pictures were read off it: a defect, for the crash reporter. */
  failed: (cause: unknown) => void;
}): PaperExportTarget {
  const { sequence, activePath, cursor } = session.store.getState();
  const byId = new Map((sequence?.steps ?? []).map((step) => [step.id, step]));
  const numbered: string[] = [];
  let current: number | null = null;
  for (const id of activePath) {
    const op = byId.get(id)?.op;
    if (op && foldStepIsNumbered(op)) numbered.push(id);
    if (id === cursor && numbered.length > 0) current = numbered.length - 1;
  }

  const drawn = stepDiagrams(session).catch((cause: unknown): never => {
    if (cause instanceof FoldHandOffBlocked) throw new Error(foldHandOffBlockedWords(t, cause.why));
    failed(cause);
    throw cause;
  });
  const pages = numbered.map((id, index): FoldStepPage => {
    const diagram = drawn.then((diagrams) => {
      const own = diagrams.get(id);
      if (!own) throw new Error(foldHandOffBlockedWords(t, 'unavailable'));
      return own;
    });
    // Only the pages on show are waited for: the others' failure is theirs too.
    diagram.catch(() => undefined);
    return { number: index + 1, diagram };
  });
  return foldStepsExportTarget({ pages, current, title, exportStyle, t });
}

/** The crease pattern of each numbered step of the active path, by the step's id. */
function stepDiagrams(session: FoldSession): Promise<ReadonlyMap<string, StepDiagramModel>> {
  return withLandedPath(session, async (path) => {
    const diagrams = new Map<string, StepDiagramModel>();
    for (const { id, op, state } of path.steps) {
      if (!foldStepIsNumbered(op)) continue;
      const diagram = await askLanded(session, state, async (engine, held) => {
        const [scene, summary] = await Promise.all([engine.scene(held), engine.summary(held)]);
        // Every crease the step made: a Repeat's every operation's.
        return foldStepCreaseDiagram(
          scene.creases,
          summary.sheet,
          summary.step,
          summary.step - foldOpSteps(op)
        );
      });
      diagrams.set(id, diagram);
    }
    return diagrams;
  });
}
