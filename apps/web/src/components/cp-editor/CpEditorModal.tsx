import { useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { FileUp } from 'lucide-react';
import { CpEditorProvider } from '../../cp-editor/CpEditorContext';
import type { CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import type { ModalHistory } from '../../keyboard/dialogShortcuts';
import { useIsCoarsePointerSurface } from '../../platform/pointerSurface';
import { Button } from '../ui/Button';
import { DialogFootNote } from '../ui/DialogFootNote';
import { DialogSubject } from '../ui/DialogSubject';
import { ModalFrame, useModalFullScreen } from '../ui/ModalFrame';
import { CpEditorCommitButton } from './CpEditorCommitButton';
import { CpEditorDesk, type CpEditorDeskHandle } from './CpEditorDesk';
import { CpEditorFindings } from './CpEditorFindings';
import { CpEditorViewTools } from './CpEditorViewTools';
import { useCpEditorClosing } from './useCpEditorClosing';
import { useCpEditorFiles } from './useCpEditorFiles';
import { useCpEditorRefusals } from './useCpEditorRefusals';
import { useCpEditorShortcuts } from './useCpEditorShortcuts';
import { usePatternEditable, usePrivateCpEditor } from './usePrivateCpEditor';

/** The crease pattern editor's window: one opening, over the whole app. */
export function CpEditorModal({ opening }: { opening: CpEditorOpening }) {
  const { t } = useTranslation();
  const narrow = useModalFullScreen();
  const { request, editor, committing, importing } = opening;
  const { title, subject } = request;
  const started = usePrivateCpEditor(editor, ({ from, opening }) => opening || from === 'start');
  const byline = started ? opening.openedOn()?.byline : undefined;
  const editable = usePatternEditable(editor);
  // The bar is one line on touch: these are behind the View pill there (`CpEditorPills`).
  const touch = useIsCoarsePointerSurface();

  useCpEditorRefusals(editor);
  const files = useCpEditorFiles(opening);
  const [findingsOpen, setFindingsOpen] = useState(false);
  const headlineId = useId();
  const headline = useRef<HTMLButtonElement>(null);
  const commitButton = useRef<HTMLButtonElement>(null);
  const history = useMemo<ModalHistory>(
    () => ({
      undo: () => void editor.undo(),
      redo: () => void editor.redo(),
      canUndo: () => editor.getState().past.length > 0,
      canRedo: () => editor.getState().future.length > 0,
    }),
    [editor]
  );
  const desk = useRef<CpEditorDeskHandle>(null);
  const shortcuts = useCpEditorShortcuts(editor, desk);

  const commit = (instead = false) => {
    // It would land the pattern the file is about to replace.
    if (importing.isBusy()) return;
    void committing.press(instead).then((findings) => findings && setFindingsOpen(true));
  };
  const commitInstead = () => {
    // The note goes as the pattern is on its way, and its button, which has the focus, with it.
    commitButton.current?.focus();
    commit(true);
  };
  const close = useCpEditorClosing(opening, desk);
  const cancel = () => void close();
  const escape = () => {
    if (committing.getState().busy) return cancel();
    if (findingsOpen) {
      setFindingsOpen(false);
      headline.current?.focus();
      return;
    }
    if (!desk.current?.takeBack()) cancel();
  };

  return (
    // Round the frame, whose layer holds what floats: that is in the editor too.
    <CpEditorProvider controller={editor}>
      <ModalFrame
        title={title}
        detail={subject ? <DialogSubject name={subject} byline={byline} /> : undefined}
        size="viewport"
        layout="fill"
        tools={
          touch ? undefined : (
            <>
              {/* The start screen has this too, but coming later it would push the view tools along. */}
              <Button
                size="sm"
                variant="ghost"
                aria-disabled={files.ready ? undefined : true}
                onClick={files.browse}
              >
                <FileUp size={14} aria-hidden="true" />
                {t('panels:fold.actions.importCp', 'Import CP…')}
              </Button>
              <CpEditorViewTools disabled={!editable} />
            </>
          )
        }
        {...files.dropHandlers}
        history={history}
        shortcuts={shortcuts}
        onClose={cancel}
        onEscape={escape}
        closeOnBackdrop={false}
        returnFocus={request.returnFocus}
        footer={
          <CpEditorNote
            opening={opening}
            layout={narrow ? 'narrow' : 'wide'}
            onInstead={commitInstead}
          />
        }
        actions={
          <>
            {/* On a phone the two ways need the whole row. The bar's close button cancels too. */}
            {!(narrow && request.instead) && (
              <Button size="sm" variant="ghost" onClick={cancel}>
                {t('dialogs:common.cancel', 'Cancel')}
              </Button>
            )}
            {request.instead && (
              <CpEditorCommitButton
                opening={opening}
                instead
                findingsId={headlineId}
                onPress={() => commit(true)}
              />
            )}
            <CpEditorCommitButton
              opening={opening}
              findingsId={headlineId}
              buttonRef={commitButton}
              onPress={() => commit()}
            />
          </>
        }
      >
        <CpEditorDesk ref={desk} opening={opening} files={files}>
          <CpEditorFindings
            editor={editor}
            expanded={findingsOpen}
            onExpandedChange={setFindingsOpen}
            headlineId={headlineId}
            headlineRef={headline}
          />
        </CpEditorDesk>
      </ModalFrame>
    </CpEditorProvider>
  );
}

/** What the last file or the last press of the commit button came to, while the pattern is the one it is about. */
function CpEditorNote({
  opening: { editor, committing, importing },
  layout,
  onInstead,
}: {
  opening: CpEditorOpening;
  layout: 'narrow' | 'wide';
  /** The other way to land the pattern, which the note names, is taken. */
  onInstead: () => void;
}) {
  const imported = useSyncExternalStore(importing.subscribe, importing.getNote);
  const { note: committed } = useSyncExternalStore(committing.subscribe, committing.getState);
  const revision = usePrivateCpEditor(editor, (state) => state.revision);
  if (imported?.revision === revision) {
    const { tone, title, detail } = imported;
    if (tone === 'info') return <DialogFootNote tone="info" layout={layout} text={title} />;
    return (
      <DialogFootNote tone="danger" layout={layout} detail={detail}>
        {title}
      </DialogFootNote>
    );
  }
  if (committed?.revision !== revision) return null;
  const { title, detail, instead } = committed;
  const action = instead === undefined ? undefined : { label: instead, run: onInstead };
  return (
    <DialogFootNote tone="danger" layout={layout} detail={detail} action={action}>
      {title}
    </DialogFootNote>
  );
}
