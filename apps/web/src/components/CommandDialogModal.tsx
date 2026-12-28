import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CircleAlert, Ruler, X } from 'lucide-react';
import {
  cancelCommandDialog,
  registerCommandDialogFocus,
  registerCommandDialogHost,
  resolveCommandDialog,
  useCommandDialogStore,
} from '../store/commandDialogStore';
import { listenForCommandDialogEscape } from './commandDialogEscape';
import { CreaseExportDialog } from './CreaseExportDialog';
import { Button } from './ui/Button';
import { IconButton } from './ui/IconButton';
import { useTabStaysInside } from './ui/useModalDialog';
import styles from './CommandDialogModal.module.css';

export function CommandDialogModal() {
  const { t } = useTranslation();
  const dialog = useCommandDialogStore((state) => state.dialog);
  const [draft, setDraft] = useState('');
  const [touched, setTouched] = useState(false);
  const [optionChecked, setOptionChecked] = useState(false);

  useEffect(() => registerCommandDialogHost(), []);
  const root = useRef<HTMLDivElement | null>(null);
  useTabStaysInside(root);

  /**
   * The button a keyboard user lands on: the safe one. Cancel when confirming
   * would destroy something, the confirm button otherwise. A dialog that did
   * not take focus left it on the page behind, where every key still reached
   * the workspace and Enter did nothing in the dialog.
   */
  const safeButton = useRef<HTMLButtonElement | null>(null);
  // Before paint and before any child's effects, so what had focus is known
  // before the dialog takes it; and given back when the dialog closes, unless
  // it has gone (the step a Delete confirmation removed) or focus moved on. A
  // context menu that held focus as the dialog opened hands it over late, and
  // says where it would have gone (`focusCommandDialog`).
  useLayoutEffect(() => {
    if (!dialog || dialog.type === 'number' || dialog.type === 'crease-export') return undefined;
    let previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    safeButton.current?.focus({ preventScroll: true });
    const offHandoff = registerCommandDialogFocus((returnTo) => {
      if (returnTo) previous = returnTo;
      safeButton.current?.focus({ preventScroll: true });
    });
    return () => {
      offHandoff();
      const active = document.activeElement;
      const lost = active === null || active === document.body || !active.isConnected;
      if (previous?.isConnected && lost) previous.focus({ preventScroll: true });
    };
  }, [dialog]);

  useEffect(() => {
    if (dialog?.type !== 'confirm-option') return;
    setOptionChecked(false);
  }, [dialog]);

  useEffect(() => {
    if (dialog?.type !== 'number') return;
    setDraft(dialog.initialValue);
    setTouched(false);
  }, [dialog]);

  useEffect(() => {
    // The export dialog keeps its own Escape (`useCommandDialogEscape`): it stands down
    // while the Layer order dialog it opened is up, whose Escape it is.
    if (!dialog || dialog.type === 'crease-export') return undefined;
    return listenForCommandDialogEscape(dialog.id);
  }, [dialog]);

  if (!dialog) return null;

  const cancelLabel = dialog.cancelLabel ?? t('dialogs:common.cancel', 'Cancel');

  if (dialog.type === 'crease-export') {
    // One instance per export: a dialog that replaces it (the store's one slot) unmounts
    // it, which withdraws whatever it had asked.
    return <CreaseExportDialog key={dialog.id} dialog={dialog} />;
  }

  if (dialog.type === 'confirm') {
    const confirmLabel = dialog.confirmLabel ?? t('dialogs:common.ok', 'OK');
    const danger = dialog.tone === 'danger';
    return (
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label={dialog.title}
        className="simple-modal"
        data-shortcut-barrier=""
        onMouseDown={() => cancelCommandDialog(dialog.id)}
      >
        <div
          role="document"
          className="simple-modal__document"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <header className="simple-modal__header">
            <span>
              <CircleAlert size={15} aria-hidden="true" />
              {dialog.title}
            </span>
            <IconButton
              size="sm"
              aria-label={t('dialogs:common.closeNamed', 'Close {{name}}', { name: dialog.title })}
              onClick={() => cancelCommandDialog(dialog.id)}
            >
              <X size={15} />
            </IconButton>
          </header>
          <div className="simple-modal__body">
            <p className="simple-modal__message">{dialog.message}</p>
            <footer className="simple-modal__footer">
              <Button
                ref={danger ? safeButton : undefined}
                size="sm"
                variant="ghost"
                onClick={() => cancelCommandDialog(dialog.id)}
              >
                {cancelLabel}
              </Button>
              <Button
                ref={danger ? undefined : safeButton}
                size="sm"
                variant={danger ? 'danger' : 'primary'}
                onClick={() => resolveCommandDialog(dialog.id, true)}
              >
                {confirmLabel}
              </Button>
            </footer>
          </div>
        </div>
      </div>
    );
  }

  if (dialog.type === 'confirm-option') {
    const confirmLabel = dialog.confirmLabel ?? t('dialogs:common.ok', 'OK');
    const danger = dialog.tone === 'danger';
    return (
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label={dialog.title}
        className="simple-modal"
        data-shortcut-barrier=""
        onMouseDown={() => cancelCommandDialog(dialog.id)}
      >
        <div
          role="document"
          className="simple-modal__document"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <header className="simple-modal__header">
            <span>
              <CircleAlert size={15} aria-hidden="true" />
              {dialog.title}
            </span>
            <IconButton
              size="sm"
              aria-label={t('dialogs:common.closeNamed', 'Close {{name}}', { name: dialog.title })}
              onClick={() => cancelCommandDialog(dialog.id)}
            >
              <X size={15} />
            </IconButton>
          </header>
          <div className="simple-modal__body">
            <p className="simple-modal__message">{dialog.message}</p>
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={optionChecked}
                onChange={(event) => setOptionChecked(event.target.checked)}
              />
              {dialog.optionLabel}
            </label>
            <footer className="simple-modal__footer">
              <Button
                ref={danger ? safeButton : undefined}
                size="sm"
                variant="ghost"
                onClick={() => resolveCommandDialog(dialog.id, { confirmed: false, optionChecked })}
              >
                {cancelLabel}
              </Button>
              <Button
                ref={danger ? undefined : safeButton}
                size="sm"
                variant={danger ? 'danger' : 'primary'}
                onClick={() => resolveCommandDialog(dialog.id, { confirmed: true, optionChecked })}
              >
                {confirmLabel}
              </Button>
            </footer>
          </div>
        </div>
      </div>
    );
  }

  if (dialog.type === 'choice') {
    return (
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label={dialog.title}
        className="simple-modal"
        data-shortcut-barrier=""
        onMouseDown={() => cancelCommandDialog(dialog.id)}
      >
        <div
          role="document"
          className="simple-modal__document"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <header className="simple-modal__header">
            <span>
              <CircleAlert size={15} aria-hidden="true" />
              {dialog.title}
            </span>
            <IconButton
              size="sm"
              aria-label={t('dialogs:common.closeNamed', 'Close {{name}}', { name: dialog.title })}
              onClick={() => cancelCommandDialog(dialog.id)}
            >
              <X size={15} />
            </IconButton>
          </header>
          <div className="simple-modal__body">
            <p className="simple-modal__message">{dialog.message}</p>
            <div className={styles.options}>
              {dialog.options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={styles.option}
                  data-tone={option.tone === 'danger' ? 'danger' : undefined}
                  onClick={() => resolveCommandDialog(dialog.id, option.id)}
                >
                  <span className={styles.optionLabel}>{option.label}</span>
                  {option.description && (
                    <span className={styles.optionDescription}>{option.description}</span>
                  )}
                </button>
              ))}
            </div>
            <footer className="simple-modal__footer">
              <Button
                ref={safeButton}
                size="sm"
                variant="ghost"
                onClick={() => cancelCommandDialog(dialog.id)}
              >
                {cancelLabel}
              </Button>
            </footer>
          </div>
        </div>
      </div>
    );
  }

  const minimum = dialog.minExclusive ?? 0;
  const value = Number.parseFloat(draft);
  const isValid = Number.isFinite(value) && value > minimum;
  const showError = touched && !isValid;
  const confirmLabel = dialog.confirmLabel ?? t('dialogs:common.ok', 'OK');

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={dialog.title}
      className="simple-modal"
      onMouseDown={() => cancelCommandDialog(dialog.id)}
    >
      <div
        role="document"
        className="simple-modal__document"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="simple-modal__header">
          <span>
            <Ruler size={15} aria-hidden="true" />
            {dialog.title}
          </span>
          <IconButton
            size="sm"
            aria-label={`Close ${dialog.title}`}
            onClick={() => cancelCommandDialog(dialog.id)}
          >
            <X size={15} />
          </IconButton>
        </header>
        <form
          className="simple-modal__body"
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
            if (!isValid) return;
            resolveCommandDialog(dialog.id, value);
          }}
        >
          <label className="field-row">
            <span>{dialog.label}</span>
            <input
              type="number"
              min={minimum}
              step={dialog.step ?? 0.01}
              value={draft}
              autoFocus
              onChange={(event) => {
                setTouched(true);
                setDraft(event.currentTarget.value);
              }}
            />
          </label>
          {dialog.meta && <div className="simple-modal__meta">{dialog.meta}</div>}
          {showError && (
            <div className="simple-modal__error" role="alert">
              {t('dialogs:number.tooSmall', 'Enter a number greater than {{minimum}}.', {
                minimum,
              })}
            </div>
          )}
          <footer className="simple-modal__footer">
            <Button size="sm" variant="ghost" onClick={() => cancelCommandDialog(dialog.id)}>
              {cancelLabel}
            </Button>
            <Button size="sm" variant="primary" type="submit" disabled={!isValid}>
              {confirmLabel}
            </Button>
          </footer>
        </form>
      </div>
    </div>
  );
}
