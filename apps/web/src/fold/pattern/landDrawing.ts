/**
 * A crease pattern drawn for a Fold step, on its way into the sequence: as the
 * Collapse that makes what was changed, or, where a Collapse cannot hold it, as
 * an import of the whole pattern. Part way along the path it goes in before the
 * next step, as any step does. Nothing lands on the way to a refusal or a Stop.
 */
import {
  foldCollapseDetails,
  trackFoldRefused,
  trackFoldStepAdded,
} from '../../analytics/trackFold';
import type { CpEditorCommit, CpEditorDraft } from '../../cp-editor/cpEditorGateway';
import i18n from '../../i18n';
import { openLayerOrderDialog } from '../../layer-order/dialog/layerOrderDialogGateway';
import { reportError } from '../../monitoring';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { collapseHoldKind } from '../creaseCollapse/creaseCollapseHold';
import {
  collapseLayerOrderAnswer,
  collapseLayerOrderRequest,
} from '../creaseCollapse/creaseCollapseLayerOrder';
import type { FoldCollapseOp } from '../document/foldSequenceDocument';
import type { FoldCollapseOpened, FoldImportLimits } from '../engine/foldEngineIoWire';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import type { FoldEngineOutcome } from '../engine/foldEngineWire';
import { addFoldStep, type FoldStepAdded } from '../insert/foldAddStep';
import type { FoldAddedPlacement } from '../insert/foldInsertPlacement';
import { longerFoldSearch } from '../io/foldImportFlow';
import { foldImportView } from '../io/foldImportLayerOrder';
import { foldImportNotice, type FoldImportRefusal } from '../io/foldImportRefusal';
import { foldCursorReady } from '../io/foldSessionWaits';
import { createAppFoldImportFlow } from '../io/useFoldImport';
import type { FoldSession, FoldStateCall } from '../session/foldSession';
import type { DrawnChanges } from './drawnChanges';

/** Where a drawing goes. */
export interface DrawingPlace {
  readonly placement: FoldAddedPlacement;
  /** Whether the sequence is still as it was when the window opened on it. */
  unchanged(): boolean;
}

/**
 * Land a drawing: `changes` as a Collapse, or, with none, the whole pattern as
 * an import. `longer` asks the layer-order search that ran out again with more.
 */
export type LandDrawing = (
  draft: CpEditorDraft,
  changes: DrawnChanges | null,
  signal: AbortSignal,
  longer: boolean
) => Promise<CpEditorCommit>;

/** How it ended: the step is in, or why not. */
type Ending =
  | 'added'
  | 'stopped'
  /** The sequence is not the one it was drawn on any more. */
  | 'moved'
  | 'engine-stopped'
  /** It folds in several layer orders, and there is no choosing among them. */
  | 'no-dialog'
  /** As that, with lines left to be mountain or valley, which the dialog cannot say. */
  | 'unassigned'
  | FoldImportRefusal;

interface Landing {
  readonly placement: FoldAddedPlacement;
  readonly limits: FoldImportLimits | undefined;
  readonly signal: AbortSignal;
}

/** Lands what one opening of the window draws, press after press. */
export function drawingLanding({ placement, unchanged }: DrawingPlace): LandDrawing {
  let next: FoldImportLimits | null = null;
  return async (draft, changes, signal, longer) => {
    const limits = (longer && next) || undefined;
    next = null;
    if (!unchanged()) return said('moved');
    const landing = { placement, limits, signal };
    const ending =
      changes && !changes.unassigned
        ? await landCollapse(changes, landing)
        : await landImport(draft, landing);
    if (typeof ending === 'object' && ending.kind === 'engine') {
      const { refusal } = ending.refused;
      if (refusal.code === 'import_budget_exceeded') next = longerFoldSearch(refusal, limits);
    }
    return said(ending, next !== null);
  };
}

