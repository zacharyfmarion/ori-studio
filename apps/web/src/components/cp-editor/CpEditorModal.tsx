import { useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { FileUp } from 'lucide-react';
import { CpEditorProvider } from '../../cp-editor/CpEditorContext';
import type { CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import type { ModalHistory } from '../../keyboard/dialogShortcuts';
import { Button } from '../ui/Button';
import { DialogFootNote } from '../ui/DialogFootNote';
import { DialogSubject } from '../ui/DialogSubject';
import { ModalFrame, useModalFullScreen } from '../ui/ModalFrame';
import { CpEditorCommitButton } from './CpEditorCommitButton';
import { CpEditorFindings } from './CpEditorFindings';
import { CpEditorStage } from './CpEditorStage';
import { useCpEditorClosing } from './useCpEditorClosing';
import { useCpEditorFiles } from './useCpEditorFiles';
import { usePrivateCpEditor } from './usePrivateCpEditor';

/** The crease pattern editor's window: one opening, over the whole app. */
export function CpEditorModal({ opening }: { opening: CpEditorOpening }) {
  const { t } = useTranslation();
  const narrow = useModalFullScreen();
  const { request, editor, committing } = opening;
  const { title, subject, start } = request;
  const started = usePrivateCpEditor(editor, ({ from, opening }) => opening || from === 'start');
  const byline = started && start.kind !== 'empty' ? start.byline : undefined;
  const drawn = usePrivateCpEditor(editor, ({ document }) => document !== null);

  const files = useCpEditorFiles(opening);
  const [findingsOpen, setFindingsOpen] = useState(false);
  const headlineId = useId();
  const headline = useRef<HTMLButtonElement>(null);
  const history = useMemo<ModalHistory>(
    () => ({
      undo: () => void editor.undo(),
      redo: () => void editor.redo(),
      canUndo: () => editor.getState().past.length > 0,
      canRedo: () => editor.getState().future.length > 0,
    }),
    [editor]
  );

  const close = useCpEditorClosing(opening);
  const cancel = () => void close();
  const escape = () => {
    if (!findingsOpen || committing.getState().busy) return cancel();
    setFindingsOpen(false);
    headline.current?.focus();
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
          // The start screen has the same way in, and a phone's bar is one line.
          drawn || !narrow ? (
            <Button
              size="sm"
              variant="ghost"
              aria-disabled={files.ready ? undefined : true}
              onClick={files.browse}
            >
              <FileUp size={14} aria-hidden="true" />
              {t('panels:fold.actions.importCp', 'Import CP…')}
            </Button>
          ) : undefined
        }
        {...files.dropHandlers}
        history={history}
        onClose={cancel}
        onEscape={escape}
        closeOnBackdrop={false}
        returnFocus={request.returnFocus}
        footer={<CpEditorNote opening={opening} layout={narrow ? 'narrow' : 'wide'} />}
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={cancel}>
              {t('dialogs:common.cancel', 'Cancel')}
            </Button>
            <CpEditorCommitButton
              opening={opening}
              findingsId={headlineId}
              onFindings={() => setFindingsOpen(true)}
            />
          </>
        }
      >
        <CpEditorStage opening={opening} files={files}>
          <CpEditorFindings
            editor={editor}
            expanded={findingsOpen}
            onExpandedChange={setFindingsOpen}
            headlineId={headlineId}
            headlineRef={headline}
          />
        </CpEditorStage>
      </ModalFrame>
    </CpEditorProvider>
  );
}

/** What the last file or the last press of the commit button came to, while the pattern is the one it is about. */
function CpEditorNote({
  opening: { editor, committing, importing },
  layout,
}: {
  opening: CpEditorOpening;
  layout: 'narrow' | 'wide';
}) {
  const imported = useSyncExternalStore(importing.subscribe, importing.getNote);
  const { note: committed } = useSyncExternalStore(committing.subscribe, committing.getState);
  const revision = usePrivateCpEditor(editor, (state) => state.revision);
  const note = [imported, committed].find((said) => said?.revision === revision);
  if (!note) return null;
  if (note === imported && imported.tone === 'info') {
    return <DialogFootNote tone="info" layout={layout} text={note.title} />;
  }
  return (
    <DialogFootNote tone="danger" layout={layout} detail={note.detail}>
      {note.title}
    </DialogFootNote>
  );
}
