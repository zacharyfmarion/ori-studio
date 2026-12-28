import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import { isViewportInteractiveTarget } from '../panels/ViewportToolbar';
import { Notice } from '../ui/Notice';
import { Spinner } from '../ui/Spinner';
import { CpEditorStart } from './CpEditorStart';
import type { CpEditorFiles } from './useCpEditorFiles';
import { usePrivateCpEditor } from './usePrivateCpEditor';
import styles from './CpEditorStage.module.css';

/**
 * What the window shows of its pattern: the pattern, that it is on its way,
 * that there is none, or that the engine has stopped. `children` float over it.
 * It has the focus while the pattern is worked on.
 */
export function CpEditorStage({
  opening: { editor, importing, openedOn },
  files,
  pattern,
  children,
  ref: stage,
}: {
  opening: CpEditorOpening;
  files: CpEditorFiles;
  /** The pattern itself, on screen while there is one. */
  pattern: ReactNode;
  children?: ReactNode;
  ref: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useTranslation();
  const drawn = usePrivateCpEditor(editor, ({ document }) => document !== null);
  const engine = usePrivateCpEditor(editor, (state) => state.engine);
  const opening = usePrivateCpEditor(editor, (state) => state.opening);
  const expected = openedOn() !== null;
  const lost = engine === 'lost';
  const waiting = !drawn && !lost && (opening || (expected && engine === 'starting'));

  // The findings' headline goes with the pattern it is about, and the focus with that.
  const examined = usePrivateCpEditor(editor, (state) => state.examined);
  useEffect(() => {
    if (examined && document.activeElement === document.body) {
      stage.current?.focus({ preventScroll: true });
    }
  }, [examined, stage]);
  // Nothing under the veil can keep it either: what could be focused is out of reach, or gone.
  const under = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (lost && (active === document.body || under.current?.contains(active))) {
      stage.current?.focus({ preventScroll: true });
    }
  }, [lost, stage]);

  return (
    <div
      ref={stage}
      tabIndex={-1}
      className={styles.stage}
      data-cp-editor-stage=""
      // A press on the pattern lets go of a field, and of a button whose key Space is.
      onPointerDownCapture={({ target, currentTarget }) => {
        if (!isViewportInteractiveTarget(target)) currentTarget.focus({ preventScroll: true });
      }}
    >
      <div ref={under} className={styles.under} inert={lost}>
        {drawn && pattern}
        {children}
      </div>
      {waiting && (
        <p className={styles.waiting} role="status">
          <Spinner size={16} />
          {t('dialogs:cpEditor.opening', 'Opening the crease pattern…')}
        </p>
      )}
      {!drawn && !lost && !waiting && (
        <CpEditorStart
          failed={expected}
          dragging={files.dragging}
          onBrowse={files.browse}
          onBlank={() => void importing.startBlank()}
          onLeave={() => stage.current?.focus()}
        />
      )}
      {lost && (
        <div className={styles.over} data-veil="">
          <Notice
            tone="warning"
            actions={[
              {
                id: 'reopen',
                label: drawn
                  ? t('dialogs:cpEditor.keepEditing', 'Keep editing')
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
                  'The editor stopped working. Your crease pattern is still here.'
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