/** `ending` as the window shows it. */
function said(ending: Ending, searchable = false): CpEditorCommit {
  const t = i18n.t;
  const notAdded = (detail: string): CpEditorCommit => ({
    status: 'refused',
    title: t('panels:diagram.pattern.notAdded', 'Couldn’t add this step'),
    detail,
  });
  switch (ending) {
    case 'added':
      return { status: 'committed' };
    case 'stopped':
      return { status: 'stopped' };
    case 'moved':
      return notAdded(
        t(
          'dialogs:drawPattern.sequenceChanged',
          'The folding sequence has changed since this window opened.'
        )
      );
    case 'engine-stopped':
      return notAdded(
        t('toasts:foldIo.unavailable', 'The fold engine stopped before it finished. Try again.')
      );
    case 'no-dialog':
      return notAdded(
        t(
          'dialogs:drawPattern.noOrderDialog',
          'It folds in several layer orders, and the Layer order dialog can’t open on them.'
        )
      );
    case 'unassigned':
      return notAdded(
        t(
          'dialogs:drawPattern.unassigned',
          'It folds in several ways. Make the unassigned lines mountain or valley to say which.'
        )
      );
  }
  if (ending.kind === 'local' && ending.code === 'changed') return said('moved');
  // The step on screen has folded: its state went with the engine.
  if (ending.kind === 'local' && ending.code === 'no_state') return said('engine-stopped');
  const { title, text, actions } = foldImportNotice(t, ending, { searchLonger: () => undefined });
  const longer = searchable && actions.find(({ id }) => id === 'search-longer');
  return {
    status: 'refused',
    title,
    detail: text,
    ...(longer ? { instead: longer.label } : {}),
  };
}

async function landCollapse(
  { creases, newCreases, newMarks }: DrawnChanges,
  { placement, limits, signal }: Landing
): Promise<Ending> {
  const session = foldSession();
  const at = await foldCursorReady(session);
  if (at.status !== 'ready') return 'engine-stopped';
  const opened = await answerOf(session, at.state, (engine, state) =>
    engine.collapseOpen(state, { creases, newCreases, newMarks }, limits, null, true)
  );
  if (!opened) return 'engine-stopped';
  if (opened.status !== 'ok') return collapseRefusal(opened);
  try {
    const op = await chosenOp(session, at.state, opened, signal);
    if (typeof op === 'string' || op.kind !== 'collapse') return op;
    const added = await addFoldStep(session, op, undefined, {
      placement,
      asks: 'dialog',
      signal,
    });
    if (added.status !== 'added') return notAdded(session, added);
    const made = {
      orders: opened.count.orders,
      throughAllLayers: false,
      drawnOn: 'pattern_editor',
      hold: collapseHoldKind(null, opened.held ?? null),
    } as const;
    trackFoldStepAdded('collapse', foldCollapseDetails(op, made), added.placement);
    return 'added';
  } finally {
    void answerOf(session, at.state, (engine) => engine.releaseImports([opened.import])).catch(
      (error: unknown) => reportError(error, { surface: 'fold:draw-pattern-release' })
    );
  }
}

/** The Collapse in the layer order that keeps the state's layers, or the one the reader chooses among several. */
async function chosenOp(
  session: FoldSession,
  state: FoldEngineStateHandle,
  { import: held, components, count, spatial }: FoldCollapseOpened,
  signal: AbortSignal
): Promise<FoldCollapseOp | Ending> {
  const first = components.map(() => 0);
  const listed = () => answerOf(session, state, (engine) => engine.collapseOp(held, first));
  // A 3D one lands in the first order found.
  if (spatial || (count.orders === 1 && count.exact)) return opOf(await listed());

  const opening = await answerOf(session, state, (engine) =>
    engine.collapseLayerOpening(held, first)
  );
  if (!opening) return 'engine-stopped';
  if (opening.status !== 'ok') return 'no-dialog';
  const request = collapseLayerOrderRequest(opening, foldImportView(useWorkspaceStore.getState()));
  const answer = collapseLayerOrderAnswer(await openLayerOrderDialog(request, { signal }));
  switch (answer.kind) {
    case 'none':
      return 'stopped';
    case 'shown':
      return opOf(await listed());
    case 'chosen': {
      const { digest, relations } = answer;
      const picked = await answerOf(session, state, (engine) =>
        engine.collapsePickLayerOrder(held, first, digest, relations)
      );
      return opOf(picked, 'layer_order');
    }
  }
}

