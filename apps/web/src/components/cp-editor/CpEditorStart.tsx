import { useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { Notice } from '../ui/Notice';
import { PatternDropZone } from '../ui/PatternDropZone';
import styles from './CpEditorStart.module.css';

/** The ways to a first pattern: a file, or a blank square. */
export function CpEditorStart({
  failed,
  dragging,
  onBrowse,
  onBlank,
  onLeave,
}: {
  /** The pattern it should have opened on could not be had. */
  failed: boolean;
  /** A file is being dragged over the window. */
  dragging: boolean;
  onBrowse: () => void;
  onBlank: () => void;
  /** Called as it goes with the focus still on it. */
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const start = useRef<HTMLDivElement>(null);
  const zone = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const take = () => {
      const active = document.activeElement;
      const inWindow = zone.current?.closest('[role="dialog"]')?.contains(active);
      // The window's own surfaces have the focus only for want of a control.
      if (!inWindow || (active instanceof HTMLElement && active.tabIndex < 0)) {
        zone.current?.focus();
      }
    };
    take();
    // The menu that opened the window has the focus until it has closed (`useModalDialog`).
    const timer = window.setTimeout(take, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const leave = useRef(onLeave);
  useLayoutEffect(() => {
    leave.current = onLeave;
  });
  useLayoutEffect(() => {
    const shown = start.current;
    return () => {
      if (shown?.contains(document.activeElement)) leave.current();
    };
  }, []);

  return (
    <div ref={start} className={styles.start} data-cp-editor-empty="">
      {failed && (
        <Notice tone="danger">
          {t('dialogs:cpEditor.startFailed', 'This crease pattern couldn’t be opened.')}
        </Notice>
      )}
      <PatternDropZone ref={zone} dragging={dragging} onBrowse={onBrowse} />
      <Button onClick={onBlank}>
        {t('dialogs:cpEditor.blankSquare', 'Start with a blank square')}
      </Button>
    </div>
  );
}
