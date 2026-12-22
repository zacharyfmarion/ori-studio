import { useTranslation } from 'react-i18next';
import { CpEditorProvider } from '../../cp-editor/CpEditorContext';
import { closeCpEditor, type CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import { Button } from '../ui/Button';
import { DialogSubject } from '../ui/DialogSubject';
import { ModalFrame } from '../ui/ModalFrame';
import { CpEditorStage } from './CpEditorStage';

/** The crease pattern editor's window: one opening, over the whole app. */
export function CpEditorModal({ opening }: { opening: CpEditorOpening }) {
  const { t } = useTranslation();
  const { id, request, editor } = opening;
  const { title, subject, start } = request;
  const byline = start.kind === 'empty' ? undefined : start.byline;
  const cancel = () => void closeCpEditor(id, 'cancelled');

  return (
    // Round the frame, whose layer holds what floats: that is in the editor too.
    <CpEditorProvider controller={editor}>
      <ModalFrame
        title={title}
        detail={subject ? <DialogSubject name={subject} byline={byline} /> : undefined}
        size="viewport"
        layout="fill"
        onClose={cancel}
        closeOnBackdrop={false}
        returnFocus={request.returnFocus}
        actions={
          <Button size="sm" variant="ghost" onClick={cancel}>
            {t('dialogs:common.cancel', 'Cancel')}
          </Button>
        }
      >
        <CpEditorStage opening={opening} />
      </ModalFrame>
    </CpEditorProvider>
  );
}