function opOf(
  picked: FoldEngineOutcome<{ op: FoldCollapseOp }> | null,
  via?: 'layer_order'
): FoldCollapseOp | Ending {
  if (!picked) return 'engine-stopped';
  if (picked.status === 'ok') return picked.op;
  return { kind: 'engine', refused: picked, ...(via ? { via } : {}) };
}

/** What the engine says of a landed state; null once it no longer holds it. */
async function answerOf<T>(
  session: FoldSession,
  state: FoldEngineStateHandle,
  call: FoldStateCall<T>
): Promise<T | null> {
  const answer = await session.withState(state, call);
  return answer.status === 'answered' ? answer.value : null;
}

/** Refusals no drawing causes: the comparison (`drawnChanges.ts`) named what the state does not have. */
const DEFECTS: ReadonlySet<string> = new Set([
  'collapse_empty',
  'collapse_not_finite',
  'collapse_angle_invalid',
  'collapse_crease_missing',
]);

function collapseRefusal(
  refused: Extract<FoldEngineOutcome<unknown>, { status: 'refused' }>
): Ending {
  const { code } = refused.refusal;
  if (DEFECTS.has(code)) throw new Error(`The engine cannot make the drawn changes (${code})`);
  trackFoldRefused(code, 'collapse');
  return { kind: 'engine', refused };
}

function notAdded(
  session: FoldSession,
  { outcome }: Extract<FoldStepAdded, { status: 'not-added' }>
): Ending {
  switch (outcome.status) {
    case 'refused':
      // A refused step stays with the session, for the canvas to show.
      session.cancel();
      return { kind: 'engine', refused: outcome.refused };
    case 'cancelled':
      if (outcome.by === 'user') return 'stopped';
      return outcome.by === 'engine' ? 'engine-stopped' : 'moved';
    case 'failed':
    case 'unavailable':
      return 'engine-stopped';
    default:
      return 'moved';
  }
}

async function landImport(
  { document, sheets, withKernel }: CpEditorDraft,
  { limits, signal }: Landing
): Promise<Ending> {
  const text = await withKernel(async (client) => {
    const handle = await client.loadDocument(document);
    try {
      return await client.exportFoldLines(handle, [...sheets.lines(0)]);
    } finally {
      await client.freeDocument(handle);
    }
  });
  if (signal.aborted) return 'stopped';
  const flow = createAppFoldImportFlow();
  const stop = () => {
    flow.dispose();
    foldSession().cancelInsert();
  };
  signal.addEventListener('abort', stop);
  try {
    const source = { format: 'fold', text } as const;
    await flow.open({ kind: 'file', name: '', source, origin: 'project_cp' }, { limits });
    // Refused only for the side a panel on edge shows: Turn over changes it.
    await flow.chooseUp('front');
    const now = flow.store.getState();
    switch (now.phase) {
      case 'done':
        return 'added';
      case 'refused':
        return now.refusal;
      case 'choosing':
        return document.crease_pattern.line_segments.some(({ color }) => color === 'None')
          ? 'unassigned'
          : 'no-dialog';
      case 'failed':
        reportError(now.error, { surface: 'fold:draw-pattern-import' });
        return 'engine-stopped';
      default:
        return 'stopped';
    }
  } finally {
    signal.removeEventListener('abort', stop);
    flow.dispose();
  }
}
