import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCpEditorOpening } from '../../cp-editor/cpEditorGateway';
import { answerFoldLineQuestion } from '../../diagram/foldLines/foldLineActions';
import {
  useFoldLineQuestion,
  type FoldLineQuestion,
} from '../../diagram/foldLines/useFoldLineQuestion';
import { useStepPictureUrl } from '../../diagram/pictures/useStepPictureUrl';
import { shownStep } from '../../diagram/stepCard';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { Button } from '../ui/Button';
import { ModalFrame } from '../ui/ModalFrame';
import { dialogOpener } from '../ui/useModalDialog';
import { DiagramPicturePreview } from './DiagramPicturePreview';
import styles from './DiagramFoldLinesQuestion.module.css';

/**
 * Whether the app is to draw fold lines at all, asked the first time there are
 * any to draw (`implementation-plans/diagram-fold-lines-between-steps.md`,
 * "Asked first"). Mounted at the app root, over the Diagram only: a step made
 * from another workspace asks once its author is back there, and one drawn in
 * the crease pattern editor once that has closed.
 */
export function DiagramFoldLinesQuestion() {
  const shown = useLayoutStore((state) => state.activeWorkspace === 'diagram');
  const editing = useCpEditorOpening() !== null;
  const question = useFoldLineQuestion();
  if (!shown || editing || !question) return null;
  return <FoldLinesQuestionDialog question={question} />;
}

/**
 * The dialog: their own step, as it would be drawn. A press on the backdrop
 * answers nothing — an answer takes its button — and closing it puts the
 * question off.
 */
function FoldLinesQuestionDialog({ question }: { question: FoldLineQuestion }) {
  const { t } = useTranslation();
  const textId = useId();
  const [opener] = useState(() => (typeof document === 'undefined' ? null : dialogOpener()));
  const { step, number, next, assets, style } = question;
  const url = useStepPictureUrl(step, assets, style);
  return (
    <ModalFrame
      title={t('dialogs:diagramFoldLines.title', 'Draw fold lines automatically?')}
      describedBy={textId}
      onClose={() => void answerFoldLineQuestion('closed')}
      closeOnBackdrop={false}
      // What had focus may have gone since: the window the step was drawn in.
      returnFocus={() =>
        opener?.isConnected ? opener : shownStep(useWorkspaceStore.getState().diagramSelectedStepId)
      }
      actions={
        <>
          <Button variant="secondary" onClick={() => void answerFoldLineQuestion('no')}>
            {t('dialogs:diagramFoldLines.no', 'No Thanks')}
          </Button>
          <Button variant="primary" onClick={() => void answerFoldLineQuestion('yes')}>
            {t('dialogs:diagramFoldLines.yes', 'Draw Fold Lines')}
          </Button>
        </>
      }
    >
      <p id={textId} className={styles.text}>
        {t(
          'dialogs:diagramFoldLines.text',
          'When you add a step, Ori Studio can draw its folds on the step before it, as mountain and valley lines. You can change this later in Settings, or for one diagram in the Step pane.'
        )}
      </p>
      <figure className={styles.figure}>
        <div className={styles.well}>
          {url && (
            <DiagramPicturePreview
              className={styles.picture}
              src={url}
              width={256}
              height={256}
              scale={1}
              autoSize
              settleMs={0}
              vectorWhileLoading={false}
            />
          )}
        </div>
        <figcaption className={styles.caption}>
          {t(
            'dialogs:diagramFoldLines.caption',
            'Step {{number}}, with the folds that make step {{next}}',
            { number, next }
          )}
        </figcaption>
      </figure>
    </ModalFrame>
  );
}
