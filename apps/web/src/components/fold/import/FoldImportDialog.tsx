import { useEffect, useState, type DragEvent as ReactDragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { dragCarriesFiles } from '../../../lib/fileDrop';
import { pickedFileFromFile, type PickedFile } from '../../../platform/fileService';
import { useLayoutStore } from '../../../store/layoutStore';
import { useFoldSessionState } from '../../../fold/session/useFoldSession';
import {
  selectFoldCursorAtTip,
  type FoldSessionSnapshot,
} from '../../../fold/session/foldSessionState';
import type { FoldImportFlowState, FoldImportRequest } from '../../../fold/io/foldImportFlow';
import { foldImportFileOrder, foldImportFileRequest } from '../../../fold/io/foldImportFiles';
import type { FoldImportQueueState, FoldImportVia } from '../../../fold/io/foldImportQueue';
import { foldImportNotice, type FoldImportNoticeModel } from '../../../fold/io/foldImportRefusal';
import { foldStepIsNumbered } from '../../../fold/io/foldStepPages';
import type { FoldPaperSide } from '../../../fold/document/foldSequenceDocument';
import { useFoldImportUiStore, type FoldImportOpening } from '../../../fold/io/foldImportUiStore';
import { useFoldImportFlow } from '../../../fold/io/useFoldImport';
import { useFoldStartingSheetFlow } from '../../../fold/io/useFoldStartingSheet';
import { ModalFrame } from '../../ui/ModalFrame';
import { FoldRefusalNotice } from '../FoldRefusalNotice';
import { FoldImportPicker } from './FoldImportPicker';
import styles from './FoldImportDialog.module.css';

/**
 * Import CP's dialog (plan D16), mounted at the app root while Fold is the
 * workspace on screen and the store says it is open (`foldImportUiStore`):
 * a pattern as a step, or — opened from the Paper tab — only its outline, as
 * the sheet the sequence starts from.
 */
export function FoldImportModal() {
  const opening = useFoldImportUiStore((store) => store.opening);
  const shown = useLayoutStore((store) => store.activeWorkspace === 'fold');
  if (!opening || !shown) return null;
  return opening.mode === 'sheet' ? (
    <FoldStartingSheetDialog key={opening.id} opening={opening} />
  ) : (
    <FoldImportDialog key={opening.id} opening={opening} />
  );
}

/** Where the step goes, said under the choices (the design's footnote). */
function placement(
  t: TFunction,
  snapshot: Pick<FoldSessionSnapshot, 'sequence' | 'cursor' | 'activePath'>
): string {
  const steps = snapshot.sequence?.steps ?? [];
  if (steps.length === 0) {
    return t(
      'dialogs:foldImport.placement.empty',
      'Starts the sequence on the crease pattern’s sheet, folded along its creases. Use it when a state can’t be reached one fold at a time.'
    );
  }
  const byId = new Map(steps.map((node) => [node.id, node]));
  let number = 0;
  for (const id of snapshot.activePath) {
    const op = byId.get(id)?.op;
    if (op && foldStepIsNumbered(op)) number += 1;
    if (id === snapshot.cursor) break;
  }
  const at = snapshot.cursor === null ? 0 : number;
  // Part way along the path the step goes in before the next one, one file at a time (D5, D8).
  const where = selectFoldCursorAtTip(snapshot)
    ? at === 0
      ? t(
          'dialogs:foldImport.placement.afterSheet',
          'Adds a step after the flat sheet, its folded state computed from the creases.'
        )
      : t(
          'dialogs:foldImport.placement.afterStep',
          'Adds a step after step {{number}}, its folded state computed from the creases.',
          { number: at }
        )
    : at === 0
      ? t(
          'dialogs:foldImport.placement.insertSheet',
          'One crease pattern goes in after the flat sheet, its folded state computed from the creases, and the steps after it fold again on top of it.'
        )
      : t(
          'dialogs:foldImport.placement.insertStep',
          'One crease pattern goes in after step {{number}}, its folded state computed from the creases, and the steps after it fold again on top of it.',
          { number: at }
        );
  return `${where} ${t(
    'dialogs:foldImport.placement.why',
    'Use it when the next state can’t be reached one fold at a time.'
  )}`;
}

/**
 * The line under the picker: the file under way and, for several, how far
 * the batch has come; or, paused on a refusal, which file it stopped at.
 */
function importStatus(
  t: TFunction,
  state: FoldImportFlowState,
  progress: FoldImportQueueState
): string | null {
  if (progress.status === 'running') {
    return progress.total > 1
      ? t('dialogs:foldImport.working.batch', 'Importing {{name}} ({{number}} of {{total}})…', {
          name: progress.name,
          number: progress.index + 1,
          total: progress.total,
        })
      : t('dialogs:foldImport.working.file', 'Importing {{name}}…', { name: progress.name });
  }
  if (state.phase === 'working') return workingLabel(t, state);
  if (progress.status === 'paused' && progress.total > 1) {
    return t(
      'dialogs:foldImport.batch.stopped',
      'Stopped at {{name}}, file {{number}} of {{total}}.',
      {
        name: progress.name,
        number: progress.index + 1,
        total: progress.total,
      }
    );
  }
  return null;
}

function workingLabel(t: TFunction, state: FoldImportFlowState): string {
  if (state.phase !== 'working') return '';
  const { request } = state;
  switch (request.kind) {
    case 'project-cp':
      return t('dialogs:foldImport.working.projectCp', 'Resolving the project crease pattern…');
    case 'file':
      return t('dialogs:foldImport.working.file', 'Importing {{name}}…', { name: request.name });
    case 'sample':
      return t('dialogs:foldImport.working.sample', 'Importing the sample…');
    case 'edit-folded-figure':
      return t('dialogs:foldImport.working.figure', 'Importing Edit’s folded figure…');
  }
}

/**
 * The dialog: what to import — files, by the picker or a drop anywhere on
 * the dialog, a step each in the order of the numbers in their names
 * (`foldImportQueue`); a linked Edit pattern; or Edit's folded figure. When
 * a pattern's creases leave several layer orders, it steps aside while the
 * Layer order dialog (or, without one, the canvas's chooser) picks. A
 * refusal among several files pauses them, and Skip goes on with the rest.
 * A shortcut barrier (`ModalFrame`): Escape, the close button and a press on
 * the backdrop close it, and closing lets go of whatever the engine holds
 * for it, the files not yet imported included. It closes itself once the
 * step is committed: the last file's, when there are several.
 */
function FoldImportDialog({ opening }: { opening: FoldImportOpening }) {
  const { t } = useTranslation();
  const close = useFoldImportUiStore((store) => store.close);
  const { flow, state, queue, progress } = useFoldImportFlow(opening.request, opening.files);
  const sequence = useFoldSessionState((snapshot) => snapshot.sequence);
  const cursor = useFoldSessionState((snapshot) => snapshot.cursor);
  const activePath = useFoldSessionState((snapshot) => snapshot.activePath);

  // A step committed between two files of a batch leaves the queue running: the next opens.
  useEffect(() => {
    if (state.phase === 'done' && progress.status !== 'running') close();
  }, [state.phase, progress.status, close]);

  const request = state.phase === 'idle' ? opening.request : state.request;
  const projectCp = request?.kind === 'project-cp';
  const updating = projectCp && !!request.stepId;
  const title = updating
    ? t('dialogs:foldImport.updateTitle', 'Update from CP')
    : projectCp
      ? t('dialogs:foldImport.collapseTitle', 'Collapse from CP')
      : t('dialogs:foldImport.title', 'Import crease pattern');
  const verbs = {
    searchLonger: () => void flow?.searchLonger(),
    chooseUp: (side: FoldPaperSide) => void flow?.chooseUp(side),
  };
  // A file under way makes the last one's refusal old news, while it is read and before the flow opens it.
  const notice =
    progress.status === 'running'
      ? null
      : state.phase === 'refused'
        ? foldImportNotice(t, state.refusal, verbs)
        : state.phase === 'failed'
          ? // A failure is no refusal the user can act on: said plainly, reported by the flow's hook.
            foldImportNotice(
              t,
              { kind: 'engine', refused: { refusal: { code: 'import_internal' } } },
              verbs
            )
          : null;

  const searchable =
    notice && state.phase === 'refused' && state.searchLimited
      ? { ...notice, actions: notice.actions.filter((action) => action.id !== 'search-longer') }
      : notice;
  // Paused on a file with more after it: Skip leaves it out and goes on with them — but for
  // several files part way along the path, which would each be refused the same way.
  const skippable =
    progress.status === 'paused' &&
    progress.index < progress.total - 1 &&
    searchable?.code !== 'several_part_way';
  const shownNotice =
    searchable && skippable
      ? {
          ...searchable,
          actions: [
            ...searchable.actions,
            {
              id: 'skip-file',
              label: t('dialogs:foldImport.fix.skipFile', 'Skip this file'),
              run: () => queue?.skip(),
            },
          ],
        }
      : searchable;
  // The order is chosen elsewhere: on the canvas, or in the Layer order dialog; an insert's
  // refold asks in its own dialog.
  if (state.phase === 'choosing' || state.phase === 'ordering' || state.phase === 'inserting')
    return null;

  return (
    <ImportDialogFrame
      title={title}
      opening={opening}
      onClose={close}
      onRequest={(next) => void flow?.open(next)}
      onFiles={(files, via) => queue?.start(files, via)}
      // Part way along the path a step goes in one at a time (D5): one file is picked there.
      multiple={selectFoldCursorAtTip({ cursor, activePath })}
      busy={state.phase === 'working' || progress.status === 'running'}
      offerFigure
      status={importStatus(t, state, progress)}
      notice={shownNotice}
      footer={
        state.phase !== 'idle' && state.request.kind === 'project-cp' && state.request.stepId
          ? t(
              'dialogs:foldImport.placement.update',
              'Updates this Collapse step. Later steps and branches are kept and replayed; affected folds are marked Changed or Broken.'
            )
          : placement(t, { sequence, cursor, activePath })
      }
    />
  );
}

/**
 * Import starting sheet, the dialog in its sheet mode (`foldStartingSheet`):
 * a file or a linked Edit pattern, of which only the outline is taken, as
 * the sheet the sequence starts from — starting it over, which the foot says
 * beforehand. One file: of several dropped, the first crease pattern by
 * name. Edit's folded figure is no sheet and is not offered. It closes
 * itself once the sheet is the sequence's.
 */
function FoldStartingSheetDialog({ opening }: { opening: FoldImportOpening }) {
  const { t } = useTranslation();
  const close = useFoldImportUiStore((store) => store.close);
  const { flow, state } = useFoldStartingSheetFlow();
  const steps = useFoldSessionState((snapshot) => snapshot.sequence?.steps.length ?? 0);

  useEffect(() => {
    if (state.phase === 'done') close();
  }, [state.phase, close]);

  const title = t('dialogs:foldImport.sheetTitle', 'Import starting sheet');
  const verbs = { searchLonger: () => undefined };
  const notice =
    state.phase === 'refused'
      ? foldImportNotice(t, state.refusal, verbs)
      : state.phase === 'failed'
        ? foldImportNotice(
            t,
            { kind: 'engine', refused: { refusal: { code: 'import_internal' } } },
            verbs
          )
        : null;
  const outline = t(
    'dialogs:foldImport.placement.sheet',
    'Takes the pattern’s outline as the sheet the sequence starts from: any convex shape of 3 to 8 sides. Its creases are not imported; use Import CP to fold from them.'
  );
  const startsOver =
    steps > 0
      ? ` ${t('dialogs:foldImport.placement.sheetStartsOver', {
          count: steps,
          defaultValue_one:
            'The sequence starts over: its {{count}} step is cleared. Undo brings it back.',
          defaultValue_other:
            'The sequence starts over: its {{count}} steps are cleared. Undo brings them back.',
        })}`
      : '';

  const openFile = async (files: readonly PickedFile[]) => {
    const [file] = foldImportFileOrder(files);
    if (file) void flow?.open(await foldImportFileRequest(file));
  };

  return (
    <ImportDialogFrame
      title={title}
      opening={opening}
      onClose={close}
      onRequest={(next) => void flow?.open(next)}
      onFiles={(files) => void openFile(files)}
      multiple={false}
      busy={state.phase === 'working'}
      offerFigure={false}
      status={
        state.phase === 'working'
          ? t('dialogs:foldImport.working.sheet', 'Reading the sheet…')
          : null
      }
      notice={notice}
      footer={`${outline}${startsOver}`}
    />
  );
}

/**
 * The dialog's content, both modes', in the app's modal frame (`ModalFrame`):
 * the picker, the status and a refusal's notice, and a foot that says what
 * the import does. Files dropped anywhere on it are imported. Escape, the
 * close button and a press on the backdrop close it.
 */
function ImportDialogFrame({
  title,
  opening,
  onClose,
  onRequest,
  onFiles,
  multiple,
  busy,
  offerFigure,
  status,
  notice,
  footer,
}: {
  title: string;
  opening: FoldImportOpening;
  onClose: () => void;
  onRequest: (request: FoldImportRequest) => void;
  /** Files dropped on the dialog or picked in it, in the order the platform gave them. */
  onFiles: (files: readonly PickedFile[], via: FoldImportVia) => void;
  /** Pick several files at once, a step each; a starting sheet takes one. */
  multiple: boolean;
  busy: boolean;
  /** Offer Edit's folded figure: a step can start from it, a sheet cannot. */
  offerFigure: boolean;
  status: string | null;
  notice: FoldImportNoticeModel | null;
  footer: string;
}) {
  const [dragging, setDragging] = useState(false);

  // Files dropped anywhere on the dialog are imported: the dialog covers the
  // workspace, whose own target would otherwise never see the drag, and the
  // browser would open the file in place of the app.
  const onDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (
      !dragCarriesFiles({
        types: Array.from(event.dataTransfer.types),
        items: event.dataTransfer.items,
      })
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
    setDragging(true);
  };
  const onDragLeave = (event: ReactDragEvent<HTMLElement>) => {
    const into = event.relatedTarget;
    if (!(into instanceof Node) || !event.currentTarget.contains(into)) setDragging(false);
  };
  const onDrop = (event: ReactDragEvent<HTMLElement>) => {
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    onFiles(files.map(pickedFileFromFile), 'drop');
  };

  return (
    <ModalFrame
      title={title}
      onClose={onClose}
      returnFocus={opening.returnFocus}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      footer={<p className={styles.placement}>{footer}</p>}
    >
      <FoldImportPicker
        dragging={dragging}
        busy={busy}
        multiple={multiple}
        offerFigure={offerFigure}
        onRequest={onRequest}
        onFiles={(files) => onFiles(files, 'pick')}
      />
      <div className={styles.status} role="status">
        {status}
      </div>
      {notice && <FoldRefusalNotice notice={notice} />}
    </ModalFrame>
  );
}
