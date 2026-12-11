import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FoldInsertAsk } from '../../../fold/insert/foldInsertAsk';
import { useFoldInsertAsks } from '../../../fold/insert/foldInsertAsker';
import {
  cancelFoldInsert,
  confirmFoldInsert,
  replaceFoldInsert,
  useFoldInsertAsk,
} from '../../../fold/insert/useFoldInsertAsk';
import { FOLD_INSERT_ANYWAY } from '../../../fold/insert/foldInsertWindow';
import { useLayoutStore } from '../../../store/layoutStore';
import { Button } from '../../ui/Button';
import { ModalFrame } from '../../ui/ModalFrame';
import { Notice } from '../../ui/Notice';
import { dialogOpener } from '../../ui/useModalDialog';
import styles from './FoldInsertDialog.module.css';

/**
 * What an insert asks when the step it puts in has no window of its own —
 * Turn over, a turn from a menu or a key, one file's Import CP
 * (`implementation-plans/fold-insert-step.md`, D3, D8; `foldInsertAsker`).
 * Mounted at the app root, over Fold only, and only while such an insert
 * asks: its review, or its failure. The tool window's ask in a small dialog
 * of its own, from the same model (`foldInsertAsk`): the same words, Insert
 * anyway beside them where the window offers it, and Cancel and the commit
 * at its foot.
 */
export function FoldInsertModal() {
  const shown = useLayoutStore((store) => store.activeWorkspace === 'fold');
  const asker = useFoldInsertAsks();
  const ask = useFoldInsertAsk();
  if (!shown || asker !== 'dialog' || !ask) return null;
  return <FoldInsertDialog ask={ask} />;
}

/**
 * The dialog itself. A press on the backdrop answers nothing — an answer
 * takes its button —, while Escape and the close button cancel, as the
 * window's Cancel does.
 */
function FoldInsertDialog({ ask }: { ask: FoldInsertAsk }) {
  const { t } = useTranslation();
  // Where focus was as the insert first asked: it goes back there once the dialog closes.
  const [returnFocus] = useState(() => (typeof document === 'undefined' ? null : dialogOpener()));
  const cancel = () => void cancelFoldInsert();
  const commit = ask.commit.answer === 'replace' ? replaceFoldInsert : confirmFoldInsert;
  return (
    <ModalFrame
      title={ask.heading}
      onClose={cancel}
      closeOnBackdrop={false}
      returnFocus={returnFocus}
      actions={
        <>
          <Button variant="secondary" onClick={cancel}>
            {t('tools:fold.window.cancel', 'Cancel')}
          </Button>
          <Button variant="primary" onClick={commit} data-fold-insert-commit={ask.commit.answer}>
            {ask.commit.label}
          </Button>
        </>
      }
    >
      <div data-fold-insert-ask={ask.code}>
        <Notice
          tone="warning"
          actions={
            ask.anyway
              ? [{ id: FOLD_INSERT_ANYWAY, label: ask.anyway, run: confirmFoldInsert }]
              : []
          }
        >
          <p className={styles.text}>{ask.text}</p>
        </Notice>
      </div>
    </ModalFrame>
  );
}
