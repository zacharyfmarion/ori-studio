import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import { Notice } from '../ui/Notice';
import { Spinner } from '../ui/Spinner';
import { CpEditorView } from './CpEditorView';
import { usePrivateCpEditor } from './usePrivateCpEditor';
import styles from './CpEditorStage.module.css';

/**
 * What the window shows of its pattern: the pattern, that it is on its way,
 * that there is none, or that the engine has stopped. `children` float over it.
 */
export function CpEditorStage({
  opening: { request, editor },
  children,
}: {
  opening: CpEditorOpening;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const stage = useRef<HTMLDivElement>(null);
  const drawn = usePrivateCpEditor(editor, ({ document }) => document !== null);
  const engine = usePrivateCpEditor(editor, (state) => state.engine);
  const opening = usePrivateCpEditor(editor, (state) => state.opening);
  const expected = request.start.kind !== 'empty';
  const lost = engine === 'lost';
  const waiting = !drawn && !lost && (opening || (expected && engine === 'starting'));

  return (
    <div ref={stage} tabIndex={-1} className={styles.stage} data-cp-editor-stage="">
      {drawn && <CpEditorView showIn={editor.showIn} />}
      {children}
      {waiting && (
        <p className={styles.waiting} role="status">
          <Spinner size={16} />
          {t('dialogs:cpEditor.opening', 'Opening the crease pattern…')}
        </p>
      )}
      {!drawn && !lost && !waiting && (
        <div className={styles.over} data-cp-editor-empty="">
          {expected && (
            <Notice tone="danger">
              {t('dialogs:cpEditor.startFailed', 'This crease pattern couldn’t be opened.')}
            </Notice>
          )}
        </div>
      )}
      {lost && (
        <div className={styles.over} data-veil="">
          <Notice
            tone="warning"
            actions={[
              {
                id: 'reopen',
                label: drawn
                  ? t('dialogs:cpEditor.carryOn', 'Carry on')
                  : t('dialogs:cpEditor.tryAgain', 'Try again'),
                run: () => {
                  // Its button goes with the press, and the focus would go with that.
                  stage.current?.focus();
                  void editor.reopen();
                },
              },
            ]}
          >
            {drawn
              ? t(
                  'dialogs:cpEditor.lost',
                  'The editor stopped working. Your crease pattern is still here, and nothing is lost.'
                )
              : t(
                  'dialogs:cpEditor.lostEmpty',
                  'The editor stopped before it could open a crease pattern.'
                )}
          </Notice>
        </div>
      )}
    </div>
  );
}
