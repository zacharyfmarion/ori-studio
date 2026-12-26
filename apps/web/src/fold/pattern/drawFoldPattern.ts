/**
 * Draw pattern…: the crease pattern of the step on screen in the crease pattern
 * modal, for what is changed there to become the next step (`landDrawing.ts`).
 */
import { toast } from 'sonner';
import { dialogOpener } from '../../components/ui/useModalDialog';
import {
  openCpEditor,
  type CpEditorDrawing,
  type CpEditorPattern,
  type WithCpKernel,
} from '../../cp-editor/cpEditorGateway';
import { FOLDS_FLAT_POLICY } from '../../cp-workspace/diagnostics/checkGate';
import { patternSheetsRefusal } from '../../cp-workspace/sheets/patternSheetsRefusal';
import i18n from '../../i18n';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { sameFoldPlace } from '../../store/workspaceStore/foldState';
import type { SheetPoint } from '../document/foldSequenceDocument';
import { isPlacedFoldState } from '../engine/foldEngineWire';
import type { FoldCommand } from '../foldActions';
import { foldAddedPlacement, foldNextStepNumber } from '../insert/foldInsertPlacement';
import { foldCursorReady } from '../io/foldSessionWaits';
import { currentFoldActions, currentFoldPath } from '../sequence/foldCommands';
import type { FoldSession } from '../session/foldSession';
import { drawingLanding } from './landDrawing';
import { drawnChanges, drawsSomething, type DrawnChanges } from './drawnChanges';
import { readStepPattern, type StepPattern } from './stepPattern';

/** The step's pattern the window opened on. */
interface Opened extends StepPattern {
  readonly outline: readonly SheetPoint[];
  /** The model stands in 3D there, which a Collapse does not fold from. */
  readonly spatial: boolean;
}

/** Draw the next step's crease pattern on that of the step on screen. Focus goes back to `opener`. */
export async function drawFoldPattern(opener: HTMLElement | null = dialogOpener()): Promise<void> {
  const t = i18n.t;
  // The menu bar's row is on by a coarser rule than the verb is.
  const verb = currentFoldActions(t).find(
    (action): action is FoldCommand => action.kind === 'command' && action.id === 'draw-pattern'
  );
  if (!verb || verb.disabled) {
    if (verb?.hint) toast.info(verb.hint);
    return;
  }

  const session = foldSession();
  const { entries, cursor } = currentFoldPath();
  const number = foldNextStepNumber(entries, cursor);
  const placement = foldAddedPlacement(session.store.getState());
  const before = useWorkspaceStore.getState();
  const land = drawingLanding({
    placement,
    unchanged: () => {
      const now = useWorkspaceStore.getState();
      return now.projectLoadId === before.projectLoadId && sameFoldPlace(before, now);
    },
  });

  let opened: Opened | null = null;
  const find = async (withKernel: WithCpKernel): Promise<CpEditorPattern> => {
    opened = await patternOnScreen(session, withKernel);
    return { document: opened.document, byline: byline(number - 1, placement === 'insert') };
  };
  let compared: { readonly lines: unknown; readonly changes: DrawnChanges | null } | null = null;
  /** What a drawing on the step's pattern changes in it; null for another pattern. */
  const changesOf = ({ document, sheets, from }: CpEditorDrawing): DrawnChanges | null => {
    const lines = document.crease_pattern.line_segments;
    if (compared?.lines === lines) return compared.changes;
    const onPaper = (index: number) => sheets.sheetOfLine(index + 1) >= 0;
    const changes =
      opened && from === 'start'
        ? drawnChanges(opened.document, document, opened.outline, onPaper)
        : null;
    compared = { lines, changes };
    return changes;
  };

  let landed = false;
  // The states drawn on and folded from outlive a surface of Fold's that goes meanwhile.
  const release = session.retain();
  await openCpEditor({
    surface: 'fold',
    title: t('dialogs:drawPattern.title', 'Draw pattern'),
    subject: t('panels:diagram.card.number', 'Step {{number}}', { number }),
    start: { kind: 'previous', find },
    commitLabel: t('panels:diagram.header.addStep', 'Add step'),
    discardMessage: t(
      'dialogs:drawPattern.discardStep',
      'Your changes to this pattern aren’t in the folding sequence yet. Close and discard them?'
    ),
    gate: {
      checks: FOLDS_FLAT_POLICY,
      blockedReason: t(
        'dialogs:drawPattern.fixToAdd',
        'Fix the foldability errors to add this step'
      ),
      known: () => opened?.findings ?? [],
      condition: (drawing) => {
        const changes = changesOf(drawing);
        if (!changes) return patternSheetsRefusal(drawing.sheets.sheetCount, t);
        if (changes.edgeMoved)
          return t(
            'dialogs:drawPattern.edgeMoved',
            'The paper’s edge has changed: undo that to add the step'
          );
        return drawsSomething(changes)
          ? null
          : t('dialogs:drawPattern.unchanged', 'Nothing has changed yet');
      },
    },
    commit: async (draft, signal, longer) => {
      const changes = opened?.spatial ? null : changesOf(draft);
      const ending = await land(draft, changes, signal, longer);
      landed = ending.status === 'committed';
      return ending;
    },
    returnFocus: () => (!landed && opener?.isConnected ? opener : cardOnScreen()),
  });
  release();
}

/** The crease pattern of the step on screen, once the step has landed. */
async function patternOnScreen(session: FoldSession, withKernel: WithCpKernel): Promise<Opened> {
  const at = await foldCursorReady(session);
  if (at.status !== 'ready') throw new Error(`The step on screen has no state (${at.reason})`);
  const step = await session.withState(at.state, async (engine, state) => ({
    summary: await engine.summary(state),
    text: (await engine.sendToEdit(state)).text,
  }));
  if (step.status !== 'answered') throw new Error(`The step’s state is gone (${step.reason})`);
  const { summary, text } = step.value;
  const pattern = await withKernel((client) => readStepPattern(client, text));
  return { ...pattern, outline: summary.sheet, spatial: isPlacedFoldState(summary) };
}

/** Where the pattern came from, and that the steps after it fold again where it goes in before them. */
function byline(number: number, inserts: boolean): string {
  const t = i18n.t;
  if (inserts) {
    return number > 0
      ? t('dialogs:drawPattern.fromStepInsert', 'from step {{number}}; later steps fold again', {
          number,
        })
      : t('dialogs:drawPattern.fromSheetInsert', 'from the flat sheet; later steps fold again');
  }
  return number > 0
    ? t('dialogs:drawPattern.fromStep', 'from step {{number}}', { number })
    : t('dialogs:drawPattern.fromSheet', 'from the flat sheet');
}

function cardOnScreen(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-fold-strip] button[aria-current="step"]');
}
