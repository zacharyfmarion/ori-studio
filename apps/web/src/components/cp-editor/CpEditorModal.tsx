import { useId, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { CpEditorProvider } from '../../cp-editor/CpEditorContext';
import { closeCpEditor, type CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import { Button } from '../ui/Button';
import { DialogFootNote } from '../ui/DialogFootNote';
import { DialogSubject } from '../ui/DialogSubject';
import { ModalFrame, useModalFullScreen } from '../ui/ModalFrame';
import { CpEditorCommitButton } from './CpEditorCommitButton';
import { CpEditorFindings } from './CpEditorFindings';
import { CpEditorStage } from './CpEditorStage';
import { usePrivateCpEditor } from './usePrivateCpEditor';

/** The crease pattern editor's window: one opening, over the whole app. */
export function CpEditorModal({ opening }: { opening: CpEditorOpening }) {
  const { t } = useTranslation();
  const narrow = useModalFullScreen();
  const { id, request, editor, committing } = opening;
  const { title, subject, start } = request;
  const byline = start.kind === 'empty' ? undefined : start.byline;

  const { note } = useSyncExternalStore(committing.subscribe, committing.getState);
  const revision = usePrivateCpEditor(editor, (state) => state.revision);
  const [findingsOpen, setFindingsOpen] = useState(false);
  const headlineId = useId();
  const headline = useRef<HTMLButtonElement>(null);

  /** Stops a commit under way first: closing takes another press. */
  const cancel = () => {
    if (!committing.stop()) closeCpEditor(id, 'cancelled');
  };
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
        onClose={cancel}
        onEscape={escape}
        closeOnBackdrop={false}
        returnFocus={request.returnFocus}
        footer={
          note?.revision === revision && (
            <DialogFootNote tone="danger" layout={narrow ? 'narrow' : 'wide'} detail={note.detail}>
              {note.title}
            </DialogFootNote>
          )
        }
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
        <CpEditorStage opening={opening}>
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
